"""
ui/widgets/pdf_preview.py
Reusable PDF preview panel.

Renders PDF pages via pypdfium2, displays on a tkinter Canvas,
supports page navigation, rotation preview, and a draggable overlay
(for signature / watermark positioning).

Coordinate system:
  - Canvas pixels are used for display.
  - PDF points (72 DPI) are used for output.
  - The panel exposes helpers to convert between the two.
"""
from __future__ import annotations

import tkinter as tk
from pathlib import Path
from typing import Callable

import pypdfium2 as pdfium
from PIL import Image, ImageTk

import customtkinter as ctk


class PDFPreviewPanel(ctk.CTkFrame):
    """
    Live PDF page preview with navigation bars and optional draggable overlay.

    Usage:
        panel = PDFPreviewPanel(parent)
        panel.load_pdf("file.pdf")
        panel.set_rotation(90)            # preview rotation
        panel.load_overlay("sig.png")     # enable drag overlay
        x_pts, y_pts = panel.get_overlay_position_pts()
    """

    RENDER_DPI = 120

    def __init__(self, master, width: int = 420, height: int = 540, **kwargs):
        super().__init__(master, **kwargs)
        self.columnconfigure(0, weight=1)
        self.rowconfigure(1, weight=1)

        self._pdf_doc: pdfium.PdfDocument | None = None
        self._page_count = 0
        self._current_page = 0
        self._rotation = 0
        self._page_w_pts = 595.0
        self._page_h_pts = 842.0

        # Display state
        self._canvas_w = width
        self._canvas_h = height
        self._scale = 1.0
        self._offset_x = 0.0
        self._offset_y = 0.0
        self._page_img: ImageTk.PhotoImage | None = None

        # Overlay state
        self._overlay_pil: Image.Image | None = None
        self._overlay_tk: ImageTk.PhotoImage | None = None
        self._overlay_id: int | None = None
        self._overlay_w_pts = 200.0
        self._overlay_h_pts = 80.0
        self._overlay_x_pts = 50.0
        self._overlay_y_pts = 50.0
        self._drag_data = {"x": 0, "y": 0}

        self._on_overlay_moved: Callable[[float, float], None] | None = None

        self._build()

    # ------------------------------------------------------------------
    # Build
    # ------------------------------------------------------------------

    def _build(self):
        # Navigation bar
        nav = ctk.CTkFrame(self, fg_color="transparent", height=32)
        nav.grid(row=0, column=0, sticky="ew", padx=4, pady=(4, 0))
        nav.columnconfigure(2, weight=1)

        self._prev_btn = ctk.CTkButton(nav, text="◀", width=40, height=28,
                                       command=self._prev_page, state="disabled")
        self._prev_btn.grid(row=0, column=0, padx=2)

        self._next_btn = ctk.CTkButton(nav, text="▶", width=40, height=28,
                                       command=self._next_page, state="disabled")
        self._next_btn.grid(row=0, column=1, padx=2)

        self._page_label = ctk.CTkLabel(nav, text="No PDF loaded",
                                        font=ctk.CTkFont(size=11), anchor="w")
        self._page_label.grid(row=0, column=2, padx=8, sticky="w")

        # Canvas
        self._canvas = tk.Canvas(
            self, width=self._canvas_w, height=self._canvas_h,
            bg="#2B2B2B", highlightthickness=0,
        )
        self._canvas.grid(row=1, column=0, sticky="nsew", padx=4, pady=4)

    # ------------------------------------------------------------------
    # Public API — loading
    # ------------------------------------------------------------------

    def load_pdf(self, path: str | Path):
        self.close_pdf()
        self._pdf_doc = pdfium.PdfDocument(str(path))
        self._page_count = len(self._pdf_doc)
        self._current_page = 0
        self._rotation = 0
        self._update_nav()
        self._render_page()

    def close_pdf(self):
        if self._pdf_doc is not None:
            self._pdf_doc.close()
            self._pdf_doc = None
            self._page_count = 0

    def set_page(self, index: int):
        if self._pdf_doc is None:
            return
        self._current_page = max(0, min(index, self._page_count - 1))
        self._update_nav()
        self._render_page()

    def set_rotation(self, angle: float):
        self._rotation = angle % 360
        self._render_page()

    @property
    def page_count(self) -> int:
        return self._page_count

    @property
    def current_page(self) -> int:
        return self._current_page

    def get_page_size_pts(self) -> tuple[float, float]:
        return self._page_w_pts, self._page_h_pts

    # ------------------------------------------------------------------
    # Public API — draggable overlay
    # ------------------------------------------------------------------

    def load_overlay(self, image_path: str | Path, w_pts: float = 200, h_pts: float = 80):
        self._overlay_pil = Image.open(str(image_path)).convert("RGBA")
        self._overlay_w_pts = w_pts
        self._overlay_h_pts = h_pts
        self._render_page()

    def set_overlay_size_pts(self, w_pts: float, h_pts: float):
        self._overlay_w_pts = w_pts
        self._overlay_h_pts = h_pts
        if self._overlay_pil:
            self._render_page()

    def set_overlay_position_pts(self, x_pts: float, y_pts: float):
        self._overlay_x_pts = x_pts
        self._overlay_y_pts = y_pts
        if self._overlay_pil:
            self._place_overlay_from_pts()

    def get_overlay_position_pts(self) -> tuple[float, float]:
        return self._overlay_x_pts, self._overlay_y_pts

    def clear_overlay(self):
        self._overlay_pil = None
        self._overlay_tk = None
        if self._overlay_id is not None:
            self._canvas.delete(self._overlay_id)
            self._overlay_id = None

    def on_overlay_moved(self, callback: Callable[[float, float], None]):
        self._on_overlay_moved = callback

    # ------------------------------------------------------------------
    # Navigation
    # ------------------------------------------------------------------

    def _prev_page(self):
        if self._current_page > 0:
            self._current_page -= 1
            self._update_nav()
            self._render_page()

    def _next_page(self):
        if self._current_page < self._page_count - 1:
            self._current_page += 1
            self._update_nav()
            self._render_page()

    def _update_nav(self):
        self._page_label.configure(
            text=f"Page {self._current_page + 1} / {self._page_count}"
        )
        self._prev_btn.configure(state="normal" if self._current_page > 0 else "disabled")
        self._next_btn.configure(
            state="normal" if self._current_page < self._page_count - 1 else "disabled"
        )

    # ------------------------------------------------------------------
    # Rendering
    # ------------------------------------------------------------------

    def _render_page(self):
        if self._pdf_doc is None:
            return

        page = self._pdf_doc[self._current_page]
        self._page_w_pts = page.get_width()
        self._page_h_pts = page.get_height()

        scale = self.RENDER_DPI / 72.0
        pdfium_rot = 0
        rot90_steps = int(self._rotation) // 90
        pdfium_rot = rot90_steps % 4

        bitmap = page.render(scale=scale, rotation=pdfium_rot)
        pil_img = bitmap.to_pil().convert("RGB")

        if self._rotation % 90 != 0 and self._rotation != 0:
            pil_img = pil_img.rotate(-self._rotation, expand=True, fillcolor=(43, 43, 43))

        self._canvas.update_idletasks()
        cw = self._canvas.winfo_width() or self._canvas_w
        ch = self._canvas.winfo_height() or self._canvas_h

        img_w, img_h = pil_img.size
        fit_scale = min(cw / img_w, ch / img_h, 1.0)
        disp_w = int(img_w * fit_scale)
        disp_h = int(img_h * fit_scale)

        if fit_scale < 1.0:
            pil_img = pil_img.resize((disp_w, disp_h), Image.LANCZOS)

        self._scale = (disp_w / self._page_w_pts) if self._rotation % 180 == 0 else (disp_h / self._page_w_pts)
        if self._rotation in (90, 270):
            self._scale = disp_w / self._page_h_pts

        self._offset_x = (cw - disp_w) / 2
        self._offset_y = (ch - disp_h) / 2

        self._page_img = ImageTk.PhotoImage(pil_img)
        self._canvas.delete("all")
        self._canvas.create_image(
            cw // 2, ch // 2, image=self._page_img, anchor="center"
        )

        if self._overlay_pil:
            self._draw_overlay()

    def _draw_overlay(self):
        if not self._overlay_pil:
            return
        ow = max(4, int(self._overlay_w_pts * self._scale))
        oh = max(4, int(self._overlay_h_pts * self._scale))
        resized = self._overlay_pil.resize((ow, oh), Image.LANCZOS)
        self._overlay_tk = ImageTk.PhotoImage(resized)

        self._place_overlay_from_pts()

    def _place_overlay_from_pts(self):
        if self._overlay_tk is None:
            return

        cx, cy = self._pts_to_canvas(self._overlay_x_pts, self._overlay_y_pts)

        if self._overlay_id is not None:
            self._canvas.coords(self._overlay_id, cx, cy)
            self._canvas.itemconfig(self._overlay_id, image=self._overlay_tk)
        else:
            self._overlay_id = self._canvas.create_image(
                cx, cy, image=self._overlay_tk, anchor="nw",
            )
            self._canvas.tag_bind(self._overlay_id, "<ButtonPress-1>", self._on_overlay_press)
            self._canvas.tag_bind(self._overlay_id, "<B1-Motion>", self._on_overlay_drag)
            self._canvas.tag_bind(self._overlay_id, "<ButtonRelease-1>", self._on_overlay_release)

    # ------------------------------------------------------------------
    # Drag handling
    # ------------------------------------------------------------------

    def _on_overlay_press(self, event):
        self._drag_data["x"] = event.x
        self._drag_data["y"] = event.y

    def _on_overlay_drag(self, event):
        if self._overlay_id is None:
            return
        dx = event.x - self._drag_data["x"]
        dy = event.y - self._drag_data["y"]
        self._canvas.move(self._overlay_id, dx, dy)
        self._drag_data["x"] = event.x
        self._drag_data["y"] = event.y

    def _on_overlay_release(self, event):
        if self._overlay_id is None:
            return
        cx, cy = self._canvas.coords(self._overlay_id)
        px, py = self._canvas_to_pts(cx, cy)
        self._overlay_x_pts = px
        self._overlay_y_pts = py
        if self._on_overlay_moved:
            self._on_overlay_moved(px, py)

    # ------------------------------------------------------------------
    # Coordinate conversion
    # ------------------------------------------------------------------

    def _pts_to_canvas(self, x_pts: float, y_pts: float) -> tuple[float, float]:
        """
        Convert PDF points (origin = bottom-left) to canvas pixels (origin = top-left).
        """
        cx = self._offset_x + x_pts * self._scale
        cy = self._offset_y + (self._page_h_pts - y_pts - self._overlay_h_pts) * self._scale
        return cx, cy

    def _canvas_to_pts(self, cx: float, cy: float) -> tuple[float, float]:
        """
        Convert canvas pixels to PDF points (origin = bottom-left).
        """
        x_pts = (cx - self._offset_x) / self._scale if self._scale else 0
        y_pts = self._page_h_pts - ((cy - self._offset_y) / self._scale) - self._overlay_h_pts if self._scale else 0
        return round(x_pts, 1), round(y_pts, 1)
