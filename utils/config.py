"""
utils/config.py
App-wide persistent settings stored in %APPDATA%/AlvaPDF/settings.json.
"""
from __future__ import annotations

import json
import os
from pathlib import Path

_CONFIG_DIR = Path(os.environ.get("APPDATA", Path.home())) / "AlvaPDF"
_CONFIG_FILE = _CONFIG_DIR / "settings.json"

_DEFAULTS: dict = {
    "theme": "light",
    "ocr_mode": "flash",
    "ocr_dpi_flash": 150,
    "ocr_dpi_precise": 200,
    "default_output_dir": "",
    "img_to_pdf_page_size": "A4",
    "pdf_to_img_dpi": 200,
    "pdf_to_img_format": "png",
    "compress_quality": "medium",
    "page_number_position": "bottom-center",
    "page_number_font_size": 10,
    "language": None,  # Auto-detect on first run
}

_cache: dict | None = None


def load() -> dict:
    global _cache
    if _cache is not None:
        return _cache
    try:
        if _CONFIG_FILE.exists():
            with open(_CONFIG_FILE, encoding="utf-8") as f:
                data = json.load(f)
            _cache = {**_DEFAULTS, **data}
        else:
            _cache = dict(_DEFAULTS)
    except Exception:
        _cache = dict(_DEFAULTS)
    return _cache


def get(key: str, default=None):
    return load().get(key, default if default is not None else _DEFAULTS.get(key))


def set(key: str, value) -> None:
    cfg = load()
    cfg[key] = value
    save()


def save() -> None:
    global _cache
    if _cache is None:
        return
    try:
        _CONFIG_DIR.mkdir(parents=True, exist_ok=True)
        with open(_CONFIG_FILE, "w", encoding="utf-8") as f:
            json.dump(_cache, f, indent=2)
    except Exception:
        pass


def reset() -> None:
    global _cache
    _cache = dict(_DEFAULTS)
    save()
