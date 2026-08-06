import customtkinter as ctk
import threading
from typing import Callable
from PIL import Image
from pathlib import Path

from utils.i18n import tr


# ---------------------------------------------------------------------------
# Tool registry – single source of truth for every card in the launcher
# ---------------------------------------------------------------------------

TOOL_CATEGORIES = [
    {
        "label_key": "cat_pdf_tools",
        "tools": [
            {
                "id": "ocr",
                "name_key": "tool_ocr_title",
                "desc_key": "tool_ocr_desc",
                "color": "#F59E0B",
            },
            {
                "id": "pdf_merge",
                "name_key": "tool_merge_title",
                "desc_key": "tool_merge_desc",
                "color": "#3B82F6",
            },
            {
                "id": "pdf_split",
                "name_key": "tool_split_title",
                "desc_key": "tool_split_desc",
                "color": "#3B82F6",
            },
            {
                "id": "pdf_rotate",
                "name_key": "tool_rotate_title",
                "desc_key": "tool_rotate_desc",
                "color": "#3B82F6",
            },
            {
                "id": "pdf_watermark",
                "name_key": "tool_watermark_title",
                "desc_key": "tool_watermark_desc",
                "color": "#3B82F6",
            },
            {
                "id": "pdf_sign",
                "name_key": "tool_sign_title",
                "desc_key": "tool_sign_desc",
                "color": "#3B82F6",
            },
            {
                "id": "img_to_pdf",
                "name_key": "tool_img_pdf_title",
                "desc_key": "tool_img_pdf_desc",
                "color": "#10B981",
            },
            {
                "id": "pdf_to_img",
                "name_key": "tool_pdf_img_title",
                "desc_key": "tool_pdf_img_desc",
                "color": "#10B981",
            },
            {
                "id": "pdf_compress",
                "name_key": "tool_compress_title",
                "desc_key": "tool_compress_desc",
                "color": "#EF4444",
            },
            {
                "id": "html_to_pdf",
                "name_key": "tool_html_pdf_title",
                "desc_key": "tool_html_pdf_desc",
                "color": "#6366F1",
            },
            {
                "id": "pdf_to_docx",
                "name_key": "tool_pdf_word_title",
                "desc_key": "tool_pdf_word_desc",
                "color": "#6366F1",
            },
            {
                "id": "pdf_to_xlsx",
                "name_key": "tool_pdf_excel_title",
                "desc_key": "tool_pdf_excel_desc",
                "color": "#6366F1",
            },
            {
                "id": "pdf_to_pptx",
                "name_key": "tool_pdf_ppt_title",
                "desc_key": "tool_pdf_ppt_desc",
                "color": "#6366F1",
            },
            {
                "id": "office_to_pdf",
                "name_key": "tool_office_pdf_title",
                "desc_key": "tool_office_pdf_desc",
                "color": "#6366F1",
            },
            {
                "id": "pdf_metadata",
                "name_key": "tool_metadata_title",
                "desc_key": "tool_metadata_desc",
                "color": "#0EA5E9",
            },
            {
                "id": "pdf_page_numbers",
                "name_key": "tool_page_numbers_title",
                "desc_key": "tool_page_numbers_desc",
                "color": "#0EA5E9",
            },
            {
                "id": "pdf_password",
                "name_key": "tool_password_title",
                "desc_key": "tool_password_desc",
                "color": "#0EA5E9",
            },
            {
                "id": "ocr_batch",
                "name_key": "tool_batch_ocr_title",
                "desc_key": "tool_batch_ocr_desc",
                "color": "#0EA5E9",
            },
            {
                "id": "batch_process",
                "name_key": "tool_batch_process_title",
                "desc_key": "tool_batch_process_desc",
                "color": "#0EA5E9",
            },
        ],
    },
]

# ---------------------------------------------------------------------------
# Color palette (dark / light)
# ---------------------------------------------------------------------------

