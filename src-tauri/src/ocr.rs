//! Thin desktop adapter over `ralvah-ocr` v0.3.0 (PP-OCRv5/v6 + optional layout/tables + DirectML on Windows).

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Once;

pub use ralvah_ocr::{
    OcrLayoutRegion, OcrPage, OcrResult, OcrStructuredResult, OcrTable,
};
use ralvah_ocr::{GpuMode, OcrLangProfile, OcrLayoutMode, OcrMode, OcrModelVersion, OcrOptions};
use uuid::Uuid;

static INIT_MODELS: Once = Once::new();

fn model_dir_candidates() -> Vec<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("resources").join("models"));
            candidates.push(dir.join("models"));
        }
    }
    candidates.push(Path::new(env!("CARGO_MANIFEST_DIR")).join("resources").join("models"));
    candidates
}

/// Point `ralvah-ocr` to the bundled PP-OCRv5/v6 models directory if present.
pub fn ensure_models_configured() {
    crate::pdf_ops::ensure_pdfium_configured();
    INIT_MODELS.call_once(|| {
        if let Some(found) = model_dir_candidates().into_iter().find(|p| p.is_dir()) {
            ralvah_ocr::set_models_dir(found);
        }
    });
}

/// Resolve the active OCR models directory, falling back to the expected desktop models folder.
pub fn resolved_models_dir() -> Result<PathBuf, String> {
    ensure_models_configured();
    if let Ok(dir) = ralvah_ocr::resolve_models_dir() {
        return Ok(dir);
    }
    let candidates = model_dir_candidates();
    if let Some(existing) = candidates.iter().find(|p| p.is_dir()) {
        return Ok(existing.clone());
    }
    candidates
        .into_iter()
        .next()
        .ok_or_else(|| "Could not determine OCR models directory".to_string())
}

/// Clear `ralvah-ocr`'s cached ONNX sessions after models are downloaded or removed.
pub fn invalidate_engine_cache() {
    if let Ok(dir) = resolved_models_dir() {
        ralvah_ocr::set_models_dir(dir);
    }
}

fn build_ocr_options(
    mode: &str,
    gpu_mode: &str,
    ocr_lang: &str,
    model_version: &str,
    layout_mode: &str,
) -> OcrOptions {
    let mode = mode.parse::<OcrMode>().unwrap_or(OcrMode::Precise);
    let gpu_mode = gpu_mode.parse::<GpuMode>().unwrap_or(GpuMode::Auto);
    let lang = ocr_lang
        .parse::<OcrLangProfile>()
        .unwrap_or(OcrLangProfile::Latin);
    let model_version = model_version
        .parse::<OcrModelVersion>()
        .unwrap_or(OcrModelVersion::Auto);
    let layout_mode = layout_mode
        .parse::<OcrLayoutMode>()
        .unwrap_or(OcrLayoutMode::Auto);
    OcrOptions {
        mode,
        gpu_mode,
        lang,
        model_version,
        layout_mode,
        ..Default::default()
    }
}

pub fn run_ocr_structured(
    path: &str,
    mode: &str,
    gpu_mode: &str,
    ocr_lang: &str,
    model_version: &str,
    layout_mode: &str,
) -> Result<OcrStructuredResult, String> {
    ensure_models_configured();
    let opts = build_ocr_options(mode, gpu_mode, ocr_lang, model_version, layout_mode);
    ralvah_ocr::ocr_file_structured(path, &opts).map_err(|e| e.to_string())
}

pub fn run_ocr_with_options(
    path: &str,
    mode: &str,
    gpu_mode: &str,
    ocr_lang: &str,
    model_version: &str,
    layout_mode: &str,
) -> Result<OcrResult, String> {
    Ok(run_ocr_structured(path, mode, gpu_mode, ocr_lang, model_version, layout_mode)?.summary)
}

pub fn run_ocr_with_lang(
    path: &str,
    mode: &str,
    gpu_mode: &str,
    ocr_lang: &str,
) -> Result<OcrResult, String> {
    run_ocr_with_options(path, mode, gpu_mode, ocr_lang, "auto", "auto")
}

fn write_atomic(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = target
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    fs::create_dir_all(parent)
        .map_err(|e| format!("Failed to create output directory {}: {e}", parent.display()))?;
    let tmp = parent.join(format!(".ralvah_ocr_{}.tmp", Uuid::new_v4()));
    {
        let mut f = fs::File::create(&tmp)
            .map_err(|e| format!("Failed to create temp file {}: {e}", tmp.display()))?;
        f.write_all(bytes)
            .map_err(|e| format!("Failed to write temp file {}: {e}", tmp.display()))?;
        f.sync_all()
            .map_err(|e| format!("Failed to sync temp file {}: {e}", tmp.display()))?;
    }
    if let Err(e) = fs::rename(&tmp, target) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("Failed to finalize {}: {e}", target.display()));
    }
    Ok(())
}

