//! Native PDFium-backed PDF viewer engine with bounded LRU caches.
//!
//! Replaces `pdfjs-dist` on the frontend so PDF layout inspection and page
//! rasterization run natively in Rust via the bundled `pdfium` library.

use std::collections::VecDeque;
use std::fs;
use std::io::Cursor;
use std::path::Path;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::UNIX_EPOCH;

use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::{ColorType, ImageEncoder, RgbImage};
use pdfium_render::prelude::*;
use serde::{Deserialize, Serialize};

use crate::pdf_ops;

const MAX_CACHED_PDF_FILES: usize = 4;
const MAX_CACHED_PAGES: usize = 20;
const MIN_RENDER_DIM: i32 = 64;
const MAX_RENDER_DIM: i32 = 4096;
const MAX_RENDER_PIXELS: u64 = 16_000_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfPageSize {
    pub width: f32,
    pub height: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfDocumentLayout {
    pub path: String,
    pub page_count: u32,
    pub pages: Vec<PdfPageSize>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct FileStamp {
    path: String,
    len: u64,
    mtime_ms: u128,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct PageCacheKey {
    stamp: FileStamp,
    page_number: u32,
    target_w: u32,
}

struct LruCache<K: Eq, V> {
    cap: usize,
    entries: VecDeque<(K, V)>,
}

impl<K: Eq, V: Clone> LruCache<K, V> {
    fn new(cap: usize) -> Self {
        Self {
            cap,
            entries: VecDeque::new(),
        }
    }

    fn get(&mut self, key: &K) -> Option<V> {
        let pos = self.entries.iter().position(|(k, _)| k == key)?;
        let item = self.entries.remove(pos)?;
        let val = item.1.clone();
        self.entries.push_back(item);
        Some(val)
    }

    fn insert(&mut self, key: K, val: V) {
        if let Some(pos) = self.entries.iter().position(|(k, _)| k == &key) {
            self.entries.remove(pos);
        } else if self.entries.len() >= self.cap {
            self.entries.pop_front();
        }
        self.entries.push_back((key, val));
    }
}

static PDFIUM_RENDER_LOCK: Mutex<()> = Mutex::new(());
static PDF_FILE_CACHE: OnceLock<Mutex<LruCache<FileStamp, Arc<Vec<u8>>>>> = OnceLock::new();
static PDF_PAGE_CACHE: OnceLock<Mutex<LruCache<PageCacheKey, Vec<u8>>>> = OnceLock::new();

fn file_cache() -> &'static Mutex<LruCache<FileStamp, Arc<Vec<u8>>>> {
    PDF_FILE_CACHE.get_or_init(|| Mutex::new(LruCache::new(MAX_CACHED_PDF_FILES)))
}

fn page_cache() -> &'static Mutex<LruCache<PageCacheKey, Vec<u8>>> {
    PDF_PAGE_CACHE.get_or_init(|| Mutex::new(LruCache::new(MAX_CACHED_PAGES)))
}

fn normalize_path_key(path: &str) -> String {
    path.replace('\\', "/").to_ascii_lowercase()
}

fn read_file_stamp(path: &str) -> Result<FileStamp, String> {
    let p = Path::new(path);
    let meta = fs::metadata(p).map_err(|e| format!("Failed to access PDF '{path}': {e}"))?;
    if !meta.is_file() {
        return Err(format!("PDF file not found: '{path}'"));
    }
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0);
    Ok(FileStamp {
        path: normalize_path_key(path),
        len: meta.len(),
        mtime_ms,
    })
}

fn load_pdf_bytes_cached(path: &str, stamp: &FileStamp) -> Result<Arc<Vec<u8>>, String> {
    if let Ok(mut cache) = file_cache().lock() {
        if let Some(hit) = cache.get(stamp) {
            return Ok(hit);
        }
    }
    let raw = Arc::new(fs::read(path).map_err(|e| format!("Failed to read PDF '{path}': {e}"))?);
    if let Ok(mut cache) = file_cache().lock() {
        cache.insert(stamp.clone(), raw.clone());
    }
    Ok(raw)
}

