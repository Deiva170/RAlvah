"""
modules/convert.py
Document conversion utilities.

html_to_pdf()    — Render HTML file/string to PDF via WeasyPrint (BSD).
pdf_to_docx()    — Extract text/tables from PDF → .docx via pdfplumber + python-docx.
pdf_to_xlsx()    — Extract tables from PDF → .xlsx via pdfplumber + openpyxl.
pdf_to_pptx()    — Render PDF pages as slide images → .pptx via pypdfium2 + python-pptx.
office_to_pdf()  — Convert Word/Excel/PPTX → PDF via headless LibreOffice subprocess.

All runtime deps are MIT / BSD / Apache 2.0 / HPND.  No AGPL/GPL.
"""
from __future__ import annotations

import io
import os
from pathlib import Path
from typing import Sequence


# ---------------------------------------------------------------------------
# HTML → PDF
# ---------------------------------------------------------------------------

def html_to_pdf(
    source: str | Path,
    output_path: str | Path,
) -> Path:
    from weasyprint import HTML

    output_path = Path(output_path)
    src = str(source)

    if os.path.isfile(src):
        HTML(filename=src).write_pdf(str(output_path))
    elif src.strip().startswith(("<", "<!")) or "\n" in src:
        HTML(string=src).write_pdf(str(output_path))
    else:
        HTML(url=src).write_pdf(str(output_path))

    return output_path


# ---------------------------------------------------------------------------
# PDF → DOCX  (pdfplumber + python-docx + pypdfium2 for images)
# ---------------------------------------------------------------------------

def _group_words_into_lines(words: list[dict], tolerance: float = 3.0) -> list[list[dict]]:
    """Group pdfplumber words into lines by Y-coordinate proximity."""
    if not words:
        return []
    sorted_words = sorted(words, key=lambda w: (round(float(w["top"]) / tolerance), float(w["x0"])))
    lines: list[list[dict]] = []
    current_line: list[dict] = [sorted_words[0]]
    current_top = float(sorted_words[0]["top"])

    for w in sorted_words[1:]:
        if abs(float(w["top"]) - current_top) <= tolerance:
            current_line.append(w)
        else:
            lines.append(current_line)
            current_line = [w]
            current_top = float(w["top"])
    if current_line:
        lines.append(current_line)
    return lines


def _line_text(words: list[dict]) -> str:
    """Reconstruct a text line from word dicts, preserving spacing."""
    if not words:
        return ""
    sorted_w = sorted(words, key=lambda w: float(w["x0"]))
    parts: list[str] = []
    for i, w in enumerate(sorted_w):
        if i > 0:
            gap = float(w["x0"]) - float(sorted_w[i - 1]["x1"])
            if gap > float(w.get("size", 10)) * 0.4:
                parts.append("  ")  # wide gap -> extra space
            else:
                parts.append(" ")
        parts.append(w["text"])
    return "".join(parts)


def _is_bold_font(fontname: str) -> bool:
    """Heuristic: font name contains 'Bold' or 'Heavy'."""
    fn = fontname.lower()
    return "bold" in fn or "heavy" in fn or "black" in fn


def _is_heading(words: list[dict], page_avg_size: float) -> bool:
    """Heuristic: line is a heading if avg font size is significantly larger."""
    if not words:
        return False
    sizes = [float(w.get("size", 10)) for w in words]
    avg = sum(sizes) / len(sizes)
    return avg > page_avg_size * 1.3


def _get_table_regions(page) -> list[tuple[float, float, list]]:
    """
    Return list of (top_y, bottom_y, table_data) for all tables on a page.
    Used to interleave tables at their correct vertical position.
    """
    regions: list[tuple[float, float, list]] = []
    tables = page.find_tables()
    if not tables:
        return regions
    for table in tables:
        bbox = table.bbox  # (x0, top, x1, bottom)
        data = table.extract()
        if data:
            regions.append((bbox[1], bbox[3], data))
    return regions


def _words_outside_tables(
    words: list[dict],
    table_regions: list[tuple[float, float, list]],
) -> list[dict]:
    """Filter out words that fall within any table bounding box."""
    if not table_regions:
        return words
    filtered = []
    for w in words:
        w_top = float(w["top"])
        w_bot = float(w["bottom"])
        in_table = False
        for t_top, t_bot, _ in table_regions:
            if w_top >= t_top - 2 and w_bot <= t_bot + 2:
                in_table = True
                break
        if not in_table:
            filtered.append(w)
    return filtered


