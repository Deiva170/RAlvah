//! Native Rust image viewer/editor processing pipeline with LRU decode cache.
//!
//! Replaces frontend `<canvas>` 2D transformations, cropping, brightness/contrast/
//! grayscale filtering, and huge base64 IPC transfers.

use std::collections::VecDeque;
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::UNIX_EPOCH;

use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::imageops::FilterType as ResizeFilter;
use image::{ColorType, DynamicImage, ImageEncoder, ImageFormat, Rgb, RgbImage};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::config;

const MAX_CACHED_IMAGES: usize = 4;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CropRect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct ImageEdits {
    pub rotation: u16,
    #[serde(alias = "flipH")]
    pub flip_h: bool,
    #[serde(alias = "flipV")]
    pub flip_v: bool,
    pub brightness: u16,
    pub contrast: u16,
    pub grayscale: bool,
    pub crop: Option<CropRect>,
}

impl Default for ImageEdits {
    fn default() -> Self {
        Self {
            rotation: 0,
            flip_h: false,
            flip_v: false,
            brightness: 100,
            contrast: 100,
            grayscale: false,
            crop: None,
        }
    }
}

impl ImageEdits {
    pub fn is_identity(&self) -> bool {
        (self.rotation % 360) == 0
            && !self.flip_h
            && !self.flip_v
            && self.brightness == 100
            && self.contrast == 100
            && !self.grayscale
            && self.crop.is_none()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImageInfo {
    pub width: u32,
    pub height: u32,
    pub format: String,
    pub file_size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ImgCacheKey {
    path: String,
    len: u64,
    mtime_ms: u128,
}

struct ImgCacheEntry {
    key: ImgCacheKey,
    image: Arc<DynamicImage>,
    format: String,
    file_size: u64,
}

static IMAGE_CACHE: OnceLock<Mutex<VecDeque<ImgCacheEntry>>> = OnceLock::new();

fn image_cache() -> &'static Mutex<VecDeque<ImgCacheEntry>> {
    IMAGE_CACHE.get_or_init(Mutex::default)
}

fn normalize_path_key(path: &str) -> String {
    path.replace('\\', "/").to_ascii_lowercase()
}

fn read_img_cache_key(path: &str) -> Result<(ImgCacheKey, u64), String> {
    let p = Path::new(path);
    let meta = fs::metadata(p).map_err(|e| format!("Failed to access image '{path}': {e}"))?;
    if !meta.is_file() {
        return Err(format!("Image file not found: '{path}'"));
    }
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0);
    Ok((
        ImgCacheKey {
            path: normalize_path_key(path),
            len: meta.len(),
            mtime_ms,
        },
        meta.len(),
    ))
}

fn invalidate_image_cache(path: &str) {
    let norm = normalize_path_key(path);
    if let Ok(mut cache) = image_cache().lock() {
        cache.retain(|entry| entry.key.path != norm);
    }
}

fn load_decoded_image_cached(path: &str) -> Result<(Arc<DynamicImage>, String, u64), String> {
    let (key, file_size) = read_img_cache_key(path)?;
    if let Ok(mut cache) = image_cache().lock() {
        if let Some(pos) = cache.iter().position(|e| e.key == key) {
            let entry = cache.remove(pos).unwrap();
            let res = (entry.image.clone(), entry.format.clone(), entry.file_size);
            cache.push_back(entry);
            return Ok(res);
        }
    }

    let p = Path::new(path);
    let raw_bytes = fs::read(p).map_err(|e| format!("Failed to read image '{path}': {e}"))?;
    let img = image::load_from_memory(&raw_bytes)
        .or_else(|_| image::open(p))
        .map_err(|e| format!("Failed to decode image '{path}': {e}"))?;
    let format = p
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("png")
        .to_ascii_lowercase();
    let arc_img = Arc::new(img);

    if let Ok(mut cache) = image_cache().lock() {
        let norm = key.path.clone();
        cache.retain(|e| e.key.path != norm);
        if cache.len() >= MAX_CACHED_IMAGES {
            cache.pop_front();
        }
        cache.push_back(ImgCacheEntry {
            key,
            image: arc_img.clone(),
            format: format.clone(),
            file_size,
        });
    }

    Ok((arc_img, format, file_size))
}

/// Apply rotation, flips, optional normalized crop, and single-pass color filters.
pub fn apply_edits(img: &DynamicImage, edits: &ImageEdits, ignore_crop: bool) -> DynamicImage {
    let mut out = match edits.rotation % 360 {
        90 => img.rotate90(),
        180 => img.rotate180(),
        270 => img.rotate270(),
        _ => img.clone(),
    };

    if edits.flip_h {
        out = out.fliph();
    }
    if edits.flip_v {
        out = out.flipv();
    }

    if !ignore_crop {
        if let Some(ref c) = edits.crop {
            let full_w = out.width().max(1);
            let full_h = out.height().max(1);
            let x = (c.x.clamp(0.0, 1.0) * full_w as f32).round() as u32;
            let y = (c.y.clamp(0.0, 1.0) * full_h as f32).round() as u32;
            let sx = x.min(full_w - 1);
            let sy = y.min(full_h - 1);
            let max_w = full_w - sx;
            let max_h = full_h - sy;
            let sw = ((c.w.clamp(0.0, 1.0) * full_w as f32).round() as u32).clamp(1, max_w);
            let sh = ((c.h.clamp(0.0, 1.0) * full_h as f32).round() as u32).clamp(1, max_h);
            out = out.crop_imm(sx, sy, sw, sh);
        }
    }

    if edits.brightness != 100 || edits.contrast != 100 || edits.grayscale {
        let bright = (edits.brightness.clamp(10, 300) as f32) / 100.0;
        let contr = (edits.contrast.clamp(10, 300) as f32) / 100.0;
        let gray = edits.grayscale;
        let mut rgba = out.to_rgba8();

        for px in rgba.as_mut().chunks_exact_mut(4) {
            let mut r = px[0] as f32 * bright;
            let mut g = px[1] as f32 * bright;
            let mut b = px[2] as f32 * bright;

            r = (r - 128.0) * contr + 128.0;
            g = (g - 128.0) * contr + 128.0;
            b = (b - 128.0) * contr + 128.0;

            r = r.clamp(0.0, 255.0);
            g = g.clamp(0.0, 255.0);
            b = b.clamp(0.0, 255.0);

            if gray {
                let lum = (0.2126 * r + 0.7152 * g + 0.0722 * b).clamp(0.0, 255.0);
                px[0] = lum.round() as u8;
                px[1] = px[0];
                px[2] = px[0];
            } else {
                px[0] = r.round() as u8;
                px[1] = g.round() as u8;
                px[2] = b.round() as u8;
            }
        }
        out = DynamicImage::ImageRgba8(rgba);
    }

    out
}

fn encode_fast_png(img: &DynamicImage) -> Result<Vec<u8>, String> {
    let rgba = img.to_rgba8();
    let (w, h) = rgba.dimensions();
    let mut png_bytes = Vec::with_capacity((w as usize).saturating_mul(h as usize) / 2);
    let encoder = PngEncoder::new_with_quality(
        Cursor::new(&mut png_bytes),
        CompressionType::Fast,
        FilterType::NoFilter,
    );
    encoder
        .write_image(rgba.as_raw(), w, h, ColorType::Rgba8.into())
        .map_err(|e| format!("Failed to encode image preview PNG: {e}"))?;
    Ok(png_bytes)
}

fn encode_image_for_ext(img: &DynamicImage, ext: &str) -> Result<Vec<u8>, String> {
    let mut encoded = Vec::new();
    match ext {
        "jpg" | "jpeg" => {
            let rgba = img.to_rgba8();
            let mut rgb = RgbImage::new(rgba.width(), rgba.height());
            for (dst, src) in rgb.as_mut().chunks_exact_mut(3).zip(rgba.as_raw().chunks_exact(4)) {
                let a = src[3] as f32 / 255.0;
                dst[0] = (src[0] as f32 * a + 255.0 * (1.0 - a)).round() as u8;
                dst[1] = (src[1] as f32 * a + 255.0 * (1.0 - a)).round() as u8;
                dst[2] = (src[2] as f32 * a + 255.0 * (1.0 - a)).round() as u8;
            }
            let _ = Rgb([0u8, 0, 0]);
            let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut encoded, 92);
            enc.encode_image(&DynamicImage::ImageRgb8(rgb))
                .map_err(|e| format!("Failed to encode JPEG: {e}"))?;
        }
        "webp" => {
            img.write_to(&mut Cursor::new(&mut encoded), ImageFormat::WebP)
                .map_err(|e| format!("Failed to encode WebP: {e}"))?;
        }
        "bmp" => {
            img.write_to(&mut Cursor::new(&mut encoded), ImageFormat::Bmp)
                .map_err(|e| format!("Failed to encode BMP: {e}"))?;
        }
        "tif" | "tiff" => {
            img.write_to(&mut Cursor::new(&mut encoded), ImageFormat::Tiff)
                .map_err(|e| format!("Failed to encode TIFF: {e}"))?;
        }
        _ => {
            img.write_to(&mut Cursor::new(&mut encoded), ImageFormat::Png)
                .map_err(|e| format!("Failed to encode PNG: {e}"))?;
        }
    }
    Ok(encoded)
}

