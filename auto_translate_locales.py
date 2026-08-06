#!/usr/bin/env python3
"""
auto_translate_locales.py
Automatically translates AlvaPDF locale JSON files using Google Translate.
Requires: pip install deep-translator
"""
from __future__ import annotations

import json
import time
import sys
from pathlib import Path

try:
    from deep_translator import GoogleTranslator
except ImportError:
    print("Error: deep-translator is not installed.")
    print("Please install it by running: pip install deep-translator")
    sys.exit(1)


def translate_all():
    # Force utf-8 output to prevent Windows console crashes
    sys.stdout.reconfigure(encoding='utf-8')
    
    locales_dir = Path(__file__).parent / "locales"
    en_file = locales_dir / "en.json"

    if not en_file.exists():
        print("Error: Base English file (locales/en.json) not found.")
        sys.exit(1)

    with open(en_file, encoding="utf-8") as f:
        en_data = json.load(f)

    json_files = list(locales_dir.glob("*.json"))
    
    print(f"Found {len(json_files)} locale files.")
    print("Starting translation process (this may take a while)...\n")

    for file in json_files:
        iso_code = file.stem
        
        # Skip English base file
        if iso_code == "en":
            continue
            
        print(f"Translating {iso_code}.json...")
        
        with open(file, encoding="utf-8") as f:
            target_data = json.load(f)
            
        target_lang = iso_code
        if iso_code == "zh":
            target_lang = "zh-CN"
            
        translator = GoogleTranslator(source='en', target=target_lang)
        
        updated = 0
        for key, text in en_data.items():
            # Never translate the language name identifier
            if key == "_language_name":
                continue
                
            # If we already have a translation in the target file that isn't the English placeholder, 
            # we could skip it, but to ensure everything matches, we'll translate it.
            # (Note: For large scale, we might want to check if target_data[key] == en_data[key])
            try:
                # Add a small delay to avoid rate limiting from Google Translate
                time.sleep(0.1)
                translated_text = translator.translate(text)
                target_data[key] = translated_text
                updated += 1
            except Exception as e:
                e_str = str(e).encode('ascii', 'replace').decode('ascii')
                print(f"  [!] Failed to translate key '{key}': {e_str}")
                # Fallback to English if translation fails
                target_data[key] = text
                
        # Write back to JSON file
        with open(file, "w", encoding="utf-8") as f:
            json.dump(target_data, f, indent=2, ensure_ascii=False)
            
        print(f"  [OK] {iso_code}.json completed ({updated} strings translated)")

    print("\nTranslation complete!")

if __name__ == "__main__":
    translate_all()
