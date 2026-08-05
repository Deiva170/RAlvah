"""
ui/tools/pdf_ops_window.py
PDF Operations tool window.

Tabs: Merge | Split | Rotate & Reorder | Watermark | Sign
Features:
  - Live PDF preview panel (pypdfium2 → Canvas)
  - Custom angle rotation with real-time preview
  - Canva-style drag-and-drop for signature/watermark positioning
  - All long operations on background threads
"""
from __future__ import annotations

import threading
from pathlib import Path
from tkinter import filedialog, messagebox

import customtkinter as ctk


_PDF_FT = [("PDF files", "*.pdf"), ("All files", "*.*")]
_IMG_FT = [("Images", "*.png *.jpg *.jpeg *.bmp *.tiff"), ("All files", "*.*")]


def _pick_files(title: str, multiple: bool = False, filetypes=None):
    ft = filetypes or _PDF_FT
    if multiple:
        return filedialog.askopenfilenames(title=title, filetypes=ft)
    p = filedialog.askopenfilename(title=title, filetypes=ft)
    return (p,) if p else ()


def _save_dialog(title: str, default: str, filetypes=None):
    ft = filetypes or _PDF_FT
    return filedialog.asksaveasfilename(
        title=title, defaultextension=".pdf",
        initialfile=default, filetypes=ft,
    )


def _ask_dir(title: str) -> str:
    return filedialog.askdirectory(title=title)


# ---------------------------------------------------------------------------
# Reusable widgets
# ---------------------------------------------------------------------------

class FileListBox(ctk.CTkFrame):
    def __init__(self, master, label: str = "Files", **kwargs):
        super().__init__(master, **kwargs)
        self.columnconfigure(0, weight=1)
        self.rowconfigure(1, weight=1)

        ctk.CTkLabel(self, text=label, font=ctk.CTkFont(size=12, weight="bold"),
                     anchor="w").grid(row=0, column=0, columnspan=2, padx=8, pady=(6, 2), sticky="w")

        self._listbox = ctk.CTkTextbox(self, height=140, state="disabled",
                                       font=ctk.CTkFont(family="Consolas", size=11))
        self._listbox.grid(row=1, column=0, padx=(8, 2), pady=(0, 8), sticky="nsew")

        btn_col = ctk.CTkFrame(self, fg_color="transparent")
        btn_col.grid(row=1, column=1, padx=(0, 8), pady=(0, 8), sticky="ns")
        for text, cmd in [
            ("＋ Add", self._add), ("－ Remove", self._remove_selected),
            ("▲ Up", self._move_up), ("▼ Down", self._move_down),
        ]:
            ctk.CTkButton(btn_col, text=text, width=88, height=28, command=cmd).pack(pady=3)

        self._paths: list[str] = []
        self._selected: int | None = None
        self._listbox.bind("<Button-1>", self._on_click)

        # Drag-and-drop — accept PDF files dropped onto the list
        from utils.dnd import enable_drop
        enable_drop(self._listbox, self._on_drop)

    def _on_drop(self, path: str):
        if path.lower().endswith(".pdf") and path not in self._paths:
            self._paths.append(path)
            self._refresh()

    def _refresh(self):
        self._listbox.configure(state="normal")
        self._listbox.delete("1.0", "end")
        for i, p in enumerate(self._paths):
            prefix = "► " if i == self._selected else "  "
            self._listbox.insert("end", f"{prefix}{i + 1:2d}. {Path(p).name}\n")
        self._listbox.configure(state="disabled")

    def _on_click(self, event):
        line = int(self._listbox.index(f"@{event.x},{event.y}").split(".")[0])
        idx = line - 1
        if 0 <= idx < len(self._paths):
            self._selected = idx
            self._refresh()

    def _add(self):
        paths = filedialog.askopenfilenames(title="Add PDF files", filetypes=_PDF_FT)
        for p in paths:
            if p not in self._paths:
                self._paths.append(p)
        self._refresh()

    def _remove_selected(self):
        if self._selected is not None and 0 <= self._selected < len(self._paths):
            self._paths.pop(self._selected)
            self._selected = None
            self._refresh()

    def _move_up(self):
        i = self._selected
        if i is not None and i > 0:
            self._paths[i - 1], self._paths[i] = self._paths[i], self._paths[i - 1]
            self._selected = i - 1
            self._refresh()

    def _move_down(self):
        i = self._selected
        if i is not None and i < len(self._paths) - 1:
            self._paths[i + 1], self._paths[i] = self._paths[i], self._paths[i + 1]
            self._selected = i + 1
            self._refresh()

    @property
    def paths(self) -> list[str]:
        return list(self._paths)


class StatusBar(ctk.CTkFrame):
    def __init__(self, master, **kwargs):
        super().__init__(master, fg_color="transparent", **kwargs)
        self.columnconfigure(0, weight=1)
        self._var = ctk.StringVar(value="Ready.")
        self._bar = ctk.CTkProgressBar(self, mode="determinate")
        self._bar.set(0)
        self._bar.grid(row=0, column=0, sticky="ew", padx=0, pady=(0, 2))
        ctk.CTkLabel(self, textvariable=self._var, font=ctk.CTkFont(size=11),
                     text_color="gray", anchor="w").grid(row=1, column=0, sticky="w")

    def set(self, msg: str, progress: float = 0.0):
        self._var.set(msg)
        self._bar.set(progress)


