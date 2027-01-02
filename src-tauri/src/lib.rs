pub mod ai;
pub mod commands;
pub mod config;
pub mod hardware;
pub mod image_ops;
pub mod ocr;
pub mod ocr_models;
pub mod office;
pub use ralvah_pdf::layout as pdf_layout;
pub mod pdf_ops;
pub mod pdf_tools_v3;
pub mod pdf_viewer;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    pdf_ops::ensure_pdfium_configured();
    ocr::ensure_models_configured();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            use tauri::Manager;
            let settings = config::load_settings();
            let dark = settings.theme != "light";
            if let Some(window) = app.get_webview_window("main") {
                #[cfg(target_os = "windows")]
                {
                    if window_vibrancy::apply_mica(&window, Some(dark)).is_err() {
                        let tint = if dark {
                            Some((12, 15, 22, 180))
                        } else {
                            Some((244, 246, 250, 195))
                        };
                        let _ = window_vibrancy::apply_acrylic(&window, tint);
                    }
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_startup_files,
            commands::save_text_file,
            commands::load_settings,
            commands::save_settings,
            commands::load_ai_sessions,
            commands::save_ai_sessions,
            commands::get_hardware_info,
            commands::check_internet_connectivity,
            commands::load_editable_document,
            commands::save_editable_document,
            commands::convert_pdf_for_edit,
            commands::office_to_pdf,
            commands::html_to_pdf,
            commands::pdf_to_pdfa,
            commands::pdf_info,
            commands::pdf_get_layout,
            commands::pdf_render_page,
            commands::merge_pdfs,
            commands::split_pdf,
            commands::rotate_pdf,
            commands::organize_pdf,
            commands::crop_pdf,
            commands::add_watermark,
            commands::add_signature,
            commands::add_page_numbers,
            commands::set_metadata,
            commands::protect_pdf,
            commands::unlock_pdf,
            commands::compress_pdf,
            commands::redact_pdf,
            commands::flatten_pdf,
            commands::repair_pdf,
            commands::compare_pdfs,
            commands::images_to_pdf,
            commands::pdf_to_images,
            commands::run_ocr,
            commands::run_ocr_structured,
            commands::get_ocr_models_status,
            commands::download_ocr_pack,
            commands::delete_ocr_pack,
            commands::save_searchable_pdf,
            commands::batch_ocr_folder,
            commands::load_image_info,
            commands::render_image_preview,
            commands::save_edited_image,
            commands::export_edited_image_to_pdf,
            commands::ocr_edited_image,
            commands::searchable_pdf_edited_image,
            commands::ai_chat_turn,
            commands::resize_pdf,
            commands::split_pdf_by_size,
            commands::split_pdf_by_bookmarks,
            commands::split_double_pages,
            commands::interleave_pdfs,
            commands::reverse_pdf,
            commands::insert_blank_pages,
            commands::overlay_pdf,
            commands::add_image_watermark,
            commands::extract_images_from_pdf,
            commands::remove_images_from_pdf,
            commands::remove_blank_pages,
            commands::sanitize_pdf,
            commands::extract_bookmarks,
            commands::set_bookmarks,
            commands::list_attachments,
            commands::extract_attachments_to_dir,
            commands::embed_attachment,
            commands::nup_pdf,
            commands::booklet_pdf,
            commands::prepare_manual_duplex,
            commands::tile_pdf_for_poster,
            commands::add_print_marks,
            commands::convert_pdf_color,
            commands::auto_crop_pdf,
        ])
        .run(tauri::generate_context!())
        .expect("error while running RAlvah");
}
