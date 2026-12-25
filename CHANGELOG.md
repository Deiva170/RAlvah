# Changelog

All notable changes to **RAlvah** *(formerly AlvaPDF)* are documented in this file.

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