# ---------------------------------------------------------------------------
# Tab: Merge
# ---------------------------------------------------------------------------

class MergeTab(ctk.CTkFrame):
    def __init__(self, master, status: StatusBar, **kw):
        super().__init__(master, fg_color="transparent", **kw)
        self.columnconfigure(0, weight=1)
        self.rowconfigure(0, weight=1)
        self._status = status
        self._filelist = FileListBox(self, label="PDFs to merge (reorder with ▲▼)")
        self._filelist.grid(row=0, column=0, padx=12, pady=(12, 6), sticky="nsew")
        ctk.CTkButton(self, text="▶  Merge into one PDF", command=self._run
                      ).grid(row=1, column=0, padx=12, pady=(0, 12))

    def _run(self):
        paths = self._filelist.paths
        if len(paths) < 2:
            messagebox.showwarning("Merge", "Add at least two PDF files.", parent=self)
            return
        out = _save_dialog("Save merged PDF", "merged.pdf")
        if not out:
            return
        self._status.set("Merging…", 0.2)
        threading.Thread(target=self._worker, args=(paths, out), daemon=True).start()

    def _worker(self, paths, out):
        try:
            from modules.pdf_ops import merge
            merge(paths, out)
            self.after(0, self._status.set, f"Merged → {Path(out).name}", 1.0)
        except Exception as e:
            self.after(0, messagebox.showerror, "Merge Error", str(e))
            self.after(0, self._status.set, "Merge failed.", 0.0)


# ---------------------------------------------------------------------------
# Tab: Split
# ---------------------------------------------------------------------------

class SplitTab(ctk.CTkFrame):
    def __init__(self, master, status: StatusBar, **kw):
        super().__init__(master, fg_color="transparent", **kw)
        self.columnconfigure(0, weight=1)
        self._status = status
        self._src: str = ""

        row = ctk.CTkFrame(self, fg_color="transparent")
        row.grid(row=0, column=0, padx=12, pady=(14, 4), sticky="ew")
        row.columnconfigure(1, weight=1)
        ctk.CTkButton(row, text="📂  Open PDF", width=130,
                      command=self._pick).grid(row=0, column=0, padx=(0, 10))
        self._lbl = ctk.CTkLabel(row, text="No file selected", text_color="gray",
                                 anchor="w", font=ctk.CTkFont(size=12))
        self._lbl.grid(row=0, column=1, sticky="ew")

        # Drag-and-drop
        from utils.dnd import enable_drop
        enable_drop(self._lbl, self._on_drop)

        mode_frame = ctk.CTkFrame(self, fg_color="transparent")
        mode_frame.grid(row=1, column=0, padx=12, pady=6, sticky="ew")
        self._mode = ctk.StringVar(value="all")
        ctk.CTkRadioButton(mode_frame, text="Split every page",
                           variable=self._mode, value="all",
                           command=self._on_mode).grid(row=0, column=0, padx=(0, 20), sticky="w")
        ctk.CTkRadioButton(mode_frame, text="Custom ranges:",
                           variable=self._mode, value="ranges",
                           command=self._on_mode).grid(row=0, column=1, sticky="w")

        range_row = ctk.CTkFrame(self, fg_color="transparent")
        range_row.grid(row=2, column=0, padx=12, pady=(0, 4), sticky="ew")
        range_row.columnconfigure(1, weight=1)
        ctk.CTkLabel(range_row, text="Ranges (e.g. 1-3, 4-6, 7):",
                     font=ctk.CTkFont(size=12)).grid(row=0, column=0, padx=(0, 8))
        self._ranges_entry = ctk.CTkEntry(range_row, placeholder_text="1-3, 4-6, 7", state="disabled")
        self._ranges_entry.grid(row=0, column=1, sticky="ew")

        ctk.CTkButton(self, text="▶  Split", command=self._run).grid(row=3, column=0, padx=12, pady=10)

        # Drag-and-drop
        from utils.dnd import enable_drop
        enable_drop(self._lbl, self._on_drop)

    def _on_drop(self, path: str):
        if path.lower().endswith(".pdf"):
            self._src = path
            self._lbl.configure(text=Path(self._src).name, text_color=("gray10", "gray90"))

    def _pick(self):
        paths = _pick_files("Open PDF to split")
        if paths:
            self._src = paths[0]
            self._lbl.configure(text=Path(self._src).name, text_color=("gray10", "gray90"))

    def _on_mode(self):
        self._ranges_entry.configure(state="normal" if self._mode.get() == "ranges" else "disabled")

    def _run(self):
        if not self._src:
            messagebox.showwarning("Split", "Open a PDF first.", parent=self)
            return
        out_dir = _ask_dir("Choose output folder")
        if not out_dir:
            return
        ranges = None
        if self._mode.get() == "ranges":
            raw = self._ranges_entry.get().strip()
            if not raw:
                messagebox.showwarning("Split", "Enter at least one range.", parent=self)
                return
            ranges = [r.strip() for r in raw.split(",") if r.strip()]
        self._status.set("Splitting…", 0.2)
        threading.Thread(target=self._worker, args=(self._src, out_dir, ranges), daemon=True).start()

    def _worker(self, src, out_dir, ranges):
        try:
            from modules.pdf_ops import split
            files = split(src, out_dir, ranges)
            self.after(0, self._status.set, f"Split into {len(files)} file(s)", 1.0)
        except Exception as e:
            self.after(0, messagebox.showerror, "Split Error", str(e))
            self.after(0, self._status.set, "Split failed.", 0.0)


