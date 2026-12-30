# RAlvah

**RAlvah v3.3.0** *(formerly AlvaPDF)* is a free, open-source, offline-first Windows desktop studio for PDF processing, multilingual OCR (**PP-OCRv5**), high-fidelity bidirectional document conversion, and direct editing — written in **100% pure Rust + Tauri v2** (zero LibreOffice, zero Python) with a native Glass interface (*Obsidian Glass* dark & *Frosted Paper* light) and an optional BYOK AI Assistant.

Zero Python runtime, zero telemetry, zero subscriptions, and no file size limits.

> **Legacy Python edition:** The original Python codebase (`AlvaPDF`) is preserved on the [`legacy-python`](../../tree/legacy-python) branch and tagged as `v1.0.0-python-legacy`.

## Performance: AlvaPDF (Python) vs. RAlvah v3.3.0 (Rust)

| Metric | AlvaPDF (Python v1/v2) | RAlvah v3.3.0 (Rust + Tauri v2) | Improvement |
| :--- | ---: | ---: | :--- |
| Cold startup time | `1,181 ms` | **`45 ms`** | **~26× faster** |
| Main process private RAM | `96.4 MB` | **`5.68 MB`** | **~17× lower** *(+ WebView2 UI while open)* |
| Core size & file count | `347.5 MiB` (`2,212` files) | **`116.51 MiB`** (`11` files) | **~3× leaner** *(201× fewer files)* |
| Installed footprint (complete app) | `519.58 MiB` *(w/ LibreOffice)* | **`120.83 MiB`** *(pure Rust)* | **`−76.7%`** (`−398.75 MiB`) |
| Complete installer (PP-OCRv5 + pure-Rust Office/PDF) | `170.87 MiB` *(w/ LibreOffice)* | **`63.94 MiB`** (`zip` fast mode) | **`−62.6%`**, zero LibreOffice |

## Key Features in v3.3.0

- **100% Pure-Rust Office/HTML → PDF & PDF/A-2b Engine (Zero LibreOffice):** Built on `krilla`, `fontdb`, and `ttf-parser` (`src-tauri/src/pdf_render.rs`) with real system fonts, per-glyph fallback, wrapped tables with `colspan`/`rowspan` and repeating headers, callouts, images, auto-oriented spreadsheets, visual PPTX/ODP slides, native ODT/ODP/RTF read/write, and strict archival PDF/A-2b export — removing 401 MiB of `LibreOfficePortable`.
- **Multilingual PP-OCRv5 Offline OCR:** Upgraded from v3 to **PP-OCRv5** (`latin`, `auto`, `multi`, `cyrillic` with full Spanish `ñ`/accents/`¿¡`), **DirectML** GPU acceleration with automatic CPU fallback, pure-Rust shadow removal, auto-deskew, oriented crops, multi-image PDF page separation, 2D XY-Cut reading order, smart post-processing (de-hyphenation, URL/decimal protection), and optional `"Mejorar con IA"` cleanup.
- **Multi-Tab Workspace, Split View & Smart `+ Abrir`:** Up to **4 compact adaptive tabs**, side-by-side **2-document Split View** with draggable glass divider, smart `+ Abrir` dropdown (`Abrir un nuevo documento` / `Abrir documento en una pestaña`, hidden on normal Home), and smoother spring transitions (+200 ms).
- **Integrated Image Viewer & Lightweight Editor:** Open images directly in `ImageWorkspaceViewer` with zoom, rotate, flip, crop, brightness/contrast/grayscale/document filters, OCR + searchable PDF export, and images → PDF.
- **True Sheet Formats & Pagination:** Real page dimensions (`A4`, `Carta`, `Oficio`, `A3`, custom) and portrait/landscape orientation (`w:orient`), deterministic 2-pass pagination, and seamless edge-to-edge page breaks.

- **Optional BYOK AI Assistant (Zero Bloat):** Connect your own API Key (Gemini, OpenAI, Anthropic, or OpenAI-compatible local endpoints) with explicit green **`¿Confirmar?`** activation (clearing the key disables all AI UI instantly). Features a Chrome-search-inspired Home chat (stag logo glides top-right while the Clock History icon stays fixed top-left), a bottom-left launcher + mini-chat drawer when documents are open, built-in tutorial, and 26 live editing/PDF/OCR tools.
- **High-Fidelity PDF → Document Conversion Engine:** Shared 4-stage Rust PDFium geometric engine (`pdf_layout.rs`) with CropBox normalization, multi-line tables (`grid`/`horizontal`/shaded/borderless), `colspan`/`rowspan`, callout boxes, 2-column layouts, inline blank-line recovery, vector diagram rasterization, styled XLSX, and visual PPTX reconstruction.

