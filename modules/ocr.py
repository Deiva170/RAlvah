"""
modules/ocr.py
OCR backend — Flash and Precise modes.

Flash OCR:   image → RapidOCR directly (fast, clean docs)
Precise OCR: image → OpenCV preprocessing → RapidOCR (degraded/scanned docs)

PDF inputs are rendered page-by-page via pypdfium2 before OCR.

GPU acceleration: Attempts CUDA → DirectML (discrete GPU preferred) → CPU.
The active provider is available via get_active_provider().
"""
from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Callable

import cv2
import numpy as np
import pypdfium2 as pdfium
from rapidocr_onnxruntime import RapidOCR

# ---------------------------------------------------------------------------
# GPU provider detection
# ---------------------------------------------------------------------------

_INTEGRATED_GPU_KEYWORDS = (
    "intel hd graphics",
    "intel uhd graphics",
    "intel iris",
    "intel(r) hd",
    "intel(r) uhd",
    "intel(r) iris",
)


def _find_discrete_gpu_dxgi_index() -> int:
    """
    Enumerate Win32_VideoController via WMIC and return the 0-based index of
    the first non-integrated GPU adapter. Returns 0 as a safe default.
    """
    try:
        result = subprocess.run(
            ["wmic", "path", "win32_VideoController", "get", "Name"],
            capture_output=True,
            text=True,
            timeout=5,
        )
        names = [
            line.strip()
            for line in result.stdout.splitlines()
            if line.strip() and line.strip().lower() != "name"
        ]
        for idx, name in enumerate(names):
            name_lower = name.lower()
            if not any(kw in name_lower for kw in _INTEGRATED_GPU_KEYWORDS):
                return idx
    except Exception:
        pass
    return 0


def _build_providers() -> list:
    """
    Build an ONNX Runtime provider list with this priority:
      1. CUDAExecutionProvider   (NVIDIA — needs onnxruntime-gpu)
      2. DmlExecutionProvider    (DirectML, targeting discrete GPU — needs onnxruntime-directml)
      3. CPUExecutionProvider    (always available, guaranteed fallback)

    Each provider is tested for availability before being added so the
    returned list is safe to pass directly to an InferenceSession.
    """
    try:
        import onnxruntime as ort
        available = set(ort.get_available_providers())
    except Exception:
        return ["CPUExecutionProvider"]

    providers: list = []

    if "CUDAExecutionProvider" in available:
        providers.append("CUDAExecutionProvider")

    if "DmlExecutionProvider" in available:
        device_id = _find_discrete_gpu_dxgi_index()
        providers.append(("DmlExecutionProvider", {"device_id": device_id}))

    providers.append("CPUExecutionProvider")
    return providers


def _provider_label(providers: list) -> str:
    """Return a human-readable name for the first (highest-priority) provider."""
    if not providers:
        return "CPU"
    first = providers[0]
    name = first[0] if isinstance(first, tuple) else first
    mapping = {
        "CUDAExecutionProvider": "NVIDIA CUDA (GPU)",
        "DmlExecutionProvider": "DirectML (GPU)",
        "CPUExecutionProvider": "CPU",
        "AzureExecutionProvider": "CPU",
    }
    return mapping.get(name, name.replace("ExecutionProvider", ""))


# ---------------------------------------------------------------------------
# Engine singleton — loaded once, reused for the whole session
# ---------------------------------------------------------------------------

_engine: RapidOCR | None = None
_active_provider: str = "CPU"


