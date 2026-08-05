"""
ui/tools/compress_window.py
PDF compression / optimization window.
"""
from __future__ import annotations

import os
import threading
from pathlib import Path
from tkinter import filedialog, messagebox

import customtkinter as ctk


def open_compress_window(parent: ctk.CTk) -> None:
    win = ctk.CTkToplevel(parent)
    win.title("Compress PDF")
    win.geometry("520x400")
    win.resizable(False, False)
    win.grab_set()

    ctk.CTkLabel(win, text="Compress PDF", font=ctk.CTkFont(size=18, weight="bold")).pack(pady=(12, 4))
    ctk.CTkLabel(win, text="Reduce file size by re-encoding images", font=ctk.CTkFont(size=12)).pack()

    file_var = ctk.StringVar()
    file_frame = ctk.CTkFrame(win, fg_color="transparent")
    file_frame.pack(padx=16, pady=(12, 4), fill="x")

    ctk.CTkEntry(file_frame, textvariable=file_var, placeholder_text="Select a PDF file...").pack(
        side="left", fill="x", expand=True, padx=(0, 6))

    def _browse():
        f = filedialog.askopenfilename(parent=win, title="Select PDF",
                                       filetypes=[("PDF", "*.pdf")])
        if f:
            file_var.set(f)
            size_mb = os.path.getsize(f) / (1024 * 1024)
            info_label.configure(text=f"Original size: {size_mb:.2f} MB")

    ctk.CTkButton(file_frame, text="Browse", width=80, command=_browse).pack(side="right")

    # Drag-and-drop
    from utils.dnd import enable_drop
    def _on_drop(path: str):
        if path.lower().endswith(".pdf"):
            file_var.set(path)
            size_mb = os.path.getsize(path) / (1024 * 1024)
            info_label.configure(text=f"Original size: {size_mb:.2f} MB")
    enable_drop(file_frame, _on_drop)

    info_label = ctk.CTkLabel(win, text="", font=ctk.CTkFont(size=11))
    info_label.pack(pady=4)

    qual_frame = ctk.CTkFrame(win, fg_color="transparent")
    qual_frame.pack(padx=16, pady=4, fill="x")
    ctk.CTkLabel(qual_frame, text="Quality:").pack(side="left")
    from utils.config import get as cfg_get
    _cfg_q = cfg_get("compress_quality", "medium")
    qual_var = ctk.StringVar(value=_cfg_q if _cfg_q in ("low", "medium", "high") else "medium")
    for val, label in [("low", "Low (smallest)"), ("medium", "Medium"), ("high", "High (best quality)")]:
        ctk.CTkRadioButton(qual_frame, text=label, variable=qual_var, value=val).pack(side="left", padx=8)

    progress = ctk.CTkProgressBar(win)
    progress.pack(padx=16, pady=8, fill="x")
    progress.set(0)

    result_label = ctk.CTkLabel(win, text="", font=ctk.CTkFont(size=12))
    result_label.pack(pady=4)

    cancel_flag = threading.Event()

    btn_row = ctk.CTkFrame(win, fg_color="transparent")
    btn_row.pack(padx=16, pady=(4, 12), fill="x")

    def _compress():
        pdf = file_var.get().strip()
        if not pdf or not os.path.isfile(pdf):
            messagebox.showwarning("No file", "Select a valid PDF file.", parent=win)
            return
        out = filedialog.asksaveasfilename(parent=win, title="Save Compressed PDF",
                                           defaultextension=".pdf",
                                           initialfile=Path(pdf).stem + "_compressed.pdf",
                                           filetypes=[("PDF", "*.pdf")])
        if not out:
            return
        cancel_flag.clear()
        compress_btn.configure(state="disabled")
        cancel_btn.pack(side="right", padx=4)
        result_label.configure(text="")
        progress.set(0)

        def _run():
            try:
                from modules.compress import compress_pdf
                win.after(0, lambda: progress.configure(mode="indeterminate"))
                win.after(0, lambda: progress.start())
                stats = compress_pdf(pdf, out, quality=qual_var.get(), cancel_flag=cancel_flag)
                win.after(0, lambda: progress.stop())
                win.after(0, lambda: progress.configure(mode="determinate"))
                win.after(0, lambda: progress.set(1.0))
                orig_mb = stats["original_size"] / (1024 * 1024)
                comp_mb = stats["compressed_size"] / (1024 * 1024)
                msg = (f"{orig_mb:.2f} MB → {comp_mb:.2f} MB  "
                       f"({stats['reduction_pct']}% reduction)\n"
                       f"Images: {stats['images_compressed']}/{stats['images_found']} re-encoded")
                win.after(0, lambda: result_label.configure(text=msg))
                win.after(0, lambda: messagebox.showinfo("Done", f"Saved:\n{out}\n\n{msg}", parent=win))
            except InterruptedError:
                win.after(0, lambda: progress.stop())
                win.after(0, lambda: progress.configure(mode="determinate"))
                win.after(0, lambda: progress.set(0))
                win.after(0, lambda: result_label.configure(text="Cancelled."))
            except Exception as exc:
                win.after(0, lambda: progress.stop())
                win.after(0, lambda: progress.configure(mode="determinate"))
                win.after(0, lambda: progress.set(0))
                win.after(0, lambda: result_label.configure(text=f"Error: {exc}"))
                win.after(0, lambda: messagebox.showerror("Error", str(exc), parent=win))
            finally:
                win.after(0, lambda: compress_btn.configure(state="normal"))
                win.after(0, lambda: cancel_btn.pack_forget())

        threading.Thread(target=_run, daemon=True).start()

    def _cancel():
        cancel_flag.set()

    compress_btn = ctk.CTkButton(btn_row, text="Compress", fg_color="#EF4444",
                                 hover_color="#DC2626", height=38, command=_compress)
    compress_btn.pack(side="left", fill="x", expand=True)

    cancel_btn = ctk.CTkButton(btn_row, text="Cancel", fg_color="#6B7280",
                               hover_color="#4B5563", height=38, width=90, command=_cancel)
