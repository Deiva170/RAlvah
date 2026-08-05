"""
modules/pdf_ops.py
Core PDF operations backend.

Operations
----------
merge()          — Combine an ordered list of PDF files into one.
split()          — Extract a page range or split every page into its own file.
rotate()         — Rotate specified pages by any angle.
reorder()        — Reorder pages given a new index sequence.
watermark()      — Overlay a text or image watermark on every (or selected) page.
sign()           — Place a signature image on one or all pages.
add_page_numbers() — Stamp page numbers onto every page.
get_metadata()   — Return a dict of PDF document metadata fields.
set_metadata()   — Write PDF document metadata fields.
encrypt_pdf()    — Password-protect a PDF (owner + user password).
decrypt_pdf()    — Remove password protection (requires the password).

Libraries: pypdf (BSD) + Pillow (HPND) + reportlab (BSD).  No AGPL/GPL deps.
"""
from __future__ import annotations

import io
import os
import textwrap
from pathlib import Path
from typing import Sequence

from pypdf import PdfReader, PdfWriter, PageRange, Transformation
from pypdf.generic import RectangleObject
from PIL import Image, ImageDraw, ImageFont


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _writer_from_reader(reader: PdfReader) -> PdfWriter:
    writer = PdfWriter()
    writer.append(reader)
    return writer


def _save(writer: PdfWriter, output_path: Path) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, "wb") as f:
        writer.write(f)


def _pil_to_pdf_bytes(pil_img: Image.Image) -> bytes:
    """Convert a PIL image to a single-page PDF byte string via Pillow."""
    buf = io.BytesIO()
    rgb = pil_img.convert("RGB")
    rgb.save(buf, format="PDF")
    return buf.getvalue()


# ---------------------------------------------------------------------------
# 1. Merge
# ---------------------------------------------------------------------------

def merge(input_paths: Sequence[str | Path], output_path: str | Path) -> Path:
    """
    Merge a list of PDF files in order into one output PDF.

    Args:
        input_paths: Ordered list of source PDF file paths.
        output_path: Destination PDF file path.

    Returns:
        Resolved output path.
    """
    output_path = Path(output_path)
    writer = PdfWriter()
    for p in input_paths:
        writer.append(str(p))
    _save(writer, output_path)
    return output_path


# ---------------------------------------------------------------------------
# 2. Split
# ---------------------------------------------------------------------------

def _parse_range(rng: str, total: int) -> list[int]:
    """
    Convert a human-readable 1-based page range string to a list of
    0-based page indices.

    Accepted formats:
      "1-3"  → [0, 1, 2]
      "4"    → [3]
      "2-2"  → [1]
    """
    if "-" in rng:
        parts = rng.split("-", 1)
        start = max(1, int(parts[0].strip()))
        end   = min(total, int(parts[1].strip()))
        return list(range(start - 1, end))
    else:
        page = int(rng.strip())
        idx = page - 1
        if 0 <= idx < total:
            return [idx]
        return []

def split(
    input_path: str | Path,
    output_dir: str | Path,
    page_ranges: Sequence[str] | None = None,
) -> list[Path]:
    """
    Split a PDF.

    If `page_ranges` is None, every page is written as its own file.
    If `page_ranges` is provided (e.g. ["1-3", "4-6", "7"]), each range
    produces one output file.  Page numbers are 1-based.

    Returns:
        List of created output file paths.
    """
    input_path = Path(input_path)
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    stem = input_path.stem
    reader = PdfReader(str(input_path))
    total = len(reader.pages)
    outputs: list[Path] = []

    if page_ranges is None:
        for i in range(total):
            writer = PdfWriter()
            writer.add_page(reader.pages[i])
            out = output_dir / f"{stem}_page{i + 1:04d}.pdf"
            _save(writer, out)
            outputs.append(out)
    else:
        for idx, rng in enumerate(page_ranges):
            writer = PdfWriter()
            # Accept human "1-3" (1-based inclusive) or a bare "4"
            pages_to_add = _parse_range(rng.strip(), total)
            for i in pages_to_add:
                writer.add_page(reader.pages[i])
            out = output_dir / f"{stem}_part{idx + 1:03d}.pdf"
            _save(writer, out)
            outputs.append(out)

    return outputs


