"""
ui/tools/images_window.py
Windows for Images → PDF and PDF → Images conversions.
"""
from __future__ import annotations

import os
import threading
import tkinter as tk
from pathlib import Path
from tkinter import filedialog, messagebox

import customtkinter as ctk


# ── Images → PDF ──────────────────────────────────────────────────────────

def open_img_to_pdf_window(parent: ctk.CTk) -> None:
    win = ctk.CTkToplevel(parent)
    win.title("Images → PDF")
    win.geometry("650x520")
    win.resizable(False, False)
    win.grab_set()

    files: list[str] = []
    listbox_var = tk.StringVar()

    ctk.CTkLabel(win, text="Images → PDF", font=ctk.CTkFont(size=18, weight="bold")).pack(pady=(12, 4))
    ctk.CTkLabel(win, text="Combine images into a single PDF file", font=ctk.CTkFont(size=12)).pack()

    list_frame = ctk.CTkFrame(win)
    list_frame.pack(padx=16, pady=(12, 4), fill="both", expand=True)

    listbox = tk.Listbox(list_frame, listvariable=listbox_var, selectmode=tk.EXTENDED,
                         bg="#2B2B2B", fg="white", font=("Consolas", 10),
                         selectbackground="#3B82F6", relief="flat", bd=0)
    listbox.pack(fill="both", expand=True, padx=4, pady=4)

    # Drag-and-drop — accept image files on the listbox
    _IMG_EXTS = {".png", ".jpg", ".jpeg", ".bmp", ".tiff", ".tif", ".webp"}
    from utils.dnd import enable_drop
    def _on_img_drop(path: str):
        if Path(path).suffix.lower() in _IMG_EXTS and path not in files:
            files.append(path)
            _refresh_list()
    enable_drop(listbox, _on_img_drop)

    def _refresh_list():
        listbox.delete(0, tk.END)
        for f in files:
            listbox.insert(tk.END, os.path.basename(f))

    btn_row = ctk.CTkFrame(win, fg_color="transparent")
    btn_row.pack(padx=16, pady=4, fill="x")

    def _add():
        chosen = filedialog.askopenfilenames(
            parent=win, title="Select Images",
            filetypes=[("Images", "*.png *.jpg *.jpeg *.bmp *.tiff *.webp"), ("All", "*.*")])
        if chosen:
            files.extend(chosen)
            _refresh_list()

    def _remove():
        sel = list(listbox.curselection())
        for i in reversed(sel):
            files.pop(i)
        _refresh_list()

    def _move_up():
        sel = list(listbox.curselection())
        for i in sel:
            if i > 0:
                files[i - 1], files[i] = files[i], files[i - 1]
        _refresh_list()
        for i in sel:
            listbox.selection_set(max(0, i - 1))

    def _move_down():
        sel = list(listbox.curselection())
        for i in reversed(sel):
            if i < len(files) - 1:
                files[i], files[i + 1] = files[i + 1], files[i]
        _refresh_list()
        for i in sel:
            listbox.selection_set(min(len(files) - 1, i + 1))

    ctk.CTkButton(btn_row, text="Add Images", width=110, command=_add).pack(side="left", padx=2)
    ctk.CTkButton(btn_row, text="Remove", width=80, command=_remove).pack(side="left", padx=2)
    ctk.CTkButton(btn_row, text="↑ Up", width=60, command=_move_up).pack(side="left", padx=2)
    ctk.CTkButton(btn_row, text="↓ Down", width=60, command=_move_down).pack(side="left", padx=2)

    opt_row = ctk.CTkFrame(win, fg_color="transparent")
    opt_row.pack(padx=16, pady=4, fill="x")

    ctk.CTkLabel(opt_row, text="Page size:").pack(side="left")
    from utils.config import get as cfg_get
    size_var = ctk.StringVar(value=cfg_get("img_to_pdf_page_size", "A4"))
    ctk.CTkOptionMenu(opt_row, variable=size_var, values=["A4", "Letter", "Original"], width=100).pack(side="left", padx=6)

    _PAGE_SIZES = {"A4": (595, 842), "Letter": (612, 792), "Original": None}

    status_label = ctk.CTkLabel(win, text="", font=ctk.CTkFont(size=11))
    status_label.pack(pady=2)

    def _convert():
        if not files:
            messagebox.showwarning("No images", "Add at least one image.", parent=win)
            return
        out = filedialog.asksaveasfilename(parent=win, title="Save PDF As",
                                           defaultextension=".pdf",
                                           filetypes=[("PDF", "*.pdf")])
        if not out:
            return
        convert_btn.configure(state="disabled")
        status_label.configure(text="Converting...")

        def _run():
            try:
                from modules.images import images_to_pdf
                ps = _PAGE_SIZES.get(size_var.get())
                images_to_pdf(files, out, page_size=ps)
                win.after(0, lambda: status_label.configure(text=f"Saved: {os.path.basename(out)}"))
                win.after(0, lambda: messagebox.showinfo("Done", f"PDF saved:\n{out}", parent=win))
            except Exception as exc:
                win.after(0, lambda: status_label.configure(text=f"Error: {exc}"))
                win.after(0, lambda: messagebox.showerror("Error", str(exc), parent=win))
            finally:
                win.after(0, lambda: convert_btn.configure(state="normal"))

        threading.Thread(target=_run, daemon=True).start()

    convert_btn = ctk.CTkButton(win, text="Convert to PDF", fg_color="#10B981",
                                hover_color="#059669", height=38, command=_convert)
    convert_btn.pack(padx=16, pady=(4, 12), fill="x")


