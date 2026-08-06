import json
import glob
import os

def patch_locales():
    for filepath in glob.glob("locales/*.json"):
        if os.path.basename(filepath) == "en.json":
            continue
            
        with open(filepath, "r", encoding="utf-8") as f:
            data = json.load(f)

        # Force English technical terms globally
        data["tool_office_pdf_title"] = "Office \u2192 PDF"
        data["tool_pdf_word_title"] = "PDF \u2192 Word"
        data["tool_pdf_excel_title"] = "PDF \u2192 Excel"
        data["tool_pdf_ppt_title"] = "PDF \u2192 PowerPoint"
        data["tool_html_pdf_title"] = "HTML \u2192 PDF"
        
        # Ensure arrows are not mangled for Images/PDF
        if "tool_img_pdf_title" in data:
            data["tool_img_pdf_title"] = data["tool_img_pdf_title"].replace("?", "\u2192").replace("->", "\u2192")
            if "Images" not in data["tool_img_pdf_title"] and "Im\u00e1genes" not in data["tool_img_pdf_title"]:
                # Keep local word for Images but fix arrow
                pass
        
        # Fix requirements.txt
        req_key = "A required library is not installed. Run: pip install -r requirements.txt"
        if req_key in data:
            data[req_key] = data[req_key].replace("requisitos.txt", "requirements.txt").replace("exigences.txt", "requirements.txt")
        
        # Fix specific Spanish mistranslations
        if os.path.basename(filepath) == "es.json":
            data["Save"] = "Guardar"
            data["tab_home"] = "Inicio"
            data["Browse"] = "Examinar"
            data["light"] = "Claro"
            data["flash"] = "Flash"
            
        with open(filepath, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
            
    print("Locales patched successfully.")

if __name__ == "__main__":
    patch_locales()