- **Native Glass UI (Windows 11):** Frameless window with native *Mica/Acrylic* vibrancy, unified drag-region title bar, custom glass window controls, *Obsidian Glass* dark & *Frosted Paper* light themes, fast ~80 ms frosted tooltips, bespoke SVG icons, and glass-themed stag brand assets.
- **Continuous PDF Viewer & Smart Book Mode:** Smooth vertical scrolling with `IntersectionObserver` page tracking, local `pdfjs-dist` worker over native Rust IPC (`read_file_bytes`), and 2-page Book Mode with automatic zoom (`105% ↔ 150%`).
- **Direct Sheet Editor:** Edit **Word (`.docx`, `.odt`)**, **Excel (`.xlsx`, `.csv`)**, **PowerPoint (`.pptx`)**, **TXT**, **Markdown**, and **HTML** directly on the sheet. Opening a PDF in edit mode prompts conversion first using the native Rust PDFium visual reconstructor (preserving colors, table shading, fonts, alignments, and embedded images).
- **Hardware-Accelerated Offline OCR:** Built-in **PP-OCRv5** (`ort` ONNX Runtime with **DirectML** GPU acceleration + automatic CPU fallback for incompatible nodes) sharing the native `pdfium.dll` binding across 4 language profiles (`latin`, `auto`, `multi`, `cyrillic`).
- **20 Audited PDF & Document Tools:**
  - **Edit & Organize:** Direct Editor, Organize Pages (reorder, rotate, delete), Merge, Split, Crop Pages, Watermark (text/image), Sign PDF (centered & clamped placement), Page Numbers.
  - **Security & Archival:** Protect PDF (encrypt), Unlock PDF (decrypt), Redact PDF, Flatten PDF, PDF → PDF/A.
  - **Compare, Repair & Metadata:** Compare PDFs, Repair PDF, PDF Metadata Editor.
  - **Images & Optimization:** Images → PDF, PDF → Images, Compress PDF.
  - **Convert & Batch:** PDF → Word (`.docx`), PDF → Excel (`.xlsx`), PDF → PowerPoint (`.pptx`), PDF → ODT, Office → PDF (100% pure-Rust `krilla` engine — zero LibreOffice), HTML → PDF, PDF → PDF/A-2b, Batch Folder Processing.
- **Clean UX:** Dedicated Home button that resets all document state, collapsible left **History** drawer (closed by default, toggled via Clock icon), and local settings stored offline.

## Download & Installation (Windows)

1. Download the latest **`RAlvah_Setup.exe`** from [**GitHub Releases**](https://github.com/Deiva170/RAlvah/releases).
2. Run `RAlvah_Setup.exe` to install.
   - *Note on Windows SmartScreen:* Because this open-source build is not signed with a paid EV code-signing certificate, Windows may show **"Windows protected your PC"** on first launch. Click **More info → Run anyway** (verify the file with the SHA-256 checksum published on each Release).
   - *Fast upgrades:* The installer uses `zip` compression and automatically removes any legacy `LibreOfficePortable` folder from earlier versions.

## Building From Source

### Prerequisites
- **Node.js** 22+ and `npm`
- **Rust** (`rustup`, MSVC toolchain) + **Visual Studio Build Tools** (C++ desktop workload + Windows SDK)
- **Inno Setup 7** *(optional, only to compile `RAlvah_Setup.exe`)*

### Steps
```powershell
npm install
npx tauri build --no-bundle
```

The release binary is output to `src-tauri\target\release\RAlvah.exe`. To run backend unit tests:

```powershell
cd src-tauri
cargo test --lib
```

To stage the installer payload (`RAlvah.exe`, `DirectML.dll`, `pdfium.dll`, and `resources\models\*`) into `dist\RAlvah` and compile `installer\RAlvah_Setup.exe`:

```powershell
"C:\Program Files\Inno Setup 7\ISCC.exe" RAlvah_Setup.iss
```

## Roadmap

1. **v3.1.0 — High-Fidelity PDF → Document Conversion Engine:** ✅ *Completed* — Unified 4-stage PDFium geometric pipeline for `.docx`, `.odt`, `.html`, `.xlsx`, and `.pptx`.
2. **v3.2.0 — Optional AI Assistant (BYOK — API Key):** ✅ *Completed* — Lightweight Rust HTTP client (`reqwest` + `rustls`), explicit `¿Confirmar?` activation, animated Glass chat, mini-chat drawer, tutorial, and 26 live tools.
3. **v3.3.0 — Zero LibreOffice, PP-OCRv5 & Multi-View Studio:** ✅ *Completed* — Pure-Rust `krilla` Office/HTML → PDF & PDF/A-2b engine (`−62.6%` installer size), native ODT/ODP/RTF, multilingual PP-OCRv5, 4-tab + Split View workspace, and integrated Image Viewer/Editor.
4. **`ralvah-lib` — Standalone MIT Rust Crates (`ralvah-pdf`, `ralvah-ocr`, `ralvah-office`):** 🚧 *In Progress (separate repo)* — Independently decoupled Rust libraries extracted from RAlvah for reuse across GitHub and `crates.io`.
5. **v3.4.0 — Windows Portable Edition:** 📋 *Planned* — Zero-install self-contained portable package with local settings/history stored alongside `RAlvah.exe` (USB-friendly, zero `%APPDATA%` footprint).
6. **v3.5.0 — Native Linux Edition:** 📋 *Planned* — Cross-platform Linux desktop builds (`.AppImage` / `.deb`) using `libpdfium.so`, CPU-only PP-OCRv5 (no DirectML dependency), and native system font rendering.
7. **v4.0.0 — `ralvah-headless` (AI-First Server Edition):** 🚧 *In Progress (separate repo)* — Zero-GUI Rust server binary (**MCP server**, **REST API + OpenAPI**, **JSON CLI**, and **Docker** image) powered by `ralvah-lib` for office servers, VPS, and AI agents.

## License

RAlvah is licensed under the **MIT License** — see [LICENSE](LICENSE).

All PDF, Office, HTML, Markdown, TXT, and PDF/A-2b conversions run natively in Rust without external office suites.
