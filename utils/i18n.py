"""
utils/i18n.py
Internationalization engine for AlvaPDF (Scalable JSON Architecture).
"""
from __future__ import annotations

import json
import locale
import os
from pathlib import Path
from utils import config

_current_lang = "en"
_ACTIVE_DICT: dict[str, str] = {}
_FALLBACK_DICT: dict[str, str] = {}

def _get_locales_dir() -> Path:
    return Path(os.path.dirname(__file__)).parent / "locales"

def get_available_languages() -> dict[str, str]:
    """
    Scans the locales directory and returns a mapping of:
    { "en": "English", "es": "Español", ... }
    """
    locales_dir = _get_locales_dir()
    if not locales_dir.exists():
        return {"en": "English"}

    available = {}
    for file in locales_dir.glob("*.json"):
        try:
            with open(file, encoding="utf-8") as f:
                data = json.load(f)
            iso_code = file.stem
            lang_name = data.get("_language_name", iso_code.upper())
            available[iso_code] = lang_name
        except Exception:
            pass
    
    # Ensure English is always at least present as a fallback
    if "en" not in available:
        available["en"] = "English"

    return available

def _load_dict(iso_code: str) -> dict[str, str]:
    locales_dir = _get_locales_dir()
    filepath = locales_dir / f"{iso_code}.json"
    if filepath.exists():
        try:
            with open(filepath, encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return {}

def init() -> None:
    """Initialize the translation engine and auto-detect OS language on first run."""
    global _current_lang, _ACTIVE_DICT, _FALLBACK_DICT
    
    lang = config.get("language")
    available_langs = get_available_languages()

    if not lang:
        try:
            # e.g., 'es_ES', 'en_US'
            os_lang, _ = locale.getdefaultlocale()
            if os_lang:
                base_code = os_lang.split("_")[0].lower()
                if base_code in available_langs:
                    lang = base_code
        except Exception:
            pass
        
        if not lang:
            lang = "en"
        
        # Save auto-detected language
        config.set("language", lang)
    
    print(f"Booting up... Loaded language from config: {lang}")
    _current_lang = lang

    # Load active and fallback dictionaries
    _ACTIVE_DICT = _load_dict(lang)
    _FALLBACK_DICT = _load_dict("en")
    print(f"Translation dictionary keys loaded: {len(_ACTIVE_DICT.keys())}")

def tr(key: str, *args) -> str:
    """
    Translate a given key to the current language.
    If the key is not found, falls back to English, then to the key itself.
    If args are provided, they are formatted into the translated string using .format().
    """
    if not key:
        return ""

    text = _ACTIVE_DICT.get(key)
    if text is None:
        print(f"Missing translation key: {key}")
        text = _FALLBACK_DICT.get(key, key)
    
    if args:
        try:
            return text.format(*args)
        except Exception:
            return text
    
    return text
