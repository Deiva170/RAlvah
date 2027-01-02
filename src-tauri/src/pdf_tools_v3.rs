//! Thin desktop adapter over `ralvah-pdf` v0.3.0 `tools` and `print` modules.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

pub use ralvah_pdf::BookmarkEntry;
use ralvah_pdf::{
    AutoCropOptions, BlankPageOptions, BookletOptions, ColorConversionMode, ImageWatermarkOptions,
    ManualDuplexOptions, NupOptions, OverlayPosition, OverlayRepeat, PageSize, PosterOptions,
    PrintMarksOptions, ResizeMode, SanitizeOptions, SplitAxis,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManualDuplexOutput {
    pub odd_path: String,
    pub even_path: String,
    pub odd_pages: u32,
    pub even_pages: u32,
    pub padded_blank: bool,
}

fn path_to_string(p: PathBuf) -> String {
    p.to_string_lossy().to_string()
}

fn parse_page_size(
    size: &str,
    custom_width_pt: Option<f32>,
    custom_height_pt: Option<f32>,
) -> Result<PageSize, String> {
    if size.trim().eq_ignore_ascii_case("custom") {
        let w = custom_width_pt.unwrap_or(595.28).max(1.0);
        let h = custom_height_pt.unwrap_or(841.89).max(1.0);
        return Ok(PageSize::Custom {
            width_pt: w,
            height_pt: h,
        });
    }
    size.parse::<PageSize>().map_err(|e| e.to_string())
}

pub fn resize_pdf(
    path: &str,
    output_path: &str,
    size: &str,
    custom_width_pt: Option<f32>,
    custom_height_pt: Option<f32>,
    mode: &str,
    auto_orient: bool,
) -> Result<String, String> {
    let page_size = parse_page_size(size, custom_width_pt, custom_height_pt)?;
    let resize_mode = mode.parse::<ResizeMode>().map_err(|e| e.to_string())?;
    ralvah_pdf::resize_pdf(path, output_path, page_size, resize_mode, auto_orient)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn split_pdf_by_size(
    path: &str,
    output_dir: &str,
    max_mb: f64,
) -> Result<Vec<String>, String> {
    let max_bytes = (max_mb.max(0.05) * 1024.0 * 1024.0) as usize;
    ralvah_pdf::split_pdf_by_size(path, output_dir, max_bytes)
        .map(|list| list.into_iter().map(path_to_string).collect())
        .map_err(|e| e.to_string())
}

pub fn split_pdf_by_bookmarks(
    path: &str,
    output_dir: &str,
    max_level: usize,
) -> Result<Vec<String>, String> {
    ralvah_pdf::split_pdf_by_bookmarks(path, output_dir, max_level.max(1))
        .map(|list| list.into_iter().map(path_to_string).collect())
        .map_err(|e| e.to_string())
}

pub fn split_double_pages(
    path: &str,
    output_path: &str,
    axis: &str,
    right_to_left: bool,
    only_landscape: bool,
) -> Result<String, String> {
    let split_axis = match axis.trim().to_ascii_lowercase().as_str() {
        "horizontal" | "h" => SplitAxis::Horizontal,
        _ => SplitAxis::Vertical,
    };
    ralvah_pdf::split_double_pages(path, output_path, split_axis, right_to_left, only_landscape)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn interleave_pdfs(
    path_a: &str,
    path_b: &str,
    output_path: &str,
    reverse_second: bool,
) -> Result<String, String> {
    ralvah_pdf::interleave_pdfs(path_a, path_b, output_path, reverse_second)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn reverse_pdf(path: &str, output_path: &str) -> Result<String, String> {
    ralvah_pdf::reverse_pdf(path, output_path)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn insert_blank_pages(
    path: &str,
    output_path: &str,
    after_pages: &[u32],
    size: Option<&str>,
    custom_width_pt: Option<f32>,
    custom_height_pt: Option<f32>,
) -> Result<String, String> {
    let page_size = match size.map(|s| s.trim()).filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("match")) {
        Some(s) => Some(parse_page_size(s, custom_width_pt, custom_height_pt)?),
        None => None,
    };
    ralvah_pdf::insert_blank_pages(path, output_path, after_pages, page_size)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn overlay_pdf(
    base_path: &str,
    overlay_path: &str,
    output_path: &str,
    position: &str,
    repeat: &str,
) -> Result<String, String> {
    let pos = match position.trim().to_ascii_lowercase().as_str() {
        "background" | "behind" => OverlayPosition::Background,
        _ => OverlayPosition::Foreground,
    };
    let rep = match repeat.trim().to_ascii_lowercase().as_str() {
        "first" | "first_page_only" | "firstpageonly" => OverlayRepeat::FirstPageOnly,
        "match" | "match_pages" | "matchpages" => OverlayRepeat::MatchPages,
        _ => OverlayRepeat::RepeatAll,
    };
    ralvah_pdf::overlay_pdf(base_path, overlay_path, output_path, pos, rep)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

#[allow(clippy::too_many_arguments)]
pub fn add_image_watermark(
    path: &str,
    image_path: &str,
    output_path: &str,
    opacity: f32,
    scale: f32,
    rotation_deg: f32,
    tile: bool,
    x_pct: f32,
    y_pct: f32,
    pages_spec: Option<&str>,
) -> Result<String, String> {
    let opts = ImageWatermarkOptions {
        opacity: opacity.clamp(0.02, 1.0),
        scale: scale.clamp(0.05, 1.5),
        rotation_deg,
        tile,
        x_pct: x_pct.clamp(0.0, 100.0),
        y_pct: y_pct.clamp(0.0, 100.0),
        pages_spec: pages_spec
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string()),
    };
    ralvah_pdf::add_image_watermark(path, image_path, output_path, &opts)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn extract_images_from_pdf(path: &str, output_dir: &str) -> Result<Vec<String>, String> {
    let images = ralvah_pdf::extract_images_from_pdf(path).map_err(|e| e.to_string())?;
    let out_dir = Path::new(output_dir);
    fs::create_dir_all(out_dir)
        .map_err(|e| format!("Failed to create output directory '{}': {e}", out_dir.display()))?;
    let stem = Path::new(path)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("pdf");
    let mut saved = Vec::with_capacity(images.len());
    for img in images {
        let ext = img.extension.trim().trim_start_matches('.');
        let ext = if ext.is_empty() { "png" } else { ext };
        let file_name = format!("{stem}_p{}_img{}.{ext}", img.page_number, img.index);
        let dest = out_dir.join(file_name);
        fs::write(&dest, &img.bytes)
            .map_err(|e| format!("Failed to save extracted image '{}': {e}", dest.display()))?;
        saved.push(path_to_string(dest));
    }
    Ok(saved)
}

pub fn remove_images_from_pdf(path: &str, output_path: &str) -> Result<String, String> {
    ralvah_pdf::remove_images_from_pdf(path, output_path)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn remove_blank_pages(
    path: &str,
    output_path: &str,
    min_text_chars: usize,
    visual_white_ratio: Option<f32>,
) -> Result<String, String> {
    if visual_white_ratio.is_some() {
        crate::pdf_ops::ensure_pdfium_configured();
    }
    let opts = BlankPageOptions {
        min_text_chars,
        visual_white_ratio: visual_white_ratio.map(|r| r.clamp(0.5, 1.0)),
    };
    ralvah_pdf::remove_blank_pages(path, output_path, &opts)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn sanitize_pdf(
    path: &str,
    output_path: &str,
    strip_metadata: bool,
    strip_javascript: bool,
    strip_actions: bool,
    strip_annotations: bool,
    strip_attachments: bool,
) -> Result<String, String> {
    let opts = SanitizeOptions {
        strip_metadata,
        strip_javascript,
        strip_actions,
        strip_annotations,
        strip_attachments,
    };
    ralvah_pdf::sanitize_pdf(path, output_path, &opts)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn extract_bookmarks(path: &str) -> Result<Vec<BookmarkEntry>, String> {
    ralvah_pdf::extract_bookmarks(path).map_err(|e| e.to_string())
}

pub fn set_bookmarks(
    path: &str,
    output_path: &str,
    bookmarks: &[BookmarkEntry],
) -> Result<String, String> {
    ralvah_pdf::set_bookmarks(path, output_path, bookmarks)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn list_attachments(path: &str) -> Result<Vec<String>, String> {
    ralvah_pdf::list_attachments(path).map_err(|e| e.to_string())
}

pub fn extract_attachments_to_dir(path: &str, output_dir: &str) -> Result<Vec<String>, String> {
    let attachments = ralvah_pdf::extract_attachments(path).map_err(|e| e.to_string())?;
    let out_dir = Path::new(output_dir);
    fs::create_dir_all(out_dir)
        .map_err(|e| format!("Failed to create output directory '{}': {e}", out_dir.display()))?;

    let mut used_names: HashSet<String> = HashSet::new();
    let mut saved = Vec::with_capacity(attachments.len());
    for (idx, att) in attachments.into_iter().enumerate() {
        let base_name = Path::new(&att.name)
            .file_name()
            .and_then(|s| s.to_str())
            .filter(|s| !s.is_empty() && *s != "." && *s != "..")
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("attachment_{}", idx + 1));

        let mut candidate = base_name.clone();
        let mut suffix = 1usize;
        while !used_names.insert(candidate.to_ascii_lowercase()) {
            let p = Path::new(&base_name);
            let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("attachment");
            candidate = match p.extension().and_then(|e| e.to_str()) {
                Some(ext) if !ext.is_empty() => format!("{stem}_{suffix}.{ext}"),
                _ => format!("{stem}_{suffix}"),
            };
            suffix += 1;
        }

        let dest = out_dir.join(&candidate);
        fs::write(&dest, &att.bytes)
            .map_err(|e| format!("Failed to save attachment '{}': {e}", dest.display()))?;
        saved.push(path_to_string(dest));
    }
    Ok(saved)
}

pub fn embed_attachment(
    path: &str,
    attachment_path: &str,
    output_path: &str,
    mime_type: Option<&str>,
) -> Result<String, String> {
    let clean_mime = mime_type.map(|s| s.trim()).filter(|s| !s.is_empty());
    ralvah_pdf::embed_attachment(path, attachment_path, output_path, clean_mime)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

#[allow(clippy::too_many_arguments)]
pub fn nup_pdf(
    path: &str,
    output_path: &str,
    preset: &str,
    sheet_size: &str,
    landscape: Option<bool>,
    margin_pt: f32,
    gutter_pt: f32,
    draw_border: bool,
    column_major: bool,
) -> Result<String, String> {
    let size = parse_page_size(sheet_size, None, None)?;
    let mut opts = match preset.trim().to_ascii_lowercase().as_str() {
        "4" | "4up" | "4-up" | "four" => NupOptions::four_up(size),
        "6" | "6up" | "6-up" | "six" => NupOptions::six_up(size),
        "9" | "9up" | "9-up" | "nine" => NupOptions::nine_up(size),
        "16" | "16up" | "16-up" | "sixteen" => NupOptions::sixteen_up(size),
        _ => NupOptions::two_up(size),
    };
    if let Some(land) = landscape {
        opts.landscape = land;
    }
    opts.margin_pt = margin_pt.max(0.0);
    opts.gutter_pt = gutter_pt.max(0.0);
    opts.draw_border = draw_border;
    opts.column_major = column_major;
    ralvah_pdf::nup_pdf(path, output_path, &opts)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

#[allow(clippy::too_many_arguments)]
pub fn booklet_pdf(
    path: &str,
    output_path: &str,
    sheet_size: &str,
    margin_pt: f32,
    gutter_pt: f32,
    right_to_left: bool,
    short_edge_flip: bool,
    draw_fold_line: bool,
) -> Result<String, String> {
    let size = parse_page_size(sheet_size, None, None)?;
    let opts = BookletOptions {
        sheet_size: size,
        margin_pt: margin_pt.max(0.0),
        gutter_pt: gutter_pt.max(0.0),
        right_to_left,
        short_edge_flip,
        draw_fold_line,
    };
    ralvah_pdf::booklet_pdf(path, output_path, &opts)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn prepare_manual_duplex(
    path: &str,
    output_dir: &str,
    reverse_even: bool,
    pad_even_with_blank: bool,
) -> Result<ManualDuplexOutput, String> {
    let opts = ManualDuplexOptions {
        reverse_even,
        pad_even_with_blank,
    };
    let res = ralvah_pdf::prepare_manual_duplex(path, output_dir, &opts)
        .map_err(|e| e.to_string())?;
    Ok(ManualDuplexOutput {
        odd_path: path_to_string(res.odd_path),
        even_path: path_to_string(res.even_path),
        odd_pages: res.odd_pages,
        even_pages: res.even_pages,
        padded_blank: res.padded_blank,
    })
}

#[allow(clippy::too_many_arguments)]
pub fn tile_pdf_for_poster(
    path: &str,
    output_path: &str,
    cols: u32,
    rows: u32,
    sheet_size: &str,
    landscape: bool,
    overlap_pt: f32,
    margin_pt: f32,
    draw_cut_marks: bool,
) -> Result<String, String> {
    let size = parse_page_size(sheet_size, None, None)?;
    let opts = PosterOptions {
        cols: cols.max(1),
        rows: rows.max(1),
        sheet_size: size,
        landscape,
        overlap_pt: overlap_pt.max(0.0),
        margin_pt: margin_pt.max(0.0),
        draw_cut_marks,
    };
    ralvah_pdf::tile_pdf_for_poster(path, output_path, &opts)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn add_print_marks(
    path: &str,
    output_path: &str,
    bleed_pt: f32,
    mark_margin_pt: f32,
    crop_marks: bool,
    registration_marks: bool,
    page_info_label: bool,
) -> Result<String, String> {
    let opts = PrintMarksOptions {
        bleed_pt: bleed_pt.max(0.0),
        mark_margin_pt: mark_margin_pt.max(8.0),
        crop_marks,
        registration_marks,
        page_info_label,
    };
    ralvah_pdf::add_print_marks(path, output_path, &opts)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn convert_pdf_color(
    path: &str,
    output_path: &str,
    mode: &str,
    threshold: Option<u8>,
    lightness: Option<f32>,
) -> Result<String, String> {
    let conv_mode = match mode.trim().to_ascii_lowercase().as_str() {
        "bw" | "black_and_white" | "blackandwhite" => ColorConversionMode::BlackAndWhite {
            threshold: threshold.unwrap_or(160),
        },
        "invert" | "dark" => ColorConversionMode::Invert,
        "toner_save" | "tonersave" | "toner" => ColorConversionMode::TonerSave {
            lightness: lightness.unwrap_or(0.35).clamp(0.05, 0.85),
        },
        _ => ColorConversionMode::Grayscale,
    };
    ralvah_pdf::convert_pdf_color(path, output_path, conv_mode)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

pub fn auto_crop_pdf(
    path: &str,
    output_path: &str,
    white_threshold: u8,
    padding_pt: f32,
    dpi: u32,
) -> Result<String, String> {
    crate::pdf_ops::ensure_pdfium_configured();
    let opts = AutoCropOptions {
        white_threshold,
        padding_pt: padding_pt.max(0.0),
        dpi: dpi.clamp(36, 300),
    };
    ralvah_pdf::auto_crop_pdf(path, output_path, &opts)
        .map(path_to_string)
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn test_pdf_tools_v3_ops_smoke() {
        let tmp = std::env::temp_dir().join(format!("ralvah_tools_v3_{}", Uuid::new_v4()));
        fs::create_dir_all(&tmp).unwrap();
        let src = tmp.join("src.pdf");
        crate::pdf_ops::create_sample_pdf(&src, &["Page One", "Page Two", "Page Three"]);
        let src_s = src.to_string_lossy().to_string();

        let resized = tmp.join("resized.pdf").to_string_lossy().to_string();
        resize_pdf(&src_s, &resized, "A4", None, None, "fit", true).unwrap();
        assert_eq!(crate::pdf_ops::pdf_info(&resized).unwrap().page_count, 3);

        let rev = tmp.join("rev.pdf").to_string_lossy().to_string();
        reverse_pdf(&src_s, &rev).unwrap();
        assert_eq!(crate::pdf_ops::pdf_info(&rev).unwrap().page_count, 3);

        let with_blank = tmp.join("with_blank.pdf").to_string_lossy().to_string();
        insert_blank_pages(&src_s, &with_blank, &[1], Some("A4"), None, None).unwrap();
        assert_eq!(crate::pdf_ops::pdf_info(&with_blank).unwrap().page_count, 4);

        let no_blank = tmp.join("no_blank.pdf").to_string_lossy().to_string();
        remove_blank_pages(&with_blank, &no_blank, 1, None).unwrap();
        assert_eq!(crate::pdf_ops::pdf_info(&no_blank).unwrap().page_count, 3);

        let dbl = tmp.join("dbl.pdf").to_string_lossy().to_string();
        split_double_pages(&src_s, &dbl, "vertical", false, false).unwrap();
        assert_eq!(crate::pdf_ops::pdf_info(&dbl).unwrap().page_count, 6);

        let san = tmp.join("san.pdf").to_string_lossy().to_string();
        sanitize_pdf(&src_s, &san, true, true, true, false, true).unwrap();
        assert_eq!(crate::pdf_ops::pdf_info(&san).unwrap().page_count, 3);

        let bm_pdf = tmp.join("bm.pdf").to_string_lossy().to_string();
        let entries = vec![
            BookmarkEntry {
                title: "Chapter 1".to_string(),
                page: 1,
                children: Vec::new(),
            },
            BookmarkEntry {
                title: "Chapter 2".to_string(),
                page: 2,
                children: Vec::new(),
            },
        ];
        set_bookmarks(&src_s, &bm_pdf, &entries).unwrap();
        let extracted_bm = extract_bookmarks(&bm_pdf).unwrap();
        assert_eq!(extracted_bm.len(), 2);
        assert_eq!(extracted_bm[0].title, "Chapter 1");

        let note = tmp.join("note.txt");
        fs::write(&note, b"hello attachment").unwrap();
        let att_pdf = tmp.join("att.pdf").to_string_lossy().to_string();
        embed_attachment(&src_s, &note.to_string_lossy(), &att_pdf, Some("text/plain")).unwrap();
        let names = list_attachments(&att_pdf).unwrap();
        assert!(names.iter().any(|n| n.contains("note.txt")));

        let att_dir = tmp.join("atts").to_string_lossy().to_string();
        let extracted_files = extract_attachments_to_dir(&att_pdf, &att_dir).unwrap();
        assert_eq!(extracted_files.len(), 1);
        assert_eq!(fs::read(&extracted_files[0]).unwrap(), b"hello attachment");

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn test_pdf_print_v3_smoke() {
        let tmp = std::env::temp_dir().join(format!("ralvah_print_v3_{}", Uuid::new_v4()));
        fs::create_dir_all(&tmp).unwrap();
        let src = tmp.join("src.pdf");
        crate::pdf_ops::create_sample_pdf(&src, &["P1", "P2", "P3", "P4"]);
        let src_s = src.to_string_lossy().to_string();

        let nup2 = tmp.join("nup2.pdf").to_string_lossy().to_string();
        nup_pdf(&src_s, &nup2, "2up", "A4", None, 18.0, 10.0, true, false).unwrap();
        assert_eq!(crate::pdf_ops::pdf_info(&nup2).unwrap().page_count, 2);

        let nup4 = tmp.join("nup4.pdf").to_string_lossy().to_string();
        nup_pdf(&src_s, &nup4, "4up", "A4", None, 18.0, 10.0, false, false).unwrap();
        assert_eq!(crate::pdf_ops::pdf_info(&nup4).unwrap().page_count, 1);

        let booklet = tmp.join("booklet.pdf").to_string_lossy().to_string();
        booklet_pdf(&src_s, &booklet, "A4", 12.0, 12.0, false, true, true).unwrap();
        assert_eq!(crate::pdf_ops::pdf_info(&booklet).unwrap().page_count, 2);

        let dup_dir = tmp.join("duplex").to_string_lossy().to_string();
        let dup = prepare_manual_duplex(&src_s, &dup_dir, true, true).unwrap();
        assert_eq!(dup.odd_pages, 2);
        assert_eq!(dup.even_pages, 2);

        let poster = tmp.join("poster.pdf").to_string_lossy().to_string();
        tile_pdf_for_poster(&src_s, &poster, 2, 2, "A4", false, 14.0, 18.0, true).unwrap();
        assert_eq!(crate::pdf_ops::pdf_info(&poster).unwrap().page_count, 16);

        let marks = tmp.join("marks.pdf").to_string_lossy().to_string();
        add_print_marks(&src_s, &marks, 8.5, 36.0, true, true, true).unwrap();
        assert_eq!(crate::pdf_ops::pdf_info(&marks).unwrap().page_count, 4);

        let gray = tmp.join("gray.pdf").to_string_lossy().to_string();
        convert_pdf_color(&src_s, &gray, "grayscale", None, None).unwrap();
        let inv = tmp.join("inv.pdf").to_string_lossy().to_string();
        convert_pdf_color(&src_s, &inv, "invert", None, None).unwrap();
        let toner = tmp.join("toner.pdf").to_string_lossy().to_string();
        convert_pdf_color(&src_s, &toner, "toner_save", None, Some(0.35)).unwrap();

        let cropped = tmp.join("cropped.pdf").to_string_lossy().to_string();
        auto_crop_pdf(&src_s, &cropped, 248, 6.0, 72).unwrap();
        assert_eq!(crate::pdf_ops::pdf_info(&cropped).unwrap().page_count, 4);

        let _ = fs::remove_dir_all(&tmp);
    }
}
