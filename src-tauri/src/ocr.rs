use std::collections::BTreeMap;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Instant;

use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, ImageFormat, RgbImage};
use lopdf::{Dictionary, Document, Object, ObjectId, Stream, StringFormat};
use ndarray::Array4;
use ort::environment::Environment;
use ort::ep;
use ort::session::builder::GraphOptimizationLevel;
use ort::session::Session;
use ort::value::Tensor;
use pdfium_render::prelude::*;
use serde::Serialize;

use crate::hardware::detect_hardware;

const DET_MODEL_FILE: &str = "ch_PP-OCRv3_det_infer.onnx";
const REC_MODEL_FILE: &str = "ch_PP-OCRv3_rec_infer.onnx";
const CLS_MODEL_FILE: &str = "ch_ppocr_mobile_v2.0_cls_infer.onnx";
const KEYS_FILE: &str = "ppocr_keys.txt";

const DET_MEAN: [f32; 3] = [0.485, 0.456, 0.406];
const DET_STD: [f32; 3] = [0.229, 0.224, 0.225];
const DET_THRESH: f32 = 0.30;
const DET_BOX_THRESH: f32 = 0.45;
const DET_UNCLIP_RATIO: f32 = 1.5;

const CLS_THRESH: f32 = 0.90;
const REC_HEIGHT: u32 = 48;
const REC_MIN_WIDTH: u32 = 32;
const REC_MAX_WIDTH: u32 = 1024;
const REC_CONF_THRESH: f32 = 0.35;

#[derive(Debug, Clone, Serialize)]
pub struct OcrResult {
    pub text: String,
    pub pages: u32,
    pub backend: String,
    pub duration_ms: u64,
}

#[derive(Debug, Clone)]
struct TextBox {
    x0: f32,
    y0: f32,
    x1: f32,
    y1: f32,
    text: String,
    #[allow(dead_code)]
    confidence: f32,
}

struct PageOcrData {
    width: u32,
    height: u32,
    boxes: Vec<TextBox>,
    full_text: String,
}

struct OcrEngine {
    det: Session,
    det_gpu: bool,
    cls: Session,
    cls_gpu: bool,
    rec: Session,
    rec_gpu: bool,
    keys: Vec<String>,
    backend: String,
}

static ORT_ENV: OnceLock<Result<Environment, String>> = OnceLock::new();
static ENGINE_CPU: OnceLock<Mutex<Option<OcrEngine>>> = OnceLock::new();
static ENGINE_GPU: OnceLock<Mutex<Option<OcrEngine>>> = OnceLock::new();

fn get_ort_env() -> Result<&'static Environment, String> {
    let res = ORT_ENV.get_or_init(|| {
        ort::init()
            .with_name("RAlvah")
            .build()
            .map_err(|e| format!("Failed to initialize ONNX Runtime environment: {e}"))
    });
    res.as_ref().map_err(|e| e.clone())
}

pub fn resolve_models_dir() -> Result<PathBuf, String> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("resources").join("models"));
            candidates.push(dir.join("models"));
        }
    }

    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("models"),
    );
    candidates.push(PathBuf::from(
        r"c:\Users\PC\Documents\A Projects\AlvahPDF\src-tauri\resources\models",
    ));

    for dir in &candidates {
        if dir.join(DET_MODEL_FILE).is_file()
            && dir.join(REC_MODEL_FILE).is_file()
            && dir.join(CLS_MODEL_FILE).is_file()
            && dir.join(KEYS_FILE).is_file()
        {
            return Ok(dir.clone());
        }
    }

    Err(format!(
        "Could not locate PaddleOCR models directory containing {DET_MODEL_FILE}, {REC_MODEL_FILE}, {CLS_MODEL_FILE}, and {KEYS_FILE}. Searched: {:?}",
        candidates
    ))
}

fn load_keys(path: &Path) -> Result<Vec<String>, String> {
    let raw = std::fs::read_to_string(path)
        .map_err(|e| format!("Failed to read keys file {}: {e}", path.display()))?;
    let keys: Vec<String> = raw
        .split('\n')
        .map(|s| s.trim_end_matches('\r').to_string())
        .collect();
    if keys.is_empty() {
        return Err(format!("Keys file {} is empty", path.display()));
    }
    Ok(keys)
}

fn build_session(env: &Environment, model_path: &Path, want_gpu: bool) -> Result<(Session, bool), String> {
    if want_gpu {
        let dml_attempt = (|| -> ort::Result<Session> {
            let mut builder = Session::builder(env)?
                .with_optimization_level(GraphOptimizationLevel::Level3)?
                .with_memory_pattern(false)?
                .with_parallel_execution(false)?
                .with_execution_providers([ep::DirectML::default().build().error_on_failure()])?;
            builder.commit_from_file(model_path)
        })();

        if let Ok(session) = dml_attempt {
            return Ok((session, true));
        }
    }

    let threads = std::thread::available_parallelism()
        .map(|n| n.get().clamp(1, 8))
        .unwrap_or(4);

    let session = (|| -> ort::Result<Session> {
        let mut builder = Session::builder(env)?
            .with_optimization_level(GraphOptimizationLevel::Level3)?
            .with_intra_threads(threads)?;
        builder.commit_from_file(model_path)
    })()
    .map_err(|e| format!("Failed to load ONNX model {}: {e}", model_path.display()))?;

    Ok((session, false))
}

fn create_engine(want_gpu: bool) -> Result<OcrEngine, String> {
    let env = get_ort_env()?;
    let models_dir = resolve_models_dir()?;
    let keys = load_keys(&models_dir.join(KEYS_FILE))?;

    let (det, det_gpu) = build_session(env, &models_dir.join(DET_MODEL_FILE), want_gpu)?;
    let (cls, cls_gpu) = build_session(env, &models_dir.join(CLS_MODEL_FILE), want_gpu)?;
    let (rec, rec_gpu) = build_session(env, &models_dir.join(REC_MODEL_FILE), want_gpu)?;

    let backend = if want_gpu && (det_gpu || rec_gpu) {
        "directml".to_string()
    } else {
        "cpu".to_string()
    };

    Ok(OcrEngine {
        det,
        det_gpu,
        cls,
        cls_gpu,
        rec,
        rec_gpu,
        keys,
        backend,
    })
}

fn refresh_engine_backend(engine: &mut OcrEngine) {
    engine.backend = if engine.det_gpu || engine.rec_gpu || engine.cls_gpu {
        "directml".to_string()
    } else {
        "cpu".to_string()
    };
}