fn map_pdfium_load_error(err: PdfiumError) -> String {
    let msg = err.to_string();
    let lower = msg.to_ascii_lowercase();
    if matches!(
        err,
        PdfiumError::PdfiumLibraryInternalError(PdfiumInternalError::PasswordError)
    ) || lower.contains("password")
        || lower.contains("encrypted")
    {
        return "This PDF is password protected (encrypted)".to_string();
    }
    format!("Failed to open PDF: {msg}")
}

fn compute_target_size(page_w: f32, page_h: f32, scale: f32, dpr: f32) -> (i32, i32) {
    let safe_w = page_w.max(1.0);
    let safe_h = page_h.max(1.0);
    let factor = scale.clamp(0.1, 6.0) * dpr.clamp(1.0, 3.0);

    let mut w = (safe_w * factor).round() as f32;
    let mut h = (safe_h * factor).round() as f32;

    if w > MAX_RENDER_DIM as f32 || h > MAX_RENDER_DIM as f32 {
        let down = (MAX_RENDER_DIM as f32 / w).min(MAX_RENDER_DIM as f32 / h);
        w *= down;
        h *= down;
    }

    let pixels = (w as f64) * (h as f64);
    if pixels > MAX_RENDER_PIXELS as f64 {
        let down = (MAX_RENDER_PIXELS as f64 / pixels).sqrt() as f32;
        w *= down;
        h *= down;
    }

    let out_w = (w.round() as i32).clamp(MIN_RENDER_DIM, MAX_RENDER_DIM);
    let out_h = (h.round() as i32).clamp(MIN_RENDER_DIM, MAX_RENDER_DIM);
    (out_w, out_h)
}

/// Read exact PDF page count and per-page dimensions (in PDF points, 1/72 in).
pub fn get_pdf_layout(path: &str) -> Result<PdfDocumentLayout, String> {
    pdf_ops::ensure_pdfium_configured();
    let stamp = read_file_stamp(path)?;
    let bytes = load_pdf_bytes_cached(path, &stamp)?;

    let _guard = PDFIUM_RENDER_LOCK
        .lock()
        .map_err(|e| format!("PDFium render lock poisoned: {e}"))?;
    let pdfium = pdf_ops::bind_pdfium().map_err(|e| e.to_string())?;
    let doc = pdfium
        .load_pdf_from_byte_slice(bytes.as_slice(), None)
        .map_err(map_pdfium_load_error)?;

    let mut pages = Vec::with_capacity(doc.pages().len() as usize);
    for page in doc.pages().iter() {
        pages.push(PdfPageSize {
            width: page.width().value.max(1.0),
            height: page.height().value.max(1.0),
        });
    }

    Ok(PdfDocumentLayout {
        path: path.to_string(),
        page_count: pages.len() as u32,
        pages,
    })
}

