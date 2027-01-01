//! Thin desktop adapter over `ralvah-ocr` v0.1.2 (PP-OCRv5 + DirectML on Windows).

use std::path::{Path, PathBuf};
use std::sync::Once;

pub use ralvah_ocr::OcrResult;
use ralvah_ocr::{GpuMode, OcrLangProfile, OcrMode};

static INIT_MODELS: Once = Once::new();

/// Point `ralvah-ocr` to the bundled PP-OCRv5 models directory if present.
pub fn ensure_models_configured() {
    crate::pdf_ops::ensure_pdfium_configured();
    INIT_MODELS.call_once(|| {
        let mut candidates: Vec<PathBuf> = Vec::new();
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                candidates.push(dir.join("resources").join("models"));
                candidates.push(dir.join("models"));
            }
        }
        candidates.push(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources").join("models"));

        if let Some(found) = candidates.into_iter().find(|p| p.is_dir()) {
            ralvah_ocr::set_models_dir(found);
        }
    });
}

fn parse_ocr_args(
    mode: &str,
    gpu_mode: &str,
    ocr_lang: &str,
) -> (OcrMode, GpuMode, OcrLangProfile) {
    let m = mode.parse::<OcrMode>().unwrap_or(OcrMode::Precise);
    let g = gpu_mode.parse::<GpuMode>().unwrap_or(GpuMode::Auto);
    let l = ocr_lang
        .parse::<OcrLangProfile>()
        .unwrap_or(OcrLangProfile::Latin);
    (m, g, l)
}

pub fn run_ocr_with_lang(
    path: &str,
    mode: &str,
    gpu_mode: &str,
    ocr_lang: &str,
) -> Result<OcrResult, String> {
    ensure_models_configured();
    let (m, g, l) = parse_ocr_args(mode, gpu_mode, ocr_lang);
    ralvah_ocr::run_ocr_with_lang(path, m, g, l).map_err(|e| e.to_string())
}

pub fn save_searchable_pdf_with_lang(
    path: &str,
    output_path: &str,
    mode: &str,
    gpu_mode: &str,
    ocr_lang: &str,
) -> Result<String, String> {
    ensure_models_configured();
    let (m, g, l) = parse_ocr_args(mode, gpu_mode, ocr_lang);
    ralvah_ocr::save_searchable_pdf_with_lang(path, output_path, m, g, l)
        .map(|p| p.to_string_lossy().to_string())
        .map_err(|e| e.to_string())
}

pub fn batch_ocr_folder_with_lang(
    input_dir: &str,
    output_dir: &str,
    mode: &str,
    gpu_mode: &str,
    ocr_lang: &str,
) -> Result<Vec<String>, String> {
    ensure_models_configured();
    let (m, g, l) = parse_ocr_args(mode, gpu_mode, ocr_lang);
    ralvah_ocr::batch_ocr_folder_with_lang(input_dir, output_dir, m, g, l)
        .map(|list| list.into_iter().map(|p| p.to_string_lossy().to_string()).collect())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_ocr_adapter_spanish_smoke() {
        ensure_models_configured();
        let tmp = std::env::temp_dir().join(format!("ralvah_ocr_adp_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let pdf = tmp.join("scan.pdf");
        crate::pdf_ops::create_sample_pdf(&pdf, &["RALVAH OCR TEST 2026"]);
        let res = run_ocr_with_lang(&pdf.to_string_lossy(), "flash", "auto", "auto").unwrap();
        assert!(
            res.text.to_uppercase().contains("RALVAH"),
            "Expected RALVAH in OCR output, got: {}",
            res.text
        );
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