fn fallback_session_to_cpu(model_file: &str) -> Result<Session, String> {
    let env = get_ort_env()?;
    let models_dir = resolve_models_dir()?;
    let (session, _) = build_session(env, &models_dir.join(model_file), false)?;
    Ok(session)
}

fn with_engine<F, R>(gpu_mode: &str, f: F) -> Result<(R, String), String>
where
    F: FnOnce(&mut OcrEngine) -> Result<R, String>,
{
    let hw = detect_hardware(gpu_mode);
    let want_gpu = hw.active_backend == "directml";
    let slot = if want_gpu {
        ENGINE_GPU.get_or_init(|| Mutex::new(None))
    } else {
        ENGINE_CPU.get_or_init(|| Mutex::new(None))
    };

    let mut guard = slot
        .lock()
        .map_err(|_| "OCR engine mutex poisoned".to_string())?;

    if guard.is_none() {
        *guard = Some(create_engine(want_gpu)?);
    }

    let engine = guard.as_mut().unwrap();
    let result = f(engine)?;
    let backend = engine.backend.clone();
    Ok((result, backend))
}

fn is_pdf_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("pdf"))
        .unwrap_or(false)
}

fn is_supported_image_ext(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .as_deref(),
        Some("png" | "jpg" | "jpeg" | "webp" | "bmp" | "tif" | "tiff")
    )
}

fn is_precise_mode(mode: &str) -> bool {
    mode.trim().eq_ignore_ascii_case("precise")
}

fn render_pdf_pages(path: &Path, dpi: f32) -> Result<Vec<RgbImage>, String> {
    let pdfium = crate::pdf_ops::bind_pdfium()?;
    let document = pdfium
        .load_pdf_from_file(path, None)
        .map_err(|e| format!("Failed to open PDF {}: {e}", path.display()))?;

    let mut images = Vec::new();
    for page in document.pages().iter() {
        let width_pt = page.width().value;
        let target_w = ((width_pt * dpi / 72.0).round() as i32).clamp(64, 6000);
        let config = PdfRenderConfig::new()
            .set_target_width(target_w)
            .set_maximum_height(6000);
        let bitmap = page
            .render_with_config(&config)
            .map_err(|e| format!("Failed to render PDF page: {e}"))?;
        let dyn_img: DynamicImage = bitmap
            .as_image()
            .map_err(|e| format!("Failed to convert rendered PDF page to image: {e}"))?;
        images.push(dyn_img.to_rgb8());
    }

    Ok(images)
}

fn load_input_images(path: &Path, mode: &str) -> Result<Vec<RgbImage>, String> {
    if !path.is_file() {
        return Err(format!("Input file does not exist: {}", path.display()));
    }
    if is_pdf_path(path) {
        let dpi = if is_precise_mode(mode) { 220.0 } else { 150.0 };
        render_pdf_pages(path, dpi)
    } else if is_supported_image_ext(path) {
        let img = image::open(path)
            .map_err(|e| format!("Failed to open image {}: {e}", path.display()))?;
        Ok(vec![img.to_rgb8()])
    } else {
        Err(format!("Unsupported file format: {}", path.display()))
    }
}

fn detect_boxes(
    det_session: &mut Session,
    img: &RgbImage,
    limit_side: u32,
) -> Result<Vec<(f32, f32, f32, f32)>, String> {
    let orig_w = img.width();
    let orig_h = img.height();
    if orig_w == 0 || orig_h == 0 {
        return Ok(Vec::new());
    }

    let max_side = orig_w.max(orig_h);
    let ratio = if max_side > limit_side {
        limit_side as f32 / max_side as f32
    } else {
        1.0
    };

    let resize_w = (((orig_w as f32 * ratio) / 32.0).round().max(1.0) as u32) * 32;
    let resize_h = (((orig_h as f32 * ratio) / 32.0).round().max(1.0) as u32) * 32;

    let resized = if resize_w == orig_w && resize_h == orig_h {
        img.clone()
    } else {
        image::imageops::resize(img, resize_w, resize_h, FilterType::Triangle)
    };

    let w = resize_w as usize;
    let h = resize_h as usize;
    let mut input = Array4::<f32>::zeros((1, 3, h, w));

    for y in 0..h {
        for x in 0..w {
            let p = resized.get_pixel(x as u32, y as u32);
            // PaddleOCR models expect BGR order with ImageNet normalization.
            let b = p[2] as f32 / 255.0;
            let g = p[1] as f32 / 255.0;
            let r = p[0] as f32 / 255.0;
            input[[0, 0, y, x]] = (b - DET_MEAN[0]) / DET_STD[0];
            input[[0, 1, y, x]] = (g - DET_MEAN[1]) / DET_STD[1];
            input[[0, 2, y, x]] = (r - DET_MEAN[2]) / DET_STD[2];
        }
    }

    let input_tensor = Tensor::from_array(input)
        .map_err(|e| format!("Failed to create detection input tensor: {e}"))?;
    let outputs = det_session
        .run(ort::inputs![input_tensor])
        .map_err(|e| format!("DBNet detection inference failed: {e}"))?;

    let (shape, data) = outputs[0]
        .try_extract_tensor::<f32>()
        .map_err(|e| format!("Failed to extract DBNet output tensor: {e}"))?;

    let dims: &[i64] = shape;
    if dims.len() < 2 {
        return Err(format!("Unexpected DBNet output rank: {dims:?}"));
    }
    let out_h = dims[dims.len() - 2] as usize;
    let out_w = dims[dims.len() - 1] as usize;
    if out_h == 0 || out_w == 0 || data.len() < out_h * out_w {
        return Ok(Vec::new());
    }

    let mut mask = vec![false; out_h * out_w];
    for i in 0..(out_h * out_w) {
        if data[i] > DET_THRESH {
            mask[i] = true;
        }
    }

    let scale_x = orig_w as f32 / out_w as f32;
    let scale_y = orig_h as f32 / out_h as f32;

    let mut visited = vec![false; out_h * out_w];
    let mut stack: Vec<(usize, usize)> = Vec::new();
    let mut boxes: Vec<(f32, f32, f32, f32)> = Vec::new();

    for sy in 0..out_h {
        for sx in 0..out_w {
            let idx = sy * out_w + sx;
            if !mask[idx] || visited[idx] {
                continue;
            }

            visited[idx] = true;
            stack.push((sx, sy));

            let mut min_x = sx;
            let mut max_x = sx;
            let mut min_y = sy;
            let mut max_y = sy;
            let mut count: usize = 0;
            let mut prob_sum: f32 = 0.0;

            while let Some((cx, cy)) = stack.pop() {
                let cidx = cy * out_w + cx;
                count += 1;
                prob_sum += data[cidx];

                if cx < min_x {
                    min_x = cx;
                }
                if cx > max_x {
                    max_x = cx;
                }
                if cy < min_y {
                    min_y = cy;
                }
                if cy > max_y {
                    max_y = cy;
                }

                if cx > 0 && mask[cidx - 1] && !visited[cidx - 1] {
                    visited[cidx - 1] = true;
                    stack.push((cx - 1, cy));
                }
                if cx + 1 < out_w && mask[cidx + 1] && !visited[cidx + 1] {
                    visited[cidx + 1] = true;
                    stack.push((cx + 1, cy));
                }
                if cy > 0 && mask[cidx - out_w] && !visited[cidx - out_w] {
                    visited[cidx - out_w] = true;
                    stack.push((cx, cy - 1));
                }
                if cy + 1 < out_h && mask[cidx + out_w] && !visited[cidx + out_w] {
                    visited[cidx + out_w] = true;
                    stack.push((cx, cy + 1));
                }
            }

            let bw = (max_x - min_x + 1) as f32;
            let bh = (max_y - min_y + 1) as f32;
            if bw < 3.0 || bh < 3.0 || count < 8 {
                continue;
            }

            let mean_score = prob_sum / count as f32;
            if mean_score < DET_BOX_THRESH {
                continue;
            }

            // DBNet unclip expansion: distance = area * unclip_ratio / perimeter
            let area = bw * bh;
            let perimeter = 2.0 * (bw + bh);
            let pad = (area * DET_UNCLIP_RATIO / perimeter).min(bh * 0.9);
            let pad_x = pad * 1.1;
            let pad_y = pad;

            let x0 = ((min_x as f32 - pad_x) * scale_x).clamp(0.0, orig_w as f32);
            let y0 = ((min_y as f32 - pad_y) * scale_y).clamp(0.0, orig_h as f32);
            let x1 = ((max_x as f32 + 1.0 + pad_x) * scale_x).clamp(0.0, orig_w as f32);
            let y1 = ((max_y as f32 + 1.0 + pad_y) * scale_y).clamp(0.0, orig_h as f32);

            if x1 - x0 >= 5.0 && y1 - y0 >= 5.0 {
                boxes.push((x0, y0, x1, y1));
            }
        }
    }

    Ok(boxes)
}

