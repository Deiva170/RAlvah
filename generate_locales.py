#!/usr/bin/env python3
"""
generate_locales.py
Standalone utility script for AlvaPDF.

Generates JSON locale files for the top 20 most spoken languages.
Each file is pre-populated with English placeholder values so translators
can fill them in without worrying about missing keys.

Usage:
    python generate_locales.py

The script will:
  1. Create the locales/ directory (if it doesn't exist).
  2. For each of the 20 target languages, create an <iso_code>.json file.
  3. Pre-fill every file with the correct native "_language_name" and
     all English UI keys as placeholder values.
  4. If a locale file already exists, it is SKIPPED to avoid overwriting
     manual translations. Use --force to regenerate all files.
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

# ---------------------------------------------------------------------------
# Language registry: ISO 639-1 code → native name
# ---------------------------------------------------------------------------

LANGUAGES: dict[str, str] = {
    "en": "English",
    "zh": "中文",
    "hi": "हिन्दी",
    "es": "Español",
    "fr": "Français",
    "ar": "العربية",
    "bn": "বাংলা",
    "ru": "Русский",
    "pt": "Português",
    "ur": "اردو",
    "id": "Bahasa Indonesia",
    "de": "Deutsch",
    "ja": "日本語",
    "mr": "मराठी",
    "te": "తెలుగు",
    "tr": "Türkçe",
    "ta": "தமிழ்",
    "vi": "Tiếng Việt",
    "tl": "Filipino",
    "ko": "한국어",
}

# ---------------------------------------------------------------------------
# Master key set — every translatable string in the application UI.
# Values here are the English originals used as placeholders.
# ---------------------------------------------------------------------------

ENGLISH_KEYS: dict[str, str] = {
    # ── Launcher / Home Screen ────────────────────────────────────────────
    "cat_pdf_tools": "PDF Tools",
    "tool_ocr_title": "OCR Scan",
    "tool_ocr_desc": "Extract text from scanned documents and images",
    "tool_merge_title": "Merge PDF",
    "tool_merge_desc": "Combine multiple PDFs into one",
    "tool_split_title": "Split PDF",
    "tool_split_desc": "Extract pages or split into separate files",
    "tool_rotate_title": "Rotate & Reorder",
    "tool_rotate_desc": "Rotate pages and reorder document layout",
    "tool_watermark_title": "Watermark",
    "tool_watermark_desc": "Stamp text or image watermarks on pages",
    "tool_sign_title": "Sign PDF",
    "tool_sign_desc": "Place a signature image onto a PDF page",
    "tool_img_pdf_title": "Images → PDF",
    "tool_img_pdf_desc": "Convert JPG / PNG images to a PDF file",
    "tool_pdf_img_title": "PDF → Images",
    "tool_pdf_img_desc": "Render PDF pages to JPG or PNG images",
    "tool_compress_title": "Compress PDF",
    "tool_compress_desc": "Reduce file size by downscaling images",
    "tool_html_pdf_title": "HTML → PDF",
    "tool_html_pdf_desc": "Render an HTML file or URL into a PDF",
    "tool_pdf_word_title": "PDF → Word",
    "tool_pdf_word_desc": "Export PDF content to an editable .docx",
    "tool_pdf_excel_title": "PDF → Excel",
    "tool_pdf_excel_desc": "Extract tables from PDF into .xlsx sheets",
    "tool_pdf_ppt_title": "PDF → PowerPoint",
    "tool_pdf_ppt_desc": "Convert PDF pages to PPTX slides",
    "tool_office_pdf_title": "Office → PDF",
    "tool_office_pdf_desc": "Convert Word / Excel / PPTX via LibreOffice",
    "tool_metadata_title": "Metadata Editor",
    "tool_metadata_desc": "View and edit PDF document properties",
    "tool_page_numbers_title": "Page Numbers",
    "tool_page_numbers_desc": "Stamp page numbers onto every page",
    "tool_password_title": "Password",
    "tool_password_desc": "Protect or unlock a password-protected PDF",
    "tool_batch_ocr_title": "Batch OCR",
    "tool_batch_ocr_desc": "OCR every image/PDF in a folder at once",
    "tool_batch_process_title": "Batch Process",
    "tool_batch_process_desc": "Compress, rotate or convert a whole folder of PDFs",

    # ── Launcher UI elements ──────────────────────────────────────────────
    "header_subtitle": "PDF & Document Processing Hub",
    "header_theme": "Theme",
    "tab_home": "Home",
    "status_ready": "Ready",
    "status_tools_available": "{} tools available",
    "status_opening": "Opening: {}…",
    "msg_not_implemented": "This module is not yet implemented.\nCome back soon!",
    "btn_close": "Close",

    # ── Settings window ───────────────────────────────────────────────────
    "Settings": "Settings",
    "Preferences are saved automatically": "Preferences are saved automatically",
    "Language:": "Language:",
    "Theme:": "Theme:",
    "dark": "dark",
    "light": "light",
    "system": "system",
    "── OCR ──": "── OCR ──",
    "Default OCR mode:": "Default OCR mode:",
    "flash": "flash",
    "precise": "precise",
    "Flash DPI:": "Flash DPI:",
    "Precise DPI:": "Precise DPI:",
    "── Images & PDF ──": "── Images & PDF ──",
    "Images → PDF page size:": "Images → PDF page size:",
    "Original": "Original",
    "PDF → Images DPI:": "PDF → Images DPI:",
    "PDF → Images format:": "PDF → Images format:",
    "── Compress ──": "── Compress ──",
    "Default quality:": "Default quality:",
    "low": "low",
    "medium": "medium",
    "high": "high",
    "── Page Numbers ──": "── Page Numbers ──",
    "Default position:": "Default position:",
    "bottom-center": "bottom-center",
    "bottom-left": "bottom-left",
    "bottom-right": "bottom-right",
    "top-center": "top-center",
    "top-left": "top-left",
    "top-right": "top-right",
    "Default font size:": "Default font size:",
    "── Output ──": "── Output ──",
    "Default output folder:": "Default output folder:",
    "Browse": "Browse",
    "Save": "Save",
    "Reset to defaults": "Reset to defaults",
    "Settings saved.": "Settings saved.",
    "Error saving settings: {}": "Error saving settings: {}",
    "Reset": "Reset",
    "Reset all settings to defaults?": "Reset all settings to defaults?",
    "The application will now restart to apply language changes.": "The application will now restart to apply language changes.",

    # ── Error messages ────────────────────────────────────────────────────
    "This PDF is password-protected. Use the Unlock tool first.": "This PDF is password-protected. Use the Unlock tool first.",
    "The selected file is not a valid PDF.": "The selected file is not a valid PDF.",
    "File not found. Check the path and try again.": "File not found. Check the path and try again.",
    "Access denied. The file may be open in another app.": "Access denied. The file may be open in another app.",
    "No tables were detected in this PDF.": "No tables were detected in this PDF.",
    "Incorrect password. Please try again.": "Incorrect password. Please try again.",
    "LibreOffice conversion engine is not available. Check that LibreOfficePortable is installed.": "LibreOffice conversion engine is not available. Check that LibreOfficePortable is installed.",
    "A required library is not installed. Run: pip install -r requirements.txt": "A required library is not installed. Run: pip install -r requirements.txt",
    "Not enough disk space to save the output file.": "Not enough disk space to save the output file.",
}


def _safe_print(msg: str) -> None:
    """Print with a fallback for consoles that can't handle Unicode."""
    try:
        print(msg)
    except UnicodeEncodeError:
        print(msg.encode("ascii", errors="replace").decode("ascii"))


