"""
utils/office_detect.py
Detect whether Microsoft Office COM automation is available.
Cached so the check only runs once per session.
"""
from __future__ import annotations

import platform
import functools


@functools.lru_cache(maxsize=1)
def is_office_available() -> tuple[bool, str]:
    """
    Returns (available: bool, message: str).

    Checks:
      1. Running on Windows.
      2. pywin32 is installed.
      3. Word.Application COM object can be created (and is immediately quit).
    """
    if platform.system() != "Windows":
        return False, "Office → PDF requires Windows."

    try:
        import win32com.client as win32
    except ImportError:
        return False, "pywin32 not installed. Run: pip install pywin32"

    try:
        app = win32.gencache.EnsureDispatch("Word.Application")
        app.Visible = False
        app.Quit()
        return True, "Microsoft Office (Word) detected."
    except Exception as exc:
        return False, f"Microsoft Office not found: {exc}"
