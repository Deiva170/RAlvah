//! Thin desktop adapter over `ralvah-pdf` v0.3.0.
//!
//! Configures the bundled PDFium library path once and converts desktop string
//! parameters to `ralvah-pdf`'s typed enums while returning `Result<_, String>`
//! for Tauri IPC and the AI tool runtime.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Once;

pub use ralvah_pdf::ops::{
    bind_pdfium, CompareResult, CompressResult, MetadataInput, PdfInfo, RedactResult,
};
#[cfg(test)]
pub(crate) use ralvah_pdf::ops::create_sample_pdf;
use ralvah_pdf::{CropUnit, ImageOutputFormat, PageNumberPosition, SplitMode};

static INIT_PDFIUM: Once = Once::new();

/// Point `ralvah-pdf` to the bundled `pdfium` shared library if present.
pub fn ensure_pdfium_configured() {
    INIT_PDFIUM.call_once(|| {
        let mut candidates: Vec<PathBuf> = Vec::new();
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                candidates.push(dir.join("pdfium.dll"));
                candidates.push(dir.join("resources").join("pdfium.dll"));
                candidates.push(dir.join("libpdfium.so"));
                candidates.push(dir.join("resources").join("libpdfium.so"));
                candidates.push(dir.join("libpdfium.dylib"));
                candidates.push(dir.join("resources").join("libpdfium.dylib"));
            }
        }
        let manifest_res = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources");
        candidates.push(manifest_res.join("pdfium.dll"));
        candidates.push(manifest_res.join("libpdfium.so"));
        candidates.push(manifest_res.join("libpdfium.dylib"));

        if let Some(found) = candidates.into_iter().find(|p| p.is_file()) {
            ralvah_pdf::set_pdfium_path(found);
        }
    });
}

fn path_to_string(p: PathBuf) -> String {
    p.to_string_lossy().to_string()
}

pub fn pdf_info(path: &str) -> Result<PdfInfo, String> {
    ensure_pdfium_configured();
    ralvah_pdf::pdf_info(path).map_err(|e| e.to_string())
}