# ── PDF → Images ─────────────────────────────────────────────────────────

def open_pdf_to_img_window(parent: ctk.CTk) -> None:
    win = ctk.CTkToplevel(parent)
    win.title("PDF → Images")
    win.geometry("550x380")
    win.resizable(False, False)
    win.grab_set()

    ctk.CTkLabel(win, text="PDF → Images", font=ctk.CTkFont(size=18, weight="bold")).pack(pady=(12, 4))
    ctk.CTkLabel(win, text="Render PDF pages to image files", font=ctk.CTkFont(size=12)).pack()

    file_var = ctk.StringVar()
    file_frame = ctk.CTkFrame(win, fg_color="transparent")
    file_frame.pack(padx=16, pady=(12, 4), fill="x")

    entry = ctk.CTkEntry(file_frame, textvariable=file_var, placeholder_text="Select a PDF file...")
    entry.pack(side="left", fill="x", expand=True, padx=(0, 6))

    def _browse():
        f = filedialog.askopenfilename(parent=win, title="Select PDF",
                                       filetypes=[("PDF", "*.pdf")])
        if f:
            file_var.set(f)

    ctk.CTkButton(file_frame, text="Browse", width=80, command=_browse).pack(side="right")

    # Drag-and-drop
    from utils.dnd import enable_drop
    enable_drop(file_frame, lambda path: file_var.set(path) if path.lower().endswith(".pdf") else None)

    opt_row = ctk.CTkFrame(win, fg_color="transparent")
    opt_row.pack(padx=16, pady=8, fill="x")

    ctk.CTkLabel(opt_row, text="Format:").pack(side="left")
    from utils.config import get as cfg_get
    _cfg_fmt = cfg_get("pdf_to_img_format", "png").upper()
    fmt_var = ctk.StringVar(value=_cfg_fmt if _cfg_fmt in ("PNG", "JPG") else "PNG")
    ctk.CTkOptionMenu(opt_row, variable=fmt_var, values=["PNG", "JPG"], width=80).pack(side="left", padx=6)

    ctk.CTkLabel(opt_row, text="DPI:").pack(side="left", padx=(12, 0))
    dpi_var = ctk.StringVar(value=str(cfg_get("pdf_to_img_dpi", 200)))
    ctk.CTkEntry(opt_row, textvariable=dpi_var, width=60).pack(side="left", padx=6)

    progress = ctk.CTkProgressBar(win)
    progress.pack(padx=16, pady=4, fill="x")
    progress.set(0)

    status_label = ctk.CTkLabel(win, text="", font=ctk.CTkFont(size=11))
    status_label.pack(pady=2)

    cancel_flag = threading.Event()

    btn_row = ctk.CTkFrame(win, fg_color="transparent")
    btn_row.pack(padx=16, pady=(4, 12), fill="x")

    def _convert():
        pdf = file_var.get().strip()
        if not pdf or not os.path.isfile(pdf):
            messagebox.showwarning("No file", "Select a valid PDF file.", parent=win)
            return
        out_dir = filedialog.askdirectory(parent=win, title="Output Folder")
        if not out_dir:
            return
        cancel_flag.clear()
        convert_btn.configure(state="disabled")
        cancel_btn.pack(side="right", padx=4)
        status_label.configure(text="Rendering pages...")
        progress.set(0)

        def _run():
            try:
                from modules.images import pdf_to_images
                dpi = int(dpi_var.get())
                result = pdf_to_images(pdf, out_dir, fmt=fmt_var.get().lower(),
                                       dpi=dpi, cancel_flag=cancel_flag)
                win.after(0, lambda: progress.set(1.0))
                win.after(0, lambda: status_label.configure(text=f"Saved {len(result)} images"))
                win.after(0, lambda: messagebox.showinfo(
                    "Done", f"{len(result)} images saved to:\n{out_dir}", parent=win))
            except InterruptedError:
                win.after(0, lambda: status_label.configure(text="Cancelled."))
            except Exception as exc:
                win.after(0, lambda: status_label.configure(text=f"Error: {exc}"))
                win.after(0, lambda: messagebox.showerror("Error", str(exc), parent=win))
            finally:
                win.after(0, lambda: convert_btn.configure(state="normal"))
                win.after(0, lambda: cancel_btn.pack_forget())

        threading.Thread(target=_run, daemon=True).start()

    def _cancel():
        cancel_flag.set()

    convert_btn = ctk.CTkButton(btn_row, text="Export Images", fg_color="#10B981",
                                hover_color="#059669", height=38, command=_convert)
    convert_btn.pack(side="left", fill="x", expand=True)

    cancel_btn = ctk.CTkButton(btn_row, text="Cancel", fg_color="#EF4444",
                               hover_color="#DC2626", height=38, width=90, command=_cancel)
