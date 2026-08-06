"""
ui/tools/convert_window.py
Windows for all document conversion tools.
"""
from __future__ import annotations

import os
import threading
from pathlib import Path
from tkinter import filedialog, messagebox

import customtkinter as ctk


# ---------------------------------------------------------------------------
# Shared helper: simple single-file-in / file-out conversion window
# ---------------------------------------------------------------------------

def _conversion_window(
    parent: ctk.CTk,
    *,
    title: str,
    subtitle: str,
    input_label: str,
    input_filetypes: list[tuple[str, str]],
    output_ext: str,
    output_filetypes: list[tuple[str, str]],
    convert_fn_path: str,
    accent: str = "#6366F1",
    accent_hover: str = "#4F46E5",
    extra_options: dict | None = None,
) -> ctk.CTkFrame:
    win = ctk.CTkFrame(parent, fg_color="transparent")

    ctk.CTkLabel(win, text=title, font=ctk.CTkFont(size=18, weight="bold")).pack(pady=(12, 4))
    ctk.CTkLabel(win, text=subtitle, font=ctk.CTkFont(size=12)).pack()

    file_var = ctk.StringVar()
    file_frame = ctk.CTkFrame(win, fg_color="transparent")
    file_frame.pack(padx=16, pady=(12, 4), fill="x")

    ctk.CTkEntry(file_frame, textvariable=file_var,
                 placeholder_text=input_label).pack(side="left", fill="x", expand=True, padx=(0, 6))

    def _browse():
        f = filedialog.askopenfilename(parent=win, title="Select File",
                                       filetypes=input_filetypes)
        if f:
            file_var.set(f)

    ctk.CTkButton(file_frame, text="Browse", width=80, command=_browse).pack(side="right")

    # Drag-and-drop
    from utils.dnd import enable_drop
    enable_drop(file_frame, lambda path: file_var.set(path))

    progress = ctk.CTkProgressBar(win)
    progress.pack(padx=16, pady=8, fill="x")
    progress.set(0)

    status_label = ctk.CTkLabel(win, text="", font=ctk.CTkFont(size=11))
    status_label.pack(pady=4)

    cancel_flag = threading.Event()

    btn_row = ctk.CTkFrame(win, fg_color="transparent")
    btn_row.pack(padx=16, pady=(4, 12), fill="x")

    def _convert():
        src = file_var.get().strip()
        if not src or not os.path.isfile(src):
            messagebox.showwarning("No file", f"Select a valid {input_label.lower()}.", parent=win)
            return

        # ── Concurrency gate ──────────────────────────────────────────
        from utils.task_limiter import check_can_start, acquire, release
        if not check_can_start(win):
            return

        default_name = Path(src).stem + output_ext
        from utils.config import get as cfg_get
        _init_dir = cfg_get("default_output_dir", "") or None
        out = filedialog.asksaveasfilename(parent=win, title="Save As",
                                           initialfile=default_name,
                                           initialdir=_init_dir,
                                           defaultextension=output_ext,
                                           filetypes=output_filetypes)
        if not out:
            return
        cancel_flag.clear()
        convert_btn.configure(state="disabled")
        cancel_btn.pack(side="right", padx=4)
        status_label.configure(text="Converting...")
        progress.set(0)

        def _run():
            acquire()
            try:
                import importlib, inspect
                mod_name, fn_name = convert_fn_path.rsplit(".", 1)
                mod = importlib.import_module(mod_name)
                fn = getattr(mod, fn_name)
                sig = inspect.signature(fn)
                kwargs = {}
                if "cancel_flag" in sig.parameters:
                    kwargs["cancel_flag"] = cancel_flag

                if "progress_cb" in sig.parameters:
                    # Determinate progress
                    def _prog(done, total):
                        if total > 0:
                            win.after(0, lambda: progress.set(done / total))
                            win.after(0, lambda: status_label.configure(
                                text=f"Page {done} / {total}…"))
                    kwargs["progress_cb"] = _prog
                else:
                    win.after(0, lambda: progress.configure(mode="indeterminate"))
                    win.after(0, lambda: progress.start())

                fn(src, out, **kwargs)

                win.after(0, lambda: progress.configure(mode="determinate"))
                win.after(0, lambda: progress.set(1.0))
                win.after(0, lambda: status_label.configure(text=f"Saved: {os.path.basename(out)}"))
                win.after(0, lambda: messagebox.showinfo("Done", f"Saved:\n{out}", parent=win))
            except InterruptedError:
                win.after(0, lambda: progress.configure(mode="determinate"))
                win.after(0, lambda: progress.set(0))
                win.after(0, lambda: status_label.configure(text="Cancelled."))
            except Exception as exc:
                from utils.errors import friendly
                msg = friendly(exc)
                win.after(0, lambda: progress.configure(mode="determinate"))
                win.after(0, lambda: progress.set(0))
                win.after(0, lambda: status_label.configure(text=f"Error: {msg}"))
                win.after(0, lambda: messagebox.showerror("Error", msg, parent=win))
            finally:
                release()
                win.after(0, lambda: convert_btn.configure(state="normal"))
                win.after(0, lambda: cancel_btn.pack_forget())

        threading.Thread(target=_run, daemon=True).start()

    def _cancel():
        cancel_flag.set()

    convert_btn = ctk.CTkButton(btn_row, text="Convert", fg_color=accent,
                                hover_color=accent_hover, height=38, command=_convert)
    convert_btn.pack(side="left", fill="x", expand=True)

    cancel_btn = ctk.CTkButton(btn_row, text="Cancel", fg_color="#6B7280",
                               hover_color="#4B5563", height=38, width=90, command=_cancel)
    return win