def _get_engine() -> RapidOCR:
    global _engine, _active_provider
    if _engine is not None:
        return _engine

    providers = _build_providers()
    _active_provider = _provider_label(providers)

    # Attempt 1: pass providers kwarg (supported in rapidocr >= 1.4)
    try:
        _engine = RapidOCR(providers=providers)
        return _engine
    except TypeError:
        pass
    except Exception:
        pass

    # Attempt 2: CUDA-only via legacy use_cuda flags
    cuda_available = any(
        ("CUDA" in (p[0] if isinstance(p, tuple) else p)) for p in providers
    )
    if cuda_available:
        try:
            _engine = RapidOCR(
                det_use_cuda=True,
                cls_use_cuda=True,
                rec_use_cuda=True,
            )
            _active_provider = "NVIDIA CUDA (GPU)"
            return _engine
        except Exception:
            pass

    # Fallback: CPU
    _engine = RapidOCR()
    _active_provider = "CPU"
    return _engine


def get_active_provider() -> str:
    """Return a human-readable label for the active execution provider."""
    return _active_provider


# ---------------------------------------------------------------------------
# Image helpers
# ---------------------------------------------------------------------------

def _results_to_text(raw_results) -> str:
    """Convert a single page's RapidOCR result list to plain text."""
    if not raw_results:
        return ""
    lines = []
    for item in raw_results:
        if item and len(item) >= 2:
            lines.append(str(item[1]))
    return "\n".join(lines)


def _load_image_rgb(path: str | Path) -> np.ndarray:
    img = cv2.imread(str(path))
    if img is None:
        raise ValueError(f"Cannot read image: {path}")
    return cv2.cvtColor(img, cv2.COLOR_BGR2RGB)


# ---------------------------------------------------------------------------
# OpenCV preprocessing pipeline — Precise mode
# ---------------------------------------------------------------------------

def _preprocess(img_rgb: np.ndarray) -> np.ndarray:
    """
    Grayscale → Denoise → Adaptive binarization → Deskew.
    Returns a 3-channel RGB image ready for RapidOCR.
    """
    gray = cv2.cvtColor(img_rgb, cv2.COLOR_RGB2GRAY)

    denoised = cv2.fastNlMeansDenoising(
        gray, h=15, templateWindowSize=7, searchWindowSize=21
    )

    binary = cv2.adaptiveThreshold(
        denoised,
        255,
        cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY,
        blockSize=31,
        C=12,
    )

    binary = _deskew(binary)
    return cv2.cvtColor(binary, cv2.COLOR_GRAY2RGB)