fn classify_and_rotate(cls_session: &mut Session, crop: &RgbImage) -> RgbImage {
    let cw = crop.width();
    let ch = crop.height();
    if cw < 8 || ch < 8 || cw < ch {
        return crop.clone();
    }

    let cls_h: u32 = 48;
    let cls_w: u32 = 192;
    let resized_w = ((cls_h as f32 * cw as f32 / ch as f32).ceil() as u32).clamp(1, cls_w);
    let resized = image::imageops::resize(crop, resized_w, cls_h, FilterType::Triangle);

    let mut input = Array4::<f32>::zeros((1, 3, cls_h as usize, cls_w as usize));
    for y in 0..cls_h as usize {
        for x in 0..resized_w as usize {
            let p = resized.get_pixel(x as u32, y as u32);
            input[[0, 0, y, x]] = (p[2] as f32 / 255.0 - 0.5) / 0.5;
            input[[0, 1, y, x]] = (p[1] as f32 / 255.0 - 0.5) / 0.5;
            input[[0, 2, y, x]] = (p[0] as f32 / 255.0 - 0.5) / 0.5;
        }
    }

    let Ok(tensor) = Tensor::from_array(input) else {
        return crop.clone();
    };
    let Ok(outputs) = cls_session.run(ort::inputs![tensor]) else {
        return crop.clone();
    };
    let Ok((_shape, data)) = outputs[0].try_extract_tensor::<f32>() else {
        return crop.clone();
    };

    if data.len() >= 2 && data[1] > data[0] && data[1] > CLS_THRESH {
        image::imageops::rotate180(crop)
    } else {
        crop.clone()
    }
}

fn recognize_crop(
    rec_session: &mut Session,
    keys: &[String],
    crop: &RgbImage,
) -> Result<(String, f32), String> {
    let cw = crop.width();
    let ch = crop.height();
    if cw < 2 || ch < 2 {
        return Ok((String::new(), 0.0));
    }

    let target_w = ((REC_HEIGHT as f32 * cw as f32 / ch as f32).ceil() as u32)
        .clamp(REC_MIN_WIDTH, REC_MAX_WIDTH);
    let resized = image::imageops::resize(crop, target_w, REC_HEIGHT, FilterType::Triangle);

    let w = target_w as usize;
    let h = REC_HEIGHT as usize;
    let mut input = Array4::<f32>::zeros((1, 3, h, w));
    for y in 0..h {
        for x in 0..w {
            let p = resized.get_pixel(x as u32, y as u32);
            input[[0, 0, y, x]] = (p[2] as f32 / 255.0 - 0.5) / 0.5;
            input[[0, 1, y, x]] = (p[1] as f32 / 255.0 - 0.5) / 0.5;
            input[[0, 2, y, x]] = (p[0] as f32 / 255.0 - 0.5) / 0.5;
        }
    }

    let input_tensor = Tensor::from_array(input)
        .map_err(|e| format!("Failed to create recognition input tensor: {e}"))?;
    let outputs = rec_session
        .run(ort::inputs![input_tensor])
        .map_err(|e| format!("CRNN recognition inference failed: {e}"))?;

    let (shape, data) = outputs[0]
        .try_extract_tensor::<f32>()
        .map_err(|e| format!("Failed to extract CRNN output tensor: {e}"))?;

    let dims: &[i64] = shape;
    if dims.len() < 2 {
        return Err(format!("Unexpected CRNN output rank: {dims:?}"));
    }
    let time_steps = dims[dims.len() - 2] as usize;
    let num_classes = dims[dims.len() - 1] as usize;
    if time_steps == 0 || num_classes == 0 || data.len() < time_steps * num_classes {
        return Ok((String::new(), 0.0));
    }

    let mut text = String::new();
    let mut prev_idx: usize = 0;
    let mut score_sum: f32 = 0.0;
    let mut score_count: usize = 0;

    for t in 0..time_steps {
        let row = &data[t * num_classes..(t + 1) * num_classes];
        let mut best_idx = 0usize;
        let mut best_val = f32::NEG_INFINITY;
        for (c, &v) in row.iter().enumerate() {
            if v > best_val {
                best_val = v;
                best_idx = c;
            }
        }

        if best_idx != 0 && best_idx != prev_idx {
            if best_idx <= keys.len() {
                text.push_str(&keys[best_idx - 1]);
                score_sum += best_val;
                score_count += 1;
            } else if best_idx == keys.len() + 1 {
                text.push(' ');
                score_sum += best_val;
                score_count += 1;
            }
        }
        prev_idx = best_idx;
    }

    let confidence = if score_count > 0 {
        score_sum / score_count as f32
    } else {
        0.0
    };
    Ok((text, confidence))
}

