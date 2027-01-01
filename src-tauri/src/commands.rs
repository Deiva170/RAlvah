use std::collections::HashMap;
use crate::ai;
use crate::config::{self, AppSettings};
use crate::hardware::{self, HardwareInfo};
use crate::ocr::{self, OcrResult};
use crate::office::{self, EditableDocument};
use crate::pdf_ops::{self, CompareResult, CompressResult, MetadataInput, PdfInfo, RedactResult};

#[tauri::command]
pub fn get_startup_files() -> Vec<String> {
    std::env::args()
        .skip(1)
        .filter(|a| !a.starts_with('-') && std::path::Path::new(a).is_file())
        .collect()
}

#[tauri::command]
pub async fn read_file_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    let bytes = tokio::task::spawn_blocking(move || {
        std::fs::read(&path).map_err(|e| format!("Failed to read file '{path}': {e}"))
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn save_text_file(path: String, content: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let target = std::path::Path::new(&path);
        if let Some(parent) = target.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed to create directory: {e}"))?;
            }
        }
        let tmp = target
            .parent()
            .unwrap_or_else(|| std::path::Path::new("."))
            .join(format!(".ralvah_txt_{}", uuid::Uuid::new_v4()));
        std::fs::write(&tmp, content.as_bytes())
            .map_err(|e| format!("Failed to write temp file: {e}"))?;
        std::fs::rename(&tmp, target).map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            format!("Failed to save file '{path}': {e}")
        })?;
        Ok(path)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub fn load_settings() -> AppSettings {
    config::load_settings()
}

#[tauri::command]
pub fn save_settings(window: tauri::WebviewWindow, settings: AppSettings) -> Result<(), String> {
    config::save_settings(&settings)?;
    #[cfg(target_os = "windows")]
    {
        let dark = settings.theme != "light";
        let _ = window_vibrancy::clear_mica(&window);
        let _ = window_vibrancy::clear_acrylic(&window);
        if window_vibrancy::apply_mica(&window, Some(dark)).is_err() {
            let tint = if dark {
                Some((12, 15, 22, 180))
            } else {
                Some((244, 246, 250, 195))
            };
            let _ = window_vibrancy::apply_acrylic(&window, tint);
        }
    }
    let _ = window;
    Ok(())
}

#[tauri::command]
pub async fn get_hardware_info() -> Result<HardwareInfo, String> {
    let gpu_mode = config::load_settings().gpu_mode;
    tokio::task::spawn_blocking(move || hardware::detect_hardware(&gpu_mode))
        .await
        .map_err(|e| format!("Task join error: {e}"))
}

#[tauri::command]
pub async fn check_internet_connectivity() -> bool {
    tokio::task::spawn_blocking(|| {
        use std::net::{SocketAddr, TcpStream};
        use std::time::Duration;
        let timeout = Duration::from_millis(1200);
        let endpoints: [SocketAddr; 2] = [([1, 1, 1, 1], 443).into(), ([8, 8, 8, 8], 443).into()];
        endpoints
            .iter()
            .any(|addr| TcpStream::connect_timeout(addr, timeout).is_ok())
    })
    .await
    .unwrap_or(false)
}

