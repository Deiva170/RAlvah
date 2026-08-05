"""
ui/tools/extras_window.py
Extra PDF utility windows:
  - PDF Metadata editor
  - Add page numbers
  - Password protect / unlock
"""
from __future__ import annotations

import os
import threading
from pathlib import Path
from tkinter import filedialog, messagebox

import customtkinter as ctk

_PDF_FT = [("PDF files", "*.pdf"), ("All files", "*.*")]


def _browse_pdf(var: ctk.StringVar, parent):
    f = filedialog.askopenfilename(parent=parent, title="Select PDF", filetypes=_PDF_FT)
    if f:
        var.set(f)


def _save_pdf(title: str, default: str) -> str:
    return filedialog.asksaveasfilename(title=title, defaultextension=".pdf",
                                        initialfile=default, filetypes=_PDF_FT)


# ---------------------------------------------------------------------------
# Metadata Editor
# ---------------------------------------------------------------------------

def open_metadata_window(parent: ctk.CTk) -> None:
    win = ctk.CTkToplevel(parent)
    win.title("PDF Metadata Editor")
    win.geometry("560x480")
    win.resizable(False, False)
    win.grab_set()

    ctk.CTkLabel(win, text="PDF Metadata Editor",
                 font=ctk.CTkFont(size=18, weight="bold")).pack(pady=(12, 4))
    ctk.CTkLabel(win, text="Read and edit document properties",
                 font=ctk.CTkFont(size=12), text_color="gray").pack()

    file_var = ctk.StringVar()
    row = ctk.CTkFrame(win, fg_color="transparent")
    row.pack(padx=16, pady=(12, 8), fill="x")
    ctk.CTkEntry(row, textvariable=file_var, placeholder_text="Select a PDF…"
                 ).pack(side="left", fill="x", expand=True, padx=(0, 6))
    ctk.CTkButton(row, text="Browse", width=80,
                  command=lambda: _browse_pdf(file_var, win)).pack(side="right")

    # Drag-and-drop
    from utils.dnd import enable_drop
    enable_drop(row, lambda path: file_var.set(path) if path.lower().endswith(".pdf") else None)

    fields = ["Title", "Author", "Subject", "Keywords", "Creator"]
    entries: dict[str, ctk.CTkEntry] = {}

    form = ctk.CTkFrame(win)
    form.pack(padx=16, pady=4, fill="x")
    form.columnconfigure(1, weight=1)
    for i, field in enumerate(fields):
        ctk.CTkLabel(form, text=f"{field}:", width=80, anchor="w",
                     font=ctk.CTkFont(size=12)).grid(row=i, column=0, padx=(10, 6), pady=5, sticky="w")
        e = ctk.CTkEntry(form)
        e.grid(row=i, column=1, padx=(0, 10), pady=5, sticky="ew")
        entries[field] = e

    def _load():
        pdf = file_var.get().strip()
        if not pdf or not os.path.isfile(pdf):
            messagebox.showwarning("Metadata", "Select a valid PDF first.", parent=win)
            return
        try:
            from modules.pdf_ops import get_metadata
            meta = get_metadata(pdf)
            for field in fields:
                e = entries[field]
                e.delete(0, "end")
                e.insert(0, meta.get(field, ""))
        except Exception as exc:
            messagebox.showerror("Error", str(exc), parent=win)

    def _save():
        pdf = file_var.get().strip()
        if not pdf or not os.path.isfile(pdf):
            messagebox.showwarning("Metadata", "Select a valid PDF first.", parent=win)
            return
        out = _save_pdf("Save PDF with updated metadata",
                        Path(pdf).stem + "_meta.pdf")
        if not out:
            return
        meta = {f: entries[f].get().strip() for f in fields if entries[f].get().strip()}
        try:
            from modules.pdf_ops import set_metadata
            set_metadata(pdf, out, meta)
            messagebox.showinfo("Done", f"Saved:\n{out}", parent=win)
        except Exception as exc:
            messagebox.showerror("Error", str(exc), parent=win)

    btn_row = ctk.CTkFrame(win, fg_color="transparent")
    btn_row.pack(padx=16, pady=(8, 14), fill="x")
    ctk.CTkButton(btn_row, text="Load Metadata", width=140, command=_load).pack(side="left", padx=(0, 8))
    ctk.CTkButton(btn_row, text="Save Changes", fg_color="#3B82F6", hover_color="#2563EB",
                  command=_save).pack(side="left")