# ---------------------------------------------------------------------------
# Tab: Rotate & Reorder  (with preview + custom angle)
# ---------------------------------------------------------------------------

class RotateReorderTab(ctk.CTkFrame):
    def __init__(self, master, status: StatusBar, preview_panel, **kw):
        super().__init__(master, fg_color="transparent", **kw)
        self.columnconfigure(0, weight=1)
        self._status = status
        self._preview = preview_panel
        self._src: str = ""

        row = ctk.CTkFrame(self, fg_color="transparent")
        row.grid(row=0, column=0, padx=12, pady=(10, 6), sticky="ew")
        row.columnconfigure(1, weight=1)
        ctk.CTkButton(row, text="📂  Open PDF", width=130,
                      command=self._pick).grid(row=0, column=0, padx=(0, 10))
        self._lbl = ctk.CTkLabel(row, text="No file selected", text_color="gray",
                                 anchor="w", font=ctk.CTkFont(size=12))
        self._lbl.grid(row=0, column=1, sticky="ew")

        # Drag-and-drop
        from utils.dnd import enable_drop
        enable_drop(self._lbl, self._on_drop_rotate)

        # Rotate section
        rot = ctk.CTkFrame(self)
        rot.grid(row=1, column=0, padx=12, pady=4, sticky="ew")
        rot.columnconfigure(3, weight=1)

        ctk.CTkLabel(rot, text="Rotate", font=ctk.CTkFont(size=13, weight="bold")
                     ).grid(row=0, column=0, columnspan=5, padx=10, pady=(8, 4), sticky="w")

        ctk.CTkLabel(rot, text="Quick:", font=ctk.CTkFont(size=12)
                     ).grid(row=1, column=0, padx=(10, 6), pady=6, sticky="w")
        self._angle_seg = ctk.CTkSegmentedButton(rot, values=["90°", "180°", "270°"],
                                                  command=self._on_quick_angle)
        self._angle_seg.set("90°")
        self._angle_seg.grid(row=1, column=1, padx=(0, 12))

        ctk.CTkLabel(rot, text="Custom°:", font=ctk.CTkFont(size=12)
                     ).grid(row=1, column=2, padx=(0, 4))
        self._custom_angle = ctk.CTkEntry(rot, placeholder_text="e.g. 15", width=80)
        self._custom_angle.grid(row=1, column=3, padx=(0, 6), sticky="w")
        self._custom_angle.bind("<Return>", self._on_custom_angle)
        ctk.CTkButton(rot, text="Preview", width=70,
                      command=self._on_custom_angle).grid(row=1, column=4, padx=(0, 10))

        ctk.CTkLabel(rot, text="Pages (0-based, comma-sep; blank = all):",
                     font=ctk.CTkFont(size=12)).grid(row=2, column=0, columnspan=3, padx=10, pady=(2, 4), sticky="w")
        self._rot_pages = ctk.CTkEntry(rot, placeholder_text="e.g. 0,1,2  or blank", width=220)
        self._rot_pages.grid(row=2, column=3, columnspan=2, padx=(0, 10), pady=(2, 4), sticky="ew")

        ctk.CTkButton(rot, text="▶  Rotate", command=self._run_rotate
                      ).grid(row=3, column=0, columnspan=5, padx=10, pady=(2, 10))

        # Reorder section
        re = ctk.CTkFrame(self)
        re.grid(row=2, column=0, padx=12, pady=4, sticky="ew")
        re.columnconfigure(0, weight=1)

        ctk.CTkLabel(re, text="Reorder Pages", font=ctk.CTkFont(size=13, weight="bold")
                     ).grid(row=0, column=0, columnspan=3, padx=10, pady=(8, 2), sticky="w")
        ctk.CTkLabel(re, text="Select a page then use ▲▼ to move it. Or type a new order below.",
                     font=ctk.CTkFont(size=11), text_color="gray", wraplength=450, anchor="w"
                     ).grid(row=1, column=0, columnspan=3, padx=10, pady=(0, 4), sticky="w")

        import tkinter as tk
        list_frame = ctk.CTkFrame(re)
        list_frame.grid(row=2, column=0, columnspan=3, padx=10, pady=(0, 4), sticky="ew")
        list_frame.columnconfigure(0, weight=1)

        self._page_listbox = tk.Listbox(list_frame, selectmode=tk.SINGLE, height=5,
                                         bg="#2B2B2B", fg="white", font=("Consolas", 10),
                                         selectbackground="#3B82F6", relief="flat", bd=0,
                                         activestyle="none")
        self._page_listbox.grid(row=0, column=0, sticky="ew", padx=(4, 0), pady=4)
        self._page_order: list[int] = []   # 0-based page indices in current order

        lb_btns = ctk.CTkFrame(list_frame, fg_color="transparent")
        lb_btns.grid(row=0, column=1, padx=4, pady=4)
        ctk.CTkButton(lb_btns, text="▲", width=36, height=26,
                      command=self._page_move_up).pack(pady=2)
        ctk.CTkButton(lb_btns, text="▼", width=36, height=26,
                      command=self._page_move_down).pack(pady=2)

        manual_row = ctk.CTkFrame(re, fg_color="transparent")
        manual_row.grid(row=3, column=0, columnspan=3, padx=10, pady=(0, 4), sticky="ew")
        manual_row.columnconfigure(1, weight=1)
        ctk.CTkLabel(manual_row, text="Manual order:", font=ctk.CTkFont(size=12)
                     ).grid(row=0, column=0, padx=(0, 6))
        self._order_entry = ctk.CTkEntry(manual_row, placeholder_text="e.g. 2, 0, 1")
        self._order_entry.grid(row=0, column=1, sticky="ew", padx=(0, 6))
        ctk.CTkButton(manual_row, text="Apply", width=60,
                      command=self._apply_manual_order).grid(row=0, column=2)

        ctk.CTkButton(re, text="▶  Save Reordered PDF", command=self._run_reorder
                      ).grid(row=4, column=0, columnspan=3, padx=10, pady=(0, 10))

    def _on_drop_rotate(self, path: str):
        if path.lower().endswith(".pdf"):
            self._src = path
            self._lbl.configure(text=Path(self._src).name, text_color=("gray10", "gray90"))
            self._preview.load_pdf(self._src)
            self._load_page_list()

    def _pick(self):
        paths = _pick_files("Open PDF")
        if paths:
            self._src = paths[0]
            self._lbl.configure(text=Path(self._src).name, text_color=("gray10", "gray90"))
            self._preview.load_pdf(self._src)
            self._load_page_list()

    def _load_page_list(self):
        from pypdf import PdfReader
        try:
            r = PdfReader(self._src)
            n = len(r.pages)
        except Exception:
            n = 0
        self._page_order = list(range(n))
        self._refresh_page_listbox()

    def _refresh_page_listbox(self):
        self._page_listbox.delete(0, "end")
        for i, orig in enumerate(self._page_order):
            self._page_listbox.insert("end", f"  {i + 1:3d}. Page {orig + 1}")

    def _page_move_up(self):
        sel = self._page_listbox.curselection()
        if not sel:
            return
        i = sel[0]
        if i > 0:
            self._page_order[i - 1], self._page_order[i] = self._page_order[i], self._page_order[i - 1]
            self._refresh_page_listbox()
            self._page_listbox.selection_set(i - 1)

    def _page_move_down(self):
        sel = self._page_listbox.curselection()
        if not sel:
            return
        i = sel[0]
        if i < len(self._page_order) - 1:
            self._page_order[i + 1], self._page_order[i] = self._page_order[i], self._page_order[i + 1]
            self._refresh_page_listbox()
            self._page_listbox.selection_set(i + 1)

    def _apply_manual_order(self):
        raw = self._order_entry.get().strip()
        if not raw:
            return
        try:
            order = [int(x.strip()) for x in raw.split(",") if x.strip()]
        except ValueError:
            messagebox.showerror("Reorder", "Indices must be integers.", parent=self)
            return
        self._page_order = order
        self._refresh_page_listbox()

    def _get_angle(self) -> float:
        custom = self._custom_angle.get().strip()
        if custom:
            try:
                return float(custom)
            except ValueError:
                pass
        return float(self._angle_seg.get().replace("°", ""))

    def _on_quick_angle(self, value: str):
        self._custom_angle.delete(0, "end")
        angle = float(value.replace("°", ""))
        self._preview.set_rotation(angle)

    def _on_custom_angle(self, _event=None):
        try:
            angle = float(self._custom_angle.get().strip())
            self._preview.set_rotation(angle)
        except ValueError:
            messagebox.showerror("Rotate", "Enter a valid number for the angle.", parent=self)

    def _run_rotate(self):
        if not self._src:
            messagebox.showwarning("Rotate", "Open a PDF first.", parent=self)
            return
        angle = self._get_angle()
        raw = self._rot_pages.get().strip()
        page_indices = None
        if raw:
            try:
                page_indices = [int(x.strip()) for x in raw.split(",") if x.strip()]
            except ValueError:
                messagebox.showerror("Rotate", "Page indices must be integers.", parent=self)
                return
        out = _save_dialog("Save rotated PDF", Path(self._src).stem + "_rotated.pdf")
        if not out:
            return
        self._status.set("Rotating…", 0.2)
        threading.Thread(target=self._worker_rotate,
                         args=(self._src, out, angle, page_indices), daemon=True).start()

    def _worker_rotate(self, src, out, angle, pages):
        try:
            from modules.pdf_ops import rotate
            rotate(src, out, angle, pages)
            self.after(0, self._status.set, f"Rotated → {Path(out).name}", 1.0)
        except Exception as e:
            self.after(0, messagebox.showerror, "Rotate Error", str(e))
            self.after(0, self._status.set, "Rotate failed.", 0.0)

    def _run_reorder(self):
        if not self._src:
            messagebox.showwarning("Reorder", "Open a PDF first.", parent=self)
            return
        order = self._page_order
        if not order:
            messagebox.showwarning("Reorder", "Open a PDF first to load pages.", parent=self)
            return
        out = _save_dialog("Save reordered PDF", Path(self._src).stem + "_reordered.pdf")
        if not out:
            return
        self._status.set("Reordering…", 0.2)
        threading.Thread(target=self._worker_reorder, args=(self._src, out, order), daemon=True).start()

    def _worker_reorder(self, src, out, order):
        try:
            from modules.pdf_ops import reorder
            reorder(src, out, order)
            self.after(0, self._status.set, f"Reordered → {Path(out).name}", 1.0)
        except Exception as e:
            self.after(0, messagebox.showerror, "Reorder Error", str(e))
            self.after(0, self._status.set, "Reorder failed.", 0.0)