pub fn merge_pdfs(paths: &[String], output_path: &str) -> Result<String, String> {
    ensure_pdfium_configured();
    ralvah_pdf::merge_pdfs(paths, output_path)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn split_pdf(
    path: &str,
    output_dir: &str,
    mode: &str,
    ranges: Option<&str>,
) -> Result<Vec<String>, String> {
    ensure_pdfium_configured();
    let split_mode = match mode.trim().to_ascii_lowercase().as_str() {
        "ranges" | "range" => SplitMode::Ranges(ranges.unwrap_or("")),
        _ => SplitMode::All,
    };
    ralvah_pdf::split_pdf(path, output_dir, split_mode)
        .map(|list| list.into_iter().map(path_to_string).collect())
        .map_err(|e| e.to_string())
}

pub fn rotate_pdf(
    path: &str,
    output_path: &str,
    angle: i64,
    pages: Option<&str>,
) -> Result<String, String> {
    ensure_pdfium_configured();
    ralvah_pdf::rotate_pdf(path, output_path, angle, pages)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn organize_pdf(
    path: &str,
    output_path: &str,
    page_order: &[u32],
    rotations: Option<&HashMap<String, i64>>,
) -> Result<String, String> {
    ensure_pdfium_configured();
    let parsed_rotations: Option<HashMap<usize, i64>> = rotations.map(|map| {
        map.iter()
            .filter_map(|(k, v)| k.parse::<usize>().ok().map(|idx| (idx, *v)))
            .collect()
    });
    ralvah_pdf::organize_pdf(path, output_path, page_order, parsed_rotations.as_ref())
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn crop_pdf(
    path: &str,
    output_path: &str,
    left: f32,
    top: f32,
    right: f32,
    bottom: f32,
    unit: &str,
) -> Result<String, String> {
    ensure_pdfium_configured();
    let crop_unit = unit.parse::<CropUnit>().unwrap_or(CropUnit::Points);
    ralvah_pdf::crop_pdf(path, output_path, left, top, right, bottom, crop_unit)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn add_watermark(
    path: &str,
    output_path: &str,
    text: &str,
    angle: f32,
    opacity: f32,
    font_size: f32,
) -> Result<String, String> {
    ensure_pdfium_configured();
    ralvah_pdf::add_watermark(path, output_path, text, angle, opacity, font_size)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn add_signature(
    path: &str,
    output_path: &str,
    image_path: &str,
    page: u32,
    x_pct: f32,
    y_pct: f32,
    width_pct: f32,
) -> Result<String, String> {
    ensure_pdfium_configured();
    ralvah_pdf::add_signature(path, output_path, image_path, page, x_pct, y_pct, width_pct)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn add_page_numbers(
    path: &str,
    output_path: &str,
    position: &str,
    format: &str,
    start_num: u32,
) -> Result<String, String> {
    ensure_pdfium_configured();
    let pos = position
        .parse::<PageNumberPosition>()
        .unwrap_or(PageNumberPosition::BottomCenter);
    ralvah_pdf::add_page_numbers(path, output_path, pos, format, start_num)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn set_metadata(
    path: &str,
    output_path: &str,
    meta: &MetadataInput,
) -> Result<String, String> {
    ensure_pdfium_configured();
    ralvah_pdf::set_metadata(path, output_path, meta)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn protect_pdf(
    path: &str,
    output_path: &str,
    user_password: &str,
    owner_password: Option<&str>,
) -> Result<String, String> {
    ensure_pdfium_configured();
    ralvah_pdf::protect_pdf(path, output_path, user_password, owner_password)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn unlock_pdf(path: &str, output_path: &str, password: &str) -> Result<String, String> {
    ensure_pdfium_configured();
    ralvah_pdf::unlock_pdf(path, output_path, password)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn compress_pdf(
    path: &str,
    output_path: &str,
    quality: u8,
    max_dpi: u32,
) -> Result<CompressResult, String> {
    ensure_pdfium_configured();
    ralvah_pdf::compress_pdf(path, output_path, quality, max_dpi).map_err(|e| e.to_string())
}

pub fn redact_pdf(
    path: &str,
    output_path: &str,
    query: &str,
    page: Option<u32>,
) -> Result<RedactResult, String> {
    ensure_pdfium_configured();
    ralvah_pdf::redact_pdf(path, output_path, query, page).map_err(|e| e.to_string())
}

pub fn flatten_pdf(path: &str, output_path: &str) -> Result<String, String> {
    ensure_pdfium_configured();
    ralvah_pdf::flatten_pdf(path, output_path)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn repair_pdf(path: &str, output_path: &str) -> Result<String, String> {
    ensure_pdfium_configured();
    ralvah_pdf::repair_pdf(path, output_path)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn compare_pdfs(path_a: &str, path_b: &str) -> Result<CompareResult, String> {
    ensure_pdfium_configured();
    ralvah_pdf::compare_pdfs(path_a, path_b).map_err(|e| e.to_string())
}

pub fn images_to_pdf(image_paths: &[String], output_path: &str) -> Result<String, String> {
    ensure_pdfium_configured();
    ralvah_pdf::images_to_pdf(image_paths, output_path)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn pdf_to_images(
    path: &str,
    output_dir: &str,
    format: &str,
    dpi: u32,
) -> Result<Vec<String>, String> {
    ensure_pdfium_configured();
    let fmt = format.parse::<ImageOutputFormat>().unwrap_or(ImageOutputFormat::Png);
    ralvah_pdf::pdf_to_images(path, output_dir, fmt, dpi)
        .map(|list| list.into_iter().map(path_to_string).collect())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_pdf_ops_adapter_smoke() {
        let tmp = std::env::temp_dir().join(format!("ralvah_pdf_adp_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let a = tmp.join("a.pdf");
        let b = tmp.join("b.pdf");
        let merged = tmp.join("merged.pdf");
        create_sample_pdf(&a, &["Alpha 1", "Alpha 2"]);
        create_sample_pdf(&b, &["Beta 1"]);

        merge_pdfs(
            &[a.to_string_lossy().to_string(), b.to_string_lossy().to_string()],
            &merged.to_string_lossy(),
        )
        .unwrap();
        let info = pdf_info(&merged.to_string_lossy()).unwrap();
        assert_eq!(info.page_count, 3);
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
