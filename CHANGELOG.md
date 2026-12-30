# Changelog

All notable changes to **RAlvah** *(formerly AlvaPDF)* are documented in this file.

## [3.3.0] - 2026-12-30

### Added & Changed
- **100% Pure-Rust Office/HTML → PDF & PDF/A-2b Engine (`src-tauri/src/pdf_render.rs`):**
  - Replaced `LibreOfficePortable` entirely with a native Rust rendering pipeline built on `krilla 0.8`, `fontdb 0.24`, and `ttf-parser 0.25`.
  - Supports real system fonts with per-glyph fallback, exact metrics/kerning, styled headings/runs, callout boxes, tables with `colspan`/`rowspan` and repeating headers, embedded images, auto-oriented spreadsheets, visual PPTX/ODP slides (respecting `<a:bodyPr>` insets and theme colors), and strict archival PDF/A-2b export (`Archival::A2_B`).
  - Added native Rust **ODT** read/write, **ODP** reader, and **RTF** reader (Spanish escapes, Unicode, styles, colors, `\page`) in `src-tauri/src/office.rs`. Legacy binary `.doc`/`.ppt` now return an explicit message asking to save as `.docx`/`.pptx`.
  - Updated `office_to_pdf` AI tool description and `tool_office_pdf_desc` across all 20 locale files.
  - **Size reduction:** Installer `RAlvah_Setup.exe` dropped from **`170.87 MiB` → `63.93 MiB`** (**`−62.6%`**); installed folder dropped from **`519.58 MiB` → `120.84 MiB`** (**`−76.7%`**, `−401.20 MiB`). `RAlvah_Setup.iss` (`[InstallDelete]`) and `scripts/update-installed.ps1` automatically delete legacy `LibreOfficePortable` installs on upgrade.
- **Multilingual PP-OCRv5 Upgrade (`src-tauri/src/ocr.rs`):**
  - Upgraded weights from PP-OCRv3 to **PP-OCRv5** (`latin`, `auto`, `multi`, `cyrillic`, with full Spanish `ñ`/accents/`¿¡`).
  - Added pure-Rust shadow removal, auto-deskew, oriented text crops, multi-image PDF page separation (`--- Imagen N ---`), 2D XY-Cut reading order, smart post-processing (de-hyphenation, URL/decimal protection, `¿¡` spacing), `ocr_lang` selector across Settings/Inspector/Image Viewer/AI, and optional `"Mejorar con IA"` button.
- **Multi-Tab Workspace & 2-Document Split View:**
  - Up to 4 compact adaptive tabs (`w-fit max-w-[215px]`) + side-by-side Split View with draggable glass splitter and Split View button positioned right next to `+ Abrir`.
  - Smart `+ Abrir` button hidden on normal Home, visible in AI Home Chat and workspace with `"Abrir un nuevo documento"` / `"Abrir documento en una pestaña"` dropdown.
- **Integrated Image Viewer & Lightweight Editor (`src/components/ImageWorkspaceViewer.tsx`):**
  - Zoom, rotate, flip, crop, brightness/contrast/grayscale/document filters, OCR + searchable PDF, images → PDF, save/save-as, and bottom-right dimensions pill.
- **True Sheet Formats, Pagination & Polish:**
  - Real DOCX/rich-text sheet sizes (`A4`, `Carta`, `Oficio`, `A3`, custom) and portrait/landscape orientation (`w:orient`), deterministic 2-pass full-height pagination, seamless edge-to-edge page breaks (`hr[data-page-break="true"]`), Spanish AI chat placeholder (`"Pide lo que necesites o pregunta lo que sea"`), and smoother spring transitions (+200 ms).
- **Verification:** `cargo test --lib` passing **`47/47`** tests (0 failures; 1 live API test ignored).

## [3.2.0] - 2026-12-25

### Added & Improved
- **Optional BYOK AI Assistant (`src-tauri/src/ai.rs` + Glass UI):**
  - Lightweight native Rust HTTP client (`reqwest` + `rustls`, ~3.2 MiB binary delta, zero bundled LLM weights) supporting **Google Gemini**, **OpenAI**, **Anthropic Claude**, and **Custom OpenAI-Compatible** endpoints.
  - Explicit manual activation flow in **Settings**: entering an API Key reveals a green **`¿Confirmar?`** button requiring **`Sí, confirmar`** before enabling any AI UI; clearing the key immediately disables and closes all AI interfaces (enforced in both UI and `config.rs`).
  - Smooth Glass UI transitions: clicking the center stag emblem on Home glides it to the top-right and opens a Chrome-AI-search-style chat (Clock History icon stays fixed top-left); opening any document moves the stag launcher to the bottom-left with a collapsible left mini-chat drawer and persistent session history.
  - Built-in onboarding tutorial modal (`AiTutorialModal`) shown on first activation and accessible anytime via `?` / `Ver guía de uso`.
  - Embedded system prompt + **26 tools**: 12 fine-grained live document editing tools (`doc_get_content`, HTML-safe `doc_replace_text` / `doc_delete_text`, `doc_insert_paragraph`, `doc_insert_callout_box`, `doc_insert_table`, `doc_insert_image`, `doc_delete_element`, `doc_set_html`, `doc_edit_spreadsheet`, `doc_edit_presentation`, `doc_save`) plus 14 PDF, OCR, and conversion tools.
