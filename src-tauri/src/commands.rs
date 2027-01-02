use std::collections::HashMap;
use crate::ai;
use crate::config::{self, AppSettings, StoredAiSession};
use crate::hardware::{self, HardwareInfo};
use crate::image_ops::{self, ImageEdits, ImageInfo};
use crate::ocr::{self, OcrResult, OcrStructuredResult};
use crate::ocr_models::{self, OcrModelsStatus};
use crate::office::{self, EditableDocument};
use crate::pdf_ops::{self, CompareResult, CompressResult, MetadataInput, PdfInfo, RedactResult};
use crate::pdf_tools_v3::{self, BookmarkEntry, ManualDuplexOutput};
use crate::pdf_viewer::{self, PdfDocumentLayout};

#[tauri::command]
pub fn get_startup_files() -> Vec<String> {
    std::env::args()
        .skip(1)
        .filter(|a| !a.starts_with('-') && std::path::Path::new(a).is_file())
        .collect()
}

#[tauri::command]
pub async fn pdf_get_layout(path: String) -> Result<PdfDocumentLayout, String> {
    tokio::task::spawn_blocking(move || pdf_viewer::get_pdf_layout(&path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn pdf_render_page(
    path: String,
    page_number: u32,
    scale: f32,
    dpr: f32,
) -> Result<tauri::ipc::Response, String> {
    let bytes = tokio::task::spawn_blocking(move || {
        pdf_viewer::render_pdf_page_png(&path, page_number, scale, dpr)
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
pub fn load_ai_sessions() -> Vec<StoredAiSession> {
    config::load_ai_sessions()
}

#[tauri::command]
pub fn save_ai_sessions(sessions: Vec<StoredAiSession>) -> Result<(), String> {
    config::save_ai_sessions(&sessions)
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
    model_version: Option<String>,
    layout_mode: Option<String>,
) -> Result<OcrResult, String> {
    let settings = config::load_settings();
    let lang = ocr_lang.unwrap_or(settings.ocr_lang);
    let mv = model_version.unwrap_or(settings.ocr_model_version);
    let lm = layout_mode.unwrap_or(settings.ocr_layout_mode);
    tokio::task::spawn_blocking(move || {
        ocr::run_ocr_with_options(&path, &mode, &gpu_mode, &lang, &mv, &lm)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn run_ocr_structured(
    path: String,
    mode: String,
    gpu_mode: String,
    ocr_lang: Option<String>,
    model_version: Option<String>,
    layout_mode: Option<String>,
) -> Result<OcrStructuredResult, String> {
    let settings = config::load_settings();
    let lang = ocr_lang.unwrap_or(settings.ocr_lang);
    let mv = model_version.unwrap_or(settings.ocr_model_version);
    let lm = layout_mode.unwrap_or(settings.ocr_layout_mode);
    tokio::task::spawn_blocking(move || {
        ocr::run_ocr_structured(&path, &mode, &gpu_mode, &lang, &mv, &lm)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn get_ocr_models_status() -> Result<OcrModelsStatus, String> {
    tokio::task::spawn_blocking(ocr_models::get_models_status)
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn download_ocr_pack(
    window: tauri::WebviewWindow,
    pack_id: String,
) -> Result<OcrModelsStatus, String> {
    use tauri::Emitter;
    ocr_models::download_pack(&pack_id, |progress| {
        let _ = window.emit("ocr-model-download-progress", &progress);
    })
    .await
}

#[tauri::command]
pub async fn delete_ocr_pack(pack_id: String) -> Result<OcrModelsStatus, String> {
    tokio::task::spawn_blocking(move || ocr_models::delete_pack(&pack_id))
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
    model_version: Option<String>,
    layout_mode: Option<String>,
) -> Result<String, String> {
    let settings = config::load_settings();
    let lang = ocr_lang.unwrap_or(settings.ocr_lang);
    let mv = model_version.unwrap_or(settings.ocr_model_version);
    let lm = layout_mode.unwrap_or(settings.ocr_layout_mode);
    tokio::task::spawn_blocking(move || {
        ocr::save_searchable_pdf_with_options(&path, &output_path, &mode, &gpu_mode, &lang, &mv, &lm)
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

#[tauri::command]
pub async fn load_image_info(path: String) -> Result<ImageInfo, String> {
    tokio::task::spawn_blocking(move || image_ops::load_image_info(&path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn render_image_preview(
    path: String,
    edits: ImageEdits,
    ignore_crop: bool,
    max_dim: Option<u32>,
) -> Result<tauri::ipc::Response, String> {
    let limit = max_dim.unwrap_or(1600);
    let bytes = tokio::task::spawn_blocking(move || {
        image_ops::render_image_preview_png(&path, &edits, ignore_crop, limit)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn save_edited_image(
    source_path: String,
    dest_path: String,
    edits: ImageEdits,
) -> Result<ImageInfo, String> {
    tokio::task::spawn_blocking(move || image_ops::save_edited_image(&source_path, &dest_path, &edits))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn export_edited_image_to_pdf(
    source_path: String,
    edits: ImageEdits,
    output_path: String,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        image_ops::with_materialized_image(&source_path, &edits, |img_path| {
            pdf_ops::images_to_pdf(&[img_path.to_string()], &output_path)
        })
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn ocr_edited_image(
    source_path: String,
    edits: ImageEdits,
    mode: String,
    gpu_mode: String,
    ocr_lang: Option<String>,
    model_version: Option<String>,
    layout_mode: Option<String>,
) -> Result<OcrResult, String> {
    let settings = config::load_settings();
    let lang = ocr_lang.unwrap_or(settings.ocr_lang);
    let mv = model_version.unwrap_or(settings.ocr_model_version);
    let lm = layout_mode.unwrap_or(settings.ocr_layout_mode);
    tokio::task::spawn_blocking(move || {
        image_ops::with_materialized_image(&source_path, &edits, |img_path| {
            ocr::run_ocr_with_options(img_path, &mode, &gpu_mode, &lang, &mv, &lm)
        })
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn searchable_pdf_edited_image(
    source_path: String,
    edits: ImageEdits,
    output_path: String,
    mode: String,
    gpu_mode: String,
    ocr_lang: Option<String>,
    model_version: Option<String>,
    layout_mode: Option<String>,
) -> Result<String, String> {
    let settings = config::load_settings();
    let lang = ocr_lang.unwrap_or(settings.ocr_lang);
    let mv = model_version.unwrap_or(settings.ocr_model_version);
    let lm = layout_mode.unwrap_or(settings.ocr_layout_mode);
    tokio::task::spawn_blocking(move || {
        image_ops::with_materialized_image(&source_path, &edits, |img_path| {
            ocr::save_searchable_pdf_with_options(img_path, &output_path, &mode, &gpu_mode, &lang, &mv, &lm)
        })
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn ai_chat_turn(request: ai::AiChatRequest) -> Result<ai::AiChatResponse, String> {
    ai::run_ai_chat_turn(request).await
}

// --- ralvah-pdf v0.3.0 tools & print commands ---

#[tauri::command]
pub async fn resize_pdf(
    path: String,
    output_path: String,
    size: String,
    custom_width_pt: Option<f32>,
    custom_height_pt: Option<f32>,
    mode: String,
    auto_orient: bool,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::resize_pdf(
            &path,
            &output_path,
            &size,
            custom_width_pt,
            custom_height_pt,
            &mode,
            auto_orient,
        )
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn split_pdf_by_size(
    path: String,
    output_dir: String,
    max_mb: f64,
) -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(move || pdf_tools_v3::split_pdf_by_size(&path, &output_dir, max_mb))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn split_pdf_by_bookmarks(
    path: String,
    output_dir: String,
    max_level: usize,
) -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::split_pdf_by_bookmarks(&path, &output_dir, max_level)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn split_double_pages(
    path: String,
    output_path: String,
    axis: String,
    right_to_left: bool,
    only_landscape: bool,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::split_double_pages(&path, &output_path, &axis, right_to_left, only_landscape)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn interleave_pdfs(
    path_a: String,
    path_b: String,
    output_path: String,
    reverse_second: bool,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::interleave_pdfs(&path_a, &path_b, &output_path, reverse_second)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn reverse_pdf(path: String, output_path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || pdf_tools_v3::reverse_pdf(&path, &output_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn insert_blank_pages(
    path: String,
    output_path: String,
    after_pages: Vec<u32>,
    size: Option<String>,
    custom_width_pt: Option<f32>,
    custom_height_pt: Option<f32>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::insert_blank_pages(
            &path,
            &output_path,
            &after_pages,
            size.as_deref(),
            custom_width_pt,
            custom_height_pt,
        )
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn overlay_pdf(
    base_path: String,
    overlay_path: String,
    output_path: String,
    position: String,
    repeat: String,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::overlay_pdf(&base_path, &overlay_path, &output_path, &position, &repeat)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn add_image_watermark(
    path: String,
    image_path: String,
    output_path: String,
    opacity: f32,
    scale: f32,
    rotation_deg: f32,
    tile: bool,
    x_pct: f32,
    y_pct: f32,
    pages_spec: Option<String>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::add_image_watermark(
            &path,
            &image_path,
            &output_path,
            opacity,
            scale,
            rotation_deg,
            tile,
            x_pct,
            y_pct,
            pages_spec.as_deref(),
        )
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn extract_images_from_pdf(
    path: String,
    output_dir: String,
) -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(move || pdf_tools_v3::extract_images_from_pdf(&path, &output_dir))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn remove_images_from_pdf(path: String, output_path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || pdf_tools_v3::remove_images_from_pdf(&path, &output_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn remove_blank_pages(
    path: String,
    output_path: String,
    min_text_chars: usize,
    visual_white_ratio: Option<f32>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::remove_blank_pages(&path, &output_path, min_text_chars, visual_white_ratio)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn sanitize_pdf(
    path: String,
    output_path: String,
    strip_metadata: bool,
    strip_javascript: bool,
    strip_actions: bool,
    strip_annotations: bool,
    strip_attachments: bool,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::sanitize_pdf(
            &path,
            &output_path,
            strip_metadata,
            strip_javascript,
            strip_actions,
            strip_annotations,
            strip_attachments,
        )
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn extract_bookmarks(path: String) -> Result<Vec<BookmarkEntry>, String> {
    tokio::task::spawn_blocking(move || pdf_tools_v3::extract_bookmarks(&path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn set_bookmarks(
    path: String,
    output_path: String,
    bookmarks: Vec<BookmarkEntry>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::set_bookmarks(&path, &output_path, &bookmarks)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn list_attachments(path: String) -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(move || pdf_tools_v3::list_attachments(&path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn extract_attachments_to_dir(
    path: String,
    output_dir: String,
) -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::extract_attachments_to_dir(&path, &output_dir)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn embed_attachment(
    path: String,
    attachment_path: String,
    output_path: String,
    mime_type: Option<String>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::embed_attachment(&path, &attachment_path, &output_path, mime_type.as_deref())
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn nup_pdf(
    path: String,
    output_path: String,
    preset: String,
    sheet_size: String,
    landscape: Option<bool>,
    margin_pt: f32,
    gutter_pt: f32,
    draw_border: bool,
    column_major: bool,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::nup_pdf(
            &path,
            &output_path,
            &preset,
            &sheet_size,
            landscape,
            margin_pt,
            gutter_pt,
            draw_border,
            column_major,
        )
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn booklet_pdf(
    path: String,
    output_path: String,
    sheet_size: String,
    margin_pt: f32,
    gutter_pt: f32,
    right_to_left: bool,
    short_edge_flip: bool,
    draw_fold_line: bool,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::booklet_pdf(
            &path,
            &output_path,
            &sheet_size,
            margin_pt,
            gutter_pt,
            right_to_left,
            short_edge_flip,
            draw_fold_line,
        )
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn prepare_manual_duplex(
    path: String,
    output_dir: String,
    reverse_even: bool,
    pad_even_with_blank: bool,
) -> Result<ManualDuplexOutput, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::prepare_manual_duplex(&path, &output_dir, reverse_even, pad_even_with_blank)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn tile_pdf_for_poster(
    path: String,
    output_path: String,
    cols: u32,
    rows: u32,
    sheet_size: String,
    landscape: bool,
    overlap_pt: f32,
    margin_pt: f32,
    draw_cut_marks: bool,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::tile_pdf_for_poster(
            &path,
            &output_path,
            cols,
            rows,
            &sheet_size,
            landscape,
            overlap_pt,
            margin_pt,
            draw_cut_marks,
        )
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn add_print_marks(
    path: String,
    output_path: String,
    bleed_pt: f32,
    mark_margin_pt: f32,
    crop_marks: bool,
    registration_marks: bool,
    page_info_label: bool,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::add_print_marks(
            &path,
            &output_path,
            bleed_pt,
            mark_margin_pt,
            crop_marks,
            registration_marks,
            page_info_label,
        )
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn convert_pdf_color(
    path: String,
    output_path: String,
    mode: String,
    threshold: Option<u8>,
    lightness: Option<f32>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::convert_pdf_color(&path, &output_path, &mode, threshold, lightness)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn auto_crop_pdf(
    path: String,
    output_path: String,
    white_threshold: u8,
    padding_pt: f32,
    dpi: u32,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        pdf_tools_v3::auto_crop_pdf(&path, &output_path, white_threshold, padding_pt, dpi)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}
