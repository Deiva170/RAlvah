"""
ui/tools/settings_window.py
Application preferences window.
"""
from __future__ import annotations

import customtkinter as ctk
from tkinter import filedialog, messagebox


def open_settings_window(parent: ctk.CTk) -> None:
    from utils import config

    win = ctk.CTkToplevel(parent)
    win.title("AlvaPDF — Settings")
    win.geometry("520x580")
    win.resizable(False, False)
    win.grab_set()

    ctk.CTkLabel(win, text="Settings",
                 font=ctk.CTkFont(size=18, weight="bold")).pack(pady=(14, 4))
    ctk.CTkLabel(win, text="Preferences are saved automatically",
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

    # Theme
    theme_var = ctk.StringVar(value=cfg.get("theme", "dark"))
    _row(scroll, "theme", "Theme:",
         lambda p: ctk.CTkOptionMenu(p, variable=theme_var, values=["dark", "light", "system"]),
         row=0)

    # OCR defaults
    ctk.CTkLabel(scroll, text="── OCR ──", font=ctk.CTkFont(size=11), text_color="gray"
                 ).grid(row=1, column=0, columnspan=2, padx=10, pady=(12, 0), sticky="w")

    ocr_mode_var = ctk.StringVar(value=cfg.get("ocr_mode", "flash"))
    _row(scroll, "ocr_mode", "Default OCR mode:",
         lambda p: ctk.CTkOptionMenu(p, variable=ocr_mode_var, values=["flash", "precise"]),
         row=2)

    dpi_flash_var = ctk.StringVar(value=str(cfg.get("ocr_dpi_flash", 150)))
    _row(scroll, "ocr_dpi_flash", "Flash DPI:",
         lambda p: ctk.CTkEntry(p, textvariable=dpi_flash_var, width=80),
         row=3)

    dpi_prec_var = ctk.StringVar(value=str(cfg.get("ocr_dpi_precise", 200)))
    _row(scroll, "ocr_dpi_precise", "Precise DPI:",
         lambda p: ctk.CTkEntry(p, textvariable=dpi_prec_var, width=80),
         row=4)

    # Images
    ctk.CTkLabel(scroll, text="── Images & PDF ──", font=ctk.CTkFont(size=11), text_color="gray"
                 ).grid(row=5, column=0, columnspan=2, padx=10, pady=(12, 0), sticky="w")

    img_size_var = ctk.StringVar(value=cfg.get("img_to_pdf_page_size", "A4"))
    _row(scroll, "img_to_pdf_page_size", "Images → PDF page size:",
         lambda p: ctk.CTkOptionMenu(p, variable=img_size_var, values=["A4", "Letter", "Original"]),
         row=6)

    img_dpi_var = ctk.StringVar(value=str(cfg.get("pdf_to_img_dpi", 200)))
    _row(scroll, "pdf_to_img_dpi", "PDF → Images DPI:",
         lambda p: ctk.CTkEntry(p, textvariable=img_dpi_var, width=80),
         row=7)

    img_fmt_var = ctk.StringVar(value=cfg.get("pdf_to_img_format", "png"))
    _row(scroll, "pdf_to_img_format", "PDF → Images format:",
         lambda p: ctk.CTkOptionMenu(p, variable=img_fmt_var, values=["png", "jpg"]),
         row=8)

    # Compress
    ctk.CTkLabel(scroll, text="── Compress ──", font=ctk.CTkFont(size=11), text_color="gray"
                 ).grid(row=9, column=0, columnspan=2, padx=10, pady=(12, 0), sticky="w")

    comp_q_var = ctk.StringVar(value=cfg.get("compress_quality", "medium"))
    _row(scroll, "compress_quality", "Default quality:",
         lambda p: ctk.CTkOptionMenu(p, variable=comp_q_var, values=["low", "medium", "high"]),
         row=10)

    # Page numbers
    ctk.CTkLabel(scroll, text="── Page Numbers ──", font=ctk.CTkFont(size=11), text_color="gray"
                 ).grid(row=11, column=0, columnspan=2, padx=10, pady=(12, 0), sticky="w")

    pn_pos_var = ctk.StringVar(value=cfg.get("page_number_position", "bottom-center"))
    _row(scroll, "page_number_position", "Default position:",
         lambda p: ctk.CTkOptionMenu(p, variable=pn_pos_var,
                                      values=["bottom-center", "bottom-left", "bottom-right",
                                              "top-center", "top-left", "top-right"]),
         row=12)

    pn_size_var = ctk.StringVar(value=str(cfg.get("page_number_font_size", 10)))
    _row(scroll, "page_number_font_size", "Default font size:",
         lambda p: ctk.CTkEntry(p, textvariable=pn_size_var, width=80),
         row=13)

    # Output folder
    ctk.CTkLabel(scroll, text="── Output ──", font=ctk.CTkFont(size=11), text_color="gray"
                 ).grid(row=14, column=0, columnspan=2, padx=10, pady=(12, 0), sticky="w")

    out_dir_var = ctk.StringVar(value=cfg.get("default_output_dir", ""))
    dir_row = ctk.CTkFrame(scroll, fg_color="transparent")
    dir_row.grid(row=15, column=0, columnspan=2, padx=10, pady=8, sticky="ew")
    dir_row.columnconfigure(0, weight=1)
    ctk.CTkLabel(dir_row, text="Default output folder:", font=ctk.CTkFont(size=12), anchor="w"
                 ).grid(row=0, column=0, sticky="w", pady=(0, 4))
    dir_inner = ctk.CTkFrame(dir_row, fg_color="transparent")
    dir_inner.grid(row=1, column=0, sticky="ew")
    dir_inner.columnconfigure(0, weight=1)
    ctk.CTkEntry(dir_inner, textvariable=out_dir_var
                 ).grid(row=0, column=0, sticky="ew", padx=(0, 6))
    ctk.CTkButton(dir_inner, text="Browse", width=80,
                  command=lambda: out_dir_var.set(
                      filedialog.askdirectory(parent=win) or out_dir_var.get())
                  ).grid(row=0, column=1)

    def _save():
        try:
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

            messagebox.showinfo("Settings", "Settings saved.", parent=win)
        except Exception as exc:
            messagebox.showerror("Settings", f"Error saving settings: {exc}", parent=win)

    def _reset():
        if messagebox.askyesno("Reset", "Reset all settings to defaults?", parent=win):
            config.reset()
            win.destroy()
            open_settings_window(parent)

    btn_row = ctk.CTkFrame(win, fg_color="transparent")
    btn_row.pack(padx=16, pady=(0, 14), fill="x")
    ctk.CTkButton(btn_row, text="💾  Save", fg_color="#3B82F6", hover_color="#2563EB",
                  command=_save).pack(side="left", fill="x", expand=True, padx=(0, 8))
    ctk.CTkButton(btn_row, text="Reset to defaults", fg_color="#6B7280", hover_color="#4B5563",
                  command=_reset).pack(side="right")