fn sort_and_format_boxes(mut boxes: Vec<TextBox>) -> (Vec<TextBox>, String) {
    if boxes.is_empty() {
        return (boxes, String::new());
    }

    boxes.sort_by(|a, b| {
        a.y0.partial_cmp(&b.y0)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.x0.partial_cmp(&b.x0).unwrap_or(std::cmp::Ordering::Equal))
    });

    let mut rows: Vec<Vec<TextBox>> = Vec::new();
    for tb in boxes {
        let cy = 0.5 * (tb.y0 + tb.y1);
        let bh = (tb.y1 - tb.y0).max(1.0);

        let mut placed = false;
        if let Some(row) = rows.last_mut() {
            let row_cy =
                row.iter().map(|b| 0.5 * (b.y0 + b.y1)).sum::<f32>() / row.len() as f32;
            let row_h =
                row.iter().map(|b| (b.y1 - b.y0).max(1.0)).sum::<f32>() / row.len() as f32;
            if (cy - row_cy).abs() <= bh.max(row_h) * 0.55 {
                row.push(tb.clone());
                placed = true;
            }
        }

        if !placed {
            rows.push(vec![tb]);
        }
    }

    let mut ordered = Vec::new();
    let mut lines = Vec::new();
    for mut row in rows {
        row.sort_by(|a, b| a.x0.partial_cmp(&b.x0).unwrap_or(std::cmp::Ordering::Equal));
        let line_text = row
            .iter()
            .map(|b| b.text.trim())
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(" ");
        if !line_text.is_empty() {
            lines.push(line_text);
        }
        ordered.extend(row);
    }

    (ordered, lines.join("\n"))
}

fn ocr_image(engine: &mut OcrEngine, img: &RgbImage, mode: &str) -> Result<PageOcrData, String> {
    let limit_side = if is_precise_mode(mode) { 1536 } else { 960 };
    let raw_boxes = match detect_boxes(&mut engine.det, img, limit_side) {
        Ok(b) => b,
        Err(_dml_err) if engine.det_gpu => {
            engine.det = fallback_session_to_cpu(DET_MODEL_FILE)?;
            engine.det_gpu = false;
            refresh_engine_backend(engine);
            detect_boxes(&mut engine.det, img, limit_side)?
        }
        Err(e) => return Err(e),
    };

    let mut recognized = Vec::new();
    let img_w = img.width();
    let img_h = img.height();

    for (x0, y0, x1, y1) in raw_boxes {
        let cx = x0.floor().max(0.0) as u32;
        let cy = y0.floor().max(0.0) as u32;
        let cw = (x1.ceil().min(img_w as f32) as u32).saturating_sub(cx);
        let ch = (y1.ceil().min(img_h as f32) as u32).saturating_sub(cy);
        if cw < 4 || ch < 4 {
            continue;
        }

        let crop = img.view(cx, cy, cw, ch).to_image();
        let oriented = classify_and_rotate(&mut engine.cls, &crop);
        let (text, confidence) = match recognize_crop(&mut engine.rec, &engine.keys, &oriented) {
            Ok(r) => r,
            Err(_dml_err) if engine.rec_gpu => {
                engine.rec = fallback_session_to_cpu(REC_MODEL_FILE)?;
                engine.rec_gpu = false;
                refresh_engine_backend(engine);
                recognize_crop(&mut engine.rec, &engine.keys, &oriented)?
            }
            Err(e) => return Err(e),
        };
        let trimmed = text.trim().to_string();

        if !trimmed.is_empty() && confidence >= REC_CONF_THRESH {
            recognized.push(TextBox {
                x0,
                y0,
                x1,
                y1,
                text: trimmed,
                confidence,
            });
        }
    }

    let (ordered, full_text) = sort_and_format_boxes(recognized);
    Ok(PageOcrData {
        width: img_w,
        height: img_h,
        boxes: ordered,
        full_text,
    })
}

pub fn run_ocr(path: &str, mode: &str, gpu_mode: &str) -> Result<OcrResult, String> {
    let start = Instant::now();
    let input_path = Path::new(path);
    let images = load_input_images(input_path, mode)?;
    let page_count = images.len() as u32;

    let (page_texts, backend) = with_engine(gpu_mode, |engine| {
        let mut texts = Vec::with_capacity(images.len());
        for img in &images {
            let page_data = ocr_image(engine, img, mode)?;
            texts.push(page_data.full_text);
        }
        Ok(texts)
    })?;

    let text = if page_texts.len() == 1 {
        page_texts.into_iter().next().unwrap_or_default()
    } else {
        page_texts
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join("\n\n")
    };

    Ok(OcrResult {
        text,
        pages: page_count,
        backend,
        duration_ms: start.elapsed().as_millis() as u64,
    })
}

fn pdf_escape_winansi(text: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '\\' => out.extend_from_slice(b"\\\\"),
            '(' => out.extend_from_slice(b"\\("),
            ')' => out.extend_from_slice(b"\\)"),
            c if (0x20..=0x7E).contains(&(c as u32)) => out.push(c as u8),
            c if (0xA0..=0xFF).contains(&(c as u32)) => out.push(c as u8),
            _ => out.push(b'?'),
        }
    }
    out
}

