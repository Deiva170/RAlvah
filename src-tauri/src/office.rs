//! Thin desktop adapter over `ralvah-office` v0.1.2 (100% pure Rust, zero LibreOffice).

use std::path::Path;

pub use ralvah_office::{EditableDocument, SheetData, SlideData};
use ralvah_office::PdfExportTarget;

pub fn load_editable_document(path: &str) -> Result<EditableDocument, String> {
    ralvah_office::load_editable_document(path).map_err(|e| e.to_string())
}

pub fn save_editable_document(path: &str, doc: &EditableDocument) -> Result<String, String> {
    ralvah_office::save_editable_document(path, doc)
        .map(|p| p.to_string_lossy().to_string())
        .map_err(|e| e.to_string())
}

pub fn convert_pdf_for_edit(
    pdf_path: &str,
    target_format: &str,
    output_path: Option<&str>,
) -> Result<String, String> {
    crate::pdf_ops::ensure_pdfium_configured();
    let target = target_format
        .parse::<PdfExportTarget>()
        .map_err(|e| e.to_string())?;
    ralvah_office::convert_pdf_for_edit(pdf_path, target, output_path.map(Path::new))
        .map(|p| p.to_string_lossy().to_string())
        .map_err(|e| e.to_string())
}

pub fn office_to_pdf(input_path: &str, output_path: Option<&str>) -> Result<String, String> {
    crate::pdf_ops::ensure_pdfium_configured();
    ralvah_office::office_to_pdf(input_path, output_path.map(Path::new))
        .map(|p| p.to_string_lossy().to_string())
        .map_err(|e| e.to_string())
}

pub fn html_to_pdf(input_path: &str, output_path: &str) -> Result<String, String> {
    ralvah_office::html_to_pdf(input_path, output_path)
        .map(|p| p.to_string_lossy().to_string())
        .map_err(|e| e.to_string())
}

pub fn pdf_to_pdfa(input_path: &str, output_path: &str) -> Result<String, String> {
    crate::pdf_ops::ensure_pdfium_configured();
    ralvah_office::pdf_to_pdfa(input_path, output_path)
        .map(|p| p.to_string_lossy().to_string())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_office_adapter_docx_pdf_and_pdfa_smoke() {
        let tmp = std::env::temp_dir().join(format!("ralvah_off_adp_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let docx = tmp.join("doc.docx");
        let pdf = tmp.join("doc.pdf");
        let pdfa = tmp.join("doc_pdfa.pdf");

        let ed = EditableDocument::RichText {
            format: "docx".to_string(),
            html: "<h1>RAlvah v0.1.2</h1><p>España ¿Quién? Camión 2026.</p>".to_string(),
            plain_text: String::new(),
            page_meta: None,
        };
        save_editable_document(&docx.to_string_lossy(), &ed).unwrap();
        office_to_pdf(&docx.to_string_lossy(), Some(&pdf.to_string_lossy())).unwrap();
        let info = crate::pdf_ops::pdf_info(&pdf.to_string_lossy()).unwrap();
        assert_eq!(info.page_count, 1);

        pdf_to_pdfa(&docx.to_string_lossy(), &pdfa.to_string_lossy()).unwrap();
        let raw = String::from_utf8_lossy(&std::fs::read(&pdfa).unwrap()).into_owned();
        assert!(raw.contains("pdfaid:part>2<") || raw.contains("pdfaid:part=\"2\""));
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