# ---------------------------------------------------------------------------
# 3. Rotate
# ---------------------------------------------------------------------------

def rotate(
    input_path: str | Path,
    output_path: str | Path,
    angle: float,
    page_indices: Sequence[int] | None = None,
) -> Path:
    """
    Rotate pages in a PDF.

    Args:
        input_path:   Source PDF.
        output_path:  Destination PDF.
        angle:        Clockwise degrees. Standard 90/180/270 use native PDF
                      rotation; any other angle renders the page as an image,
                      rotates it, and re-inserts it.
        page_indices: 0-based page indices to rotate.  None = all pages.

    Returns:
        Resolved output path.
    """
    input_path = Path(input_path)
    output_path = Path(output_path)
    angle_int = int(angle)

    if angle_int in (90, 180, 270) and angle == angle_int:
        reader = PdfReader(str(input_path))
        writer = PdfWriter()
        writer.append(reader)
        targets = set(page_indices) if page_indices is not None else set(range(len(writer.pages)))
        for i in targets:
            writer.pages[i].rotate(angle_int)
        _save(writer, output_path)
        return output_path

    import pypdfium2 as pdfium
    doc = pdfium.PdfDocument(str(input_path))
    total = len(doc)
    targets = set(page_indices) if page_indices is not None else set(range(total))

    rendered: list[Image.Image] = []
    reader = PdfReader(str(input_path))

    for i in range(total):
        if i in targets:
            page = doc[i]
            scale = 200 / 72.0
            bitmap = page.render(scale=scale, rotation=0)
            pil_img = bitmap.to_pil().convert("RGB")
            pil_img = pil_img.rotate(-angle, expand=True, fillcolor=(255, 255, 255))
            rendered.append(pil_img)
        else:
            rendered.append(None)

    doc.close()

    writer = PdfWriter()
    for i in range(total):
        if rendered[i] is not None:
            buf = io.BytesIO()
            rendered[i].convert("RGB").save(buf, format="PDF")
            buf.seek(0)
            img_reader = PdfReader(buf)
            writer.add_page(img_reader.pages[0])
        else:
            writer.add_page(reader.pages[i])

    _save(writer, output_path)
    return output_path


# ---------------------------------------------------------------------------
# 4. Reorder
# ---------------------------------------------------------------------------

def reorder(
    input_path: str | Path,
    output_path: str | Path,
    new_order: Sequence[int],
) -> Path:
    """
    Reorder the pages of a PDF.

    Args:
        input_path:  Source PDF.
        output_path: Destination PDF.
        new_order:   0-based page indices in the desired output order.
                     Example: [2, 0, 1] puts old page 3 first.

    Returns:
        Resolved output path.
    """
    input_path = Path(input_path)
    output_path = Path(output_path)
    reader = PdfReader(str(input_path))
    writer = PdfWriter()
    for i in new_order:
        writer.add_page(reader.pages[i])
    _save(writer, output_path)
    return output_path


# ---------------------------------------------------------------------------
# 5. Watermark
# ---------------------------------------------------------------------------

