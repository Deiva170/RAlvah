"""
ui/tools/settings_window.py
Application preferences window.
"""
from __future__ import annotations

import customtkinter as ctk
from tkinter import filedialog, messagebox


def open_settings_window(parent: ctk.CTk) -> ctk.CTkFrame:
    from utils import config
    from utils.i18n import tr

    win = ctk.CTkFrame(parent, fg_color="transparent")

    ctk.CTkLabel(win, text=tr("Settings"),
                 font=ctk.CTkFont(size=18, weight="bold")).pack(pady=(14, 4))
    ctk.CTkLabel(win, text=tr("Preferences are saved automatically"),
                 font=ctk.CTkFont(size=12), text_color="gray").pack()

    cfg = config.load()

    scroll = ctk.CTkScrollableFrame(win)
    scroll.pack(padx=16, pady=12, fill="both", expand=True)
    scroll.columnconfigure(1, weight=1)

    widgets: dict[str, ctk.CTkBaseClass] = {}

    def _row(parent, key: str, label: str, widget_fn, row: int):
        ctk.CTkLabel(parent, text=label, font=ctk.CTkFont(size=12), anchor="w"
                     ).grid(row=row, column=0, padx=(10, 12), pady=8, sticky="w")
        w = widget_fn(parent)
        w.grid(row=row, column=1, padx=(0, 10), pady=8, sticky="ew")
        widgets[key] = w

    # Language
    from utils import i18n
    available_langs = i18n.get_available_languages()
    # lang_map: {"English": "en", "Español": "es", ...}
    lang_map = {name: code for code, name in available_langs.items()}
    # rev_lang_map: {"en": "English", "es": "Español", ...}
    rev_lang_map = available_langs
    
    current_lang = cfg.get("language", "en")
    lang_var = ctk.StringVar(value=rev_lang_map.get(current_lang, "English"))
    
    language_names = list(lang_map.keys())
    
    _row(scroll, "language", tr("Language:"),
         lambda p: ctk.CTkOptionMenu(p, variable=lang_var, values=language_names),
         row=0)

    # Theme
    theme_var = ctk.StringVar(value=cfg.get("theme", "dark"))
    _row(scroll, "theme", tr("Theme:"),
         lambda p: ctk.CTkOptionMenu(p, variable=theme_var, values=[tr("dark"), tr("light"), tr("system")]),
         row=1)

    # OCR defaults
    ctk.CTkLabel(scroll, text=tr("── OCR ──"), font=ctk.CTkFont(size=11), text_color="gray"
                 ).grid(row=2, column=0, columnspan=2, padx=10, pady=(12, 0), sticky="w")

    ocr_mode_var = ctk.StringVar(value=cfg.get("ocr_mode", "flash"))
    _row(scroll, "ocr_mode", tr("Default OCR mode:"),
         lambda p: ctk.CTkOptionMenu(p, variable=ocr_mode_var, values=[tr("flash"), tr("precise")]),
         row=3)

    dpi_flash_var = ctk.StringVar(value=str(cfg.get("ocr_dpi_flash", 150)))
    _row(scroll, "ocr_dpi_flash", tr("Flash DPI:"),
         lambda p: ctk.CTkEntry(p, textvariable=dpi_flash_var, width=80),
         row=4)

    dpi_prec_var = ctk.StringVar(value=str(cfg.get("ocr_dpi_precise", 200)))
    _row(scroll, "ocr_dpi_precise", tr("Precise DPI:"),
         lambda p: ctk.CTkEntry(p, textvariable=dpi_prec_var, width=80),
         row=5)

    # Images
    ctk.CTkLabel(scroll, text=tr("── Images & PDF ──"), font=ctk.CTkFont(size=11), text_color="gray"
                 ).grid(row=6, column=0, columnspan=2, padx=10, pady=(12, 0), sticky="w")

    img_size_var = ctk.StringVar(value=cfg.get("img_to_pdf_page_size", "A4"))
    _row(scroll, "img_to_pdf_page_size", tr("Images → PDF page size:"),
         lambda p: ctk.CTkOptionMenu(p, variable=img_size_var, values=["A4", "Letter", tr("Original")]),
         row=7)

    img_dpi_var = ctk.StringVar(value=str(cfg.get("pdf_to_img_dpi", 200)))
    _row(scroll, "pdf_to_img_dpi", tr("PDF → Images DPI:"),
         lambda p: ctk.CTkEntry(p, textvariable=img_dpi_var, width=80),
         row=8)

    img_fmt_var = ctk.StringVar(value=cfg.get("pdf_to_img_format", "png"))
    _row(scroll, "pdf_to_img_format", tr("PDF → Images format:"),
         lambda p: ctk.CTkOptionMenu(p, variable=img_fmt_var, values=["png", "jpg"]),
         row=9)

    # Compress
    ctk.CTkLabel(scroll, text=tr("── Compress ──"), font=ctk.CTkFont(size=11), text_color="gray"
                 ).grid(row=10, column=0, columnspan=2, padx=10, pady=(12, 0), sticky="w")

    comp_q_var = ctk.StringVar(value=cfg.get("compress_quality", "medium"))
    _row(scroll, "compress_quality", tr("Default quality:"),
         lambda p: ctk.CTkOptionMenu(p, variable=comp_q_var, values=[tr("low"), tr("medium"), tr("high")]),
         row=11)

    # Page numbers
    ctk.CTkLabel(scroll, text=tr("── Page Numbers ──"), font=ctk.CTkFont(size=11), text_color="gray"
                 ).grid(row=12, column=0, columnspan=2, padx=10, pady=(12, 0), sticky="w")

    pn_pos_var = ctk.StringVar(value=cfg.get("page_number_position", "bottom-center"))
    _row(scroll, "page_number_position", tr("Default position:"),
         lambda p: ctk.CTkOptionMenu(p, variable=pn_pos_var,
                                      values=[tr("bottom-center"), tr("bottom-left"), tr("bottom-right"),
                                              tr("top-center"), tr("top-left"), tr("top-right")]),
         row=13)

    pn_size_var = ctk.StringVar(value=str(cfg.get("page_number_font_size", 10)))
    _row(scroll, "page_number_font_size", tr("Default font size:"),
         lambda p: ctk.CTkEntry(p, textvariable=pn_size_var, width=80),
         row=14)

    # Output folder
    ctk.CTkLabel(scroll, text=tr("── Output ──"), font=ctk.CTkFont(size=11), text_color="gray"
                 ).grid(row=15, column=0, columnspan=2, padx=10, pady=(12, 0), sticky="w")

    out_dir_var = ctk.StringVar(value=cfg.get("default_output_dir", ""))
    dir_row = ctk.CTkFrame(scroll, fg_color="transparent")
    dir_row.grid(row=16, column=0, columnspan=2, padx=10, pady=8, sticky="ew")
    dir_row.columnconfigure(0, weight=1)
    ctk.CTkLabel(dir_row, text=tr("Default output folder:"), font=ctk.CTkFont(size=12), anchor="w"
                 ).grid(row=0, column=0, sticky="w", pady=(0, 4))
    dir_inner = ctk.CTkFrame(dir_row, fg_color="transparent")
    dir_inner.grid(row=1, column=0, sticky="ew")
    dir_inner.columnconfigure(0, weight=1)
    ctk.CTkEntry(dir_inner, textvariable=out_dir_var
                 ).grid(row=0, column=0, sticky="ew", padx=(0, 6))
    ctk.CTkButton(dir_inner, text=tr("Browse"), width=80,
                  command=lambda: out_dir_var.set(
                      filedialog.askdirectory(parent=win) or out_dir_var.get())
                  ).grid(row=0, column=1)

    def _save():
        try:
            # Check if language changed
            new_lang = lang_map.get(lang_var.get(), "en")
            lang_changed = new_lang != current_lang
            print(f"Saving language: {new_lang} to config.json")

            config.set("language", new_lang)
            config.set("theme", theme_var.get())
            config.set("ocr_mode", ocr_mode_var.get())
            config.set("ocr_dpi_flash", int(dpi_flash_var.get() or "150"))
            config.set("ocr_dpi_precise", int(dpi_prec_var.get() or "200"))
            config.set("img_to_pdf_page_size", img_size_var.get())
            config.set("pdf_to_img_dpi", int(img_dpi_var.get() or "200"))
            config.set("pdf_to_img_format", img_fmt_var.get())
            config.set("compress_quality", comp_q_var.get())
            config.set("page_number_position", pn_pos_var.get())
            config.set("page_number_font_size", int(pn_size_var.get() or "10"))
            config.set("default_output_dir", out_dir_var.get().strip())

            ctk.set_appearance_mode(theme_var.get())

            if lang_changed:
                messagebox.showinfo(tr("Settings"), tr("The application will now restart to apply language changes."), parent=win)
                # Before restarting, explicitly save the new language to config.json!
                config.save()
                
                # Auto-Restart the application using subprocess (Bulletproof on Windows)
                import sys
                import subprocess
                
                # Launch a new instance
                subprocess.Popen([sys.executable] + sys.argv)
                
                # Kill the current instance
                win.winfo_toplevel().destroy()
                sys.exit(0)
            else:
                messagebox.showinfo(tr("Settings"), tr("Settings saved."), parent=win)
        except Exception as exc:
            messagebox.showerror(tr("Settings"), tr("Error saving settings: {}").format(exc), parent=win)

    def _reset():
        if messagebox.askyesno(tr("Reset"), tr("Reset all settings to defaults?"), parent=win):
            config.reset()
            win.destroy()
            open_settings_window(parent)

    btn_row = ctk.CTkFrame(win, fg_color="transparent")
    btn_row.pack(padx=16, pady=(0, 14), fill="x")
    ctk.CTkButton(btn_row, text=tr("Save"), fg_color="#3B82F6", hover_color="#2563EB",
                  command=_save).pack(side="left", fill="x", expand=True, padx=(0, 8))
    ctk.CTkButton(btn_row, text=tr("Reset to defaults"), fg_color="#6B7280", hover_color="#4B5563",
                  command=_reset).pack(side="right")

    return win