# ---------------------------------------------------------------------------
# Add Page Numbers
# ---------------------------------------------------------------------------

def open_page_numbers_window(parent: ctk.CTk) -> None:
    win = ctk.CTkToplevel(parent)
    win.title("Add Page Numbers")
    win.geometry("520x400")
    win.resizable(False, False)
    win.grab_set()

    ctk.CTkLabel(win, text="Add Page Numbers",
                 font=ctk.CTkFont(size=18, weight="bold")).pack(pady=(12, 4))
    ctk.CTkLabel(win, text="Stamp page numbers onto every page",
                 font=ctk.CTkFont(size=12), text_color="gray").pack()

    file_var = ctk.StringVar()
    row = ctk.CTkFrame(win, fg_color="transparent")
    row.pack(padx=16, pady=(12, 8), fill="x")
    ctk.CTkEntry(row, textvariable=file_var, placeholder_text="Select a PDF…"
                 ).pack(side="left", fill="x", expand=True, padx=(0, 6))
    ctk.CTkButton(row, text="Browse", width=80,
                  command=lambda: _browse_pdf(file_var, win)).pack(side="right")

    # Drag-and-drop
    from utils.dnd import enable_drop
    enable_drop(row, lambda path: file_var.set(path) if path.lower().endswith(".pdf") else None)

    opt = ctk.CTkFrame(win)
    opt.pack(padx=16, pady=6, fill="x")
    opt.columnconfigure(1, weight=1)
    opt.columnconfigure(3, weight=1)

    ctk.CTkLabel(opt, text="Position:", font=ctk.CTkFont(size=12)
                 ).grid(row=0, column=0, padx=(10, 6), pady=6, sticky="w")
    from utils.config import get as cfg_get
    pos_var = ctk.StringVar(value=cfg_get("page_number_position", "bottom-center"))
    ctk.CTkOptionMenu(opt, variable=pos_var, width=160,
                      values=["bottom-center", "bottom-left", "bottom-right",
                              "top-center", "top-left", "top-right"]
                      ).grid(row=0, column=1, padx=(0, 12), pady=6, sticky="w")

    ctk.CTkLabel(opt, text="Font size:", font=ctk.CTkFont(size=12)
                 ).grid(row=0, column=2, padx=(0, 6), pady=6, sticky="w")
    size_var = ctk.StringVar(value=str(cfg_get("page_number_font_size", 10)))
    ctk.CTkEntry(opt, textvariable=size_var, width=60).grid(row=0, column=3, pady=6, sticky="w")

    ctk.CTkLabel(opt, text="Prefix:", font=ctk.CTkFont(size=12)
                 ).grid(row=1, column=0, padx=(10, 6), pady=6, sticky="w")
    prefix_var = ctk.StringVar(value="")
    ctk.CTkEntry(opt, textvariable=prefix_var, placeholder_text='e.g. "Page "', width=120
                 ).grid(row=1, column=1, pady=6, sticky="w")

    ctk.CTkLabel(opt, text="Suffix:", font=ctk.CTkFont(size=12)
                 ).grid(row=1, column=2, padx=(0, 6), pady=6, sticky="w")
    suffix_var = ctk.StringVar(value="")
    ctk.CTkEntry(opt, textvariable=suffix_var, placeholder_text='e.g. " of N"', width=120
                 ).grid(row=1, column=3, pady=6, sticky="w")

    ctk.CTkLabel(opt, text="Start at:", font=ctk.CTkFont(size=12)
                 ).grid(row=2, column=0, padx=(10, 6), pady=6, sticky="w")
    start_var = ctk.StringVar(value="1")
    ctk.CTkEntry(opt, textvariable=start_var, width=60).grid(row=2, column=1, pady=6, sticky="w")

    status_lbl = ctk.CTkLabel(win, text="", font=ctk.CTkFont(size=11))
    status_lbl.pack(pady=4)

    def _run():
        pdf = file_var.get().strip()
        if not pdf or not os.path.isfile(pdf):
            messagebox.showwarning("Page Numbers", "Select a valid PDF.", parent=win)
            return
        out = _save_pdf("Save PDF with page numbers", Path(pdf).stem + "_numbered.pdf")
        if not out:
            return
        try:
            fs = int(size_var.get().strip() or "10")
            st = int(start_var.get().strip() or "1")
        except ValueError:
            messagebox.showerror("Error", "Font size and start must be integers.", parent=win)
            return
        run_btn.configure(state="disabled")
        status_lbl.configure(text="Adding page numbers…")

        def _worker():
            try:
                from modules.pdf_ops import add_page_numbers
                add_page_numbers(pdf, out, position=pos_var.get(),
                                 font_size=fs, prefix=prefix_var.get(),
                                 suffix=suffix_var.get(), start=st)
                win.after(0, lambda: status_lbl.configure(text=f"Saved: {Path(out).name}"))
                win.after(0, lambda: messagebox.showinfo("Done", f"Saved:\n{out}", parent=win))
            except Exception as exc:
                win.after(0, lambda: status_lbl.configure(text=f"Error: {exc}"))
                win.after(0, lambda: messagebox.showerror("Error", str(exc), parent=win))
            finally:
                win.after(0, lambda: run_btn.configure(state="normal"))

        threading.Thread(target=_worker, daemon=True).start()

    run_btn = ctk.CTkButton(win, text="▶  Add Page Numbers", fg_color="#3B82F6",
                            hover_color="#2563EB", height=36, command=_run)
    run_btn.pack(padx=16, pady=(4, 14), fill="x")