# ---------------------------------------------------------------------------
# Tab: Watermark  (with preview + drag-and-drop for image mode)
# ---------------------------------------------------------------------------

class WatermarkTab(ctk.CTkFrame):
    def __init__(self, master, status: StatusBar, preview_panel, **kw):
        super().__init__(master, fg_color="transparent", **kw)
        self.columnconfigure(0, weight=1)
        self._status = status
        self._preview = preview_panel
        self._src: str = ""
        self._img_path: str = ""

        row0 = ctk.CTkFrame(self, fg_color="transparent")
        row0.grid(row=0, column=0, padx=12, pady=(10, 4), sticky="ew")
        row0.columnconfigure(1, weight=1)
        ctk.CTkButton(row0, text="📂  Open PDF", width=130,
                      command=self._pick_src).grid(row=0, column=0, padx=(0, 10))
        self._src_lbl = ctk.CTkLabel(row0, text="No file selected", text_color="gray",
                                     anchor="w", font=ctk.CTkFont(size=12))
        self._src_lbl.grid(row=0, column=1, sticky="ew")

        # Drag-and-drop
        from utils.dnd import enable_drop
        enable_drop(self._src_lbl, self._on_drop_wm)

        self._wm_mode = ctk.StringVar(value="text")
        mode_row = ctk.CTkFrame(self, fg_color="transparent")
        mode_row.grid(row=1, column=0, padx=12, pady=4, sticky="ew")
        ctk.CTkRadioButton(mode_row, text="Text watermark", variable=self._wm_mode,
                           value="text", command=self._on_mode).grid(row=0, column=0, padx=(0, 20))
        ctk.CTkRadioButton(mode_row, text="Image watermark", variable=self._wm_mode,
                           value="image", command=self._on_mode).grid(row=0, column=1)

        # Text options
        self._text_frame = ctk.CTkFrame(self)
        self._text_frame.grid(row=2, column=0, padx=12, pady=4, sticky="ew")
        self._text_frame.columnconfigure(1, weight=1)

        ctk.CTkLabel(self._text_frame, text="Text:", font=ctk.CTkFont(size=12)
                     ).grid(row=0, column=0, padx=(10, 6), pady=6)
        self._wm_text = ctk.CTkEntry(self._text_frame, placeholder_text="CONFIDENTIAL")
        self._wm_text.grid(row=0, column=1, padx=(0, 10), sticky="ew")

        ctk.CTkLabel(self._text_frame, text="Opacity (0-255):", font=ctk.CTkFont(size=12)
                     ).grid(row=1, column=0, padx=(10, 6), pady=(0, 6))
        self._opacity = ctk.CTkSlider(self._text_frame, from_=10, to=255, number_of_steps=245)
        self._opacity.set(60)
        self._opacity.grid(row=1, column=1, padx=(0, 10), sticky="ew")

        ctk.CTkLabel(self._text_frame, text="Angle (°):", font=ctk.CTkFont(size=12)
                     ).grid(row=2, column=0, padx=(10, 6), pady=(0, 6))
        self._angle = ctk.CTkSlider(self._text_frame, from_=0, to=90, number_of_steps=90)
        self._angle.set(45)
        self._angle.grid(row=2, column=1, padx=(0, 10), sticky="ew")

        ctk.CTkLabel(self._text_frame, text="Font size:", font=ctk.CTkFont(size=12)
                     ).grid(row=3, column=0, padx=(10, 6), pady=(0, 6))
        self._fsize = ctk.CTkEntry(self._text_frame, placeholder_text="48", width=80)
        self._fsize.insert(0, "48")
        self._fsize.grid(row=3, column=1, padx=(0, 10), sticky="w")

        # Image options
        self._img_frame = ctk.CTkFrame(self)
        self._img_frame.columnconfigure(1, weight=1)

        ctk.CTkButton(self._img_frame, text="📂  Pick Image", width=130,
                      command=self._pick_img).grid(row=0, column=0, padx=(10, 10), pady=8)
        self._img_lbl = ctk.CTkLabel(self._img_frame, text="No image selected",
                                     text_color="gray", anchor="w", font=ctk.CTkFont(size=12))
        self._img_lbl.grid(row=0, column=1, sticky="ew")

        ctk.CTkLabel(self._img_frame, text="Drag the watermark on the preview to position it.",
                     font=ctk.CTkFont(size=11), text_color="gray", wraplength=400, anchor="w"
                     ).grid(row=1, column=0, columnspan=2, padx=10, pady=(0, 6), sticky="w")

        ctk.CTkButton(self, text="▶  Apply Watermark", command=self._run
                      ).grid(row=4, column=0, padx=12, pady=8)

    def _on_mode(self):
        if self._wm_mode.get() == "text":
            self._img_frame.grid_forget()
            self._text_frame.grid(row=2, column=0, padx=12, pady=4, sticky="ew")
            self._preview.clear_overlay()
        else:
            self._text_frame.grid_forget()
            self._img_frame.grid(row=2, column=0, padx=12, pady=4, sticky="ew")

    def _on_drop_wm(self, path: str):
        if path.lower().endswith(".pdf"):
            self._src = path
            self._src_lbl.configure(text=Path(self._src).name, text_color=("gray10", "gray90"))
            self._preview.load_pdf(self._src)

    def _pick_src(self):
        paths = _pick_files("Open PDF to watermark")
        if paths:
            self._src = paths[0]
            self._src_lbl.configure(text=Path(self._src).name, text_color=("gray10", "gray90"))
            self._preview.load_pdf(self._src)

    def _pick_img(self):
        paths = _pick_files("Pick watermark image", filetypes=_IMG_FT)
        if paths:
            self._img_path = paths[0]
            self._img_lbl.configure(text=Path(self._img_path).name, text_color=("gray10", "gray90"))
            if self._src:
                pw, ph = self._preview.get_page_size_pts()
                self._preview.load_overlay(self._img_path, w_pts=pw * 0.3, h_pts=ph * 0.3)

    def _run(self):
        if not self._src:
            messagebox.showwarning("Watermark", "Open a PDF first.", parent=self)
            return
        mode = self._wm_mode.get()
        if mode == "text" and not self._wm_text.get().strip():
            messagebox.showwarning("Watermark", "Enter watermark text.", parent=self)
            return
        if mode == "image" and not self._img_path:
            messagebox.showwarning("Watermark", "Pick a watermark image.", parent=self)
            return
        out = _save_dialog("Save watermarked PDF", Path(self._src).stem + "_watermarked.pdf")
        if not out:
            return
        kwargs = dict(input_path=self._src, output_path=out)
        if mode == "text":
            kwargs["text"] = self._wm_text.get().strip()
            kwargs["opacity"] = int(self._opacity.get())
            kwargs["angle"] = int(self._angle.get())
            try:
                kwargs["font_size"] = int(self._fsize.get())
            except ValueError:
                kwargs["font_size"] = 48
        else:
            kwargs["image_path"] = self._img_path
        self._status.set("Applying watermark…", 0.2)
        threading.Thread(target=self._worker, kwargs=kwargs, daemon=True).start()

    def _worker(self, **kwargs):
        try:
            from modules.pdf_ops import watermark
            watermark(**kwargs)
            out = kwargs["output_path"]
            self.after(0, self._status.set, f"Watermarked → {Path(out).name}", 1.0)
        except Exception as e:
            self.after(0, messagebox.showerror, "Watermark Error", str(e))
            self.after(0, self._status.set, "Watermark failed.", 0.0)