PALETTE = {
    "dark": {
        "bg": "#1E1E2E",
        "sidebar": "#1A1B26",
        "card": "#252B3B",
        "card_hover": "#292E42",
        "card_border": "#3B4252",
        "text_primary": "#FFFFFF",
        "text_secondary": "#A9B1D6",
        "text_muted": "#565F89",
        "header_bg": "#1A1B26",
        "section_label": "#7AA2F7",
        "accent": "#3D59A1",
        "status_bg": "#1A1B26",
    },
    "light": {
        "bg": "#F3F2F1",
        "sidebar": "#FFFFFF",
        "card": "#FFFFFF",
        "card_hover": "#F3F2F1",
        "card_border": "#E1DFDD",
        "text_primary": "#323130",
        "text_secondary": "#605E5C",
        "text_muted": "#A19F9D",
        "header_bg": "#FFFFFF",
        "section_label": "#605E5C",
        "accent": "#00BC8C",
        "status_bg": "#FFFFFF",
    },
}

GRID_COLUMNS = 5
CARD_WIDTH = 180
CARD_HEIGHT = 120
CARD_PADX = 8
CARD_PADY = 8


# ---------------------------------------------------------------------------
# ToolCard widget
# ---------------------------------------------------------------------------

class ToolCard(ctk.CTkFrame):
    """A single clickable tool card in the launcher grid."""

    def __init__(
        self,
        master,
        tool: dict,
        palette: dict,
        on_click: Callable[[str], None],
        **kwargs,
    ):
        super().__init__(
            master,
            width=CARD_WIDTH,
            height=CARD_HEIGHT,
            corner_radius=12,
            fg_color=palette["card"],
            border_width=1,
            border_color=palette["card_border"],
            **kwargs,
        )
        self._palette = palette
        self._tool = tool
        self._on_click = on_click
        self._hovered = False

        self.grid_propagate(False)
        self.pack_propagate(False)

        self._build(palette)
        self._bind_hover()

    def _build(self, p: dict):
        self.columnconfigure(0, weight=1)

        # Draw a small accent color bar instead of an icon
        self._accent_bar = ctk.CTkFrame(self, fg_color=self._tool.get("color", p["accent"]), height=4, corner_radius=0)
        self._accent_bar.grid(row=0, column=0, sticky="ew")

        self._name_label = ctk.CTkLabel(
            self,
            text=tr(self._tool["name_key"]),
            font=ctk.CTkFont(size=14, weight="bold"),
            text_color=p["text_primary"],
            anchor="w",
        )
        self._name_label.grid(row=1, column=0, padx=14, pady=(16, 4), sticky="w")

        self._desc_label = ctk.CTkLabel(
            self,
            text=tr(self._tool["desc_key"]),
            font=ctk.CTkFont(size=12),
            text_color=p["text_secondary"],
            anchor="nw",
            justify="left",
            wraplength=CARD_WIDTH - 28,
        )
        self._desc_label.grid(row=2, column=0, padx=14, pady=(0, 10), sticky="nw")
        self.rowconfigure(2, weight=1)

    def _bind_hover(self):
        widgets = [self, self._name_label, self._desc_label]
        for w in widgets:
            w.bind("<Enter>", self._on_enter)
            w.bind("<Leave>", self._on_leave)
            w.bind("<Button-1>", self._on_click_event)
            w.configure(cursor="hand2")

    def _on_enter(self, _event=None):
        self.configure(fg_color=self._palette["card_hover"])

    def _on_leave(self, _event=None):
        self.configure(fg_color=self._palette["card"])

    def _on_click_event(self, _event=None):
        self._on_click(self._tool["id"])

    def apply_palette(self, p: dict):
        self._palette = p
        self.configure(fg_color=p["card"], border_color=p["card_border"])
        self._name_label.configure(text_color=p["text_primary"])
        self._desc_label.configure(text_color=p["text_secondary"])


# ---------------------------------------------------------------------------
# LauncherWindow
# ---------------------------------------------------------------------------