- **High-Fidelity PDF → Document Conversion Engine (`src-tauri/src/pdf_layout.rs` + `src-tauri/src/office.rs`):**
  - 4-stage PDFium geometric pipeline: recursive `XObjectForm` path & char-level extraction, CropBox origin normalization (filtering out-of-page bleed/crop marks), priority table detection (`grid`, `horizontal`, shaded, borderless) with `colspan`/`rowspan`, `div[data-callout="true"]` boxes, 2-column prose layouts, inline fill-in-the-blank recovery, lists, headings, exact margins, and 200 DPI vector cluster rasterization with edge clamping to protect neighboring text/pills.
  - Fixed `0.5pt` border parsing bug in `office.rs` and tightened callout paragraph spacing so full worksheets stay on one page.
  - Styled XLSX export (`rust_xlsxwriter::Format`) and visual PPTX slide reconstruction (`p:sp` + `p:pic`).
- **Editor UX:** Smooth `requestAnimationFrame` edge auto-scrolling when dragging images toward the top/bottom of document sheets.
- **Packaging & Verification:** Hardened `ShouldCopyLibreOffice` in `RAlvah_Setup.iss` (`icudt78.dll`, `unopkg.exe`), `cargo test --lib` passing **`29/29`** tests (0 warnings).

## [3.0.0] - 2026-12-25

### Changed & Added (Complete Rust + Tauri v2 Rewrite — **RAlvah**)
- **Renamed** project from *AlvaPDF* to **RAlvah** with new Glass-themed stag emblem (`logo_dark.png`, `logo_light.png`, multi-resolution `icon.ico` embedded in `RAlvah.exe`, `RAlvah_Setup.exe`, `unins000.exe`, and Windows `UninstallDisplayIcon`).
- **Complete native rewrite** in **Rust + Tauri v2** (zero Python runtime):
  - Cold startup reduced from `1,181 ms` → **`61 ms`** (~19× faster).
  - Main process private RAM reduced from `96.4 MB` → **`11.9 MB`** (~8× lower, plus WebView2 UI).
  - Core footprint reduced from `347.5 MiB` (`2,212` files) → **`86.8 MiB`** (`7` files).
- **Glass UI:** Frameless Windows 11 window with *Mica/Acrylic* vibrancy, *Obsidian Glass* dark and *Frosted Paper* light themes, unified drag title bar, custom glass window controls, ~80 ms frosted tooltips, and bespoke SVG icons.
- **Continuous PDF Viewer & Smart Book Mode:** Smooth vertical scrolling via `pdfjs-dist` over native Rust IPC with automatic zoom adjustment (`105% ↔ 150%`) when toggling 2-page Book Mode.
- **Direct Sheet Editor:** Direct editing for `.docx`, `.odt`, `.xlsx`, `.csv`, `.pptx`, `.txt`, `.md`, and `.html`, plus Word-style opaque page-break gaps and PDF conversion modal backed by the native PDFium visual reconstructor.
- **UX & Stability:**
  - Dedicated Home icon button that resets all active document/tool state.
  - Collapsible left **History** sidebar (closed by default, toggled with Clock icon).
  - Added `cargo:rerun-if-changed` icon directives in `src-tauri/build.rs`.
  - Audited all **20 tools** (`cargo test --lib`: `20/20` passed, 0 warnings), fixing shared `pdfium.dll` initialization in OCR, `PDF → PDF/A`, `PDF → ODT`, slot-based page rotation in `Organize`, and centered clamping in `Sign PDF`.

## [2.0.0] - 2026 (Legacy Python)
- Redesigned UI around opening documents (Stirling PDF / Adobe Acrobat style).
- Added integrated preview, 2-page Book Mode, collapsible sidebar history, minimal icon toolbar, additional iLovePDF-style tools, and early hybrid editing.

## [1.5.0] - 2026 (Legacy Python)
- Slimmed `LibreOfficePortable` down to essential conversion binaries (`166` files in `program/`).
- Switched installer to fast `zip` compression (`SolidCompression=no`), disabled `upx=True`, and preserved existing LibreOffice installs during upgrades.
- Added DirectML GPU-accelerated OCR with automatic hardware gating and CPU fallback.
- Fixed incomplete translations across all supported languages and removed unused search bar.

## [1.0.0] - 2026 (Legacy Python — `AlvaPDF`)
- Initial public beta release (`Deiva170/AlvaDPF`, preserved on branch `legacy-python` / tag `v1.0.0-python-legacy`).
- 19 PDF/document tools in a card grid, dark/light theme toggle, drag-and-drop, global settings, and MIT License.
