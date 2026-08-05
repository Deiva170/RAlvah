"""
modules/convert.py
Document conversion utilities.

html_to_pdf()    — Render HTML file/string to PDF via WeasyPrint (BSD).
pdf_to_docx()    — Extract text/tables from PDF → .docx via pdfplumber + python-docx.
pdf_to_xlsx()    — Extract tables from PDF → .xlsx via pdfplumber + openpyxl.
pdf_to_pptx()    — Render PDF pages as slide images → .pptx via pypdfium2 + python-pptx.
office_to_pdf()  — Convert Word/Excel/PPTX → PDF via MS Office COM (Windows only).

All runtime deps are MIT / BSD / Apache 2.0 / HPND.  No AGPL/GPL.
"""
from __future__ import annotations

import io
import os
import platform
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
# PDF → DOCX  (pdfplumber + python-docx, no PyMuPDF)
# ---------------------------------------------------------------------------

def pdf_to_docx(
    pdf_path: str | Path,
    output_path: str | Path,
    *,
    cancel_flag=None,
    progress_cb=None,
) -> Path:
    import pdfplumber
    from docx import Document
    from docx.shared import Pt, Inches
    from docx.enum.text import WD_ALIGN_PARAGRAPH

    pdf_path = Path(pdf_path)
    output_path = Path(output_path)

    doc = Document()
    style = doc.styles["Normal"]
    style.font.size = Pt(11)
    style.font.name = "Calibri"

    with pdfplumber.open(str(pdf_path)) as pdf:
        total = len(pdf.pages)
        for i, page in enumerate(pdf.pages):
            if cancel_flag and cancel_flag.is_set():
                raise InterruptedError("Cancelled by user.")
            if progress_cb:
                progress_cb(i, total)
            if i > 0:
                doc.add_page_break()

            tables = page.extract_tables()
            if tables:
                for table_data in tables:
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
                    doc.add_paragraph("")

            text = page.extract_text()
            if text:
                for line in text.split("\n"):
                    doc.add_paragraph(line)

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
# Office → PDF  (Windows COM automation)
# ---------------------------------------------------------------------------

def office_to_pdf(
    input_path: str | Path,
    output_path: str | Path,
) -> Path:
    if platform.system() != "Windows":
        raise RuntimeError("Office → PDF requires Windows with MS Office installed.")

    input_path = Path(input_path).resolve()
    output_path = Path(output_path).resolve()
    ext = input_path.suffix.lower()

    import win32com.client as win32

    if ext in (".doc", ".docx", ".rtf"):
        app = win32.gencache.EnsureDispatch("Word.Application")
        app.Visible = False
        try:
            doc = app.Documents.Open(str(input_path))
            doc.SaveAs2(str(output_path), FileFormat=17)
            doc.Close(False)
        finally:
            app.Quit()

    elif ext in (".xls", ".xlsx", ".csv"):
        app = win32.gencache.EnsureDispatch("Excel.Application")
        app.Visible = False
        try:
            wb = app.Workbooks.Open(str(input_path))
            wb.ExportAsFixedFormat(0, str(output_path))
            wb.Close(False)
        finally:
            app.Quit()

    elif ext in (".ppt", ".pptx"):
        app = win32.gencache.EnsureDispatch("PowerPoint.Application")
        try:
            pres = app.Presentations.Open(str(input_path), WithWindow=False)
            pres.SaveAs(str(output_path), 32)
            pres.Close()
        finally:
            app.Quit()

    else:
        raise ValueError(f"Unsupported file type: {ext}")

    return output_path