def pdf_to_docx(
    pdf_path: str | Path,
    output_path: str | Path,
    *,
    cancel_flag=None,
    progress_cb=None,
) -> Path:
    """
    Convert PDF to Word document with improved fidelity:
    - Spatial ordering: tables and text interleaved at correct Y positions
    - Style detection: bold text and heading-level fonts
    - Image extraction: embedded images placed via pypdfium2
    """
    import pdfplumber
    from docx import Document
    from docx.shared import Pt, Inches

    pdf_path = Path(pdf_path)
    output_path = Path(output_path)

    doc = Document()
    style = doc.styles["Normal"]
    style.font.size = Pt(11)
    style.font.name = "Calibri"

    # Try to load pypdfium2 for image extraction
    pdfium_doc = None
    try:
        import pypdfium2 as pdfium
        pdfium_doc = pdfium.PdfDocument(str(pdf_path))
    except Exception:
        pass

    with pdfplumber.open(str(pdf_path)) as pdf:
        total = len(pdf.pages)
        for i, page in enumerate(pdf.pages):
            if cancel_flag and cancel_flag.is_set():
                raise InterruptedError("Cancelled by user.")
            if progress_cb:
                progress_cb(i, total)
            if i > 0:
                doc.add_page_break()

            # 1. Gather table regions with their Y positions
            table_regions = _get_table_regions(page)

            # 2. Get words outside tables
            all_words = page.extract_words(extra_attrs=["fontname", "size"])
            text_words = _words_outside_tables(all_words, table_regions)

            # 3. Compute average font size for heading detection
            all_sizes = [float(w.get("size", 10)) for w in all_words]
            avg_size = sum(all_sizes) / len(all_sizes) if all_sizes else 11.0

            # 4. Group text words into lines
            text_lines = _group_words_into_lines(text_words)

            # 5. Build a unified list of content blocks with Y positions
            #    Each block: (y_top, type, data)
            blocks: list[tuple[float, str, object]] = []

            for line_words in text_lines:
                y = min(float(w["top"]) for w in line_words)
                blocks.append((y, "text", line_words))

            for t_top, t_bot, table_data in table_regions:
                blocks.append((t_top, "table", table_data))

            # 6. Extract images from the page via pypdfium2
            if pdfium_doc is not None:
                try:
                    pdfium_page = pdfium_doc[i]
                    obj_count = pdfium_page.get_object_count() if hasattr(pdfium_page, "get_object_count") else 0
                    for obj_idx in range(obj_count):
                        obj = pdfium_page.get_object(obj_idx)
                        if hasattr(obj, "get_bitmap") and hasattr(obj, "type"):
                            # type == 1 is image object in pypdfium2
                            if obj.type == 1:
                                try:
                                    pos = obj.get_pos()  # (left, bottom, right, top)
                                    bitmap = obj.get_bitmap()
                                    pil_img = bitmap.to_pil()
                                    if pil_img.width > 20 and pil_img.height > 20:
                                        y_pos = float(pos[3]) if pos else 0
                                        blocks.append((y_pos, "image", pil_img))
                                except Exception:
                                    pass
                except Exception:
                    pass

            # 7. Sort blocks by Y position and emit to docx
            blocks.sort(key=lambda b: b[0])

            for _, block_type, data in blocks:
                if block_type == "text":
                    words = data
                    text = _line_text(words)
                    if not text.strip():
                        continue

                    is_head = _is_heading(words, avg_size)
                    if is_head:
                        doc.add_heading(text.strip(), level=2)
                    else:
                        p = doc.add_paragraph()
                        # Group consecutive words by bold/non-bold for runs
                        run_groups: list[tuple[bool, list[str]]] = []
                        sorted_w = sorted(words, key=lambda w: float(w["x0"]))
                        for w in sorted_w:
                            bold = _is_bold_font(w.get("fontname", ""))
                            if run_groups and run_groups[-1][0] == bold:
                                run_groups[-1][1].append(w["text"])
                            else:
                                run_groups.append((bold, [w["text"]]))
                        for bold, texts in run_groups:
                            run = p.add_run(" ".join(texts) + " ")
                            run.bold = bold

                elif block_type == "table":
                    table_data = data
                    if not table_data:
                        continue
                    rows = len(table_data)
                    cols = max(len(r) for r in table_data) if table_data else 0
                    if cols == 0:
                        continue
                    tbl = doc.add_table(rows=rows, cols=cols, style="Table Grid")
                    for ri, row in enumerate(table_data):
                        for ci, cell_text in enumerate(row or []):
                            if ci < cols:
                                tbl.cell(ri, ci).text = str(cell_text or "")
                    doc.add_paragraph("")  # spacer

                elif block_type == "image":
                    try:
                        img_buf = io.BytesIO()
                        data.save(img_buf, format="PNG")
                        img_buf.seek(0)
                        doc.add_picture(img_buf, width=Inches(5))
                    except Exception:
                        pass

    if pdfium_doc is not None:
        try:
            pdfium_doc.close()
        except Exception:
            pass

    if progress_cb:
        progress_cb(total, total)
    doc.save(str(output_path))
    return output_path


# ---------------------------------------------------------------------------
# PDF → XLSX  (pdfplumber + openpyxl)
# ---------------------------------------------------------------------------

