"""
utils/errors.py
User-friendly error message formatting.
"""
from __future__ import annotations

import re


_PATTERNS: list[tuple[str, str]] = [
    (r"password",            "This PDF is password-protected. Use the Unlock tool first."),
    (r"not a valid pdf|not a pdf|not a .* file",
                             "The selected file is not a valid PDF."),
    (r"no such file|file not found|cannot read",
                             "File not found. Check the path and try again."),
    (r"permission denied",   "Access denied. The file may be open in another app."),
    (r"no tables found",     "No tables were detected in this PDF."),
    (r"incorrect password",  "Incorrect password. Please try again."),
    (r"soffice|libreoffice|conversion engine",
                             "LibreOffice conversion engine is not available. Check that LibreOfficePortable is installed."),
    (r"no module named",     "A required library is not installed. Run: pip install -r requirements.txt"),
    (r"disk.*full|no space", "Not enough disk space to save the output file."),
]


def friendly(exc: Exception) -> str:
    """Return a human-readable error message for a given exception."""
    from utils.i18n import tr
    msg = str(exc).lower()
    for pattern, friendly_msg in _PATTERNS:
        if re.search(pattern, msg, re.IGNORECASE):
            return tr(friendly_msg)
    raw = str(exc)
    if len(raw) > 200:
        raw = raw[:200] + "…"
    return raw
