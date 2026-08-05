"""
ui package — tool_registry maps tool IDs to their opener callables.
Each module registers itself here when it is implemented.
"""
from __future__ import annotations
from typing import Callable

tool_registry: dict[str, Callable] = {}

# ── Module 1: OCR ─────────────────────────────────────────────────────────
from ui.tools.ocr_window import open_ocr_window

tool_registry["ocr_flash"]   = open_ocr_window
tool_registry["ocr_precise"] = open_ocr_window

# ── Module 2: Core PDF Operations ─────────────────────────────────────────
from ui.tools.pdf_ops_window import (
    open_merge_window,
    open_split_window,
    open_rotate_window,
    open_watermark_window,
    open_sign_window,
)

tool_registry["pdf_merge"]     = open_merge_window
tool_registry["pdf_split"]     = open_split_window
tool_registry["pdf_rotate"]    = open_rotate_window
tool_registry["pdf_watermark"] = open_watermark_window
tool_registry["pdf_sign"]      = open_sign_window

# ── Module 3: Images ↔ PDF ────────────────────────────────────────────────
from ui.tools.images_window import open_img_to_pdf_window, open_pdf_to_img_window

tool_registry["img_to_pdf"] = open_img_to_pdf_window
tool_registry["pdf_to_img"] = open_pdf_to_img_window

# ── Module 4: Optimize / Compress ─────────────────────────────────────────
from ui.tools.compress_window import open_compress_window

tool_registry["pdf_compress"] = open_compress_window

# ── Module 5: Conversions ─────────────────────────────────────────────────
from ui.tools.convert_window import (
    open_html_to_pdf_window,
    open_pdf_to_docx_window,
    open_pdf_to_xlsx_window,
    open_pdf_to_pptx_window,
    open_office_to_pdf_window,
)

tool_registry["html_to_pdf"]  = open_html_to_pdf_window
tool_registry["pdf_to_docx"]  = open_pdf_to_docx_window
tool_registry["pdf_to_xlsx"]  = open_pdf_to_xlsx_window
tool_registry["pdf_to_pptx"]  = open_pdf_to_pptx_window
tool_registry["office_to_pdf"] = open_office_to_pdf_window

# ── Module 6: Extras — metadata / page numbers / password ─────────────────
from ui.tools.extras_window import (
    open_metadata_window,
    open_page_numbers_window,
    open_password_window,
)

tool_registry["pdf_metadata"]     = open_metadata_window
tool_registry["pdf_page_numbers"] = open_page_numbers_window
tool_registry["pdf_password"]     = open_password_window

# ── Batch OCR ─────────────────────────────────────────────────────────────
from ui.tools.ocr_window import open_batch_ocr_window

tool_registry["ocr_batch"] = open_batch_ocr_window

# ── Batch Operations ──────────────────────────────────────────────────────
from ui.tools.batch_window import open_batch_window

tool_registry["batch_process"] = open_batch_window

# ── Settings ──────────────────────────────────────────────────────────────
from ui.tools.settings_window import open_settings_window

tool_registry["settings"] = open_settings_window