/// Load and cache image metadata (dimensions, extension, file size).
pub fn load_image_info(path: &str) -> Result<ImageInfo, String> {
    let (img, format, file_size) = load_decoded_image_cached(path)?;
    let _ = config::push_recent_file(path);
    Ok(ImageInfo {
        width: img.width(),
        height: img.height(),
        format,
        file_size,
    })
}

/// Render an edited preview PNG, optionally capping the longest side to `max_dim`.
pub fn render_image_preview_png(
    path: &str,
    edits: &ImageEdits,
    ignore_crop: bool,
    max_dim: u32,
) -> Result<Vec<u8>, String> {
    let (img, _format, _size) = load_decoded_image_cached(path)?;
    let mut working = apply_edits(&img, edits, ignore_crop);
    if max_dim > 0 && (working.width() > max_dim || working.height() > max_dim) {
        working = working.resize(max_dim, max_dim, ResizeFilter::Triangle);
    }
    encode_fast_png(&working)
}

/// Apply edits at full resolution and save atomically to `dest_path`.
pub fn save_edited_image(
    source_path: &str,
    dest_path: &str,
    edits: &ImageEdits,
) -> Result<ImageInfo, String> {
    let (img, _src_fmt, _src_size) = load_decoded_image_cached(source_path)?;
    let edited = apply_edits(&img, edits, false);
    let width = edited.width();
    let height = edited.height();

    let target = Path::new(dest_path);
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create directory: {e}"))?;
        }
    }
    let ext = target
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("png")
        .to_ascii_lowercase();

    let encoded = encode_image_for_ext(&edited, &ext)?;
    let file_size = encoded.len() as u64;

    let tmp = target
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join(format!(".ralvah_img_{}", Uuid::new_v4()));
    fs::write(&tmp, &encoded).map_err(|e| format!("Failed to write temp image file: {e}"))?;
    fs::rename(&tmp, target).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("Failed to save image '{dest_path}': {e}")
    })?;

    invalidate_image_cache(dest_path);
    let _ = config::push_recent_file(dest_path);

    Ok(ImageInfo {
        width,
        height,
        format: ext,
        file_size,
    })
}