# ---------------------------------------------------------------------------
# Password Protect / Unlock
# ---------------------------------------------------------------------------

def open_password_window(parent: ctk.CTk) -> None:
    win = ctk.CTkToplevel(parent)
    win.title("PDF Password")
    win.geometry("500x400")
    win.resizable(False, False)
    win.grab_set()

    ctk.CTkLabel(win, text="PDF Password",
                 font=ctk.CTkFont(size=18, weight="bold")).pack(pady=(12, 4))

    mode_var = ctk.StringVar(value="protect")
    tab = ctk.CTkTabview(win)
    tab.pack(padx=16, pady=8, fill="both", expand=True)
    tab.add("🔒  Protect")
    tab.add("🔓  Unlock")

    # ── Protect tab ──────────────────────────────────────────────────
    prot = tab.tab("🔒  Protect")
    prot.columnconfigure(0, weight=1)

    pf_var = ctk.StringVar()
    pr = ctk.CTkFrame(prot, fg_color="transparent")
    pr.pack(padx=10, pady=(10, 6), fill="x")
    ctk.CTkEntry(pr, textvariable=pf_var, placeholder_text="Select PDF…"
                 ).pack(side="left", fill="x", expand=True, padx=(0, 6))
    ctk.CTkButton(pr, text="Browse", width=80,
                  command=lambda: _browse_pdf(pf_var, win)).pack(side="right")

    from utils.dnd import enable_drop
    enable_drop(pr, lambda path: pf_var.set(path) if path.lower().endswith(".pdf") else None)

    ctk.CTkLabel(prot, text="User password (required to open):",
                 font=ctk.CTkFont(size=12), anchor="w").pack(padx=10, pady=(8, 2), fill="x")
    user_pw = ctk.CTkEntry(prot, show="●")
    user_pw.pack(padx=10, fill="x")

    ctk.CTkLabel(prot, text="Owner password (optional — for editing permissions):",
                 font=ctk.CTkFont(size=12), anchor="w").pack(padx=10, pady=(8, 2), fill="x")
    owner_pw = ctk.CTkEntry(prot, show="●", placeholder_text="Leave blank to use user password")
    owner_pw.pack(padx=10, fill="x")

    prot_status = ctk.CTkLabel(prot, text="", font=ctk.CTkFont(size=11))
    prot_status.pack(pady=4)

    def _protect():
        pdf = pf_var.get().strip()
        if not pdf or not os.path.isfile(pdf):
            messagebox.showwarning("Password", "Select a valid PDF.", parent=win)
            return
        pw = user_pw.get()
        if not pw:
            messagebox.showwarning("Password", "Enter a user password.", parent=win)
            return
        out = _save_pdf("Save protected PDF", Path(pdf).stem + "_protected.pdf")
        if not out:
            return
        try:
            from modules.pdf_ops import encrypt_pdf
            ow = owner_pw.get().strip() or None
            encrypt_pdf(pdf, out, user_password=pw, owner_password=ow)
            prot_status.configure(text=f"Saved: {Path(out).name}")
            messagebox.showinfo("Done", f"Protected PDF saved:\n{out}", parent=win)
        except Exception as exc:
            prot_status.configure(text=f"Error: {exc}")
            messagebox.showerror("Error", str(exc), parent=win)

    ctk.CTkButton(prot, text="🔒  Protect PDF", fg_color="#EF4444", hover_color="#DC2626",
                  command=_protect).pack(padx=10, pady=(4, 10), fill="x")

    # ── Unlock tab ───────────────────────────────────────────────────
    unlk = tab.tab("🔓  Unlock")
    unlk.columnconfigure(0, weight=1)

    uf_var = ctk.StringVar()
    ur = ctk.CTkFrame(unlk, fg_color="transparent")
    ur.pack(padx=10, pady=(10, 6), fill="x")
    ctk.CTkEntry(ur, textvariable=uf_var, placeholder_text="Select encrypted PDF…"
                 ).pack(side="left", fill="x", expand=True, padx=(0, 6))
    ctk.CTkButton(ur, text="Browse", width=80,
                  command=lambda: _browse_pdf(uf_var, win)).pack(side="right")

    enable_drop(ur, lambda path: uf_var.set(path) if path.lower().endswith(".pdf") else None)

    ctk.CTkLabel(unlk, text="Password:", font=ctk.CTkFont(size=12), anchor="w"
                 ).pack(padx=10, pady=(10, 2), fill="x")
    unlk_pw = ctk.CTkEntry(unlk, show="●")
    unlk_pw.pack(padx=10, fill="x")

    unlk_status = ctk.CTkLabel(unlk, text="", font=ctk.CTkFont(size=11))
    unlk_status.pack(pady=4)

    def _unlock():
        pdf = uf_var.get().strip()
        if not pdf or not os.path.isfile(pdf):
            messagebox.showwarning("Password", "Select a valid PDF.", parent=win)
            return
        pw = unlk_pw.get()
        if not pw:
            messagebox.showwarning("Password", "Enter the password.", parent=win)
            return
        out = _save_pdf("Save unlocked PDF", Path(pdf).stem + "_unlocked.pdf")
        if not out:
            return
        try:
            from modules.pdf_ops import decrypt_pdf
            decrypt_pdf(pdf, out, pw)
            unlk_status.configure(text=f"Saved: {Path(out).name}")
            messagebox.showinfo("Done", f"Unlocked PDF saved:\n{out}", parent=win)
        except ValueError as exc:
            unlk_status.configure(text=str(exc))
            messagebox.showerror("Wrong Password", str(exc), parent=win)
        except Exception as exc:
            unlk_status.configure(text=f"Error: {exc}")
            messagebox.showerror("Error", str(exc), parent=win)

    ctk.CTkButton(unlk, text="🔓  Remove Password", fg_color="#10B981", hover_color="#059669",
                  command=_unlock).pack(padx=10, pady=(4, 10), fill="x")