def generate(force: bool = False) -> None:
    """Generate locale JSON files in the locales/ directory."""
    locales_dir = Path(__file__).parent / "locales"
    locales_dir.mkdir(exist_ok=True)

    created = 0
    skipped = 0

    for iso_code, native_name in LANGUAGES.items():
        filepath = locales_dir / f"{iso_code}.json"

        if filepath.exists() and not force:
            _safe_print(f"  SKIP    {filepath.name:<10} (already exists)")
            skipped += 1
            continue

        # Build the locale dict: _language_name + all English keys as placeholders
        locale_dict: dict[str, str] = {"_language_name": native_name}
        locale_dict.update(ENGLISH_KEYS)

        with open(filepath, "w", encoding="utf-8") as f:
            json.dump(locale_dict, f, indent=2, ensure_ascii=False)

        _safe_print(f"  CREATE  {filepath.name:<10} ({native_name})")
        created += 1

    print(f"\nDone. Created: {created}, Skipped: {skipped}, Total locales: {len(LANGUAGES)}")
    print(f"Locale directory: {locales_dir.resolve()}")


if __name__ == "__main__":
    force = "--force" in sys.argv
    print("AlvaPDF — Locale File Generator")
    print("=" * 40)
    if force:
        print("Mode: FORCE (overwriting existing files)\n")
    else:
        print("Mode: Safe (skipping existing files)\n")
    generate(force=force)