pub fn save_searchable_pdf_with_options(
    path: &str,
    output_path: &str,
    mode: &str,
    gpu_mode: &str,
    ocr_lang: &str,
    model_version: &str,
    layout_mode: &str,
) -> Result<String, String> {
    ensure_models_configured();
    let opts = build_ocr_options(mode, gpu_mode, ocr_lang, model_version, layout_mode);
    let is_pdf = Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("pdf"))
        .unwrap_or(false);
    let needs_explicit_opts =
        opts.model_version != OcrModelVersion::Auto || opts.layout_mode != OcrLayoutMode::Auto;

    if is_pdf && needs_explicit_opts {
        let input_bytes =
            fs::read(path).map_err(|e| format!("Failed to read PDF '{path}': {e}"))?;
        let out_bytes =
            ralvah_ocr::searchable_pdf_bytes(&input_bytes, &opts).map_err(|e| e.to_string())?;
        let out = Path::new(output_path);
        write_atomic(out, &out_bytes)?;
        return Ok(out.to_string_lossy().to_string());
    }

    ralvah_ocr::save_searchable_pdf_with_lang(path, output_path, opts.mode, opts.gpu_mode, opts.lang)
        .map(|p| p.to_string_lossy().to_string())
        .map_err(|e| e.to_string())
}

pub fn save_searchable_pdf_with_lang(
    path: &str,
    output_path: &str,
    mode: &str,
    gpu_mode: &str,
    ocr_lang: &str,
) -> Result<String, String> {
    save_searchable_pdf_with_options(path, output_path, mode, gpu_mode, ocr_lang, "auto", "auto")
}

pub fn batch_ocr_folder_with_lang(
    input_dir: &str,
    output_dir: &str,
    mode: &str,
    gpu_mode: &str,
    ocr_lang: &str,
) -> Result<Vec<String>, String> {
    ensure_models_configured();
    let opts = build_ocr_options(mode, gpu_mode, ocr_lang, "auto", "auto");
    ralvah_ocr::batch_ocr_folder_with_lang(input_dir, output_dir, opts.mode, opts.gpu_mode, opts.lang)
        .map(|list| list.into_iter().map(|p| p.to_string_lossy().to_string()).collect())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_ocr_adapter_spanish_smoke() {
        ensure_models_configured();
        let tmp = std::env::temp_dir().join(format!("ralvah_ocr_adp_{}", Uuid::new_v4()));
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

    #[test]
    fn test_ocr_structured_options_smoke() {
        ensure_models_configured();
        let tmp = std::env::temp_dir().join(format!("ralvah_ocr_struct_{}", Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let pdf = tmp.join("scan_struct.pdf");
        crate::pdf_ops::create_sample_pdf(&pdf, &["RALVAH STRUCTURED 2026"]);
        let res = run_ocr_structured(
            &pdf.to_string_lossy(),
            "flash",
            "cpu",
            "latin",
            "v5",
            "geometric",
        )
        .unwrap();
        assert_eq!(res.summary.pages, 1);
        assert_eq!(res.pages.len(), 1);
        assert!(
            res.summary.text.to_uppercase().contains("RALVAH"),
            "Expected RALVAH in structured OCR output, got: {}",
            res.summary.text
        );
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn test_ocr_adapter_directml_and_cpu_smoke() {
        ensure_models_configured();
        let tmp = std::env::temp_dir().join(format!("ralvah_ocr_dml_{}", Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let pdf = tmp.join("scan_dml.pdf");
        crate::pdf_ops::create_sample_pdf(&pdf, &["RAlvah 0.3.0 DirectML & CPU España 2026"]);
        let pdf_str = pdf.to_string_lossy().to_string();

        let gpu_res = run_ocr_with_lang(&pdf_str, "flash", "gpu", "auto").unwrap();
        println!(
            "[GPU] backend={} profile={} duration_ms={} text={:?}",
            gpu_res.backend, gpu_res.profile, gpu_res.duration_ms, gpu_res.text
        );
        assert!(
            gpu_res.text.to_uppercase().contains("RALVAH") && gpu_res.text.contains("2026"),
            "Expected RALVAH and 2026 in GPU OCR output, got: {}",
            gpu_res.text
        );

        let cpu_res = run_ocr_with_lang(&pdf_str, "flash", "cpu", "auto").unwrap();
        println!(
            "[CPU] backend={} profile={} duration_ms={} text={:?}",
            cpu_res.backend, cpu_res.profile, cpu_res.duration_ms, cpu_res.text
        );
        assert!(
            cpu_res.text.to_uppercase().contains("RALVAH") && cpu_res.text.contains("2026"),
            "Expected RALVAH and 2026 in CPU OCR output, got: {}",
            cpu_res.text
        );

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
