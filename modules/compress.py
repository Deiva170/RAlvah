"""
modules/compress.py
PDF compression / optimization.

compress_pdf() — Reduce PDF file size by:
  1. Re-encoding embedded images at lower quality/resolution.
  2. Removing duplicate objects and compressing streams.

Libraries: pypdf (BSD), Pillow (HPND).
"""
from __future__ import annotations

import io
from pathlib import Path

from pypdf import PdfReader, PdfWriter
from PIL import Image


_QUALITY_PRESETS = {
    "low":    {"max_dim": 1200, "jpeg_q": 40},
    "medium": {"max_dim": 1800, "jpeg_q": 60},
    "high":   {"max_dim": 2400, "jpeg_q": 80},
}


def _downscale_image(data: bytes, max_dim: int, jpeg_q: int) -> bytes | None:
    try:
        img = Image.open(io.BytesIO(data))
    except Exception:
        return None

    w, h = img.size
    if w <= 64 or h <= 64:
        return None

    scale = min(max_dim / max(w, h), 1.0)
    if scale < 1.0:
        nw, nh = int(w * scale), int(h * scale)
        img = img.resize((nw, nh), Image.LANCZOS)

    if img.mode in ("RGBA", "LA", "PA"):
        bg = Image.new("RGB", img.size, (255, 255, 255))
        bg.paste(img, mask=img.split()[-1])
        img = bg
    elif img.mode != "RGB":
        img = img.convert("RGB")

    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=jpeg_q, optimize=True)
    return buf.getvalue()


def compress_pdf(
    pdf_path: str | Path,
    output_path: str | Path,
    *,
    quality: str = "medium",
    cancel_flag=None,
) -> dict:
    pdf_path = Path(pdf_path)
    output_path = Path(output_path)

    preset = _QUALITY_PRESETS.get(quality, _QUALITY_PRESETS["medium"])
    max_dim = preset["max_dim"]
    jpeg_q = preset["jpeg_q"]

    reader = PdfReader(str(pdf_path))
    writer = PdfWriter()

    for page in reader.pages:
        writer.add_page(page)

    images_found = 0
    images_compressed = 0

    for page in writer.pages:
        if cancel_flag and cancel_flag.is_set():
            raise InterruptedError("Cancelled by user.")
        if "/Resources" not in page or "/XObject" not in page["/Resources"]:
            continue
        xobjects = page["/Resources"]["/XObject"].get_object()
        for name in xobjects:
            obj = xobjects[name].get_object()
            if obj.get("/Subtype") != "/Image":
                continue
            images_found += 1
            try:
                raw = obj.get_data()
            except Exception:
                continue
            compressed = _downscale_image(raw, max_dim, jpeg_q)
            if compressed is None:
                continue
            obj._data = compressed
            obj["/Filter"] = "/DCTDecode"
            obj["/Length"] = len(compressed)
            if "/DecodeParms" in obj:
                del obj["/DecodeParms"]
            images_compressed += 1

    writer.compress_identical_objects(remove_identicals=True, remove_orphans=True)

    with open(output_path, "wb") as f:
        writer.write(f)

    original_size = pdf_path.stat().st_size
    compressed_size = output_path.stat().st_size
    ratio = (1 - compressed_size / original_size) * 100 if original_size else 0

    return {
        "original_size": original_size,
        "compressed_size": compressed_size,
        "reduction_pct": round(ratio, 1),
        "images_found": images_found,
        "images_compressed": images_compressed,
    }