def _deskew(binary: np.ndarray) -> np.ndarray:
    edges = cv2.Canny(binary, 50, 150, apertureSize=3)
    lines = cv2.HoughLines(edges, 1, np.pi / 180, threshold=100)
    if lines is None:
        return binary

    angles = []
    for line in lines[:20]:
        rho, theta = line[0]
        angle = (theta - np.pi / 2) * (180.0 / np.pi)
        if abs(angle) < 20:
            angles.append(angle)

    if not angles:
        return binary

    skew = float(np.median(angles))
    if abs(skew) < 0.3:
        return binary

    h, w = binary.shape
    center = (w // 2, h // 2)
    M = cv2.getRotationMatrix2D(center, skew, 1.0)
    return cv2.warpAffine(
        binary, M, (w, h),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_REPLICATE,
    )


# ---------------------------------------------------------------------------
# PDF → per-page image renderer
# ---------------------------------------------------------------------------

def _render_pdf_pages(pdf_path: str | Path, dpi: int = 200) -> list[np.ndarray]:
    doc = pdfium.PdfDocument(str(pdf_path))
    pages: list[np.ndarray] = []
    scale = dpi / 72.0

    for i in range(len(doc)):
        page = doc[i]
        bitmap = page.render(scale=scale, rotation=0)
        pil_image = bitmap.to_pil()
        pages.append(np.array(pil_image.convert("RGB")))

    doc.close()
    return pages


# ---------------------------------------------------------------------------
# Internal core — returns (text, raw_page_data)
# ---------------------------------------------------------------------------

# raw_page_data: list of (original_rgb_image, raw_result_list) — one per page
RawPageData = list[tuple[np.ndarray, list]]


def _run_ocr_ex(
    engine: RapidOCR,
    pages: list[np.ndarray],
    preprocess: bool,
    progress_cb: Callable[[int, int], None] | None,
    cancel_flag: Callable[[], bool] | None = None,
) -> tuple[str, RawPageData]:
    """
    Core OCR loop. Returns:
      - full extracted text string
      - list of (original_image, raw_rapidocr_result) per page

    Args:
        cancel_flag: Optional callable returning True when the user requests
                     cancellation.  Checked before each page.
    """
    total = len(pages)
    all_text: list[str] = []
    all_raw: RawPageData = []

    for idx, img in enumerate(pages):
        if cancel_flag and cancel_flag():
            raise InterruptedError("OCR cancelled by user.")

        if progress_cb:
            progress_cb(idx, total)

        original = img
        if preprocess:
            img = _preprocess(img)

        results, _ = engine(img)
        raw_list = results if results is not None else []
        page_text = _results_to_text(raw_list)
        all_raw.append((original, raw_list))

        if total > 1:
            all_text.append(f"--- Page {idx + 1} ---\n{page_text}")
        else:
            all_text.append(page_text)

    if progress_cb:
        progress_cb(total, total)

    return "\n\n".join(all_text), all_raw


def _get_pages(source: Path, dpi: int) -> list[np.ndarray]:
    if source.suffix.lower() == ".pdf":
        return _render_pdf_pages(source, dpi=dpi)
    return [_load_image_rgb(source)]


# ---------------------------------------------------------------------------
# Public API — simple (text only)
# ---------------------------------------------------------------------------

def flash_ocr(
    source: str | Path,
    progress_cb: Callable[[int, int], None] | None = None,
) -> str:
    """Flash OCR — direct RapidOCR pass-through. Returns extracted text."""
    from utils.config import get
    dpi = int(get("ocr_dpi_flash", 150))
    engine = _get_engine()
    pages = _get_pages(Path(source), dpi=dpi)
    text, _ = _run_ocr_ex(engine, pages, preprocess=False, progress_cb=progress_cb)
    return text


def precise_ocr(
    source: str | Path,
    progress_cb: Callable[[int, int], None] | None = None,
) -> str:
    """Precise OCR — OpenCV preprocessing + RapidOCR. Returns extracted text."""
    from utils.config import get
    dpi = int(get("ocr_dpi_precise", 200))
    engine = _get_engine()
    pages = _get_pages(Path(source), dpi=dpi)
    text, _ = _run_ocr_ex(engine, pages, preprocess=True, progress_cb=progress_cb)
    return text


# ---------------------------------------------------------------------------
# Public API — extended (text + raw results for PDF export)
# ---------------------------------------------------------------------------

def flash_ocr_ex(
    source: str | Path,
    progress_cb: Callable[[int, int], None] | None = None,
    cancel_flag: Callable[[], bool] | None = None,
) -> tuple[str, RawPageData]:
    """
    Flash OCR — returns (text, raw_page_data).
    raw_page_data is needed for searchable PDF generation.
    """
    engine = _get_engine()
    from utils.config import get
    dpi = int(get("ocr_dpi_flash", 150))
    pages = _get_pages(Path(source), dpi=dpi)
    return _run_ocr_ex(engine, pages, preprocess=False,
                       progress_cb=progress_cb, cancel_flag=cancel_flag)


def precise_ocr_ex(
    source: str | Path,
    progress_cb: Callable[[int, int], None] | None = None,
    cancel_flag: Callable[[], bool] | None = None,
) -> tuple[str, RawPageData]:
    """
    Precise OCR — returns (text, raw_page_data).
    raw_page_data is needed for searchable PDF generation.
    """
    engine = _get_engine()
    from utils.config import get
    dpi = int(get("ocr_dpi_precise", 200))
    pages = _get_pages(Path(source), dpi=dpi)
    return _run_ocr_ex(engine, pages, preprocess=True,
                       progress_cb=progress_cb, cancel_flag=cancel_flag)
