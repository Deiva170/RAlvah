"""
utils/hardware.py
Hardware detection utilities — GPU enumeration and ONNX Runtime provider selection.

Provides a smart heuristic for OCR engine initialization:
  - Discrete GPUs (NVIDIA, AMD) → prioritise GPU execution providers
  - Integrated GPUs only (Intel HD/UHD/Iris) → default to CPU to avoid
    the significant slowdown that iGPUs introduce with ONNX Runtime.

All detection is cached so the (relatively slow) WMIC call only happens once.
"""
from __future__ import annotations

import functools
import subprocess


# ---------------------------------------------------------------------------
# Integrated-GPU keyword list — matched case-insensitively against adapter names
# ---------------------------------------------------------------------------

_INTEGRATED_GPU_KEYWORDS = (
    "intel hd graphics",
    "intel uhd graphics",
    "intel iris",
    "intel(r) hd",
    "intel(r) uhd",
    "intel(r) iris",
    "microsoft basic display",
)


# ---------------------------------------------------------------------------
# GPU enumeration (cached)
# ---------------------------------------------------------------------------

@functools.lru_cache(maxsize=1)
def detect_gpus() -> list[str]:
    """
    Return a list of GPU adapter names from Win32_VideoController.
    Falls back to an empty list on any failure.
    """
    try:
        result = subprocess.run(
            ["wmic", "path", "win32_VideoController", "get", "Name"],
            capture_output=True,
            text=True,
            timeout=5,
        )
        return [
            line.strip()
            for line in result.stdout.splitlines()
            if line.strip() and line.strip().lower() != "name"
        ]
    except Exception:
        return []


def has_discrete_gpu() -> bool:
    """True if at least one GPU is NOT an integrated adapter."""
    names = detect_gpus()
    for name in names:
        lower = name.lower()
        if not any(kw in lower for kw in _INTEGRATED_GPU_KEYWORDS):
            return True
    return False


def _find_discrete_gpu_dxgi_index() -> int:
    """
    Return the 0-based DXGI index of the first discrete GPU adapter.
    Falls back to 0 if detection fails.
    """
    names = detect_gpus()
    for idx, name in enumerate(names):
        lower = name.lower()
        if not any(kw in lower for kw in _INTEGRATED_GPU_KEYWORDS):
            return idx
    return 0


# ---------------------------------------------------------------------------
# ONNX Runtime provider selection
# ---------------------------------------------------------------------------

def build_ocr_providers() -> list:
    """
    Build an ONNX Runtime execution-provider list with smart hardware selection.

    Priority:
      1. CUDAExecutionProvider   (NVIDIA — needs onnxruntime-gpu)
      2. DmlExecutionProvider    (DirectML on discrete GPU — needs onnxruntime-directml)
      3. CPUExecutionProvider    (always available)

    If ONLY integrated graphics are detected, steps 1–2 are skipped entirely
    to prevent the iGPU from bottlenecking the pipeline.
    """
    # Early exit: integrated-only systems get CPU straight away
    if not has_discrete_gpu():
        return ["CPUExecutionProvider"]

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


def provider_label(providers: list) -> str:
    """Return a human-readable name for the highest-priority provider."""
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