struct TempFileGuard(PathBuf);

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

/// Run `f` with the original image path when unedited, or a temporary edited PNG
/// cleaned up automatically via RAII once `f` returns.
pub fn with_materialized_image<F, T>(
    source_path: &str,
    edits: &ImageEdits,
    f: F,
) -> Result<T, String>
where
    F: FnOnce(&str) -> Result<T, String>,
{
    if edits.is_identity() {
        return f(source_path);
    }
    let (img, _fmt, _size) = load_decoded_image_cached(source_path)?;
    let edited = apply_edits(&img, edits, false);
    let tmp_path = std::env::temp_dir().join(format!("ralvah_img_{}.png", Uuid::new_v4()));
    edited
        .save_with_format(&tmp_path, ImageFormat::Png)
        .map_err(|e| format!("Failed to write temp edited image: {e}"))?;
    let _guard = TempFileGuard(tmp_path.clone());
    f(&tmp_path.to_string_lossy())
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    #[test]
    fn test_image_edits_rotate_flip_crop_and_filters() {
        let mut img = image::RgbaImage::new(40, 20);
        for (x, y, px) in img.enumerate_pixels_mut() {
            *px = Rgba([(x * 6) as u8, (y * 10) as u8, 120, 255]);
        }
        let dyn_img = DynamicImage::ImageRgba8(img);

        let edits = ImageEdits {
            rotation: 90,
            flip_h: true,
            flip_v: false,
            brightness: 120,
            contrast: 130,
            grayscale: true,
            crop: Some(CropRect {
                x: 0.0,
                y: 0.0,
                w: 0.5,
                h: 0.5,
            }),
        };
        assert!(!edits.is_identity());
        assert!(ImageEdits::default().is_identity());

        let result = apply_edits(&dyn_img, &edits, false);
        assert_eq!(result.width(), 10);
        assert_eq!(result.height(), 20);
        let rgba = result.to_rgba8();
        let px = rgba.get_pixel(2, 5);
        assert_eq!(px[0], px[1]);
        assert_eq!(px[1], px[2]);
        assert_eq!(px[3], 255);

        // Save roundtrip PNG and JPEG
        let tmp = std::env::temp_dir().join(format!("ralvah_img_test_{}", Uuid::new_v4()));
        fs::create_dir_all(&tmp).unwrap();
        let src_png = tmp.join("src.png");
        let dst_png = tmp.join("out.png");
        let dst_jpg = tmp.join("out.jpg");
        dyn_img.save(&src_png).unwrap();

        let info_png = save_edited_image(
            &src_png.to_string_lossy(),
            &dst_png.to_string_lossy(),
            &edits,
        )
        .expect("save png");
        assert_eq!(info_png.width, 10);
        assert_eq!(info_png.height, 20);
        assert!(dst_png.is_file());

        let info_jpg = save_edited_image(
            &src_png.to_string_lossy(),
            &dst_jpg.to_string_lossy(),
            &edits,
        )
        .expect("save jpg");
        assert_eq!(info_jpg.width, 10);
        assert_eq!(info_jpg.height, 20);
        assert_eq!(info_jpg.format, "jpg");
        assert!(dst_jpg.is_file());

        // Materialized temp file cleans itself up
        let mut materialized_path = PathBuf::new();
        with_materialized_image(&src_png.to_string_lossy(), &edits, |p| {
            materialized_path = PathBuf::from(p);
            assert!(materialized_path.is_file());
            Ok(())
        })
        .unwrap();
        assert!(!materialized_path.exists());

        let _ = fs::remove_dir_all(&tmp);
    }
}