#[tauri::command]
pub async fn load_editable_document(path: String) -> Result<EditableDocument, String> {
    tokio::task::spawn_blocking(move || {
        let doc = office::load_editable_document(&path)?;
        let _ = config::push_recent_file(&path);
        Ok(doc)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn save_editable_document(path: String, doc: EditableDocument) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let saved = office::save_editable_document(&path, &doc)?;
        let _ = config::push_recent_file(&saved);
        Ok(saved)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn convert_pdf_for_edit(
    pdf_path: String,
    target_format: String,
    output_path: Option<String>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let out = office::convert_pdf_for_edit(&pdf_path, &target_format, output_path.as_deref())?;
        let _ = config::push_recent_file(&out);
        Ok(out)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn office_to_pdf(
    input_path: String,
    output_path: Option<String>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || office::office_to_pdf(&input_path, output_path.as_deref()))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn html_to_pdf(input_path: String, output_path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || office::html_to_pdf(&input_path, &output_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn pdf_to_pdfa(input_path: String, output_path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || office::pdf_to_pdfa(&input_path, &output_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn pdf_info(path: String) -> Result<PdfInfo, String> {
    tokio::task::spawn_blocking(move || {
        let info = pdf_ops::pdf_info(&path)?;
        let _ = config::push_recent_file(&path);
        Ok(info)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn merge_pdfs(paths: Vec<String>, output_path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || pdf_ops::merge_pdfs(&paths, &output_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn split_pdf(
    path: String,
    output_dir: String,
    mode: String,
    ranges: Option<String>,
) -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(move || {
        pdf_ops::split_pdf(&path, &output_dir, &mode, ranges.as_deref())
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn rotate_pdf(
    path: String,
    output_path: String,
    angle: i64,
    pages: Option<String>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_ops::rotate_pdf(&path, &output_path, angle, pages.as_deref())
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn organize_pdf(
    path: String,
    output_path: String,
    page_order: Vec<u32>,
    rotations: Option<HashMap<String, i64>>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_ops::organize_pdf(&path, &output_path, &page_order, rotations.as_ref())
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn crop_pdf(
    path: String,
    output_path: String,
    left: f32,
    top: f32,
    right: f32,
    bottom: f32,
    unit: String,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_ops::crop_pdf(&path, &output_path, left, top, right, bottom, &unit)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn add_watermark(
    path: String,
    output_path: String,
    text: String,
    angle: f32,
    opacity: f32,
    font_size: f32,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_ops::add_watermark(&path, &output_path, &text, angle, opacity, font_size)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn add_signature(
    path: String,
    output_path: String,
    image_path: String,
    page: u32,
    x_pct: f32,
    y_pct: f32,
    width_pct: f32,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_ops::add_signature(&path, &output_path, &image_path, page, x_pct, y_pct, width_pct)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn add_page_numbers(
    path: String,
    output_path: String,
    position: String,
    format: String,
    start_num: u32,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_ops::add_page_numbers(&path, &output_path, &position, &format, start_num)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn set_metadata(
    path: String,
    output_path: String,
    meta: MetadataInput,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || pdf_ops::set_metadata(&path, &output_path, &meta))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn protect_pdf(
    path: String,
    output_path: String,
    user_password: String,
    owner_password: Option<String>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_ops::protect_pdf(&path, &output_path, &user_password, owner_password.as_deref())
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn unlock_pdf(
    path: String,
    output_path: String,
    password: String,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || pdf_ops::unlock_pdf(&path, &output_path, &password))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn compress_pdf(
    path: String,
    output_path: String,
    quality: u8,
    max_dpi: u32,
) -> Result<CompressResult, String> {
    tokio::task::spawn_blocking(move || pdf_ops::compress_pdf(&path, &output_path, quality, max_dpi))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn redact_pdf(
    path: String,
    output_path: String,
    query: String,
    page: Option<u32>,
) -> Result<RedactResult, String> {
    tokio::task::spawn_blocking(move || pdf_ops::redact_pdf(&path, &output_path, &query, page))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn flatten_pdf(path: String, output_path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || pdf_ops::flatten_pdf(&path, &output_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn repair_pdf(path: String, output_path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || pdf_ops::repair_pdf(&path, &output_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn compare_pdfs(path_a: String, path_b: String) -> Result<CompareResult, String> {
    tokio::task::spawn_blocking(move || pdf_ops::compare_pdfs(&path_a, &path_b))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn images_to_pdf(
    image_paths: Vec<String>,
    output_path: String,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || pdf_ops::images_to_pdf(&image_paths, &output_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn pdf_to_images(
    path: String,
    output_dir: String,
    format: String,
    dpi: u32,
) -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(move || pdf_ops::pdf_to_images(&path, &output_dir, &format, dpi))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn run_ocr(
    path: String,
    mode: String,
    gpu_mode: String,
    ocr_lang: Option<String>,
) -> Result<OcrResult, String> {
    let lang = ocr_lang.unwrap_or_else(|| config::load_settings().ocr_lang);
    tokio::task::spawn_blocking(move || ocr::run_ocr_with_lang(&path, &mode, &gpu_mode, &lang))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn save_searchable_pdf(
    path: String,
    output_path: String,
    mode: String,
    gpu_mode: String,
    ocr_lang: Option<String>,
) -> Result<String, String> {
    let lang = ocr_lang.unwrap_or_else(|| config::load_settings().ocr_lang);
    tokio::task::spawn_blocking(move || {
        ocr::save_searchable_pdf_with_lang(&path, &output_path, &mode, &gpu_mode, &lang)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn batch_ocr_folder(
    input_dir: String,
    output_dir: String,
    mode: String,
    gpu_mode: String,
    ocr_lang: Option<String>,
) -> Result<Vec<String>, String> {
    let lang = ocr_lang.unwrap_or_else(|| config::load_settings().ocr_lang);
    tokio::task::spawn_blocking(move || {
        ocr::batch_ocr_folder_with_lang(&input_dir, &output_dir, &mode, &gpu_mode, &lang)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[derive(serde::Serialize)]
pub struct ImagePreviewPayload {
    pub width: u32,
    pub height: u32,
    pub format: String,
    pub file_size: u64,
    pub data_url: String,
}

fn decode_image_data_url(data_url: &str) -> Result<Vec<u8>, String> {
    use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
    let rest = data_url
        .trim()
        .strip_prefix("data:")
        .ok_or_else(|| "Invalid image data URL".to_string())?;
    let (meta, payload) = rest
        .split_once(',')
        .ok_or_else(|| "Malformed image data URL".to_string())?;
    if !meta.to_ascii_lowercase().contains(";base64") {
        return Err("Image data URL must be base64-encoded".to_string());
    }
    let cleaned: String = payload.chars().filter(|c| !c.is_whitespace()).collect();
    BASE64
        .decode(&cleaned)
        .map_err(|e| format!("Failed to decode base64 image data: {e}"))
}

#[tauri::command]
pub async fn load_image_preview(path: String) -> Result<ImagePreviewPayload, String> {
    tokio::task::spawn_blocking(move || {
        use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
        use std::io::Cursor;

        let p = std::path::Path::new(&path);
        if !p.is_file() {
            return Err(format!("Image file not found: '{path}'"));
        }
        let file_size = std::fs::metadata(p).map(|m| m.len()).unwrap_or(0);
        let raw_bytes =
            std::fs::read(p).map_err(|e| format!("Failed to read image '{path}': {e}"))?;
        let img = image::load_from_memory(&raw_bytes)
            .or_else(|_| image::open(p))
            .map_err(|e| format!("Failed to decode image '{path}': {e}"))?;
        let width = img.width();
        let height = img.height();
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("png")
            .to_ascii_lowercase();

        let (mime, out_bytes) = match ext.as_str() {
            "png" => ("image/png", raw_bytes),
            "jpg" | "jpeg" => ("image/jpeg", raw_bytes),
            "webp" => ("image/webp", raw_bytes),
            "gif" => ("image/gif", raw_bytes),
            _ => {
                let mut png_bytes = Vec::new();
                img.write_to(&mut Cursor::new(&mut png_bytes), image::ImageFormat::Png)
                    .map_err(|e| format!("Failed to convert image to PNG preview: {e}"))?;
                ("image/png", png_bytes)
            }
        };

        let _ = config::push_recent_file(&path);
        Ok(ImagePreviewPayload {
            width,
            height,
            format: ext,
            file_size,
            data_url: format!("data:{mime};base64,{}", BASE64.encode(&out_bytes)),
        })
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn save_image_data_url(path: String, data_url: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        use std::io::Cursor;

        let bytes = decode_image_data_url(&data_url)?;
        let img = image::load_from_memory(&bytes)
            .map_err(|e| format!("Failed to decode edited image: {e}"))?;
        let target = std::path::Path::new(&path);
        if let Some(parent) = target.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed to create directory: {e}"))?;
            }
        }
        let ext = target
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("png")
            .to_ascii_lowercase();

        let mut encoded = Vec::new();
        match ext.as_str() {
            "jpg" | "jpeg" => {
                let rgba = img.to_rgba8();
                let mut rgb = image::RgbImage::new(rgba.width(), rgba.height());
                for (x, y, px) in rgba.enumerate_pixels() {
                    let a = px[3] as f32 / 255.0;
                    let r = (px[0] as f32 * a + 255.0 * (1.0 - a)).round() as u8;
                    let g = (px[1] as f32 * a + 255.0 * (1.0 - a)).round() as u8;
                    let b = (px[2] as f32 * a + 255.0 * (1.0 - a)).round() as u8;
                    rgb.put_pixel(x, y, image::Rgb([r, g, b]));
                }
                let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut encoded, 92);
                enc.encode_image(&image::DynamicImage::ImageRgb8(rgb))
                    .map_err(|e| format!("Failed to encode JPEG: {e}"))?;
            }
            "webp" => {
                img.write_to(&mut Cursor::new(&mut encoded), image::ImageFormat::WebP)
                    .map_err(|e| format!("Failed to encode WebP: {e}"))?;
            }
            "bmp" => {
                img.write_to(&mut Cursor::new(&mut encoded), image::ImageFormat::Bmp)
                    .map_err(|e| format!("Failed to encode BMP: {e}"))?;
            }
            "tif" | "tiff" => {
                img.write_to(&mut Cursor::new(&mut encoded), image::ImageFormat::Tiff)
                    .map_err(|e| format!("Failed to encode TIFF: {e}"))?;
            }
            _ => {
                img.write_to(&mut Cursor::new(&mut encoded), image::ImageFormat::Png)
                    .map_err(|e| format!("Failed to encode PNG: {e}"))?;
            }
        }

        let tmp = target
            .parent()
            .unwrap_or_else(|| std::path::Path::new("."))
            .join(format!(".ralvah_img_{}", uuid::Uuid::new_v4()));
        std::fs::write(&tmp, &encoded)
            .map_err(|e| format!("Failed to write temp image file: {e}"))?;
        std::fs::rename(&tmp, target).map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            format!("Failed to save image '{path}': {e}")
        })?;
        let _ = config::push_recent_file(&path);
        Ok(path)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn write_temp_image_data_url(data_url: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let bytes = decode_image_data_url(&data_url)?;
        let out = std::env::temp_dir().join(format!("ralvah_img_{}.png", uuid::Uuid::new_v4()));
        std::fs::write(&out, &bytes)
            .map_err(|e| format!("Failed to write temp image: {e}"))?;
        Ok(out.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn ai_chat_turn(request: ai::AiChatRequest) -> Result<ai::AiChatResponse, String> {
    ai::run_ai_chat_turn(request).await
}
