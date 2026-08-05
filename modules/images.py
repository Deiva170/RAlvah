"""
modules/images.py
Images ↔ PDF conversions.

images_to_pdf()  — Combine image files into a single PDF.
pdf_to_images()  — Render each PDF page to JPG or PNG.

Libraries: Pillow (HPND), pypdfium2 (Apache 2.0).
"""
from __future__ import annotations

import os
from pathlib import Path
from typing import Sequence

from PIL import Image
import pypdfium2 as pdfium


def images_to_pdf(
    image_paths: Sequence[str | Path],
    output_path: str | Path,
    *,
    page_size: tuple[float, float] | None = None,
    stretch: bool = False,
    margin_pt: float = 36.0,
) -> Path:
    output_path = Path(output_path)
    if not image_paths:
        raise ValueError("No images provided.")

    pages: list[Image.Image] = []
    for p in image_paths:
        img = Image.open(p).convert("RGB")
        if page_size and stretch:
            img = img.resize((int(page_size[0]), int(page_size[1])), Image.LANCZOS)
        pages.append(img)

    if page_size:
        canvas_imgs: list[Image.Image] = []
        pw, ph = int(page_size[0]), int(page_size[1])
        for img in pages:
            canvas = Image.new("RGB", (pw, ph), (255, 255, 255))
            iw, ih = img.size
            max_w = pw - int(2 * margin_pt)
            max_h = ph - int(2 * margin_pt)
            scale = min(max_w / iw, max_h / ih, 1.0)
            nw, nh = int(iw * scale), int(ih * scale)
            img = img.resize((nw, nh), Image.LANCZOS)
            x = (pw - nw) // 2
            y = (ph - nh) // 2
            canvas.paste(img, (x, y))
            canvas_imgs.append(canvas)
        pages = canvas_imgs

    first, *rest = pages
    first.save(output_path, "PDF", save_all=True, append_images=rest, resolution=150)
    return output_path


def pdf_to_images(
    pdf_path: str | Path,
    output_dir: str | Path,
    *,
    fmt: str = "png",
    dpi: int = 200,
    pages: Sequence[int] | None = None,
    cancel_flag=None,
) -> list[Path]:
    pdf_path = Path(pdf_path)
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    doc = pdfium.PdfDocument(str(pdf_path))
    total = len(doc)
    indices = list(pages) if pages else list(range(total))
    fmt = fmt.lower().strip(".")
    if fmt not in ("png", "jpg", "jpeg"):
        raise ValueError(f"Unsupported format: {fmt}")
    save_fmt = "JPEG" if fmt in ("jpg", "jpeg") else "PNG"
    ext = "jpg" if fmt in ("jpg", "jpeg") else "png"

    results: list[Path] = []
    stem = pdf_path.stem
    for idx in indices:
        if cancel_flag and cancel_flag.is_set():
            raise InterruptedError("Cancelled by user.")
        if idx < 0 or idx >= total:
            continue
        page = doc[idx]
        scale = dpi / 72.0
        bitmap = page.render(scale=scale)
        pil_img = bitmap.to_pil()
        out_file = output_dir / f"{stem}_page{idx + 1}.{ext}"
        pil_img.save(out_file, save_fmt, quality=92)
        results.append(out_file)

    return results