fn build_invisible_text_stream(
    boxes: &[TextBox],
    img_w: u32,
    img_h: u32,
    llx: f32,
    lly: f32,
    page_w: f32,
    page_h: f32,
    font_name: &str,
) -> Vec<u8> {
    if img_w == 0 || img_h == 0 || boxes.is_empty() {
        return Vec::new();
    }

    let mut out = Vec::new();
    out.extend_from_slice(b"q\nBT\n3 Tr\n");

    let iw = img_w as f32;
    let ih = img_h as f32;

    for tb in boxes {
        let escaped = pdf_escape_winansi(&tb.text);
        if escaped.is_empty() {
            continue;
        }
        let px = llx + (tb.x0 / iw) * page_w;
        let box_h_pt = ((tb.y1 - tb.y0) / ih) * page_h;
        let box_w_pt = ((tb.x1 - tb.x0) / iw) * page_w;
        let py = lly + ((ih - tb.y1) / ih) * page_h + box_h_pt * 0.12;
        let font_size = (box_h_pt * 0.82).clamp(4.0, 200.0);

        let est_w = (tb.text.chars().count().max(1) as f32) * font_size * 0.52;
        let tz = if est_w > 0.1 && box_w_pt > 1.0 {
            ((box_w_pt / est_w) * 100.0).clamp(40.0, 250.0)
        } else {
            100.0
        };

        let header = format!(
            "/{font_name} {font_size:.2} Tf\n{tz:.1} Tz\n1 0 0 1 {px:.2} {py:.2} Tm\n("
        );
        out.extend_from_slice(header.as_bytes());
        out.extend_from_slice(&escaped);
        out.extend_from_slice(b") Tj\n");
    }

    out.extend_from_slice(b"ET\nQ\n");
    out
}

fn ensure_helvetica_font(doc: &mut Document, page_id: ObjectId) -> Result<String, String> {
    let font_name = "AlvahOcrF1";
    let mut font_dict = Dictionary::new();
    font_dict.set("Type", "Font");
    font_dict.set("Subtype", "Type1");
    font_dict.set("BaseFont", "Helvetica");
    font_dict.set("Encoding", "WinAnsiEncoding");
    let font_id = doc.add_object(font_dict);

    let page_dict = doc
        .get_object_mut(page_id)
        .and_then(Object::as_dict_mut)
        .map_err(|e| format!("Failed to access PDF page dictionary: {e}"))?;

    if !page_dict.has(b"Resources") {
        let mut resources = Dictionary::new();
        let mut fonts = Dictionary::new();
        fonts.set(font_name, font_id);
        resources.set("Font", fonts);
        page_dict.set("Resources", resources);
        return Ok(font_name.to_string());
    }

    let res_obj = page_dict
        .get(b"Resources")
        .cloned()
        .map_err(|e| format!("Failed to read page Resources: {e}"))?;

    match res_obj {
        Object::Reference(res_id) => {
            let res_dict = doc
                .get_object_mut(res_id)
                .and_then(Object::as_dict_mut)
                .map_err(|e| format!("Failed to access indirect Resources dict: {e}"))?;
            insert_font_into_resources(res_dict, font_name, font_id);
        }
        Object::Dictionary(mut res_dict) => {
            insert_font_into_resources(&mut res_dict, font_name, font_id);
            let page_dict = doc
                .get_object_mut(page_id)
                .and_then(Object::as_dict_mut)
                .map_err(|e| format!("Failed to update page dictionary: {e}"))?;
            page_dict.set("Resources", res_dict);
        }
        _ => {
            let mut resources = Dictionary::new();
            let mut fonts = Dictionary::new();
            fonts.set(font_name, font_id);
            resources.set("Font", fonts);
            let page_dict = doc
                .get_object_mut(page_id)
                .and_then(Object::as_dict_mut)
                .map_err(|e| format!("Failed to replace page Resources: {e}"))?;
            page_dict.set("Resources", resources);
        }
    }

    Ok(font_name.to_string())
}

fn insert_font_into_resources(res_dict: &mut Dictionary, font_name: &str, font_id: ObjectId) {
    if let Ok(Object::Dictionary(fonts)) = res_dict.get_mut(b"Font") {
        fonts.set(font_name, font_id);
    } else {
        let mut fonts = Dictionary::new();
        fonts.set(font_name, font_id);
        res_dict.set("Font", fonts);
    }
}

fn get_page_mediabox(doc: &Document, page_id: ObjectId) -> [f32; 4] {
    let mut current = Some(page_id);
    while let Some(id) = current {
        if let Ok(dict) = doc.get_dictionary(id) {
            if let Ok(Object::Array(arr)) = dict.get(b"MediaBox") {
                if arr.len() >= 4 {
                    let num = |o: &Object| -> f32 {
                        match o {
                            Object::Integer(i) => *i as f32,
                            Object::Real(f) => *f as f32,
                            _ => 0.0,
                        }
                    };
                    return [num(&arr[0]), num(&arr[1]), num(&arr[2]), num(&arr[3])];
                }
            }
            current = dict.get(b"Parent").ok().and_then(|o| o.as_reference().ok());
        } else {
            break;
        }
    }
    [0.0, 0.0, 612.0, 792.0]
}