def pdf_to_xlsx(
    pdf_path: str | Path,
    output_path: str | Path,
    *,
    cancel_flag=None,
    progress_cb=None,
) -> Path:
    import pdfplumber
    from openpyxl import Workbook

    pdf_path = Path(pdf_path)
    output_path = Path(output_path)

    wb = Workbook()
    wb.remove(wb.active)

    with pdfplumber.open(str(pdf_path)) as pdf:
        total = len(pdf.pages)
        for i, page in enumerate(pdf.pages):
            if cancel_flag and cancel_flag.is_set():
                raise InterruptedError("Cancelled by user.")
            if progress_cb:
                progress_cb(i, total)
            tables = page.extract_tables()
            if not tables:
                continue
            for ti, table_data in enumerate(tables):
                if not table_data:
                    continue
                title = f"Page{i+1}" if ti == 0 else f"Page{i+1}_T{ti+1}"
                ws = wb.create_sheet(title=title)
                for row in table_data:
                    ws.append([str(c) if c else "" for c in (row or [])])

    if not wb.sheetnames:
        ws = wb.create_sheet(title="Sheet1")
        ws.append(["No tables found in the PDF."])

    if progress_cb:
        progress_cb(total, total)
    wb.save(str(output_path))
    return output_path


# ---------------------------------------------------------------------------
# PDF → PPTX  (pypdfium2 + python-pptx)
# ---------------------------------------------------------------------------

def pdf_to_pptx(
    pdf_path: str | Path,
    output_path: str | Path,
    *,
    dpi: int = 200,
    cancel_flag=None,
    progress_cb=None,
) -> Path:
    import pypdfium2 as pdfium
    from pptx import Presentation
    from pptx.util import Emu

    pdf_path = Path(pdf_path)
    output_path = Path(output_path)

    doc = pdfium.PdfDocument(str(pdf_path))
    prs = Presentation()
    total = len(doc)

    for idx in range(total):
        if cancel_flag and cancel_flag.is_set():
            raise InterruptedError("Cancelled by user.")
        if progress_cb:
            progress_cb(idx, total)
        page = doc[idx]
        w_pt, h_pt = page.get_size()
        scale = dpi / 72.0
        bitmap = page.render(scale=scale)
        pil_img = bitmap.to_pil()

        slide_w = Emu(int(w_pt * 914400 / 72))
        slide_h = Emu(int(h_pt * 914400 / 72))
        prs.slide_width = slide_w
        prs.slide_height = slide_h

        blank_layout = prs.slide_layouts[6]
        slide = prs.slides.add_slide(blank_layout)

        buf = io.BytesIO()
        pil_img.save(buf, "PNG")
        buf.seek(0)

        slide.shapes.add_picture(buf, Emu(0), Emu(0), slide_w, slide_h)

    if progress_cb:
        progress_cb(total, total)
    prs.save(str(output_path))
    return output_path


# ---------------------------------------------------------------------------
# Office → PDF  (Headless LibreOffice subprocess — 100 % standalone)
# ---------------------------------------------------------------------------

def _get_soffice_path() -> str:
    """
    Return the absolute path to the portable LibreOffice ``soffice.exe``.

    Expected layout (relative to this file's directory):
        <project_root>/LibreOfficePortable/App/libreoffice/program/soffice.exe
    """
    return os.path.normpath(
        os.path.join(
            os.path.dirname(__file__), os.pardir,
            "LibreOfficePortable", "App", "libreoffice", "program", "soffice.exe",
        )
    )


def office_to_pdf(
    input_path: str | Path,
    output_path: str | Path,
) -> Path:
    """
    Convert an Office document (Word / Excel / PPTX) to PDF using a portable
    LibreOffice instance executed headlessly via subprocess.

    Raises
    ------
    FileNotFoundError
        If the portable ``soffice.exe`` is not present.
    RuntimeError
        If the LibreOffice process exits with a non-zero code or the expected
        output PDF is not created.
    """
    import shutil
    import subprocess

    input_path = Path(input_path).resolve()
    output_path = Path(output_path).resolve()

    soffice = _get_soffice_path()
    if not os.path.exists(soffice):
        raise FileNotFoundError(
            "Conversion engine missing. "
            "Place LibreOfficePortable in the application root folder."
        )

    # LibreOffice writes the PDF into --outdir with the same stem as the input
    out_dir = str(output_path.parent)
    os.makedirs(out_dir, exist_ok=True)

    result = subprocess.run(
        [
            soffice,
            "--headless",
            "--convert-to", "pdf",
            "--outdir", out_dir,
            str(input_path),
        ],
        capture_output=True,
        text=True,
        timeout=300,  # 5 min generous timeout
    )

    if result.returncode != 0:
        stderr = result.stderr.strip() or result.stdout.strip()
        raise RuntimeError(
            f"LibreOffice conversion failed (exit {result.returncode}): {stderr}"
        )

    # LibreOffice names the output <stem>.pdf inside --outdir
    lo_output = Path(out_dir) / (input_path.stem + ".pdf")
    if not lo_output.exists():
        raise RuntimeError(
            f"Conversion finished but output PDF not found at: {lo_output}"
        )

    # Move/rename if the user chose a different output filename
    if lo_output.resolve() != output_path:
        shutil.move(str(lo_output), str(output_path))

    return output_path

