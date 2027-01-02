# RAlvah

**RAlvah v3.4.0** *(formerly AlvaPDF)* is a free, open-source, offline-first Windows desktop studio for PDF processing, multilingual OCR (**PP-OCRv5** bundled + optional on-demand **PP-OCRv6**, **PP-DocLayoutV3** & **SLANet_plus**), high-fidelity bidirectional document conversion, image editing, and direct Office editing — written in **100% pure Rust + Tauri v2** (zero LibreOffice, zero Python) with a native Glass interface (*Obsidian Glass* dark & *Frosted Paper* light), **20 languages with RTL support**, offline detection, and an optional BYOK AI Assistant.

Powered by the standalone MIT engines [`ralvah-pdf`](https://crates.io/crates/ralvah-pdf), [`ralvah-ocr`](https://crates.io/crates/ralvah-ocr), and [`ralvah-office`](https://crates.io/crates/ralvah-office) **v0.3.0** — zero Python runtime, zero telemetry, zero subscriptions, and no file size limits.

> **Legacy Python edition:** The original Python codebase (`AlvaPDF`) is preserved on the [`legacy-python`](../../tree/legacy-python) branch and tagged as `v1.0.0-python-legacy`.

## Performance: AlvaPDF (Python) vs. RAlvah v3.4.0 (Rust)

| Metric | AlvaPDF (Python v1/v2) | RAlvah v3.4.0 (Rust + Tauri v2) | Improvement |
| :--- | ---: | ---: | :--- |
| Cold startup time | `1,181 ms` | **`143 ms`** *(v3.3.0 baseline)* | **~8× faster** |
| Main process private RAM | `96.4 MB` | **`12.0 MB`** *(v3.3.0 baseline)* | **~8× lower** *(+ WebView2 UI while open)* |
| Core size & file count | `347.5 MiB` (`2,212` files) | **`122.64 MiB`** (`11` files) | **~2.8× leaner** *(201× fewer files)* |
| Installed footprint (complete app) | `519.58 MiB` *(w/ LibreOffice)* | **`122.64 MiB`** *(pure Rust)* | **`−76.4%`** (`−396.94 MiB`) |
| Complete installer (PP-OCRv5 + pure-Rust Office/PDF) | `170.87 MiB` *(w/ LibreOffice)* | **`66.52 MiB`** (`zip` fast mode) | **`−61.1%`**, zero LibreOffice |

## Key Features in v3.4.0

- **Engines Upgraded to `v0.3.0` (`ralvah-pdf`, `ralvah-ocr`, `ralvah-office`):**
  - **40+ PDF & Print Imposition Tools:** Adds 18 new operations on top of the existing suite — grouped cleanly in **Page Tools** (resize, interleave, reverse, insert/remove blank pages), **Sanitize PDF** (metadata/XMP, JS, actions, attachments, annotations), **Print & Imposition** (N-up `2/4/6/9/16-up`, booklet saddle-stitch, manual duplex odd/even, poster tiling, print/bleed/crop/registration marks, and grayscale/B&W/invert/toner-save color conversion), plus extensions inside Split (*by MB*, *by bookmarks*, *double 2-in-1 pages*), Crop (*auto-crop white margins*), Watermark (*image watermark*, *PDF overlay*), Images (*extract embedded*, *remove images*), and Metadata (*bookmarks editor*, *embedded attachments*).
  - **Pure-Rust Office → PDF Fidelity:** Full PPTX `theme → slideMaster → slideLayout → slide` inheritance, DOCX `keepNext`/`keepLines`/floating tables/anchored images/multi-column sections, and XLSX merged cells & column widths — still 100% LibreOffice-free (`krilla`).
- **Multilingual PP-OCRv5 + Optional On-Demand PP-OCRv6 & Neural Tables:**
  - Bundled **PP-OCRv5** base models (`latin`, `auto`, `multi`, `cyrillic`) with **DirectML** GPU acceleration and automatic CPU fallback.
  - On-demand **Optional OCR Models Manager** in *Settings* (official Apache 2.0 downloads, never bloating the base installer):
    - `PP-OCRv6 Small` (~30 MB): unified single-pass Latin + CJK recognition.
    - `PP-DocLayoutV3 + SLANet_plus` (~132 MB): neural layout detection and structured table extraction with **Markdown (`.md`)** and **HTML (`.html`)** copy/export.
    - Extra `PP-OCRv5` script packs for **Korean**, **Arabic / Persian**, and **Devanagari / Hindi** (also powering hybrid `PP-OCRv6 → v5` rescue in `Auto` mode).
- **Native Rust PDF Viewer & Image Editor (v3.3.5):**
  - Continuous PDF viewer backed directly by native Rust **PDFium** (`pdfium-render` + bounded LRU caches, binary IPC) — removed `pdfjs-dist` completely (`−1.71 MB` JS).
  - Integrated **Image Viewer & Editor** backed by native Rust `image_ops.rs` (zoom, rotate, flip, crop, brightness/contrast/grayscale, OCR, searchable PDF, and image → PDF).
  - Atomic Rust persistence for AI chat sessions (`%APPDATA%\RAlvah\ai_sessions.json`).
- **20-Language UI, RTL & Offline Mode (v3.3.5):**
  - Fully localized across **20 languages** (`1,242` audited keys per locale) with automatic RTL direction for Arabic and Urdu (keeping document/canvas areas LTR).
  - Live internet connectivity check with a crisp `WifiOff` indicator when the AI Assistant is enabled without a connection.
- **Multi-Tab Workspace, Split View & Smart `+ Abrir`:** Up to **4 compact adaptive tabs**, side-by-side **2-document Split View** with draggable glass divider, smart `+ Abrir` dropdown, and smooth spring transitions.
- **Optional BYOK AI Assistant (Zero Bloat):** Connect your own API Key (Gemini, OpenAI, Anthropic, or OpenAI-compatible local endpoints) with explicit green **`¿Confirmar?`** activation (clearing the key disables all AI UI instantly), animated Home chat, bottom-left mini-chat drawer, tutorial, and 26 live editing/PDF/OCR tools.
- **Native Glass UI (Windows 11):** Frameless window with native *Mica/Acrylic* vibrancy, unified drag-region title bar, custom glass window controls, *Obsidian Glass* dark & *Frosted Paper* light themes, frosted tooltips, bespoke SVG icons, and glass-themed stag brand assets.

## Download & Installation (Windows)

1. Download the latest **`RAlvah_Setup.exe`** from [**GitHub Releases**](https://github.com/Deiva170/RAlvah/releases).
2. Run `RAlvah_Setup.exe` to install.
   - *Note on Windows SmartScreen:* Because this open-source build is not signed with a paid EV code-signing certificate, Windows may show **"Windows protected your PC"** on first launch. Click **More info → Run anyway** (verify the file with the SHA-256 checksum published on each Release).
   - *Fast upgrades:* The installer uses `zip` compression and automatically removes any legacy `LibreOfficePortable` folder from earlier versions.

## Building From Source

### Prerequisites
- **Node.js** 22+ and `npm`
- **Rust** 1.92+ (`rustup`, MSVC toolchain) + **Visual Studio Build Tools** (C++ desktop workload + Windows SDK)
- **Inno Setup 7** *(optional, only to compile `RAlvah_Setup.exe`)*

### Steps
```powershell
npm install
npm run build
cargo build --release --manifest-path src-tauri\Cargo.toml --features tauri/custom-protocol
```

The release binary is output to `src-tauri\target\release\RAlvah.exe`. To run backend unit tests:

```powershell
cargo test --manifest-path src-tauri\Cargo.toml --lib
```

To stage the base installer payload (`RAlvah.exe`, `DirectML.dll`, `pdfium.dll`, and the 8 base `PP-OCRv5` files from `src-tauri\resources\models\`) into `dist\RAlvah` and compile `installer\RAlvah_Setup.exe`:

```powershell
"C:\Program Files\Inno Setup 7\ISCC.exe" RAlvah_Setup.iss
```

## Roadmap

1. **v3.1.0 — High-Fidelity PDF → Document Conversion Engine:** ✅ *Completed* — Unified 4-stage PDFium geometric pipeline for `.docx`, `.odt`, `.html`, `.xlsx`, and `.pptx`.
2. **v3.2.0 — Optional AI Assistant (BYOK — API Key):** ✅ *Completed* — Lightweight Rust HTTP client (`reqwest` + `rustls`), explicit `¿Confirmar?` activation, animated Glass chat, mini-chat drawer, tutorial, and 26 live tools.
3. **v3.3.0 — Zero LibreOffice, PP-OCRv5 & Multi-View Studio:** ✅ *Completed* — Pure-Rust `krilla` Office/HTML → PDF & PDF/A-2b engine, native ODT/ODP/RTF, multilingual PP-OCRv5, 4-tab + Split View workspace, and integrated Image Viewer/Editor.
4. **v3.3.5 — Native Rust Viewer/Image Pipeline, Offline Mode & 20-Language i18n:** ✅ *Completed* — Native PDFium viewer (`−1.71 MB` JS, zero `pdfjs-dist`), Rust image editor, atomic Rust AI sessions, offline `WifiOff` indicator, and 20-language + RTL UI.
5. **v3.4.0 — Engines v0.3.0, 40+ PDF/Print Tools & Optional PP-OCRv6 / Neural Tables:** ✅ *Completed* — Upgraded `ralvah-pdf`, `ralvah-ocr`, and `ralvah-office` to `0.3.0`; added 18 new PDF & print imposition tools (N-up, Booklet, Manual Duplex, Poster, Print Marks, Color/Toner Save, Auto-Crop, Sanitize, Resize, Interleave, Reverse, Blanks, Image Watermark, PDF Overlay, Bookmarks, Attachments, Embedded Images); added PP-OCRv6, PP-DocLayoutV3 + SLANet_plus Markdown/HTML table extraction, 3 extra script packs, and an on-demand Apache 2.0 model manager.
6. **v3.5.0 — Windows Portable Edition:** 📋 *Planned* — Zero-install self-contained portable package with local settings/history stored alongside `RAlvah.exe` (USB-friendly, zero `%APPDATA%` footprint).
7. **v3.6.0 — Native Linux Edition:** 📋 *Planned* — Cross-platform Linux desktop builds (`.AppImage` / `.deb`) using `libpdfium.so`, CPU-only PP-OCRv5/v6 (no DirectML dependency), and native system font rendering.

## License

RAlvah is licensed under the **MIT License** — see [LICENSE](LICENSE).

All PDF, Office, HTML, Markdown, TXT, and PDF/A-2b conversions run natively in Rust without external office suites.