fn save_image_as_searchable_pdf(
    img: &RgbImage,
    page_data: &PageOcrData,
    output_path: &Path,
) -> Result<(), String> {
    let mut jpeg_bytes = Vec::new();
    DynamicImage::ImageRgb8(img.clone())
        .write_to(&mut Cursor::new(&mut jpeg_bytes), ImageFormat::Jpeg)
        .map_err(|e| format!("Failed to encode image as JPEG: {e}"))?;

    let w_px = img.width();
    let h_px = img.height();
    let page_w = (w_px as f32 * 0.75).max(72.0);
    let page_h = (h_px as f32 * 0.75).max(72.0);

    let mut doc = Document::with_version("1.5");
    let pages_id = doc.new_object_id();

    let mut img_dict = Dictionary::new();
    img_dict.set("Type", "XObject");
    img_dict.set("Subtype", "Image");
    img_dict.set("Width", w_px as i64);
    img_dict.set("Height", h_px as i64);
    img_dict.set("ColorSpace", "DeviceRGB");
    img_dict.set("BitsPerComponent", 8i64);
    img_dict.set("Filter", "DCTDecode");
    let img_id = doc.add_object(Stream::new(img_dict, jpeg_bytes));

    let mut font_dict = Dictionary::new();
    font_dict.set("Type", "Font");
    font_dict.set("Subtype", "Type1");
    font_dict.set("BaseFont", "Helvetica");
    font_dict.set("Encoding", "WinAnsiEncoding");
    let font_id = doc.add_object(font_dict);

    let mut content_bytes = format!("q\n{page_w:.2} 0 0 {page_h:.2} 0 0 cm\n/Im1 Do\nQ\n").into_bytes();
    let text_bytes = build_invisible_text_stream(
        &page_data.boxes,
        page_data.width,
        page_data.height,
        0.0,
        0.0,
        page_w,
        page_h,
        "F1",
    );
    content_bytes.extend_from_slice(&text_bytes);
    let content_id = doc.add_object(Stream::new(Dictionary::new(), content_bytes));

    let mut xobjects = Dictionary::new();
    xobjects.set("Im1", img_id);
    let mut fonts = Dictionary::new();
    fonts.set("F1", font_id);
    let mut resources = Dictionary::new();
    resources.set("XObject", xobjects);
    resources.set("Font", fonts);

    let mut page_dict = Dictionary::new();
    page_dict.set("Type", "Page");
    page_dict.set("Parent", pages_id);
    page_dict.set(
        "MediaBox",
        vec![0.into(), 0.into(), page_w.into(), page_h.into()],
    );
    page_dict.set("Resources", resources);
    page_dict.set("Contents", content_id);
    let page_id = doc.add_object(page_dict);

    let mut pages_dict = Dictionary::new();
    pages_dict.set("Type", "Pages");
    pages_dict.set("Kids", vec![page_id.into()]);
    pages_dict.set("Count", 1i64);
    doc.objects.insert(pages_id, Object::Dictionary(pages_dict));

    let mut catalog = Dictionary::new();
    catalog.set("Type", "Catalog");
    catalog.set("Pages", pages_id);
    let catalog_id = doc.add_object(catalog);
    doc.trailer.set("Root", catalog_id);

    doc.save(output_path)
        .map_err(|e| format!("Failed to save searchable PDF {}: {e}", output_path.display()))?;
    Ok(())
}

pub fn save_searchable_pdf(
    path: &str,
    output_path: &str,
    mode: &str,
    gpu_mode: &str,
) -> Result<String, String> {
    let input_path = Path::new(path);
    let out_path = Path::new(output_path);
    if let Some(parent) = out_path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create output directory: {e}"))?;
        }
    }

    let images = load_input_images(input_path, mode)?;
    let (pages_ocr, _backend) = with_engine(gpu_mode, |engine| {
        let mut results = Vec::with_capacity(images.len());
        for img in &images {
            results.push(ocr_image(engine, img, mode)?);
        }
        Ok(results)
    })?;

    if is_pdf_path(input_path) {
        let mut doc = Document::load(input_path)
            .map_err(|e| format!("Failed to load PDF {}: {e}", input_path.display()))?;
        let pages: BTreeMap<u32, ObjectId> = doc.get_pages();

        for ((_page_num, page_id), page_data) in pages.into_iter().zip(pages_ocr.iter()) {
            if page_data.boxes.is_empty() {
                continue;
            }
            let font_name = ensure_helvetica_font(&mut doc, page_id)?;
            let [llx, lly, urx, ury] = get_page_mediabox(&doc, page_id);
            let page_w = (urx - llx).abs().max(1.0);
            let page_h = (ury - lly).abs().max(1.0);
            let stream_bytes = build_invisible_text_stream(
                &page_data.boxes,
                page_data.width,
                page_data.height,
                llx.min(urx),
                lly.min(ury),
                page_w,
                page_h,
                &font_name,
            );
            if !stream_bytes.is_empty() {
                doc.add_page_contents(page_id, stream_bytes)
                    .map_err(|e| format!("Failed to add OCR text layer to page: {e}"))?;
            }
        }

        doc.save(out_path)
            .map_err(|e| format!("Failed to save searchable PDF {}: {e}", out_path.display()))?;
    } else if let (Some(img), Some(page_data)) = (images.first(), pages_ocr.first()) {
        save_image_as_searchable_pdf(img, page_data, out_path)?;
    } else {
        return Err("No pages or image content found for OCR".to_string());
    }

    let _ = StringFormat::Literal;
    Ok(output_path.to_string())
}

