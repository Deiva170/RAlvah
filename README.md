# RAlvah

**RAlvah v3.0.0** *(formerly AlvaPDF)* is a free, open-source, 100% offline Windows desktop studio for PDF processing, OCR, and direct document editing — completely rewritten in **Rust + Tauri v2** with a native Glass interface (*Obsidian Glass* dark & *Frosted Paper* light).

Zero Python runtime, zero telemetry, zero subscriptions, and no file size limits.

> **Legacy Python edition:** The original Python codebase (`AlvaPDF`) is preserved on the [`legacy-python`](../../tree/legacy-python) branch and tagged as `v1.0.0-python-legacy`.

## Performance: AlvaPDF (Python) vs. RAlvah v3.0.0 (Rust)

| Metric | AlvaPDF (Python v1/v2) | RAlvah v3.0.0 (Rust + Tauri v2) | Improvement |
| :--- | ---: | ---: | :--- |
| Cold startup time | `1,181 ms` | **`61 ms`** | **~19× faster** |
| Main process private RAM | `96.4 MB` | **`11.9 MB`** | **~8× lower** *(+ WebView2 UI while open)* |
| Core size & file count | `347.5 MiB` (`2,212` files) | **`86.8 MiB`** (`7` files) | **~4× leaner** |
| Complete installer (OCR + LibreOffice) | — | **`~170 MiB`** (`zip` fast mode) | Upgrade-safe LibreOffice preservation |

## Key Features in v3.0.0

- **Native Glass UI (Windows 11):** Frameless window with native *Mica/Acrylic* vibrancy, unified drag-region title bar, custom glass window controls, *Obsidian Glass* dark & *Frosted Paper* light themes, fast ~80 ms frosted tooltips, bespoke SVG icons, and glass-themed stag brand assets.
- **Continuous PDF Viewer & Smart Book Mode:** Smooth vertical scrolling with `IntersectionObserver` page tracking, local `pdfjs-dist` worker over native Rust IPC (`read_file_bytes`), and 2-page Book Mode with automatic zoom (`105% ↔ 150%`).
- **Direct Sheet Editor:** Edit **Word (`.docx`, `.odt`)**, **Excel (`.xlsx`, `.csv`)**, **PowerPoint (`.pptx`)**, **TXT**, **Markdown**, and **HTML** directly on the sheet. Opening a PDF in edit mode prompts conversion first using the native Rust PDFium visual reconstructor (preserving colors, table shading, fonts, alignments, and embedded images).
- **Hardware-Accelerated Offline OCR:** Built-in PaddleOCR v3 (`ort` ONNX Runtime with **DirectML** GPU acceleration + automatic CPU fallback for incompatible nodes) sharing the native `pdfium.dll` binding.
- **20 Audited PDF & Document Tools:**
  - **Edit & Organize:** Direct Editor, Organize Pages (reorder, rotate, delete), Merge, Split, Crop Pages, Watermark (text/image), Sign PDF (centered & clamped placement), Page Numbers.
  - **Security & Archival:** Protect PDF (encrypt), Unlock PDF (decrypt), Redact PDF, Flatten PDF, PDF → PDF/A.
  - **Compare, Repair & Metadata:** Compare PDFs, Repair PDF, PDF Metadata Editor.
  - **Images & Optimization:** Images → PDF, PDF → Images, Compress PDF.
  - **Convert & Batch:** PDF → Word (`.docx`), PDF → Excel (`.xlsx`), PDF → PowerPoint (`.pptx`), PDF → ODT, Office → PDF (via slimmed bundled LibreOfficePortable), HTML → PDF, Batch Folder Processing.
- **Clean UX:** Dedicated Home button that resets all document state, collapsible left **History** drawer (closed by default, toggled via Clock icon), and local settings stored offline.

## Download & Installation (Windows)

1. Download the latest **`RAlvah_Setup.exe`** from [**GitHub Releases**](https://github.com/Deiva170/RAlvah/releases).
2. Run `RAlvah_Setup.exe` to install.
   - *Note on Windows SmartScreen:* Because this open-source build is not signed with a paid EV code-signing certificate, Windows may show **"Windows protected your PC"** on first launch. Click **More info → Run anyway** (verify the file with the SHA-256 checksum published on each Release).
   - *Fast upgrades:* The installer uses `zip` compression and skips overwriting `LibreOfficePortable` when an intact installation is already present.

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

To stage the installer payload (`RAlvah.exe`, `DirectML.dll`, `pdfium.dll`, `resources\models\*`, and slimmed `LibreOfficePortable`) into `dist\RAlvah` and compile `installer\RAlvah_Setup.exe`:

```powershell
"C:\Program Files\Inno Setup 7\ISCC.exe" RAlvah_Setup.iss
```

## Roadmap

1. **v3.1.0 — High-Fidelity PDF → Document Conversion Engine:** Major overhaul of the PDF-to-DOCX/ODT/HTML layout, table, typography, and visual fidelity pipeline.
2. **v3.2.0 — Optional AI Assistant (BYOK — API Key):** Zero-bloat client (~1–2 MB) allowing users to connect their own API key (Gemini, OpenAI, Anthropic, OpenRouter, or local Ollama/LM Studio) to operate all RAlvah tools via structured *Function Calling*. 100% optional and offline by default.
3. **v4.0.0 — `ralvah-headless` (AI-First Server Edition):** Cargo Workspace split exposing a zero-GUI Rust binary (**MCP server**, **REST API + OpenAPI**, and **JSON CLI**) ready for Docker, VPS, and office automation servers.

## License

RAlvah is licensed under the **MIT License** — see [LICENSE](LICENSE).

Portable LibreOffice (`MPL 2.0` / `LGPLv3`) is distributed externally in the Windows installer solely as an optional CLI conversion dependency.
