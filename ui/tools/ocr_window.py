"""
ui/tools/ocr_window.py
OCR tool window — Flash and Precise modes.

Features:
  - Background-threaded OCR (GUI never freezes)
  - Cancel button with thread-safe flag
  - Export: copy, .txt, text PDF, searchable PDF
"""
from __future__ import annotations

import threading
from pathlib import Path
from tkinter import filedialog, messagebox

import customtkinter as ctk


_IMAGE_EXTS = ("*.jpg", "*.jpeg", "*.png", "*.bmp", "*.tiff", "*.tif", "*.webp")
_FILETYPES = [
    ("Images & PDFs", " ".join(_IMAGE_EXTS) + " *.pdf"),
    ("PDF files", "*.pdf"),
    ("Image files", " ".join(_IMAGE_EXTS)),
    ("All files", "*.*"),
]

_MODE_DESC = {
    "flash": "Flash — Best for clean, digital documents. Fast direct pass-through to the OCR engine.",
    "precise": (
        "Precise — Pre-processes the image (denoise, adaptive binarize, deskew) "
        "before OCR. Slower but significantly more accurate on degraded or scanned documents."
    ),
}


class OCRWindow(ctk.CTkFrame):

    def __init__(self, parent):
        super().__init__(parent, fg_color="transparent")

        self._source_path: Path | None = None
        self._running = False
        self._cancel_requested = False
        self._raw_pages: list = []

        self._build_ui()

    # ------------------------------------------------------------------
    # Layout
    # ------------------------------------------------------------------

    def _build_ui(self):
        self.columnconfigure(0, weight=1)
        self.rowconfigure(3, weight=1)

        # ── Row 0: Title bar ──────────────────────────────────────────
        pass

        # ── Row 1: header_frame — mode selector + description ─────────
        header_frame = ctk.CTkFrame(self, fg_color="transparent")
        header_frame.grid(row=1, column=0, padx=16, pady=(10, 0), sticky="ew")
        header_frame.columnconfigure(1, weight=1)

        ctk.CTkLabel(header_frame, text="Mode:",
                     font=ctk.CTkFont(size=12)).grid(row=0, column=0, padx=(0, 8), sticky="w")
        self._mode_var = ctk.StringVar(value="flash")
        self._mode_seg = ctk.CTkSegmentedButton(
            header_frame, values=["Flash", "Precise"],
            variable=self._mode_var, command=self._on_mode_change,
        )
        self._mode_seg.grid(row=0, column=1, sticky="w")

        self._mode_desc = ctk.CTkLabel(
            header_frame, text=_MODE_DESC["flash"],
            font=ctk.CTkFont(size=11), text_color="gray",
            anchor="w", justify="left", wraplength=580,
        )
        self._mode_desc.grid(row=1, column=0, columnspan=2, pady=(6, 0), sticky="ew")

        # ── Row 2: action_frame — file picker + run/cancel ────────────
        action_frame = ctk.CTkFrame(self, fg_color="transparent")
        action_frame.grid(row=2, column=0, padx=16, pady=(10, 0), sticky="ew")
        action_frame.columnconfigure(1, weight=1)

        self._file_btn = ctk.CTkButton(
            action_frame, text="Open File", width=150, command=self._pick_file,
        )
        self._file_btn.grid(row=0, column=0, padx=(0, 12))

        self._file_label = ctk.CTkLabel(
            action_frame, text="No file selected",
            font=ctk.CTkFont(size=12), text_color="gray", anchor="w",
        )
        self._file_label.grid(row=0, column=1, sticky="ew")

        self._run_btn = ctk.CTkButton(
            action_frame, text="Run OCR", width=120,
            state="disabled", command=self._run_ocr,
        )
        self._run_btn.grid(row=0, column=2, padx=(10, 6))

        self._cancel_btn = ctk.CTkButton(
            action_frame, text="Cancel", width=100,
            fg_color="#DC2626", hover_color="#B91C1C",
            state="disabled", command=self._request_cancel,
        )
        self._cancel_btn.grid(row=0, column=3)

        # ── Row 3: Scrollable text output ─────────────────────────────
        output_frame = ctk.CTkFrame(self, corner_radius=8)
        output_frame.grid(row=3, column=0, padx=16, pady=(10, 0), sticky="nsew")
        output_frame.columnconfigure(0, weight=1)
        output_frame.rowconfigure(0, weight=1)

        self._text_box = ctk.CTkTextbox(
            output_frame, font=ctk.CTkFont(family="Consolas", size=12),
            corner_radius=8, wrap="word", state="disabled",
        )
        self._text_box.grid(row=0, column=0, sticky="nsew", padx=2, pady=2)

        # Drag-and-drop — accept files on the text output area
        from utils.dnd import enable_drop
        enable_drop(output_frame, self._on_file_drop)

        # ── Row 4: Page counter + Progress bar ───────────────────────
        progress_frame = ctk.CTkFrame(self, fg_color="transparent")
        progress_frame.grid(row=4, column=0, padx=16, pady=(8, 0), sticky="ew")
        progress_frame.columnconfigure(0, weight=1)

        self._progress = ctk.CTkProgressBar(progress_frame, mode="determinate")
        self._progress.set(0)
        self._progress.grid(row=0, column=0, sticky="ew", padx=(0, 10))

        self._page_counter_var = ctk.StringVar(value="")
        self._page_counter_lbl = ctk.CTkLabel(
            progress_frame, textvariable=self._page_counter_var,
            font=ctk.CTkFont(size=13, weight="bold"),
            text_color=("#3B82F6", "#60A5FA"),
            width=120, anchor="e",
        )
        self._page_counter_lbl.grid(row=0, column=1, sticky="e")

        # ── Row 5: Status label ───────────────────────────────────────
        self._status_var = ctk.StringVar(value="Ready — open a file to begin.")
        ctk.CTkLabel(
            self, textvariable=self._status_var,
            font=ctk.CTkFont(size=11), text_color="gray", anchor="w",
        ).grid(row=5, column=0, padx=20, pady=(3, 0), sticky="w")

        # ── Row 6: Export buttons ─────────────────────────────────────
        btn_row = ctk.CTkFrame(self, fg_color="transparent")
        btn_row.grid(row=6, column=0, padx=16, pady=12, sticky="ew")
        btn_row.columnconfigure(0, weight=1)

        self._copy_btn = ctk.CTkButton(
            btn_row, text="Copy", width=90,
            fg_color="transparent", border_width=1,
            state="disabled", command=self._copy_text,
        )
        self._copy_btn.grid(row=0, column=1, padx=(0, 6))

        self._save_txt_btn = ctk.CTkButton(
            btn_row, text="Save .txt", width=110,
            fg_color="transparent", border_width=1,
            state="disabled", command=self._save_text,
        )
        self._save_txt_btn.grid(row=0, column=2, padx=(0, 6))

        self._save_pdf_btn = ctk.CTkButton(
            btn_row, text="Save PDF", width=110,
            fg_color="transparent", border_width=1,
            state="disabled", command=self._save_pdf,
        )
        self._save_pdf_btn.grid(row=0, column=3, padx=(0, 6))

        self._save_search_btn = ctk.CTkButton(
            btn_row, text="Searchable PDF", width=150,
            fg_color="transparent", border_width=1,
            state="disabled", command=self._save_searchable_pdf,
        )
        self._save_search_btn.grid(row=0, column=4)

    # ------------------------------------------------------------------
    # Event handlers
    # ------------------------------------------------------------------

    def _on_file_drop(self, path: str):
        """Handle a drag-and-dropped file."""
        self._source_path = Path(path)
        self._file_label.configure(text=self._source_path.name, text_color=("gray10", "gray90"))
        self._run_btn.configure(state="normal")
        self._status_var.set(f"File loaded (dropped): {self._source_path.name}")
        self._clear_output()

    def _pick_file(self):
        path = filedialog.askopenfilename(title="Select an image or PDF", filetypes=_FILETYPES)
        if not path:
            return
        self._source_path = Path(path)
        self._file_label.configure(text=self._source_path.name, text_color=("gray10", "gray90"))
        self._run_btn.configure(state="normal")
        self._status_var.set(f"File loaded: {self._source_path.name}")
        self._clear_output()

    def _on_mode_change(self, value: str):
        key = "flash" if "Flash" in value else "precise"
        self._mode_var.set(key)
        self._mode_desc.configure(text=_MODE_DESC[key])

    def _run_ocr(self):
        if not self._source_path or self._running:
            return

        # ── Concurrency gate ──────────────────────────────────────────
        from utils.task_limiter import check_can_start
        if not check_can_start(self):
            return

        self._running = True
        self._cancel_requested = False
        self._raw_pages = []
        self._set_ui_busy(True)
        self._clear_output()
        self._progress.set(0)
        self._status_var.set("Initialising OCR engine…")

        from utils.task_limiter import acquire
        acquire()

        threading.Thread(
            target=self._ocr_worker,
            args=(self._source_path, self._mode_var.get()),
            daemon=True,
        ).start()

    def _request_cancel(self):
        self._cancel_requested = True
        self._status_var.set("Cancelling… waiting for current page to finish.")
        self._cancel_btn.configure(state="disabled")

    def _ocr_worker(self, path: Path, mode: str):
        try:
            from modules.ocr import flash_ocr_ex, precise_ocr_ex, get_active_provider

            self.after(0, self._status_var.set,
                       "Loading OCR engine — first run downloads model weights…")

            def progress_cb(current: int, total: int):
                frac = current / total if total > 0 else 0
                self.after(0, self._progress.set, frac)
                if current < total:
                    page_text = f"Page {current + 1} of {total}"
                    self.after(0, self._page_counter_var.set, page_text)
                    self.after(0, self._status_var.set,
                               f"Processing page {current + 1} of {total}…")
                else:
                    self.after(0, self._page_counter_var.set, f"Done — {total} pages")
                    self.after(0, self._status_var.set, "Finalising…")

            cancel_fn = lambda: self._cancel_requested

            if mode == "flash":
                text, raw_pages = flash_ocr_ex(path, progress_cb=progress_cb, cancel_flag=cancel_fn)
            else:
                text, raw_pages = precise_ocr_ex(path, progress_cb=progress_cb, cancel_flag=cancel_fn)

            provider = get_active_provider()
            self.after(0, self._on_ocr_done, text, raw_pages, provider)

        except InterruptedError:
            self.after(0, self._on_ocr_cancelled)
        except Exception as exc:
            self.after(0, self._on_ocr_error, str(exc))
        finally:
            from utils.task_limiter import release
            release()

    def _on_ocr_done(self, text: str, raw_pages: list, provider: str):
        self._running = False
        self._raw_pages = raw_pages
        self._set_ui_busy(False)
        self._progress.set(1.0)

        if text.strip():
            self._set_text(text)
            chars = len(text)
            lines = text.count("\n") + 1
            self._status_var.set(f"Done — {lines} lines, {chars:,} chars.  Engine: {provider}")
            for btn in (self._copy_btn, self._save_txt_btn, self._save_pdf_btn, self._save_search_btn):
                btn.configure(state="normal")
        else:
            self._status_var.set(f"OCR complete — no text detected.  Engine: {provider}")

    def _on_ocr_cancelled(self):
        self._running = False
        self._cancel_requested = False
        self._set_ui_busy(False)
        self._progress.set(0)
        self._status_var.set("OCR cancelled.")

    def _on_ocr_error(self, error: str):
        self._running = False
        self._set_ui_busy(False)
        self._progress.set(0)
        self._status_var.set(f"Error: {error}")
        messagebox.showerror("OCR Error", error, parent=self)

    # ------------------------------------------------------------------
    # Output helpers
    # ------------------------------------------------------------------

    def _clear_output(self):
        self._text_box.configure(state="normal")
        self._text_box.delete("1.0", "end")
        self._text_box.configure(state="disabled")
        for btn in (self._copy_btn, self._save_txt_btn, self._save_pdf_btn, self._save_search_btn):
            btn.configure(state="disabled")

    def _set_text(self, text: str):
        self._text_box.configure(state="normal")
        self._text_box.delete("1.0", "end")
        self._text_box.insert("1.0", text)
        self._text_box.configure(state="disabled")

    def _get_text(self) -> str:
        self._text_box.configure(state="normal")
        content = self._text_box.get("1.0", "end-1c")
        self._text_box.configure(state="disabled")
        return content

    def _copy_text(self):
        self.clipboard_clear()
        self.clipboard_append(self._get_text())
        self._status_var.set("Text copied to clipboard.")

    def _save_text(self):
        default = (self._source_path.stem + "_ocr.txt") if self._source_path else "ocr_output.txt"
        dest = filedialog.asksaveasfilename(
            title="Save OCR text", defaultextension=".txt",
            initialfile=default, filetypes=[("Text files", "*.txt"), ("All files", "*.*")],
        )
        if not dest:
            return
        Path(dest).write_text(self._get_text(), encoding="utf-8")
        self._status_var.set(f"Saved: {Path(dest).name}")

    def _save_pdf(self):
        default = (self._source_path.stem + "_ocr.pdf") if self._source_path else "ocr_output.pdf"
        dest = filedialog.asksaveasfilename(
            title="Save OCR result as PDF", defaultextension=".pdf",
            initialfile=default, filetypes=[("PDF files", "*.pdf"), ("All files", "*.*")],
        )
        if not dest:
            return
        self._status_var.set("Generating PDF…")
        self.update_idletasks()
        try:
            from modules.ocr_pdf import save_text_pdf
            save_text_pdf(self._get_text(), dest)
            self._status_var.set(f"PDF saved: {Path(dest).name}")
        except Exception as exc:
            messagebox.showerror("PDF Export Error", str(exc), parent=self)
            self._status_var.set("PDF export failed.")

    def _save_searchable_pdf(self):
        if not self._raw_pages:
            messagebox.showwarning("No OCR Data", "Run OCR first.", parent=self)
            return
        default = (self._source_path.stem + "_searchable.pdf") if self._source_path else "searchable.pdf"
        dest = filedialog.asksaveasfilename(
            title="Save Searchable PDF", defaultextension=".pdf",
            initialfile=default, filetypes=[("PDF files", "*.pdf"), ("All files", "*.*")],
        )
        if not dest:
            return
        self._status_var.set("Building searchable PDF…")
        self.update_idletasks()
        try:
            from modules.ocr_pdf import save_searchable_pdf
            save_searchable_pdf(self._raw_pages, dest)
            self._status_var.set(f"Searchable PDF saved: {Path(dest).name}")
        except Exception as exc:
            messagebox.showerror("Searchable PDF Error", str(exc), parent=self)
            self._status_var.set("Searchable PDF export failed.")

    def _set_ui_busy(self, busy: bool):
        state = "disabled" if busy else "normal"
        self._run_btn.configure(state=state)
        self._file_btn.configure(state=state)
        self._mode_seg.configure(state=state)
        self._cancel_btn.configure(state="normal" if busy else "disabled")


