"""
utils/office_detect.py
Detect whether the portable LibreOffice conversion engine is available.
Cached so the check only runs once per session.
"""
from __future__ import annotations

import functools
import os


@functools.lru_cache(maxsize=1)
def is_office_available() -> tuple[bool, str]:
    """
    Returns (available: bool, message: str).

    Checks whether the portable LibreOffice ``soffice.exe`` exists at the
    expected path relative to the project root.
    """
    from modules.convert import _get_soffice_path

    soffice = _get_soffice_path()
    if os.path.exists(soffice):
        return True, "LibreOffice conversion engine detected."

    return (
        False,
        "Conversion engine missing. "
        "Place LibreOfficePortable in the application root folder.",
    )