pub fn batch_ocr_folder(
    input_dir: &str,
    output_dir: &str,
    mode: &str,
    gpu_mode: &str,
) -> Result<Vec<String>, String> {
    let in_dir = Path::new(input_dir);
    if !in_dir.is_dir() {
        return Err(format!("Input directory does not exist: {input_dir}"));
    }

    let out_dir = Path::new(output_dir);
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("Failed to create output directory {output_dir}: {e}"))?;

    let mut files: Vec<PathBuf> = std::fs::read_dir(in_dir)
        .map_err(|e| format!("Failed to read input directory {input_dir}: {e}"))?
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .filter(|p| p.is_file() && (is_pdf_path(p) || is_supported_image_ext(p)))
        .collect();
    files.sort();

    let mut output_paths = Vec::new();
    for file in files {
        let stem = file
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("output");
        let out_file = out_dir.join(format!("{stem}.txt"));
        let res = run_ocr(&file.to_string_lossy(), mode, gpu_mode)?;
        std::fs::write(&out_file, &res.text)
            .map_err(|e| format!("Failed to write {}: {e}", out_file.display()))?;
        output_paths.push(out_file.to_string_lossy().to_string());
    }

    Ok(output_paths)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_resolve_models_dir() {
        let dir = resolve_models_dir().expect("models directory should resolve");
        assert!(dir.join(DET_MODEL_FILE).is_file());
        assert!(dir.join(REC_MODEL_FILE).is_file());
        assert!(dir.join(CLS_MODEL_FILE).is_file());
        assert!(dir.join(KEYS_FILE).is_file());
        println!("Resolved models dir: {}", dir.display());
    }

    #[test]
    fn test_ocr_runs_on_synthetic_image() {
        let tmp_dir = std::env::temp_dir().join("alvahpdf_ocr_test");
        std::fs::create_dir_all(&tmp_dir).unwrap();
        let png_path = tmp_dir.join("synthetic.png");
        let searchable_pdf_path = tmp_dir.join("synthetic_searchable.pdf");

        // Render clean high-contrast text "ALVAHPDF TEST 2026" using a built-in 5x7 bitmap font
        // scaled 6x with light smoothing so PaddleOCR runs with zero dependency on pdfium feature flags.
        fn glyph_5x7(ch: char) -> [u8; 7] {
            match ch {
                'A' => [0b01110, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
                'L' => [0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b11111],
                'V' => [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01010, 0b00100],
                'H' => [0b10001, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
                'P' => [0b11110, 0b10001, 0b10001, 0b11110, 0b10000, 0b10000, 0b10000],
                'D' => [0b11110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b11110],
                'F' => [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b10000],
                'T' => [0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100],
                'E' => [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b11111],
                'S' => [0b01111, 0b10000, 0b10000, 0b01110, 0b00001, 0b00001, 0b11110],
                '2' => [0b01110, 0b10001, 0b00001, 0b00110, 0b01000, 0b10000, 0b11111],
                '0' => [0b01110, 0b10011, 0b10101, 0b10101, 0b11001, 0b10001, 0b01110],
                '6' => [0b01110, 0b10000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110],
                _ => [0; 7],
            }
        }

        let text = "ALVAHPDF TEST 2026";
        let scale: u32 = 8;
        let pad_x: u32 = 64;
        let pad_y: u32 = 80;
        let char_w: u32 = 6 * scale;
        let img_w = pad_x * 2 + (text.len() as u32) * char_w;
        let img_h = pad_y * 2 + 7 * scale;

        let mut img = RgbImage::from_pixel(img_w, img_h, image::Rgb([255, 255, 255]));
        for (idx, ch) in text.chars().enumerate() {
            let rows = glyph_5x7(ch);
            let ox = pad_x + (idx as u32) * char_w;
            for (ry, bits) in rows.iter().enumerate() {
                for rx in 0..5u32 {
                    if (bits >> (4 - rx)) & 1 == 1 {
                        for dy in 0..scale {
                            for dx in 0..scale {
                                img.put_pixel(
                                    ox + rx * scale + dx,
                                    pad_y + (ry as u32) * scale + dy,
                                    image::Rgb([15, 15, 15]),
                                );
                            }
                        }
                    }
                }
            }
        }
        let smoothed = image::imageops::blur(&img, 1.0);
        smoothed.save(&png_path).unwrap();

        // Run OCR on the rendered PNG image
        let result = run_ocr(&png_path.to_string_lossy(), "flash", "auto")
            .expect("OCR should succeed on synthetic image");
        println!("OCR Result: {result:#?}");

        assert_eq!(result.pages, 1);
        assert!(!result.text.trim().is_empty(), "OCR text should be non-empty");
        let upper = result.text.to_uppercase();
        assert!(
            upper.contains("ALVAH") || upper.contains("TEST") || upper.contains("2026"),
            "Expected OCR text to contain ALVAH/TEST/2026, got: {:?}",
            result.text
        );

        // Also verify searchable PDF generation works cleanly
        let out_pdf = save_searchable_pdf(
            &png_path.to_string_lossy(),
            &searchable_pdf_path.to_string_lossy(),
            "flash",
            "auto",
        )
        .expect("save_searchable_pdf should succeed");
        assert!(Path::new(&out_pdf).is_file());
        println!("Saved searchable PDF: {out_pdf}");

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn test_all_tools_end_to_end_after_pdfium_init() {
        use std::collections::HashMap;

        let tmp = std::env::temp_dir().join(format!("ralvah_e2e_audit_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();

        let src_pdf = tmp.join("source.pdf");
        let second_pdf = tmp.join("second.pdf");
        crate::pdf_ops::create_sample_pdf(&src_pdf, &["RALVAH AUDIT 2026", "SECOND PAGE TEST"]);
        crate::pdf_ops::create_sample_pdf(&second_pdf, &["EXTRA DOC PAGE"]);
        let src_str = src_pdf.to_string_lossy().to_string();
        let second_str = second_pdf.to_string_lossy().to_string();

        // 1. Initialize global PDFium first via pdf_ops (reproduces exact user crash sequence!)
        let info = crate::pdf_ops::pdf_info(&src_str).expect("pdf_info failed");
        assert_eq!(info.page_count, 2);

        // 2. OCR on PDF (must NOT fail with PdfiumLibraryBindingsAlreadyInitialized!)
        let ocr_pdf = run_ocr(&src_str, "flash", "auto").expect("OCR on PDF failed");
        assert_eq!(ocr_pdf.pages, 2);
        assert!(!ocr_pdf.text.trim().is_empty(), "OCR text on PDF should be non-empty");
        println!(
            "AUDIT_OCR_PDF ok backend={} pages={} sample={:?}",
            ocr_pdf.backend,
            ocr_pdf.pages,
            ocr_pdf.text.chars().take(60).collect::<String>()
        );

        // 3. Searchable PDF from PDF
        let spdf_out = tmp.join("searchable_from_pdf.pdf");
        save_searchable_pdf(&src_str, &spdf_out.to_string_lossy(), "flash", "auto")
            .expect("save_searchable_pdf on PDF failed");
        assert!(spdf_out.is_file());

        // 4. Batch OCR folder (1 PDF + 1 PNG)
        let batch_in = tmp.join("batch_in");
        let batch_out = tmp.join("batch_out");
        std::fs::create_dir_all(&batch_in).unwrap();
        std::fs::copy(&src_pdf, batch_in.join("doc.pdf")).unwrap();
        let png_img = batch_in.join("pic.png");
        let img = RgbImage::from_pixel(240, 120, image::Rgb([255, 255, 255]));
        img.save(&png_img).unwrap();
        let batch_files = batch_ocr_folder(
            &batch_in.to_string_lossy(),
            &batch_out.to_string_lossy(),
            "flash",
            "auto",
        )
        .expect("batch_ocr_folder failed");
        assert_eq!(batch_files.len(), 2);

        // 5. All PDF tools
        let merged = tmp.join("merged.pdf");
        crate::pdf_ops::merge_pdfs(&[src_str.clone(), second_str.clone()], &merged.to_string_lossy())
            .expect("merge_pdfs failed");
        assert_eq!(crate::pdf_ops::pdf_info(&merged.to_string_lossy()).unwrap().page_count, 3);

        let split_dir = tmp.join("split");
        let split_files = crate::pdf_ops::split_pdf(
            &merged.to_string_lossy(),
            &split_dir.to_string_lossy(),
            "ranges",
            Some("1-2,3"),
        )
        .expect("split_pdf failed");
        assert_eq!(split_files.len(), 2);

        let rotated = tmp.join("rotated.pdf");
        crate::pdf_ops::rotate_pdf(&src_str, &rotated.to_string_lossy(), 90, Some("1"))
            .expect("rotate_pdf failed");

        let organized = tmp.join("organized.pdf");
        let mut rots = HashMap::new();
        rots.insert("2".to_string(), 90);
        rots.insert("3".to_string(), 180);
        crate::pdf_ops::organize_pdf(&src_str, &organized.to_string_lossy(), &[2, 1, 1], Some(&rots))
            .expect("organize_pdf failed");
        let org_doc = Document::load(&organized).unwrap();
        let org_pages = org_doc.get_pages();
        assert_eq!(org_pages.len(), 3);
        let p2_rot = org_doc
            .get_dictionary(org_pages[&2])
            .unwrap()
            .get(b"Rotate")
            .and_then(Object::as_i64)
            .unwrap_or(0);
        let p3_rot = org_doc
            .get_dictionary(org_pages[&3])
            .unwrap()
            .get(b"Rotate")
            .and_then(Object::as_i64)
            .unwrap_or(0);
        assert_eq!(p2_rot, 90, "slot 2 should be rotated 90°");
        assert_eq!(p3_rot, 180, "slot 3 (duplicate of page 1) should be rotated 180° independently");

        let cropped = tmp.join("cropped.pdf");
        crate::pdf_ops::crop_pdf(&src_str, &cropped.to_string_lossy(), 12.0, 12.0, 12.0, 12.0, "pt")
            .expect("crop_pdf failed");

        let wm = tmp.join("wm.pdf");
        crate::pdf_ops::add_watermark(&src_str, &wm.to_string_lossy(), "CONFIDENCIAL", 45.0, 0.25, 40.0)
            .expect("add_watermark failed");

        let sig_png = tmp.join("sig.png");
        image::RgbaImage::from_pixel(80, 30, image::Rgba([0, 40, 180, 255]))
            .save(&sig_png)
            .unwrap();
        let signed = tmp.join("signed.pdf");
        crate::pdf_ops::add_signature(
            &src_str,
            &signed.to_string_lossy(),
            &sig_png.to_string_lossy(),
            1,
            95.0,
            95.0,
            25.0,
        )
        .expect("add_signature failed");

        let numbered = tmp.join("numbered.pdf");
        crate::pdf_ops::add_page_numbers(
            &src_str,
            &numbered.to_string_lossy(),
            "bottom-center",
            "{n} / {total}",
            1,
        )
        .expect("add_page_numbers failed");

        let meta_out = tmp.join("meta.pdf");
        crate::pdf_ops::set_metadata(
            &src_str,
            &meta_out.to_string_lossy(),
            &crate::pdf_ops::MetadataInput {
                title: Some("Audit".into()),
                author: Some("RAlvah".into()),
                subject: Some("E2E".into()),
                keywords: Some("pdf".into()),
            },
        )
        .expect("set_metadata failed");

        let locked = tmp.join("locked.pdf");
        crate::pdf_ops::protect_pdf(&src_str, &locked.to_string_lossy(), "pass123", None)
            .expect("protect_pdf failed");
        let unlocked = tmp.join("unlocked.pdf");
        crate::pdf_ops::unlock_pdf(&locked.to_string_lossy(), &unlocked.to_string_lossy(), "pass123")
            .expect("unlock_pdf failed");

        let compressed = tmp.join("compressed.pdf");
        crate::pdf_ops::compress_pdf(&src_str, &compressed.to_string_lossy(), 70, 150)
            .expect("compress_pdf failed");

        let redacted = tmp.join("redacted.pdf");
        let rr = crate::pdf_ops::redact_pdf(&src_str, &redacted.to_string_lossy(), "AUDIT", None)
            .expect("redact_pdf failed");
        assert!(rr.redactions >= 1);

        let flattened = tmp.join("flattened.pdf");
        crate::pdf_ops::flatten_pdf(&wm.to_string_lossy(), &flattened.to_string_lossy())
            .expect("flatten_pdf failed");

        let repaired = tmp.join("repaired.pdf");
        crate::pdf_ops::repair_pdf(&src_str, &repaired.to_string_lossy())
            .expect("repair_pdf failed");

        let cmp = crate::pdf_ops::compare_pdfs(&src_str, &second_str).expect("compare_pdfs failed");
        assert_eq!(cmp.pages_a, 2);
        assert_eq!(cmp.pages_b, 1);

        let imgs_out_dir = tmp.join("pdf_imgs");
        let imgs = crate::pdf_ops::pdf_to_images(&src_str, &imgs_out_dir.to_string_lossy(), "png", 96)
            .expect("pdf_to_images failed");
        assert_eq!(imgs.len(), 2);

        let imgs_to_pdf_out = tmp.join("from_imgs.pdf");
        crate::pdf_ops::images_to_pdf(&imgs, &imgs_to_pdf_out.to_string_lossy())
            .expect("images_to_pdf failed");
        assert_eq!(crate::pdf_ops::pdf_info(&imgs_to_pdf_out.to_string_lossy()).unwrap().page_count, 2);

        // 6. All 7 convert_pdf_for_edit targets + office/html/pdfa conversions
        for fmt in ["docx", "txt", "md", "html", "xlsx", "pptx", "odt"] {
            let out = tmp.join(format!("conv.{fmt}"));
            let res = crate::office::convert_pdf_for_edit(&src_str, fmt, Some(&out.to_string_lossy()))
                .unwrap_or_else(|e| panic!("convert_pdf_for_edit({fmt}) failed: {e}"));
            assert!(Path::new(&res).is_file(), "Missing output for {fmt}");
            println!("AUDIT_CONVERT_{} ok bytes={}", fmt.to_uppercase(), std::fs::metadata(&res).unwrap().len());
        }

        let docx_conv = tmp.join("conv.docx");
        let docx_to_pdf_out = tmp.join("from_docx.pdf");
        crate::office::office_to_pdf(&docx_conv.to_string_lossy(), Some(&docx_to_pdf_out.to_string_lossy()))
            .expect("office_to_pdf failed");
        assert!(docx_to_pdf_out.is_file());

        let html_conv = tmp.join("conv.html");
        let html_to_pdf_out = tmp.join("from_html.pdf");
        crate::office::html_to_pdf(&html_conv.to_string_lossy(), &html_to_pdf_out.to_string_lossy())
            .expect("html_to_pdf failed");
        assert!(html_to_pdf_out.is_file());

        let pdfa_out = tmp.join("archive.pdf");
        crate::office::pdf_to_pdfa(&src_str, &pdfa_out.to_string_lossy()).expect("pdf_to_pdfa failed");
        assert!(pdfa_out.is_file());
        println!("AUDIT_ALL_20_TOOLS_OK");

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
