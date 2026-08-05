"""
ui/tools/batch_window.py
Batch processing — apply compress / rotate / convert to a folder of PDFs.
"""
from __future__ import annotations

import os
import threading
from pathlib import Path
from tkinter import filedialog, messagebox

import customtkinter as ctk


def open_batch_window(parent: ctk.CTk) -> None:
    win = ctk.CTkToplevel(parent)
    win.title("AlvaPDF — Batch Process")
    win.geometry("680x560")
    win.minsize(560, 460)
    win.grab_set()

    ctk.CTkLabel(win, text="Batch Process",
                 font=ctk.CTkFont(size=18, weight="bold")).pack(pady=(14, 2))
    ctk.CTkLabel(win, text="Apply an operation to every PDF in a folder",
                 font=ctk.CTkFont(size=12), text_color="gray").pack()

    # ── Folders ──────────────────────────────────────────────────────
    dir_frame = ctk.CTkFrame(win, fg_color="transparent")
    dir_frame.pack(padx=16, pady=(14, 4), fill="x")
    dir_frame.columnconfigure(1, weight=1)

    for i, (lbl, attr) in enumerate([("Input folder:", "_in_var"), ("Output folder:", "_out_var")]):
        ctk.CTkLabel(dir_frame, text=lbl, width=110, anchor="w",
                     font=ctk.CTkFont(size=12)).grid(row=i, column=0, padx=(0, 8), pady=4, sticky="w")
        var = ctk.StringVar()
        setattr(win, attr, var)
        ctk.CTkEntry(dir_frame, textvariable=var,
                     placeholder_text=f"Choose {lbl.rstrip(':')}…"
                     ).grid(row=i, column=1, sticky="ew", pady=4)
        btn_lbl = "Browse"
        ctk.CTkButton(dir_frame, text=btn_lbl, width=80,
                      command=lambda v=var: v.set(filedialog.askdirectory(parent=win) or v.get())
                      ).grid(row=i, column=2, padx=(6, 0), pady=4)

    # Drag-and-drop on input folder
    from utils.dnd import enable_drop
    def _on_batch_drop(path: str):
        from pathlib import Path as P
        p = P(path)
        win._in_var.set(str(p.parent) if p.is_file() else str(p))
    enable_drop(dir_frame, _on_batch_drop)
    # ── Operation ────────────────────────────────────────────────────
    op_frame = ctk.CTkFrame(win)
    op_frame.pack(padx=16, pady=8, fill="x")
    op_frame.columnconfigure(1, weight=1)

    ctk.CTkLabel(op_frame, text="Operation:", font=ctk.CTkFont(size=12), anchor="w"
                 ).grid(row=0, column=0, padx=(10, 8), pady=8, sticky="w")
    op_var = ctk.StringVar(value="compress")
    op_menu = ctk.CTkOptionMenu(op_frame, variable=op_var, width=200,
                                 values=["compress", "rotate 90°", "rotate 180°", "rotate 270°",
                                         "pdf → images (png)", "pdf → images (jpg)",
                                         "add page numbers", "pdf → pptx"],
                                 command=lambda _: None)
    op_menu.grid(row=0, column=1, padx=(0, 10), pady=8, sticky="w")

    ctk.CTkLabel(op_frame, text="Quality (compress):", font=ctk.CTkFont(size=12), anchor="w"
                 ).grid(row=1, column=0, padx=(10, 8), pady=(0, 8), sticky="w")
    qual_var = ctk.StringVar(value="medium")
    ctk.CTkOptionMenu(op_frame, variable=qual_var, values=["low", "medium", "high"],
                      width=120).grid(row=1, column=1, padx=(0, 10), pady=(0, 8), sticky="w")

    # ── Log ──────────────────────────────────────────────────────────
    log = ctk.CTkTextbox(win, height=200, font=ctk.CTkFont(family="Consolas", size=10),
                         state="disabled")
    log.pack(padx=16, pady=(4, 4), fill="both", expand=True)

    progress = ctk.CTkProgressBar(win)
    progress.set(0)
    progress.pack(padx=16, pady=4, fill="x")

    status_var = ctk.StringVar(value="Ready.")
    ctk.CTkLabel(win, textvariable=status_var, font=ctk.CTkFont(size=11),
                 text_color="gray", anchor="w").pack(padx=16, fill="x")

    cancel_flag = threading.Event()

    def _log(msg: str):
        log.configure(state="normal")
        log.insert("end", msg + "\n")
        log.see("end")
        log.configure(state="disabled")

    def _run():
        in_dir = win._in_var.get().strip()
        out_dir = win._out_var.get().strip()
        if not in_dir or not os.path.isdir(in_dir):
            messagebox.showwarning("Batch", "Choose a valid input folder.", parent=win)
            return
        if not out_dir:
            messagebox.showwarning("Batch", "Choose an output folder.", parent=win)
            return
        cancel_flag.clear()
        run_btn.configure(state="disabled")
        cancel_btn.configure(state="normal")
        progress.set(0)
        threading.Thread(target=_worker, args=(in_dir, out_dir), daemon=True).start()

    def _worker(in_dir: str, out_dir: str):
        files = sorted(Path(in_dir).glob("*.pdf"))
        if not files:
            win.after(0, messagebox.showinfo, "Batch", "No PDF files found in that folder.")
            win.after(0, _reset_ui)
            return

        op = op_var.get()
        out_p = Path(out_dir)
        out_p.mkdir(parents=True, exist_ok=True)
        total = len(files)
        done = errors = 0

        for i, fpath in enumerate(files):
            if cancel_flag.is_set():
                win.after(0, _log, "— Cancelled.")
                break
            win.after(0, _log, f"[{i+1}/{total}] {fpath.name}…")
            win.after(0, status_var.set, f"Processing {fpath.name}")
            win.after(0, progress.set, i / total)

            try:
                stem = fpath.stem
                if op == "compress":
                    from modules.compress import compress_pdf
                    out_file = out_p / f"{stem}_compressed.pdf"
                    stats = compress_pdf(str(fpath), str(out_file),
                                         quality=qual_var.get(), cancel_flag=cancel_flag)
                    win.after(0, _log, f"  ✓ {out_file.name}  ({stats['reduction_pct']}% reduction)")

                elif op.startswith("rotate"):
                    angle = float(op.split()[1].replace("°", ""))
                    from modules.pdf_ops import rotate
                    out_file = out_p / f"{stem}_rotated.pdf"
                    rotate(str(fpath), str(out_file), angle)
                    win.after(0, _log, f"  ✓ {out_file.name}")

                elif op.startswith("pdf → images"):
                    fmt = "jpg" if "jpg" in op else "png"
                    img_out = out_p / stem
                    from modules.images import pdf_to_images
                    imgs = pdf_to_images(str(fpath), str(img_out),
                                         fmt=fmt, dpi=200, cancel_flag=cancel_flag)
                    win.after(0, _log, f"  ✓ {len(imgs)} images → {img_out.name}/")

                elif op == "add page numbers":
                    from modules.pdf_ops import add_page_numbers
                    out_file = out_p / f"{stem}_numbered.pdf"
                    add_page_numbers(str(fpath), str(out_file))
                    win.after(0, _log, f"  ✓ {out_file.name}")

                elif op == "pdf → pptx":
                    from modules.convert import pdf_to_pptx
                    out_file = out_p / f"{stem}.pptx"
                    pdf_to_pptx(str(fpath), str(out_file), cancel_flag=cancel_flag)
                    win.after(0, _log, f"  ✓ {out_file.name}")

                done += 1
            except Exception as exc:
                errors += 1
                win.after(0, _log, f"  ✗ {exc}")

        win.after(0, progress.set, 1.0)
        summary = f"Finished: {done} success, {errors} error(s)."
        win.after(0, _log, f"\n{summary}")
        win.after(0, status_var.set, summary)
        win.after(0, _reset_ui)

    def _reset_ui():
        run_btn.configure(state="normal")
        cancel_btn.configure(state="disabled")

    btn_row = ctk.CTkFrame(win, fg_color="transparent")
    btn_row.pack(padx=16, pady=(4, 14), fill="x")
    run_btn = ctk.CTkButton(btn_row, text="▶  Start", fg_color="#3B82F6",
                            hover_color="#2563EB", height=36, command=_run)
    run_btn.pack(side="left", fill="x", expand=True)
    cancel_btn = ctk.CTkButton(btn_row, text="Cancel", fg_color="#EF4444",
                               hover_color="#DC2626", height=36, width=90,
                               state="disabled",
                               command=lambda: cancel_flag.set())
    cancel_btn.pack(side="right", padx=(6, 0))