/// Render a single PDF page (1-indexed) to fast lossless PNG bytes using PDFium.
pub fn render_pdf_page_png(
    path: &str,
    page_number: u32,
    scale: f32,
    dpr: f32,
) -> Result<Vec<u8>, String> {
    if page_number == 0 {
        return Err("Page number must be >= 1".to_string());
    }
    pdf_ops::ensure_pdfium_configured();
    let stamp = read_file_stamp(path)?;
    let bytes = load_pdf_bytes_cached(path, &stamp)?;

    let _guard = PDFIUM_RENDER_LOCK
        .lock()
        .map_err(|e| format!("PDFium render lock poisoned: {e}"))?;
    let pdfium = pdf_ops::bind_pdfium().map_err(|e| e.to_string())?;
    let doc = pdfium
        .load_pdf_from_byte_slice(bytes.as_slice(), None)
        .map_err(map_pdfium_load_error)?;

    let page_index = (page_number - 1) as i32;
    let page = doc
        .pages()
        .get(page_index)
        .map_err(|e| format!("Failed to load page {page_number}: {e}"))?;

    let (target_w, target_h) =
        compute_target_size(page.width().value, page.height().value, scale, dpr);

    let cache_key = PageCacheKey {
        stamp,
        page_number,
        target_w: target_w as u32,
    };
    if let Ok(mut cache) = page_cache().lock() {
        if let Some(hit) = cache.get(&cache_key) {
            return Ok(hit);
        }
    }

    let config = PdfRenderConfig::new()
        .set_target_width(target_w)
        .set_target_height(target_h)
        .render_form_data(true)
        .render_annotations(true);

    let bitmap = page
        .render_with_config(&config)
        .map_err(|e| format!("Failed to render page {page_number}: {e}"))?;
    let rgba = bitmap
        .as_image()
        .map_err(|e| format!("Failed to convert rendered page {page_number}: {e}"))?
        .to_rgba8();
    let (w, h) = rgba.dimensions();

    // Composite onto solid white background so transparent PDFs render crisply
    let mut rgb = RgbImage::new(w, h);
    for (dst, src) in rgb.as_mut().chunks_exact_mut(3).zip(rgba.as_raw().chunks_exact(4)) {
        let a = src[3] as u32;
        if a == 255 {
            dst[0] = src[0];
            dst[1] = src[1];
            dst[2] = src[2];
        } else if a == 0 {
            dst[0] = 255;
            dst[1] = 255;
            dst[2] = 255;
        } else {
            let inv = 255 - a;
            dst[0] = ((src[0] as u32 * a + 255 * inv + 127) / 255) as u8;
            dst[1] = ((src[1] as u32 * a + 255 * inv + 127) / 255) as u8;
            dst[2] = ((src[2] as u32 * a + 255 * inv + 127) / 255) as u8;
        }
    }

    let mut png_bytes = Vec::with_capacity((w as usize).saturating_mul(h as usize) / 2);
    let encoder = PngEncoder::new_with_quality(
        Cursor::new(&mut png_bytes),
        CompressionType::Fast,
        FilterType::NoFilter,
    );
    encoder
        .write_image(rgb.as_raw(), w, h, ColorType::Rgb8.into())
        .map_err(|e| format!("Failed to encode PDF page PNG: {e}"))?;

    if let Ok(mut cache) = page_cache().lock() {
        cache.insert(cache_key, png_bytes.clone());
    }
    Ok(png_bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn test_pdf_layout_and_render_page_png() {
        let tmp = std::env::temp_dir().join(format!("ralvah_pdf_view_{}", Uuid::new_v4()));
        fs::create_dir_all(&tmp).unwrap();
        let sample = tmp.join("sample.pdf");
        pdf_ops::create_sample_pdf(&sample, &["Page One", "Page Two"]);
        let sample_str = sample.to_string_lossy().to_string();

        pdf_ops::ensure_pdfium_configured();
        if pdf_ops::bind_pdfium().is_err() {
            let _ = fs::remove_dir_all(&tmp);
            return;
        }

        let layout = get_pdf_layout(&sample_str).expect("layout should succeed");
        assert_eq!(layout.page_count, 2);
        assert!(layout.pages[0].width > 100.0);
        assert!(layout.pages[0].height > 100.0);

        let png1 = render_pdf_page_png(&sample_str, 1, 1.0, 1.0).expect("render page 1");
        assert!(png1.len() > 100);
        assert_eq!(&png1[..4], b"\x89PNG");
        let img = image::load_from_memory(&png1).expect("decode rendered PNG");
        assert!(img.width() >= 64 && img.height() >= 64);

        // Second call should hit the LRU cache identically
        let png2 = render_pdf_page_png(&sample_str, 1, 1.0, 1.0).expect("cached render");
        assert_eq!(png1, png2);

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn test_pdf_layout_encrypted_error() {
        let tmp = std::env::temp_dir().join(format!("ralvah_pdf_enc_{}", Uuid::new_v4()));
        fs::create_dir_all(&tmp).unwrap();
        let plain = tmp.join("plain.pdf");
        let locked = tmp.join("locked.pdf");
        pdf_ops::create_sample_pdf(&plain, &["Secret"]);

        pdf_ops::ensure_pdfium_configured();
        if pdf_ops::bind_pdfium().is_err() {
            let _ = fs::remove_dir_all(&tmp);
            return;
        }

        pdf_ops::protect_pdf(
            &plain.to_string_lossy(),
            &locked.to_string_lossy(),
            "secret123",
            None,
        )
        .expect("protect_pdf should succeed");

        let err = get_pdf_layout(&locked.to_string_lossy()).unwrap_err();
        let lower = err.to_ascii_lowercase();
        assert!(
            lower.contains("password") || lower.contains("encrypted"),
            "unexpected error for encrypted PDF: {err}"
        );

        let _ = fs::remove_dir_all(&tmp);
    }
}
