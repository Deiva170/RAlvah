"""
modules/ocr_pdf.py
PDF export for OCR results.

Two export modes:
  save_text_pdf()       — clean, wrapped plain-text PDF (reportlab canvas).
  save_searchable_pdf() — original image as background + invisible text layer
                          placed at RapidOCR bounding-box coordinates, making
                          the PDF fully selectable/searchable.

License: reportlab is BSD-licensed. ✓
"""
from __future__ import annotations

import io
from pathlib import Path

import numpy as np
from PIL import Image

from reportlab.lib.pagesizes import A4
from reportlab.lib.units import cm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas as rl_canvas

# ---------------------------------------------------------------------------
# Font setup — register Arial for Unicode support, fall back to Helvetica
# ---------------------------------------------------------------------------

_FONT_NAME = "Helvetica"
_FONT_REGISTERED = False


def _ensure_font() -> str:
    """
    Try to register Arial from Windows system fonts for better Unicode coverage.
    Returns the font name to use ('Arial' or 'Helvetica').
    """
    global _FONT_NAME, _FONT_REGISTERED
    if _FONT_REGISTERED:
        return _FONT_NAME

    arial_path = r"C:\Windows\Fonts\arial.ttf"
    try:
        pdfmetrics.registerFont(TTFont("Arial", arial_path))
        _FONT_NAME = "Arial"
    except Exception:
        _FONT_NAME = "Helvetica"

    _FONT_REGISTERED = True
    return _FONT_NAME


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _wrap_line(c: rl_canvas.Canvas, text: str, font: str, size: float, max_w: float) -> list[str]:
    """Word-wrap a single text line to fit within max_w points using real font metrics."""
    if not text.strip():
        return [""]

    words = text.split()
    lines: list[str] = []
    current = ""

    for word in words:
        candidate = (current + " " + word).strip()
        if c.stringWidth(candidate, font, size) <= max_w:
            current = candidate
        else:
            if current:
                lines.append(current)
            # If a single word is wider than the column, force-truncate isn't
            # great; just let it overflow rather than silently drop content.
            current = word

    if current:
        lines.append(current)

    return lines if lines else [""]


def _numpy_to_pil(img_rgb: np.ndarray) -> Image.Image:
    return Image.fromarray(img_rgb.astype(np.uint8), "RGB")


# ---------------------------------------------------------------------------
# Export 1: Plain text PDF
# ---------------------------------------------------------------------------

def save_text_pdf(text: str, output_path: str | Path) -> None:
    """
    Write `text` to a clean, paginated PDF at `output_path`.
    Lines are word-wrapped to the usable page width. Unicode text is supported
    when Arial is available (Windows); Helvetica is the fallback.
    """
    output_path = Path(output_path)
    font = _ensure_font()
    font_size = 11
    line_height = 15.5

    page_w, page_h = A4
    margin = 2.2 * cm
    usable_w = page_w - 2 * margin

    c = rl_canvas.Canvas(str(output_path), pagesize=A4)

    def _new_page():
        c.setFont(font, font_size)
        return page_h - margin

    y = _new_page()

    for raw_line in text.splitlines():
        wrapped = _wrap_line(c, raw_line, font, font_size, usable_w)
        for visual_line in wrapped:
            if y < margin + line_height:
                c.showPage()
                y = _new_page()
            try:
                c.drawString(margin, y, visual_line)
            except Exception:
                # Character encoding issue — draw safe ASCII fallback
                safe = visual_line.encode("latin-1", errors="replace").decode("latin-1")
                c.drawString(margin, y, safe)
            y -= line_height

    c.save()


# ---------------------------------------------------------------------------
# Export 2: Searchable PDF (image + invisible text overlay)
# ---------------------------------------------------------------------------

def save_searchable_pdf(
    raw_page_data: list[tuple[np.ndarray, list]],
    output_path: str | Path,
) -> None:
    """
    Create a searchable PDF where each page contains:
      - The original source image rendered at full page size.
      - An invisible text layer (renderMode 3) placed at the exact bounding-box
        coordinates reported by RapidOCR, making the PDF selectable/copyable.

    Args:
        raw_page_data: list of (original_rgb_image, rapidocr_raw_results) per page.
                       rapidocr_raw_results is a list of [bbox, text, confidence].
                       bbox is [[x1,y1],[x2,y2],[x3,y3],[x4,y4]] in image pixels.
        output_path:   Destination .pdf file path.
    """
    output_path = Path(output_path)
    font = _ensure_font()

    # Use image native dimensions as page size (1 pt = 1 px).
    # This gives perfect 1:1 bbox alignment — no scaling math needed.
    # We determine page size dynamically per page.
    first_img = raw_page_data[0][0] if raw_page_data else None
    if first_img is not None:
        h0, w0 = first_img.shape[:2]
        initial_size = (float(w0), float(h0))
    else:
        initial_size = A4

    c = rl_canvas.Canvas(str(output_path), pagesize=initial_size)

    from reportlab.lib.utils import ImageReader

    for page_idx, (img_rgb, raw_results) in enumerate(raw_page_data):
        img_h_px, img_w_px = img_rgb.shape[:2]
        page_w = float(img_w_px)
        page_h = float(img_h_px)

        # Set page size to exact image dimensions for this page
        c.setPageSize((page_w, page_h))

        # ── Draw background image at full page size (1px = 1pt) ──────
        pil_img = _numpy_to_pil(img_rgb)
        img_buf = io.BytesIO()
        pil_img.save(img_buf, format="JPEG", quality=85)
        img_buf.seek(0)

        c.drawImage(
            ImageReader(img_buf),
            0, 0,
            width=page_w,
            height=page_h,
        )

        # ── Invisible text overlay ────────────────────────────────────
        # bbox coords are in image pixels → direct map to PDF pts (scale=1)
        # Only Y needs flipping: pdf_y = page_h - image_y
        if raw_results:
            c.saveState()

            for item in raw_results:
                if not item or len(item) < 2:
                    continue

                bbox = item[0]
                text = str(item[1])

                if not text or not bbox or len(bbox) < 4:
                    continue

                try:
                    # bbox corners: TL, TR, BR, BL (clockwise from top-left)
                    tl_x, tl_y = float(bbox[0][0]), float(bbox[0][1])
                    tr_x = float(bbox[1][0])
                    bl_y = float(bbox[3][1])

                    # PDF y-axis is flipped (origin = bottom-left)
                    pdf_x = tl_x
                    pdf_y = page_h - bl_y   # bottom of bbox in PDF coords

                    bbox_h_pts = bl_y - tl_y
                    bbox_w_pts = tr_x - tl_x
                    font_size = max(4.0, min(bbox_h_pts * 0.85, 48.0))

                    # Stretch text to fill bbox width
                    text_w = c.stringWidth(text, font, font_size)
                    h_scale = min((bbox_w_pts / text_w) * 100, 300.0) if text_w > 0 and bbox_w_pts > 0 else 100.0

                    c.setFont(font, font_size)
                    t = c.beginText(pdf_x, pdf_y)
                    t.setTextRenderMode(3)   # invisible
                    t.setHorizScale(h_scale)
                    t.textLine(text)
                    c.drawText(t)

                except Exception:
                    continue

            c.restoreState()

        if page_idx < len(raw_page_data) - 1:
            c.showPage()

    c.save()
