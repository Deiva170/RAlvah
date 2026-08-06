import json
import glob

def check_translations():
    keys_to_check = ["Save", "Browse", "tab_home", "Settings", "light", "flash", "Reset"]
    for filepath in glob.glob("locales/*.json"):
        with open(filepath, "r", encoding="utf-8") as f:
            data = json.load(f)
        
        print(f"\n--- {filepath} ---")
        for k in keys_to_check:
            print(f"{k}: {data.get(k, '')}")

if __name__ == "__main__":
    check_translations()