# ---------------------------------------------------------------------------
# Tab: Sign  (with preview + drag-and-drop + synced coordinate fields)
# ---------------------------------------------------------------------------

class SignTab(ctk.CTkFrame):
    def __init__(self, master, status: StatusBar, preview_panel, **kw):
        super().__init__(master, fg_color="transparent", **kw)
        self.columnconfigure(0, weight=1)
        self._status = status
        self._preview = preview_panel
        self._src: str = ""
        self._sig_path: str = ""
        self._syncing = False

        row0 = ctk.CTkFrame(self, fg_color="transparent")
        row0.grid(row=0, column=0, padx=12, pady=(10, 4), sticky="ew")
        row0.columnconfigure(1, weight=1)
        ctk.CTkButton(row0, text="📂  Open PDF", width=130,
                      command=self._pick_src).grid(row=0, column=0, padx=(0, 10))
        self._src_lbl = ctk.CTkLabel(row0, text="No file selected", text_color="gray",
                                     anchor="w", font=ctk.CTkFont(size=12))
        self._src_lbl.grid(row=0, column=1, sticky="ew")

        # Drag-and-drop
        from utils.dnd import enable_drop
        enable_drop(self._src_lbl, self._on_drop_sign)

        row1 = ctk.CTkFrame(self, fg_color="transparent")
        row1.grid(row=1, column=0, padx=12, pady=4, sticky="ew")
        row1.columnconfigure(1, weight=1)
        ctk.CTkButton(row1, text="🖊️  Pick Signature", width=130,
                      command=self._pick_sig).grid(row=0, column=0, padx=(0, 10))
        self._sig_lbl = ctk.CTkLabel(row1, text="No signature selected",
                                     text_color="gray", anchor="w", font=ctk.CTkFont(size=12))
        self._sig_lbl.grid(row=0, column=1, sticky="ew")

        ctk.CTkLabel(self, text="Drag the signature on the preview, or type coordinates below. (72 pts = 1 inch)",
                     font=ctk.CTkFont(size=11), text_color="gray", wraplength=450, anchor="w"
                     ).grid(row=2, column=0, padx=16, pady=(0, 4), sticky="w")

        opts = ctk.CTkFrame(self)
        opts.grid(row=3, column=0, padx=12, pady=4, sticky="ew")
        opts.columnconfigure(1, weight=1)
        opts.columnconfigure(3, weight=1)

        labels = ["Page:", "X (pts):", "Y (pts):", "Width:", "Height:"]
        defaults = ["0", "50", "50", "200", "80"]
        self._entries: list[ctk.CTkEntry] = []

        for i, (lbl, default) in enumerate(zip(labels, defaults)):
            r, c = divmod(i, 2)
            ctk.CTkLabel(opts, text=lbl, font=ctk.CTkFont(size=12)
                         ).grid(row=r, column=c * 2, padx=(10, 4), pady=4, sticky="w")
            e = ctk.CTkEntry(opts, placeholder_text=default, width=80)
            e.grid(row=r, column=c * 2 + 1, padx=(0, 12), pady=4, sticky="w")
            self._entries.append(e)

        self._page_e, self._x_e, self._y_e, self._w_e, self._h_e = self._entries

        self._all_pages_var = ctk.BooleanVar(value=False)
        ctk.CTkCheckBox(opts, text="Sign all pages", variable=self._all_pages_var,
                        command=self._on_all_pages_toggle
                        ).grid(row=3, column=0, columnspan=2, padx=10, pady=(0, 6), sticky="w")

        for e in (self._x_e, self._y_e, self._w_e, self._h_e):
            e.bind("<Return>", self._on_entry_change)
            e.bind("<FocusOut>", self._on_entry_change)

        self._preview.on_overlay_moved(self._on_canvas_drag)

        ctk.CTkButton(self, text="▶  Place Signature", command=self._run
                      ).grid(row=4, column=0, padx=12, pady=8)

    def _on_drop_sign(self, path: str):
        if path.lower().endswith(".pdf"):
            self._src = path
            self._src_lbl.configure(text=Path(self._src).name, text_color=("gray10", "gray90"))
            self._preview.load_pdf(self._src)

    def _pick_src(self):
        paths = _pick_files("Open PDF to sign")
        if paths:
            self._src = paths[0]
            self._src_lbl.configure(text=Path(self._src).name, text_color=("gray10", "gray90"))
            self._preview.load_pdf(self._src)

    def _pick_sig(self):
        paths = _pick_files("Pick signature image", filetypes=_IMG_FT)
        if paths:
            self._sig_path = paths[0]
            self._sig_lbl.configure(text=Path(self._sig_path).name, text_color=("gray10", "gray90"))
            w = self._get_float(self._w_e, 200.0)
            h = self._get_float(self._h_e, 80.0)
            self._preview.load_overlay(self._sig_path, w_pts=w, h_pts=h)
            x = self._get_float(self._x_e, 50.0)
            y = self._get_float(self._y_e, 50.0)
            self._preview.set_overlay_position_pts(x, y)

    def _on_all_pages_toggle(self):
        if self._all_pages_var.get():
            self._page_e.configure(state="disabled")
        else:
            self._page_e.configure(state="normal")

    def _on_canvas_drag(self, x_pts: float, y_pts: float):
        if self._syncing:
            return
        self._syncing = True
        self._set_entry(self._x_e, f"{x_pts:.1f}")
        self._set_entry(self._y_e, f"{y_pts:.1f}")
        self._syncing = False

    def _on_entry_change(self, _event=None):
        if self._syncing or not self._sig_path:
            return
        self._syncing = True
        x = self._get_float(self._x_e, 50.0)
        y = self._get_float(self._y_e, 50.0)
        w = self._get_float(self._w_e, 200.0)
        h = self._get_float(self._h_e, 80.0)
        self._preview.set_overlay_size_pts(w, h)
        self._preview.set_overlay_position_pts(x, y)
        self._syncing = False

    def _get_float(self, entry: ctk.CTkEntry, default: float) -> float:
        try:
            return float(entry.get().strip())
        except ValueError:
            return default

    def _set_entry(self, entry: ctk.CTkEntry, value: str):
        entry.delete(0, "end")
        entry.insert(0, value)

    def _run(self):
        if not self._src:
            messagebox.showwarning("Sign", "Open a PDF first.", parent=self)
            return
        if not self._sig_path:
            messagebox.showwarning("Sign", "Pick a signature image.", parent=self)
            return
        try:
            page_idx = int(self._page_e.get().strip() or "0")
        except ValueError:
            messagebox.showerror("Sign", "Page must be an integer.", parent=self)
            return

        x = self._get_float(self._x_e, 50.0)
        y = self._get_float(self._y_e, 50.0)
        w = self._get_float(self._w_e, 200.0)
        h = self._get_float(self._h_e, 80.0)

        all_pages = self._all_pages_var.get()
        out = _save_dialog("Save signed PDF", Path(self._src).stem + "_signed.pdf")
        if not out:
            return
        self._status.set("Placing signature…", 0.2)
        threading.Thread(target=self._worker,
                         args=(self._src, out, self._sig_path, page_idx, x, y, w, h, all_pages),
                         daemon=True).start()

    def _worker(self, src, out, sig, page, x, y, w, h, all_pages):
        try:
            from modules.pdf_ops import sign
            sign(src, out, sig, page_index=page, x=x, y=y, width=w, height=h, all_pages=all_pages)
            self.after(0, self._status.set, f"Signed → {Path(out).name}", 1.0)
        except Exception as e:
            self.after(0, messagebox.showerror, "Sign Error", str(e))
            self.after(0, self._status.set, "Sign failed.", 0.0)