# ---------------------------------------------------------------------------
# Public openers
# ---------------------------------------------------------------------------

def open_html_to_pdf_window(parent: ctk.CTk) -> ctk.CTkFrame:
    return _conversion_window(
        parent,
        title="HTML → PDF",
        subtitle="Render an HTML file into a PDF document",
        input_label="Select HTML file...",
        input_filetypes=[("HTML files", "*.html *.htm"), ("All files", "*.*")],
        output_ext=".pdf",
        output_filetypes=[("PDF", "*.pdf")],
        convert_fn_path="modules.convert.html_to_pdf"
    )


def open_pdf_to_docx_window(parent: ctk.CTk) -> ctk.CTkFrame:
    return _conversion_window(
        parent,
        title="PDF → Word",
        subtitle="Extract text and tables from PDF into .docx",
        input_label="Select PDF file...",
        input_filetypes=[("PDF", "*.pdf")],
        output_ext=".docx",
        output_filetypes=[("Word", "*.docx")],
        convert_fn_path="modules.convert.pdf_to_docx"
    )


def open_pdf_to_xlsx_window(parent: ctk.CTk) -> ctk.CTkFrame:
    return _conversion_window(
        parent,
        title="PDF → Excel",
        subtitle="Extract tables from PDF into .xlsx spreadsheet",
        input_label="Select PDF file...",
        input_filetypes=[("PDF", "*.pdf")],
        output_ext=".xlsx",
        output_filetypes=[("Excel", "*.xlsx")],
        convert_fn_path="modules.convert.pdf_to_xlsx"
    )


def open_pdf_to_pptx_window(parent: ctk.CTk) -> ctk.CTkFrame:
    return _conversion_window(
        parent,
        title="PDF → PowerPoint",
        subtitle="Convert PDF pages to PPTX slides (as images)",
        input_label="Select PDF file...",
        input_filetypes=[("PDF", "*.pdf")],
        output_ext=".pptx",
        output_filetypes=[("PowerPoint", "*.pptx")],
        convert_fn_path="modules.convert.pdf_to_pptx",
    )


def open_office_to_pdf_window(parent: ctk.CTk) -> ctk.CTkFrame:
    from utils.office_detect import is_office_available
    from tkinter import messagebox
    ok, msg = is_office_available()
    if not ok:
        messagebox.showwarning(
            "Office → PDF",
            f"{msg}\n\nPlace the LibreOfficePortable folder in the application root directory.",
            parent=parent,
        )
        return ctk.CTkFrame(parent, fg_color="transparent")
    return _conversion_window(
        parent,
        title="Office → PDF",
        subtitle="Convert Word / Excel / PPTX to PDF (LibreOffice)",
        input_label="Select Office file...",
        input_filetypes=[("Office", "*.docx *.doc *.xlsx *.xls *.pptx *.ppt *.rtf *.csv"), ("All", "*.*")],
        output_ext=".pdf",
        output_filetypes=[("PDF", "*.pdf")],
        convert_fn_path="modules.convert.office_to_pdf"
    )
