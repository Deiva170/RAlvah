"""
utils/dnd.py
Drag-and-drop helper.

Usage:
    from utils.dnd import enable_drop
    enable_drop(widget, callback)  # callback(path: str)

Works silently if tkinterdnd2 is not available.
"""
from __future__ import annotations
from typing import Callable


def enable_drop(widget, callback: Callable[[str], None]) -> bool:
    """
    Register a drag-and-drop handler on a widget.
    callback receives the dropped file path as a string.
    Returns True if DnD was enabled, False if tkinterdnd2 is unavailable.
    """
    try:
        from tkinterdnd2 import DND_FILES
        widget.drop_target_register(DND_FILES)

        def _on_drop(event):
            raw = event.data
            # tkinterdnd2 wraps paths with spaces in {braces}
            if raw.startswith("{") and raw.endswith("}"):
                raw = raw[1:-1]
            # Multiple files: take the first one
            path = raw.split("} {")[0].strip()
            callback(path)

        widget.dnd_bind("<<Drop>>", _on_drop)
        return True
    except Exception:
        return False


def make_dnd_root(cls):
    """
    Class decorator / factory: return a TkinterDnD.Tk-based root if available,
    otherwise fall back to a plain CTk root.
    Used only for the main launcher window.
    """
    try:
        from tkinterdnd2 import TkinterDnD
        return TkinterDnD.Tk
    except Exception:
        import customtkinter as ctk
        return ctk.CTk