def _make_text_watermark_pdf(
    text: str,
    page_w_pts: float,
    page_h_pts: float,
    font_size: int = 48,
    opacity: int = 40,
    color: tuple[int, int, int] = (180, 180, 180),
    angle: int = 45,
) -> bytes:
    """
    Generate a single-page transparent-background watermark PDF from text
    using Pillow, then encode it as PDF bytes.
    """
    # Work at 2× resolution for sharper diagonal text
    scale = 2
    w_px = int(page_w_pts * scale)
    h_px = int(page_h_pts * scale)

    canvas = Image.new("RGBA", (w_px, h_px), (255, 255, 255, 0))
    draw = ImageDraw.Draw(canvas)

    # Best-effort font — fall back gracefully
    font = None
    for font_path in [
        r"C:\Windows\Fonts\arialbold.ttf",
        r"C:\Windows\Fonts\arial.ttf",
        r"C:\Windows\Fonts\calibri.ttf",
    ]:
        if os.path.exists(font_path):
            try:
                font = ImageFont.truetype(font_path, font_size * scale)
                break
            except Exception:
                continue

    rgba_color = (*color, opacity)

    # Tile the text diagonally across the full page
    bbox = draw.textbbox((0, 0), text, font=font)
    text_w = bbox[2] - bbox[0]
    text_h = bbox[3] - bbox[1]
    step_x = text_w + 80 * scale
    step_y = text_h + 60 * scale

    txt_layer = Image.new("RGBA", (w_px, h_px), (255, 255, 255, 0))
    txt_draw = ImageDraw.Draw(txt_layer)

    for y in range(-h_px, h_px * 2, step_y):
        for x in range(-w_px, w_px * 2, step_x):
            txt_draw.text((x, y), text, font=font, fill=rgba_color)

    rotated = txt_layer.rotate(angle, expand=False)
    canvas = Image.alpha_composite(canvas, rotated)

    return _pil_to_pdf_bytes(canvas.convert("RGB"))


def watermark(
    input_path: str | Path,
    output_path: str | Path,
    text: str | None = None,
    image_path: str | Path | None = None,
    opacity: int = 40,
    angle: int = 45,
    font_size: int = 48,
    page_indices: Sequence[int] | None = None,
) -> Path:
    """
    Overlay a watermark on PDF pages.

    Provide either `text` (generates a tiled diagonal text watermark) or
    `image_path` (PNG/JPG, merged as an overlay).

    Args:
        input_path:   Source PDF.
        output_path:  Destination PDF.
        text:         Watermark text (used if image_path is None).
        image_path:   Path to a PNG/JPG watermark image.
        opacity:      0–255 transparency for text mode.
        angle:        Rotation angle for text watermark (degrees, CCW).
        font_size:    Font size for text watermark.
        page_indices: 0-based pages to watermark.  None = all.

    Returns:
        Resolved output path.
    """
    if not text and not image_path:
        raise ValueError("Provide either text or image_path for watermark.")

    input_path = Path(input_path)
    output_path = Path(output_path)
    reader = PdfReader(str(input_path))
    writer = PdfWriter()
    writer.append(reader)

    targets = set(page_indices) if page_indices is not None else set(range(len(writer.pages)))

    for i in targets:
        page = writer.pages[i]
        # Get page dimensions in points
        mb = page.mediabox
        page_w = float(mb.width)
        page_h = float(mb.height)

        if image_path:
            # Load image, make it a PDF overlay
            img = Image.open(str(image_path)).convert("RGBA")
            wm_bytes = _pil_to_pdf_bytes(img.convert("RGB"))
        else:
            wm_bytes = _make_text_watermark_pdf(
                text=text,
                page_w_pts=page_w,
                page_h_pts=page_h,
                font_size=font_size,
                opacity=opacity,
                angle=angle,
            )

        wm_reader = PdfReader(io.BytesIO(wm_bytes))
        wm_page = wm_reader.pages[0]

        # Scale watermark page to match target page exactly
        wm_page.add_transformation(
            Transformation().scale(
                page_w / float(wm_page.mediabox.width),
                page_h / float(wm_page.mediabox.height),
            )
        )
        wm_page.mediabox = RectangleObject([0, 0, page_w, page_h])
        page.merge_page(wm_page)

    _save(writer, output_path)
    return output_path


# ---------------------------------------------------------------------------
# 6. Sign
# ---------------------------------------------------------------------------

