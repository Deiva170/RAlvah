import customtkinter as ctk
import threading
from typing import Callable


# ---------------------------------------------------------------------------
# Tool registry – single source of truth for every card in the launcher
# ---------------------------------------------------------------------------

TOOL_CATEGORIES = [
    {
        "label": "OCR",
        "tools": [
            {
                "id": "ocr_flash",
                "name": "Flash OCR",
                "icon": "⚡",
                "desc": "Fast text extraction for clean documents",
                "color": "#F59E0B",
            },
            {
                "id": "ocr_precise",
                "name": "Precise OCR",
                "icon": "🔬",
                "desc": "Pre-processed extraction for degraded scans",
                "color": "#8B5CF6",
            },
        ],
    },
    {
        "label": "PDF Tools",
        "tools": [
            {
                "id": "pdf_merge",
                "name": "Merge PDF",
                "icon": "🔀",
                "desc": "Combine multiple PDFs into one",
                "color": "#3B82F6",
            },
            {
                "id": "pdf_split",
                "name": "Split PDF",
                "icon": "✂️",
                "desc": "Extract pages or split into separate files",
                "color": "#3B82F6",
            },
            {
                "id": "pdf_rotate",
                "name": "Rotate & Reorder",
                "icon": "🔄",
                "desc": "Rotate pages and reorder document layout",
                "color": "#3B82F6",
            },
            {
                "id": "pdf_watermark",
                "name": "Watermark",
                "icon": "🖋️",
                "desc": "Stamp text or image watermarks on pages",
                "color": "#3B82F6",
            },
            {
                "id": "pdf_sign",
                "name": "Sign PDF",
                "icon": "✍️",
                "desc": "Place a signature image onto a PDF page",
                "color": "#3B82F6",
            },
        ],
    },
    {
        "label": "Images & PDF",
        "tools": [
            {
                "id": "img_to_pdf",
                "name": "Images → PDF",
                "icon": "🖼️",
                "desc": "Convert JPG / PNG images to a PDF file",
                "color": "#10B981",
            },
            {
                "id": "pdf_to_img",
                "name": "PDF → Images",
                "icon": "📷",
                "desc": "Render PDF pages to JPG or PNG images",
                "color": "#10B981",
            },
        ],
    },
    {
        "label": "Optimize",
        "tools": [
            {
                "id": "pdf_compress",
                "name": "Compress PDF",
                "icon": "📦",
                "desc": "Reduce file size by downscaling images",
                "color": "#EF4444",
            },
        ],
    },
    {
        "label": "Convert",
        "tools": [
            {
                "id": "html_to_pdf",
                "name": "HTML → PDF",
                "icon": "🌐",
                "desc": "Render an HTML file or URL into a PDF",
                "color": "#6366F1",
            },
            {
                "id": "pdf_to_docx",
                "name": "PDF → Word",
                "icon": "📝",
                "desc": "Export PDF content to an editable .docx",
                "color": "#6366F1",
            },
            {
                "id": "pdf_to_xlsx",
                "name": "PDF → Excel",
                "icon": "📊",
                "desc": "Extract tables from PDF into .xlsx sheets",
                "color": "#6366F1",
            },
            {
                "id": "pdf_to_pptx",
                "name": "PDF → PowerPoint",
                "icon": "📽️",
                "desc": "Convert PDF pages to PPTX slides",
                "color": "#6366F1",
            },
            {
                "id": "office_to_pdf",
                "name": "Office → PDF",
                "icon": "🏢",
                "desc": "Convert Word / Excel / PPTX via MS Office",
                "color": "#6366F1",
            },
        ],
    },
    {
        "label": "Utilities",
        "tools": [
            {
                "id": "pdf_metadata",
                "name": "Metadata Editor",
                "icon": "🏷️",
                "desc": "View and edit PDF document properties",
                "color": "#0EA5E9",
            },
            {
                "id": "pdf_page_numbers",
                "name": "Page Numbers",
                "icon": "🔢",
                "desc": "Stamp page numbers onto every page",
                "color": "#0EA5E9",
            },
            {
                "id": "pdf_password",
                "name": "Password",
                "icon": "🔐",
                "desc": "Protect or unlock a password-protected PDF",
                "color": "#0EA5E9",
            },
            {
                "id": "ocr_batch",
                "name": "Batch OCR",
                "icon": "📂",
                "desc": "OCR every image/PDF in a folder at once",
                "color": "#0EA5E9",
            },
            {
                "id": "batch_process",
                "name": "Batch Process",
                "icon": "⚙️",
                "desc": "Compress, rotate or convert a whole folder of PDFs",
                "color": "#0EA5E9",
            },
            {
                "id": "settings",
                "name": "Settings",
                "icon": "🔧",
                "desc": "Configure app preferences and defaults",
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
        "bg": "#1A1A2E",
        "sidebar": "#16213E",
        "card": "#0F3460",
        "card_hover": "#1A4A7A",
        "card_border": "#1E5F8A",
        "text_primary": "#E2E8F0",
        "text_secondary": "#94A3B8",
        "text_muted": "#64748B",
        "header_bg": "#0D1B2A",
        "section_label": "#475569",
        "accent": "#3B82F6",
        "status_bg": "#0D1B2A",
    },
    "light": {
        "bg": "#F1F5F9",
        "sidebar": "#E2E8F0",
        "card": "#FFFFFF",
        "card_hover": "#EFF6FF",
        "card_border": "#BFDBFE",
        "text_primary": "#1E293B",
        "text_secondary": "#475569",
        "text_muted": "#94A3B8",
        "header_bg": "#FFFFFF",
        "section_label": "#94A3B8",
        "accent": "#3B82F6",
        "status_bg": "#E2E8F0",
    },
}

GRID_COLUMNS = 4
CARD_WIDTH = 200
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

        self._icon_label = ctk.CTkLabel(
            self,
            text=self._tool["icon"],
            font=ctk.CTkFont(size=30),
            text_color=self._tool["color"],
        )
        self._icon_label.grid(row=0, column=0, padx=12, pady=(18, 2), sticky="w")

        self._name_label = ctk.CTkLabel(
            self,
            text=self._tool["name"],
            font=ctk.CTkFont(size=13, weight="bold"),
            text_color=p["text_primary"],
            anchor="w",
        )
        self._name_label.grid(row=1, column=0, padx=12, pady=(0, 2), sticky="ew")

        self._desc_label = ctk.CTkLabel(
            self,
            text=self._tool["desc"],
            font=ctk.CTkFont(size=10),
            text_color=p["text_secondary"],
            anchor="w",
            wraplength=CARD_WIDTH - 24,
        )
        self._desc_label.grid(row=2, column=0, padx=12, pady=(0, 12), sticky="ew")

    def _bind_hover(self):
        widgets = [self, self._icon_label, self._name_label, self._desc_label]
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
        self._status_text = ctk.StringVar(value="Ready")

        self._configure_window()
        self._build_header()
        self._build_body()
        self._build_status_bar()

    # ------------------------------------------------------------------
    # Window setup
    # ------------------------------------------------------------------

    def _configure_window(self):
        self.title("AlvaPDF — PDF & Document Processing Hub")
        self.geometry("1050x680")
        self.minsize(800, 540)
        self.configure(fg_color=self._palette["bg"])
        self.grid_columnconfigure(0, weight=1)
        self.grid_rowconfigure(1, weight=1)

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

        # App logo / name
        self._logo_label = ctk.CTkLabel(
            self._header,
            text="  📄 AlvaPDF",
            font=ctk.CTkFont(family="Segoe UI", size=22, weight="bold"),
            text_color=p["text_primary"],
        )
        self._logo_label.grid(row=0, column=0, padx=20, pady=18, sticky="w")

        # Tagline
        self._tagline = ctk.CTkLabel(
            self._header,
            text="PDF & Document Processing Hub",
            font=ctk.CTkFont(size=12),
            text_color=p["text_muted"],
        )
        self._tagline.grid(row=0, column=1, padx=0, pady=18, sticky="w")

        # Controls (search + theme toggle)
        controls = ctk.CTkFrame(self._header, fg_color="transparent")
        controls.grid(row=0, column=2, padx=16, pady=12, sticky="e")

        self._search_var = ctk.StringVar()
        self._search_var.trace_add("write", self._on_search_change)

        self._search_entry = ctk.CTkEntry(
            controls,
            placeholder_text="🔍  Search tools…",
            textvariable=self._search_var,
            width=200,
            height=36,
            corner_radius=18,
        )
        self._search_entry.grid(row=0, column=0, padx=(0, 10))

        self._theme_btn = ctk.CTkButton(
            controls,
            text="☀️",
            width=36,
            height=36,
            corner_radius=18,
            fg_color=p["card"],
            hover_color=p["card_hover"],
            text_color=p["text_primary"],
            font=ctk.CTkFont(size=16),
            command=self._toggle_theme,
        )
        self._theme_btn.grid(row=0, column=1)

    # ------------------------------------------------------------------
    # Body (scrollable grid)
    # ------------------------------------------------------------------

    def _build_body(self):
        p = self._palette

        self._body_outer = ctk.CTkFrame(self, fg_color=p["bg"], corner_radius=0)
        self._body_outer.grid(row=1, column=0, sticky="nsew")
        self._body_outer.grid_columnconfigure(0, weight=1)
        self._body_outer.grid_rowconfigure(0, weight=1)

        self._scroll = ctk.CTkScrollableFrame(
            self._body_outer,
            fg_color=p["bg"],
            corner_radius=0,
            scrollbar_button_color=p["card_border"],
            scrollbar_button_hover_color=p["accent"],
        )
        self._scroll.grid(row=0, column=0, sticky="nsew", padx=0, pady=0)
        self._scroll.columnconfigure(0, weight=1)

        self._populate_grid(TOOL_CATEGORIES)

    def _populate_grid(self, categories: list):
        p = self._palette
        row_cursor = 0

        for cat in categories:
            # Section header
            section_lbl = ctk.CTkLabel(
                self._scroll,
                text=cat["label"].upper(),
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
                self._scroll, height=1, fg_color=p["card_border"], corner_radius=0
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
                    self._scroll,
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
            self._scroll.columnconfigure(c, weight=1, uniform="card_col")

    # ------------------------------------------------------------------
    # Status bar
    # ------------------------------------------------------------------

    def _build_status_bar(self):
        p = self._palette
        self._status_bar = ctk.CTkFrame(
            self, fg_color=p["status_bg"], corner_radius=0, height=28
        )
        self._status_bar.grid(row=2, column=0, sticky="ew")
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
            text=f"{tool_count} tools available",
            font=ctk.CTkFont(size=11),
            text_color=p["text_muted"],
            anchor="e",
        )
        self._count_label.grid(row=0, column=2, padx=16, pady=4, sticky="e")

    # ------------------------------------------------------------------
    # Event handlers
    # ------------------------------------------------------------------

    def _open_tool(self, tool_id: str):
        """Dispatch to the appropriate tool window."""
        # Find human-readable name for status
        name = tool_id
        for cat in TOOL_CATEGORIES:
            for t in cat["tools"]:
                if t["id"] == tool_id:
                    name = t["name"]
                    break

        self._status_text.set(f"Opening: {name}…")

        # Tool window registry — modules will register here as they are built
        from ui import tool_registry
        handler = tool_registry.get(tool_id)
        if handler:
            self.after(50, lambda: handler(self))
        else:
            self._show_coming_soon(name)

        self.after(3000, lambda: self._status_text.set("Ready"))

    def _show_coming_soon(self, name: str):
        dlg = ctk.CTkToplevel(self)
        dlg.title(name)
        dlg.geometry("340x160")
        dlg.resizable(False, False)
        dlg.grab_set()
        dlg.configure(fg_color=self._palette["bg"])

        ctk.CTkLabel(
            dlg,
            text=f"🚧  {name}",
            font=ctk.CTkFont(size=16, weight="bold"),
            text_color=self._palette["text_primary"],
        ).pack(pady=(28, 6))

        ctk.CTkLabel(
            dlg,
            text="This module is not yet implemented.\nCome back soon!",
            font=ctk.CTkFont(size=12),
            text_color=self._palette["text_secondary"],
        ).pack(pady=(0, 18))

        ctk.CTkButton(dlg, text="Close", width=100, command=dlg.destroy).pack()

    def _on_search_change(self, *_args):
        query = self._search_var.get().strip().lower()
        for card in self._cards:
            tool = card._tool
            visible = (
                query == ""
                or query in tool["name"].lower()
                or query in tool["desc"].lower()
            )
            if visible:
                card.grid()
            else:
                card.grid_remove()

    def _toggle_theme(self):
        if self._appearance == "dark":
            self._appearance = "light"
            ctk.set_appearance_mode("light")
            self._theme_btn.configure(text="🌙")
        else:
            self._appearance = "dark"
            ctk.set_appearance_mode("dark")
            self._theme_btn.configure(text="☀️")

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
        self._body_outer.configure(fg_color=p["bg"])
        self._scroll.configure(fg_color=p["bg"])
        self._status_bar.configure(fg_color=p["status_bg"])
        self._status_label.configure(text_color=p["text_muted"])
        self._count_label.configure(text_color=p["text_muted"])

        for lbl in self._section_labels:
            lbl.configure(text_color=p["section_label"])
        for card in self._cards:
            card.apply_palette(p)