class LauncherWindow(ctk.CTk):
    """Main AlvaPDF launcher window."""

    def __init__(self):
        super().__init__()
        self._appearance = "dark"
        self._palette = PALETTE["dark"]
        self._cards: list[ToolCard] = []
        self._section_labels: list[ctk.CTkLabel] = []
        self._status_text = ctk.StringVar(value=tr("status_ready"))
        self._open_tabs = {}
        self._active_tab = "home"

        self._configure_window()
        self._build_header()
        self._build_tab_bar()
        self._build_body()
        self._build_status_bar()

    # ------------------------------------------------------------------
    # Window setup
    # ------------------------------------------------------------------

    def _configure_window(self):
        self.title("AlvaPDF")
        self.geometry("1050x680")
        self.minsize(800, 540)
        self.configure(fg_color=self._palette["bg"])
        self.grid_columnconfigure(0, weight=1)
        self.grid_rowconfigure(2, weight=1)

    # ------------------------------------------------------------------
    # Header
    # ------------------------------------------------------------------

    def _build_header(self):
        p = self._palette
        self._header = ctk.CTkFrame(
            self, fg_color=p["header_bg"], corner_radius=0, height=68
        )
        self._header.grid(row=0, column=0, sticky="ew")
        self._header.grid_propagate(False)
        self._header.columnconfigure(1, weight=1)

        # Load App Logo (Dynamically switches based on theme)
        # dark_image is used when in dark mode (PDF(1) -> light logo for dark bg)
        # light_image is used when in light mode (dark logo for white bg)
        assets_dir = Path(__file__).parent.parent / "assets"
        try:
            logo_img = ctk.CTkImage(
                light_image=Image.open(assets_dir / "logo_light.png"),
                dark_image=Image.open(assets_dir / "logo_dark.png"),
                size=(32, 32)
            )
            self._logo_label = ctk.CTkLabel(
                self._header,
                text=" AlvaPDF",
                image=logo_img,
                compound="left",
                font=ctk.CTkFont(family="Segoe UI", size=22, weight="bold"),
                text_color=p["text_primary"],
            )
        except Exception:
            # Fallback if images are missing
            self._logo_label = ctk.CTkLabel(
                self._header,
                text="AlvaPDF",
                font=ctk.CTkFont(family="Segoe UI", size=22, weight="bold"),
                text_color=p["text_primary"],
            )
            
        self._logo_label.grid(row=0, column=0, padx=20, pady=18, sticky="w")

        # Tagline
        self._tagline = ctk.CTkLabel(
            self._header,
            text=tr("header_subtitle"),
            font=ctk.CTkFont(size=12),
            text_color=p["text_muted"],
        )
        self._tagline.grid(row=0, column=1, padx=0, pady=18, sticky="w")

        # Controls (theme toggle + settings)
        controls = ctk.CTkFrame(self._header, fg_color="transparent")
        controls.grid(row=0, column=2, padx=16, pady=12, sticky="e")

        try:
            theme_img = ctk.CTkImage(
                light_image=Image.open(assets_dir / "theme_sun.png"),
                dark_image=Image.open(assets_dir / "theme_moon.png"),
                size=(18, 18)
            )
            self._theme_btn = ctk.CTkButton(
                controls,
                text="",
                image=theme_img,
                width=36,
                height=36,
                corner_radius=18,
                fg_color=p["card"],
                hover_color=p["card_hover"],
                text_color=p["text_primary"],
                font=ctk.CTkFont(size=14),
                command=self._toggle_theme,
            )
        except Exception:
            self._theme_btn = ctk.CTkButton(
                controls,
                text="",
                width=36,
                height=36,
                corner_radius=18,
                fg_color=p["card"],
                hover_color=p["card_hover"],
                text_color=p["text_primary"],
                font=ctk.CTkFont(size=14),
                command=self._toggle_theme,
            )
        self._theme_btn.grid(row=0, column=0, padx=(0, 10))

        self._settings_btn = ctk.CTkButton(
            controls,
            text="⚙",
            width=36,
            height=36,
            corner_radius=18,
            fg_color=p["card"],
            hover_color=p["card_hover"],
            text_color=p["text_primary"],
            font=ctk.CTkFont(size=18),
            command=lambda: self._open_tool("settings"),
        )
        self._settings_btn.grid(row=0, column=1)

    # ------------------------------------------------------------------
    # Tab Bar
    # ------------------------------------------------------------------

    def _build_tab_bar(self):
        p = self._palette
        self._tab_bar_outer = ctk.CTkFrame(self, fg_color=p["header_bg"], corner_radius=0, height=44)
        self._tab_bar_outer.grid(row=1, column=0, sticky="ew")
        self._tab_bar_outer.grid_propagate(False)

        self._tab_bar = ctk.CTkScrollableFrame(self._tab_bar_outer, orientation="horizontal", 
                                               height=44, fg_color="transparent",
                                               scrollbar_button_color=p["card_border"],
                                               scrollbar_button_hover_color=p["accent"])
        self._tab_bar.pack(fill="both", expand=True, padx=4)

        color_card = (PALETTE["light"]["card"], PALETTE["dark"]["card"])
        color_card_hover = (PALETTE["light"]["card_hover"], PALETTE["dark"]["card_hover"])
        color_text = (PALETTE["light"]["text_primary"], PALETTE["dark"]["text_primary"])

        self._home_btn = ctk.CTkButton(
            self._tab_bar, text=tr("tab_home"), width=80, height=28, corner_radius=8,
            fg_color=color_card, hover_color=color_card_hover, text_color=color_text,
            command=lambda: self._switch_tab("home")
        )
        self._home_btn.pack(side="left", padx=4, pady=2)

    # ------------------------------------------------------------------
    # Body (Content Area)
    # ------------------------------------------------------------------

    def _build_body(self):
        p = self._palette

        self._content_area = ctk.CTkFrame(self, fg_color=p["bg"], corner_radius=0)
        self._content_area.grid(row=2, column=0, sticky="nsew")
        self._content_area.grid_columnconfigure(0, weight=1)
        self._content_area.grid_rowconfigure(0, weight=1)

        self._home_frame = ctk.CTkScrollableFrame(
            self._content_area,
            fg_color=p["bg"],
            corner_radius=0,
            scrollbar_button_color=p["card_border"],
            scrollbar_button_hover_color=p["accent"],
        )
        self._home_frame.grid(row=0, column=0, sticky="nsew", padx=0, pady=0)
        self._home_frame.columnconfigure(0, weight=1)

        self._populate_grid(TOOL_CATEGORIES)

    def _populate_grid(self, categories: list):
        p = self._palette
        row_cursor = 0
        idx = 0

        for cat in categories:
            # Section header
            section_lbl = ctk.CTkLabel(
                self._home_frame,
                text=tr(cat["label_key"]).upper(),
                font=ctk.CTkFont(size=10, weight="bold"),
                text_color=p["section_label"],
                anchor="w",
            )
            section_lbl.grid(
                row=row_cursor,
                column=0,
                columnspan=GRID_COLUMNS,
                padx=20,
                pady=(20, 4),
                sticky="w",
            )
            self._section_labels.append(section_lbl)
            row_cursor += 1

            # Separator line
            sep = ctk.CTkFrame(
                self._home_frame, height=1, fg_color=p["card_border"], corner_radius=0
            )
            sep.grid(
                row=row_cursor,
                column=0,
                columnspan=GRID_COLUMNS,
                padx=20,
                pady=(0, 10),
                sticky="ew",
            )
            row_cursor += 1

            # Cards grid
            tools = cat["tools"]
            for idx, tool in enumerate(tools):
                col = idx % GRID_COLUMNS
                if col == 0 and idx != 0:
                    row_cursor += 1

                card = ToolCard(
                    self._home_frame,
                    tool=tool,
                    palette=p,
                    on_click=self._open_tool,
                )
                card.grid(
                    row=row_cursor,
                    column=col,
                    padx=CARD_PADX,
                    pady=CARD_PADY,
                    sticky="nsew",
                )
                self._cards.append(card)

            row_cursor += 1

        # Configure grid columns to expand evenly
        for c in range(GRID_COLUMNS):
            self._home_frame.columnconfigure(c, weight=1, uniform="card_col")

    # ------------------------------------------------------------------
    # Status bar
    # ------------------------------------------------------------------

    def _build_status_bar(self):
        p = self._palette
        self._status_bar = ctk.CTkFrame(
            self, fg_color=p["status_bg"], corner_radius=0, height=28
        )
        self._status_bar.grid(row=3, column=0, sticky="ew")
        self._status_bar.grid_propagate(False)
        self._status_bar.columnconfigure(1, weight=1)

        self._status_label = ctk.CTkLabel(
            self._status_bar,
            textvariable=self._status_text,
            font=ctk.CTkFont(size=11),
            text_color=p["text_muted"],
            anchor="w",
        )
        self._status_label.grid(row=0, column=0, padx=16, pady=4, sticky="w")

        tool_count = sum(len(c["tools"]) for c in TOOL_CATEGORIES)
        self._count_label = ctk.CTkLabel(
            self._status_bar,
            text=tr("status_tools_available", tool_count),
            font=ctk.CTkFont(size=11),
            text_color=p["text_muted"],
            anchor="e",
        )
        self._count_label.grid(row=0, column=2, padx=16, pady=4, sticky="e")

    # ------------------------------------------------------------------
    # Event handlers
    # ------------------------------------------------------------------

    def _open_tool(self, tool_id: str):
        """Dispatch to the appropriate tool window, creating a tab if needed."""
        if tool_id in self._open_tabs:
            self._switch_tab(tool_id)
            return

        name = tool_id
        if tool_id == "settings":
            name = tr("Settings")
            
        for cat in TOOL_CATEGORIES:
            for t in cat["tools"]:
                if t["id"] == tool_id:
                    name = tr(t["name_key"])
                    break

        self._status_text.set(tr("status_opening", name))

        from ui import tool_registry
        handler = tool_registry.get(tool_id)
        if not handler:
            self._show_coming_soon(name)
            self.after(3000, lambda: self._status_text.set(tr("status_ready")))
            return

        color_card = (PALETTE["light"]["card"], PALETTE["dark"]["card"])
        color_card_hover = (PALETTE["light"]["card_hover"], PALETTE["dark"]["card_hover"])
        color_text = (PALETTE["light"]["text_primary"], PALETTE["dark"]["text_primary"])

        btn = ctk.CTkButton(
            self._tab_bar, text=name, width=100, height=28, corner_radius=8,
            fg_color=color_card, hover_color=color_card_hover, text_color=color_text,
            command=lambda tid=tool_id: self._switch_tab(tid)
        )
        btn.pack(side="left", padx=(4, 1), pady=2)
        
        close_btn = ctk.CTkButton(
            self._tab_bar, text="X", width=28, height=28, corner_radius=8,
            fg_color=color_card, hover_color="#D32F2F", text_color=color_text,
            command=lambda tid=tool_id: self._close_tab(tid)
        )
        close_btn.pack(side="left", padx=(1, 4), pady=2)

        tool_frame = handler(self._content_area)
        tool_frame.grid(row=0, column=0, sticky="nsew")

        self._open_tabs[tool_id] = {
            "btn": btn,
            "close_btn": close_btn,
            "tool_frame": tool_frame
        }
        self._switch_tab(tool_id)
        self.after(1000, lambda: self._status_text.set(tr("status_ready")))

    def _switch_tab(self, tool_id: str):
        color_card = (PALETTE["light"]["card"], PALETTE["dark"]["card"])
        color_accent = (PALETTE["light"]["accent"], PALETTE["dark"]["accent"])

        self._home_frame.grid_remove()
        self._home_btn.configure(fg_color=color_card)
        for tid, data in self._open_tabs.items():
            data["tool_frame"].grid_remove()
            data["btn"].configure(fg_color=color_card)
            data["close_btn"].configure(fg_color=color_card)
            
        if tool_id == "home":
            self._home_frame.grid()
            self._home_btn.configure(fg_color=color_accent)
        elif tool_id in self._open_tabs:
            self._open_tabs[tool_id]["tool_frame"].grid()
            self._open_tabs[tool_id]["btn"].configure(fg_color=color_accent)
            self._open_tabs[tool_id]["close_btn"].configure(fg_color=color_accent)
            
        self._active_tab = tool_id

    def _close_tab(self, tool_id: str):
        if tool_id in self._open_tabs:
            data = self._open_tabs.pop(tool_id)
            data["btn"].destroy()
            data["close_btn"].destroy()
            data["tool_frame"].destroy()
            if self._active_tab == tool_id:
                self._switch_tab("home")

    def _show_coming_soon(self, name: str):
        dlg = ctk.CTkToplevel(self)
        dlg.title(name)
        dlg.geometry("340x160")
        dlg.resizable(False, False)
        dlg.grab_set()
        dlg.configure(fg_color=self._palette["bg"])

        ctk.CTkLabel(
            dlg,
            text=name,
            font=ctk.CTkFont(size=16, weight="bold"),
            text_color=self._palette["text_primary"],
        ).pack(pady=(28, 6))

        ctk.CTkLabel(
            dlg,
            text=tr("msg_not_implemented"),
            font=ctk.CTkFont(size=12),
            text_color=self._palette["text_secondary"],
        ).pack(pady=(0, 18))

        ctk.CTkButton(dlg, text=tr("btn_close"), width=100, command=dlg.destroy).pack()

    def _toggle_theme(self):
        if self._appearance == "dark":
            self._appearance = "light"
            ctk.set_appearance_mode("light")
        else:
            self._appearance = "dark"
            ctk.set_appearance_mode("dark")

        self._palette = PALETTE[self._appearance]
        self._apply_palette()

    def _apply_palette(self):
        p = self._palette
        self.configure(fg_color=p["bg"])
        self._header.configure(fg_color=p["header_bg"])
        self._logo_label.configure(text_color=p["text_primary"])
        self._tagline.configure(text_color=p["text_muted"])
        self._theme_btn.configure(
            fg_color=p["card"],
            hover_color=p["card_hover"],
            text_color=p["text_primary"],
        )
        self._settings_btn.configure(
            fg_color=p["card"],
            hover_color=p["card_hover"],
            text_color=p["text_primary"],
        )
        self._tab_bar_outer.configure(fg_color=p["header_bg"])
        self._tab_bar.configure(fg_color="transparent")
        if self._active_tab == "home":
            self._home_btn.configure(fg_color=p["accent"], text_color=p["text_primary"], hover_color=p["card_hover"])
        else:
            self._home_btn.configure(fg_color=p["card"], text_color=p["text_primary"], hover_color=p["card_hover"])
            
        for tid, data in self._open_tabs.items():
            data["close_btn"].configure(fg_color=p["card"], text_color=p["text_primary"])
            if self._active_tab == tid:
                data["btn"].configure(fg_color=p["accent"], text_color=p["text_primary"], hover_color=p["card_hover"])
            else:
                data["btn"].configure(fg_color=p["card"], text_color=p["text_primary"], hover_color=p["card_hover"])

        self._content_area.configure(fg_color=p["bg"])
        self._home_frame.configure(fg_color=p["bg"])
        self._status_bar.configure(fg_color=p["status_bg"])
        self._status_label.configure(text_color=p["text_muted"])
        self._count_label.configure(text_color=p["text_muted"])

        for lbl in self._section_labels:
            lbl.configure(text_color=p["section_label"])
        for card in self._cards:
            card.apply_palette(p)