def sign(
    input_path: str | Path,
    output_path: str | Path,
    signature_path: str | Path,
    page_index: int = 0,
    x: float = 50.0,
    y: float = 50.0,
    width: float = 200.0,
    height: float = 80.0,
    all_pages: bool = False,
) -> Path:
    """
    Place a signature image onto one or all pages of a PDF.

    Args:
        input_path:      Source PDF.
        output_path:     Destination PDF.
        signature_path:  Path to the signature PNG or JPG.
        page_index:      0-based page to sign (used when all_pages=False).
        x, y:            Bottom-left position in PDF points from page bottom-left.
        width, height:   Size of the placed signature in PDF points.
        all_pages:       If True, place signature on every page.

    Returns:
        Resolved output path.
    """
    input_path = Path(input_path)
    output_path = Path(output_path)
    sig_path = Path(signature_path)

    reader = PdfReader(str(input_path))
    writer = PdfWriter()
    writer.append(reader)

    targets = list(range(len(writer.pages))) if all_pages else [page_index]

    sig_img_src = Image.open(str(sig_path)).convert("RGBA")

    for idx in targets:
        page = writer.pages[idx]
        mb = page.mediabox
        page_w = float(mb.width)
        page_h = float(mb.height)

        scale = 2  # work at 2× for sharpness
        w_px = int(page_w * scale)
        h_px = int(page_h * scale)

        canvas = Image.new("RGBA", (w_px, h_px), (255, 255, 255, 0))
        sig_img = sig_img_src.resize((int(width * scale), int(height * scale)), Image.LANCZOS)

        paste_x = int(x * scale)
        paste_y = h_px - int((y + height) * scale)
        canvas.paste(sig_img, (paste_x, paste_y), sig_img)

        overlay_bytes = _pil_to_pdf_bytes(canvas.convert("RGB"))
        overlay_reader = PdfReader(io.BytesIO(overlay_bytes))
        overlay_page = overlay_reader.pages[0]

        overlay_page.add_transformation(
            Transformation().scale(
                page_w / float(overlay_page.mediabox.width),
                page_h / float(overlay_page.mediabox.height),
            )
        )
        overlay_page.mediabox = RectangleObject([0, 0, page_w, page_h])
        page.merge_page(overlay_page)

    _save(writer, output_path)
    return output_path



# ---------------------------------------------------------------------------
# 7. Add page numbers
# ---------------------------------------------------------------------------

def add_page_numbers(
    input_path: str | Path,
    output_path: str | Path,
    *,
    position: str = "bottom-center",
    font_size: int = 10,
    margin: float = 18.0,
    prefix: str = "",
    suffix: str = "",
    start: int = 1,
    color: tuple[int, int, int] = (80, 80, 80),
) -> Path:
    """
    Stamp page numbers onto every page of a PDF.

    Args:
        position:   One of: bottom-center, bottom-left, bottom-right,
                    top-center, top-left, top-right.
        font_size:  Point size for the number text.
        margin:     Distance from the page edge in points.
        prefix:     Text before the number (e.g. "Page ").
        suffix:     Text after the number (e.g. " of N").
        start:      First page number value (default 1).
        color:      RGB tuple 0-255.

    Returns:
        Resolved output path.
    """
    from reportlab.pdfgen import canvas as rl_canvas
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    input_path = Path(input_path)
    output_path = Path(output_path)

    font_name = "Helvetica"
    arial = r"C:\Windows\Fonts\arial.ttf"
    if os.path.exists(arial):
        try:
            pdfmetrics.registerFont(TTFont("Arial_PN", arial))
            font_name = "Arial_PN"
        except Exception:
            pass

    reader = PdfReader(str(input_path))
    total = len(reader.pages)

    overlay_buf = io.BytesIO()
    c = rl_canvas.Canvas(overlay_buf)

    for i, page in enumerate(reader.pages):
        mb = page.mediabox
        pw = float(mb.width)
        ph = float(mb.height)
        c.setPageSize((pw, ph))
        c.setFont(font_name, font_size)
        r, g, b = [v / 255.0 for v in color]
        c.setFillColorRGB(r, g, b)

        text = f"{prefix}{i + start}{suffix}"
        tw = c.stringWidth(text, font_name, font_size)

        pos = position.lower()
        if "left" in pos:
            x = margin
        elif "right" in pos:
            x = pw - margin - tw
        else:
            x = (pw - tw) / 2

        y = margin if "bottom" in pos else ph - margin - font_size

        c.drawString(x, y, text)
        c.showPage()

    c.save()
    overlay_buf.seek(0)

    overlay_reader = PdfReader(overlay_buf)
    writer = PdfWriter()
    writer.append(reader)

    for i, page in enumerate(writer.pages):
        overlay_page = overlay_reader.pages[i]
        page.merge_page(overlay_page)

    _save(writer, output_path)
    return output_path