def open_ocr_window(parent: ctk.CTk) -> ctk.CTkFrame:
    return OCRWindow(parent)



# ---------------------------------------------------------------------------
# Batch OCR window
# ---------------------------------------------------------------------------

class BatchOCRWindow(ctk.CTkFrame):
    """
    Process an entire folder of images / PDFs and save results to a chosen
    output folder.  Supports both Flash and Precise modes and all three
    export formats (txt / text-PDF / searchable-PDF).
    """

    def __init__(self, parent):
        super().__init__(parent, fg_color="transparent")

        self._running = False
        self._cancel = threading.Event()
        self._build()

    def _build(self):
        ctk.CTkLabel(self, text="Batch OCR", font=ctk.CTkFont(size=18, weight="bold")
                     ).pack(pady=(14, 2))
        ctk.CTkLabel(self, text="Process every image / PDF in a folder",
                     font=ctk.CTkFont(size=12), text_color="gray").pack()

        # Input folder
        row = ctk.CTkFrame(self, fg_color="transparent")
        row.pack(padx=16, pady=(14, 4), fill="x")
        ctk.CTkLabel(row, text="Input folder:", width=100, anchor="w").pack(side="left")
        self._in_var = ctk.StringVar()
        self._in_entry = ctk.CTkEntry(row, textvariable=self._in_var, placeholder_text="Choose input folder…")
        self._in_entry.pack(side="left", fill="x", expand=True, padx=(0, 6))
        ctk.CTkButton(row, text="Browse", width=80, command=self._pick_in).pack(side="right")

        # Drag-and-drop on input folder entry
        from utils.dnd import enable_drop
        enable_drop(self._in_entry, lambda p: self._in_var.set(str(Path(p).parent) if Path(p).is_file() else p))

        # Output folder
        row2 = ctk.CTkFrame(self, fg_color="transparent")
        row2.pack(padx=16, pady=4, fill="x")
        ctk.CTkLabel(row2, text="Output folder:", width=100, anchor="w").pack(side="left")
        self._out_var = ctk.StringVar()
        ctk.CTkEntry(row2, textvariable=self._out_var, placeholder_text="Choose output folder…"
                     ).pack(side="left", fill="x", expand=True, padx=(0, 6))
        ctk.CTkButton(row2, text="Browse", width=80, command=self._pick_out).pack(side="right")

        # Options row
        opt = ctk.CTkFrame(self, fg_color="transparent")
        opt.pack(padx=16, pady=8, fill="x")
        ctk.CTkLabel(opt, text="Mode:", anchor="w").pack(side="left")
        self._mode_var = ctk.StringVar(value="flash")
        ctk.CTkOptionMenu(opt, variable=self._mode_var, values=["flash", "precise"],
                          width=110).pack(side="left", padx=(4, 16))
        ctk.CTkLabel(opt, text="Export as:", anchor="w").pack(side="left")
        self._fmt_var = ctk.StringVar(value="txt")
        ctk.CTkOptionMenu(opt, variable=self._fmt_var,
                          values=["txt", "text-pdf", "searchable-pdf"],
                          width=140).pack(side="left", padx=(4, 0))

        # Log box
        self._log = ctk.CTkTextbox(self, height=180, font=ctk.CTkFont(family="Consolas", size=10),
                                   state="disabled")
        self._log.pack(padx=16, pady=(4, 4), fill="both", expand=True)

        # Progress + file counter + status
        prog_frame = ctk.CTkFrame(self, fg_color="transparent")
        prog_frame.pack(padx=16, pady=4, fill="x")
        prog_frame.columnconfigure(0, weight=1)

        self._progress = ctk.CTkProgressBar(prog_frame)
        self._progress.set(0)
        self._progress.grid(row=0, column=0, sticky="ew", padx=(0, 10))

        self._file_counter_var = ctk.StringVar(value="")
        ctk.CTkLabel(
            prog_frame, textvariable=self._file_counter_var,
            font=ctk.CTkFont(size=13, weight="bold"),
            text_color=("#3B82F6", "#60A5FA"),
            width=140, anchor="e",
        ).grid(row=0, column=1, sticky="e")

        self._status_var = ctk.StringVar(value="Ready.")
        ctk.CTkLabel(self, textvariable=self._status_var, font=ctk.CTkFont(size=11),
                     text_color="gray", anchor="w").pack(padx=16, fill="x")

        # Buttons
        btn_row = ctk.CTkFrame(self, fg_color="transparent")
        btn_row.pack(padx=16, pady=(4, 14), fill="x")

        self._run_btn = ctk.CTkButton(btn_row, text="Start Batch OCR",
                                      fg_color="#3B82F6", hover_color="#2563EB",
                                      height=36, command=self._run)
        self._run_btn.pack(side="left", fill="x", expand=True)
        self._cancel_btn = ctk.CTkButton(btn_row, text="Cancel", width=90,
                                         fg_color="#EF4444", hover_color="#DC2626",
                                         height=36, state="disabled", command=self._do_cancel)
        self._cancel_btn.pack(side="right", padx=(6, 0))

    def _pick_in(self):
        d = filedialog.askdirectory(parent=self, title="Input folder")
        if d:
            self._in_var.set(d)

    def _pick_out(self):
        d = filedialog.askdirectory(parent=self, title="Output folder")
        if d:
            self._out_var.set(d)

    def _log_line(self, msg: str):
        self._log.configure(state="normal")
        self._log.insert("end", msg + "\n")
        self._log.see("end")
        self._log.configure(state="disabled")

    def _run(self):
        import os
        in_dir = self._in_var.get().strip()
        out_dir = self._out_var.get().strip()
        if not in_dir or not os.path.isdir(in_dir):
            messagebox.showwarning("Batch OCR", "Choose a valid input folder.", parent=self)
            return
        if not out_dir:
            messagebox.showwarning("Batch OCR", "Choose an output folder.", parent=self)
            return

        self._cancel.clear()
        self._run_btn.configure(state="disabled")
        self._cancel_btn.configure(state="normal")
        self._progress.set(0)
        self._status_var.set("Scanning folder…")

        # ── Concurrency gate ──────────────────────────────────────────
        from utils.task_limiter import check_can_start, acquire
        if not check_can_start(self):
            self._run_btn.configure(state="normal")
            self._cancel_btn.configure(state="disabled")
            return
        acquire()

        threading.Thread(target=self._worker, args=(in_dir, out_dir), daemon=True).start()

    def _do_cancel(self):
        self._cancel.set()
        self._status_var.set("Cancelling…")

    def _worker(self, in_dir: str, out_dir: str):
        import os
        from pathlib import Path as P

        exts = {".jpg", ".jpeg", ".png", ".bmp", ".tiff", ".tif", ".webp", ".pdf"}
        files = [P(in_dir) / f for f in os.listdir(in_dir)
                 if P(f).suffix.lower() in exts]
        files.sort()

        if not files:
            self.after(0, messagebox.showinfo, "Batch OCR", "No supported files found in that folder.")
            self.after(0, self._reset_ui)
            return

        total = len(files)
        mode = self._mode_var.get()
        fmt = self._fmt_var.get()
        out_p = P(out_dir)
        out_p.mkdir(parents=True, exist_ok=True)

        from modules.ocr import flash_ocr_ex, precise_ocr_ex
        ocr_fn = flash_ocr_ex if mode == "flash" else precise_ocr_ex

        done = 0
        errors = 0

        for i, fpath in enumerate(files):
            if self._cancel.is_set():
                self.after(0, self._log_line, "— Cancelled by user.")
                break

            self.after(0, self._log_line, f"[{i+1}/{total}] {fpath.name}…")
            self.after(0, self._status_var.set, f"Processing {fpath.name}")
            self.after(0, self._file_counter_var.set, f"File {i+1} of {total}")
            self.after(0, self._progress.set, i / total)

            try:
                cancel_callable = self._cancel.is_set
                text, raw_pages = ocr_fn(str(fpath), cancel_flag=cancel_callable)

                stem = fpath.stem
                if fmt == "txt":
                    out_file = out_p / f"{stem}.txt"
                    out_file.write_text(text, encoding="utf-8")
                elif fmt == "text-pdf":
                    out_file = out_p / f"{stem}_ocr.pdf"
                    from modules.ocr_pdf import save_text_pdf
                    save_text_pdf(text, str(out_file))
                else:
                    out_file = out_p / f"{stem}_searchable.pdf"
                    from modules.ocr_pdf import save_searchable_pdf
                    save_searchable_pdf(raw_pages, str(out_file))

                done += 1
                self.after(0, self._log_line, f"  ✓ Saved {out_file.name}")

            except InterruptedError:
                self.after(0, self._log_line, "  — Interrupted.")
                break
            except Exception as exc:
                errors += 1
                self.after(0, self._log_line, f"  ✗ Error: {exc}")

        self.after(0, self._progress.set, 1.0)
        self.after(0, self._file_counter_var.set, f"Done — {done}/{total} files")
        summary = f"Done: {done} file(s) processed, {errors} error(s)."
        self.after(0, self._log_line, f"\n{summary}")
        self.after(0, self._status_var.set, summary)
        self.after(0, self._reset_ui)

        from utils.task_limiter import release
        release()

    def _reset_ui(self):
        self._run_btn.configure(state="normal")
        self._cancel_btn.configure(state="disabled")


def open_batch_ocr_window(parent: ctk.CTk) -> ctk.CTkFrame:
    return BatchOCRWindow(parent)
