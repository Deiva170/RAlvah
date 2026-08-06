# AlvaPDF

AlvaPDF is a standalone Windows desktop application — a local PDF and document processing hub, similar in concept to PDF24. Built with Python 3.14 and CustomTkinter (dark-mode GUI), it is designed to be packaged as a single-file `.exe` using PyInstaller.

All runtime libraries are MIT, BSD, Apache 2.0, or HPND licensed, ensuring no AGPL or GPL libraries are used in the runtime bundle.

## Features

The application features a launcher grid with 21 tools organized into 6 main categories:

- **OCR:** Flash OCR, Precise OCR, and Batch OCR. GPU-accelerated utilizing ONNX Runtime (priority: CUDA → DirectML → CPU) and RapidOCR.
- **PDF Tools:** Merge, Split, Rotate & Reorder, Watermark (Text/Image), and Sign PDFs.
- **Images & PDF:** Convert Images to PDF and extract PDF pages to Images.
- **Optimize:** Compress and reduce PDF file size.
- **Convert:** HTML to PDF, PDF to Word (.docx), PDF to Excel (.xlsx), PDF to PowerPoint (.pptx), and Office formats to PDF.
- **Utilities:** Edit Metadata, Add Page Numbers, Password Protect/Unlock, Batch Process, and application Settings.
- **Internationalization (i18n):** Native support for 20 languages dynamically translated across the entire GUI with automatic setting preservation.

## Technologies Used

- **GUI Framework:** CustomTkinter
- **OCR Engine:** RapidOCR (PaddleOCR via ONNX Runtime), OpenCV for image preprocessing
- **PDF Core Operations:** pypdf (manipulation), pypdfium2 (rendering/preview), reportlab (searchable PDFs and stamping)
- **Image Processing:** Pillow
- **Conversions:** WeasyPrint (HTML), pdfplumber & pdfminer.six (Text/Table extraction), python-docx, openpyxl, python-pptx, pywin32 (Office COM automation)
- **Other:** tkinterdnd2 (Drag-and-drop support), pandas

## How to Run Locally

1. Ensure you have Python 3.14 installed.
2. Install the required dependencies:
   ```bash
   pip install -r requirements.txt
   ```
3. Run the application (use the full path to your Python executable if it's not in your system PATH):
   ```bash
   python main.py
   ```

*Note: User settings are automatically saved to `%APPDATA%\AlvaPDF\settings.json`.*

## Project Structure

- `main.py` - Application entry point.
- `modules/` - Pure-Python backend containing all the logic for OCR, format conversions, compression, and core PDF operations.
- `ui/` - GUI layer, including the main launcher (`launcher.py`), individual tool windows (`ui/tools/`), and custom widgets.
- `utils/` - Utility scripts for configuration management, user-friendly error handling, MS Office detection, drag-and-drop support, and the i18n engine.
- `locales/` - JSON language files for 20 supported GUI localizations.
- `AlvaPDF.spec` - PyInstaller configuration for packaging.
- `ALVAPDF_DOCUMENTATION.txt` - Detailed, comprehensive technical documentation for developers.

## Building the Executable

To build the standalone `.exe` using PyInstaller, run:
```bash
python -m PyInstaller AlvaPDF.spec
```
The compiled output will be located in the `dist\AlvaPDF\` directory.

## License

This project relies on runtime libraries with permissive licenses (MIT, BSD, Apache 2.0, HPND). See the `LICENSE` file for details about AlvaPDF's specific licensing.