# ---------------------------------------------------------------------------
# 8. Metadata read / write
# ---------------------------------------------------------------------------

def get_metadata(pdf_path: str | Path) -> dict:
    """
    Read metadata fields from a PDF.

    Returns a dict with string keys: Title, Author, Subject, Keywords,
    Creator, Producer, CreationDate, ModDate.
    Missing fields are empty strings.
    """
    reader = PdfReader(str(pdf_path))
    info = reader.metadata or {}
    fields = ["Title", "Author", "Subject", "Keywords", "Creator", "Producer",
              "CreationDate", "ModDate"]
    return {f: str(info.get(f"/{f}", "") or "") for f in fields}


def set_metadata(
    input_path: str | Path,
    output_path: str | Path,
    metadata: dict,
) -> Path:
    """
    Write metadata fields to a PDF.

    Args:
        metadata: dict with any subset of keys:
                  Title, Author, Subject, Keywords, Creator.

    Returns:
        Resolved output path.
    """
    input_path = Path(input_path)
    output_path = Path(output_path)

    reader = PdfReader(str(input_path))
    writer = PdfWriter()
    writer.append(reader)

    existing = dict(reader.metadata or {})
    for key, value in metadata.items():
        k = f"/{key}" if not key.startswith("/") else key
        existing[k] = value

    writer.add_metadata(existing)
    _save(writer, output_path)
    return output_path


# ---------------------------------------------------------------------------
# 9. Encrypt / Decrypt
# ---------------------------------------------------------------------------

def encrypt_pdf(
    input_path: str | Path,
    output_path: str | Path,
    user_password: str,
    owner_password: str | None = None,
) -> Path:
    """
    Password-protect a PDF.

    Args:
        user_password:  Password required to open and read the PDF.
        owner_password: Password for full owner permissions (defaults to
                        user_password when omitted).

    Returns:
        Resolved output path.
    """
    input_path = Path(input_path)
    output_path = Path(output_path)

    reader = PdfReader(str(input_path))
    writer = PdfWriter()
    writer.append(reader)
    writer.encrypt(
        user_password=user_password,
        owner_password=owner_password or user_password,
        use_128bit=True,
    )
    _save(writer, output_path)
    return output_path


def decrypt_pdf(
    input_path: str | Path,
    output_path: str | Path,
    password: str,
) -> Path:
    """
    Remove password protection from a PDF.

    Args:
        password: The user or owner password.

    Raises:
        ValueError: If the password is incorrect.

    Returns:
        Resolved output path.
    """
    input_path = Path(input_path)
    output_path = Path(output_path)

    reader = PdfReader(str(input_path))
    if reader.is_encrypted:
        result = reader.decrypt(password)
        if result == 0:
            raise ValueError("Incorrect password.")

    writer = PdfWriter()
    writer.append(reader)
    _save(writer, output_path)
    return output_path