# ---------------------------------------------------------------------------
# Main window  (sidebar preview + tabbed tools)
# ---------------------------------------------------------------------------

_TAB_NAMES = ["🔀  Merge", "✂️  Split", "🔄  Rotate & Reorder", "🖋️  Watermark", "✍️  Sign"]
_TOOL_IDS  = ["pdf_merge", "pdf_split", "pdf_rotate", "pdf_watermark", "pdf_sign"]


class PDFOpsWindow(ctk.CTkToplevel):

    def __init__(self, parent: ctk.CTk, initial_tab: str = "pdf_merge"):
        super().__init__(parent)
        self.title("AlvaPDF — PDF Tools")
        self.geometry("1180x680")
        self.minsize(900, 540)
        self.grab_set()

        self.columnconfigure(0, weight=0)
        self.columnconfigure(1, weight=1)
        self.rowconfigure(1, weight=1)

        # Title bar
        title_bar = ctk.CTkFrame(self, corner_radius=0, height=52)
        title_bar.grid(row=0, column=0, columnspan=2, sticky="ew")
        title_bar.grid_propagate(False)
        ctk.CTkLabel(title_bar, text="📄  PDF Tools",
                     font=ctk.CTkFont(size=18, weight="bold")
                     ).grid(row=0, column=0, padx=20, pady=12, sticky="w")

        # Left: Preview panel
        from ui.widgets.pdf_preview import PDFPreviewPanel
        self._preview = PDFPreviewPanel(self, width=420, height=500)
        self._preview.grid(row=1, column=0, padx=(10, 4), pady=(6, 0), sticky="ns")

        # Right: Tab view
        self._tabs = ctk.CTkTabview(self, anchor="nw")
        self._tabs.grid(row=1, column=1, sticky="nsew", padx=(4, 10), pady=(6, 0))

        # Shared status bar
        self._status = StatusBar(self)
        self._status.grid(row=2, column=0, columnspan=2, padx=16, pady=(4, 10), sticky="ew")

        # Build tabs
        tab_builders = {
            "pdf_merge":     lambda parent: MergeTab(parent, self._status),
            "pdf_split":     lambda parent: SplitTab(parent, self._status),
            "pdf_rotate":    lambda parent: RotateReorderTab(parent, self._status, self._preview),
            "pdf_watermark": lambda parent: WatermarkTab(parent, self._status, self._preview),
            "pdf_sign":      lambda parent: SignTab(parent, self._status, self._preview),
        }

        for name, tid in zip(_TAB_NAMES, _TOOL_IDS):
            self._tabs.add(name)
            frame = tab_builders[tid](self._tabs.tab(name))
            frame.pack(fill="both", expand=True)

        if initial_tab in _TOOL_IDS:
            idx = _TOOL_IDS.index(initial_tab)
            self._tabs.set(_TAB_NAMES[idx])


def _make_opener(tool_id: str):
    def opener(parent: ctk.CTk):
        PDFOpsWindow(parent, initial_tab=tool_id)
    return opener


open_merge_window     = _make_opener("pdf_merge")
open_split_window     = _make_opener("pdf_split")
open_rotate_window    = _make_opener("pdf_rotate")
open_watermark_window = _make_opener("pdf_watermark")
open_sign_window      = _make_opener("pdf_sign")
