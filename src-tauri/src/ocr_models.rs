//! On-demand manager for optional Apache 2.0 OCR model packs (PP-OCRv6, PP-DocLayoutV3 + SLANet_plus, v5 extra scripts).

use std::fs;
use std::io::Write;
use std::path::Path;
use std::time::{Duration, Instant};

use reqwest::Client;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

struct ModelFileSpec {
    file_name: &'static str,
    url: &'static str,
}

struct OcrPackSpec {
    id: &'static str,
    approx_mb: u32,
    files: &'static [ModelFileSpec],
}

const V6_SMALL_FILES: &[ModelFileSpec] = &[
    ModelFileSpec {
        file_name: "PP-OCRv6_small_det.onnx",
        url: "https://huggingface.co/PaddlePaddle/PP-OCRv6_small_det_onnx/resolve/main/inference.onnx",
    },
    ModelFileSpec {
        file_name: "PP-OCRv6_small_rec.onnx",
        url: "https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx/resolve/main/inference.onnx",
    },
    ModelFileSpec {
        file_name: "PP-OCRv6_small_rec.yml",
        url: "https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx/resolve/main/inference.yml",
    },
];

const LAYOUT_TABLES_FILES: &[ModelFileSpec] = &[
    ModelFileSpec {
        file_name: "PP-DocLayoutV3.onnx",
        url: "https://huggingface.co/PaddlePaddle/PP-DocLayoutV3_onnx/resolve/main/inference.onnx",
    },
    ModelFileSpec {
        file_name: "PP-DocLayoutV3.yml",
        url: "https://huggingface.co/PaddlePaddle/PP-DocLayoutV3_onnx/resolve/main/inference.yml",
    },
    ModelFileSpec {
        file_name: "SLANet_plus.onnx",
        url: "https://huggingface.co/PaddlePaddle/SLANet_plus_onnx/resolve/main/inference.onnx",
    },
    ModelFileSpec {
        file_name: "SLANet_plus.yml",
        url: "https://huggingface.co/PaddlePaddle/SLANet_plus_onnx/resolve/main/inference.yml",
    },
];

const V5_KOREAN_FILES: &[ModelFileSpec] = &[
    ModelFileSpec {
        file_name: "korean_PP-OCRv5_rec_mobile_infer.onnx",
        url: "https://huggingface.co/ogkalu/ppocr-v5-onnx/resolve/main/korean_PP-OCRv5_rec_mobile_infer.onnx",
    },
    ModelFileSpec {
        file_name: "ppocrv5_korean_dict.txt",
        url: "https://huggingface.co/ogkalu/ppocr-v5-onnx/resolve/main/ppocrv5_korean_dict.txt",
    },
];

const V5_ARABIC_FILES: &[ModelFileSpec] = &[
    ModelFileSpec {
        file_name: "arabic_PP-OCRv5_rec_mobile_infer.onnx",
        url: "https://huggingface.co/ogkalu/ppocr-v5-onnx/resolve/main/arabic_PP-OCRv5_rec_mobile_infer.onnx",
    },
    ModelFileSpec {
        file_name: "ppocrv5_arabic_dict.txt",
        url: "https://huggingface.co/ogkalu/ppocr-v5-onnx/resolve/main/ppocrv5_arabic_dict.txt",
    },
];

const V5_DEVANAGARI_FILES: &[ModelFileSpec] = &[
    ModelFileSpec {
        file_name: "devanagari_PP-OCRv5_rec_mobile_infer.onnx",
        url: "https://huggingface.co/ogkalu/ppocr-v5-onnx/resolve/main/devanagari_PP-OCRv5_rec_mobile_infer.onnx",
    },
    ModelFileSpec {
        file_name: "ppocrv5_devanagari_dict.txt",
        url: "https://huggingface.co/ogkalu/ppocr-v5-onnx/resolve/main/ppocrv5_devanagari_dict.txt",
    },
];

const PACKS: &[OcrPackSpec] = &[
    OcrPackSpec {
        id: "v6_small",
        approx_mb: 30,
        files: V6_SMALL_FILES,
    },
    OcrPackSpec {
        id: "layout_tables",
        approx_mb: 132,
        files: LAYOUT_TABLES_FILES,
    },
    OcrPackSpec {
        id: "v5_korean",
        approx_mb: 11,
        files: V5_KOREAN_FILES,
    },
    OcrPackSpec {
        id: "v5_arabic",
        approx_mb: 8,
        files: V5_ARABIC_FILES,
    },
    OcrPackSpec {
        id: "v5_devanagari",
        approx_mb: 8,
        files: V5_DEVANAGARI_FILES,
    },
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct OcrPackStatus {
    pub id: String,
    pub approx_mb: u32,
    pub installed: bool,
    pub installed_bytes: u64,
    pub files_present: usize,
    pub files_total: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct OcrModelsStatus {
    pub models_dir: String,
    pub writable: bool,
    pub has_v5_base: bool,
    pub has_v6: bool,
    pub has_neural_layout: bool,
    pub has_table_structure: bool,
    pub packs: Vec<OcrPackStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OcrDownloadProgress {
    pub pack_id: String,
    pub file_name: String,
    pub file_index: usize,
    pub files_total: usize,
    pub bytes_downloaded: u64,
    pub total_bytes: Option<u64>,
    pub percent: Option<u8>,
    pub done: bool,
}

fn find_pack(pack_id: &str) -> Result<&'static OcrPackSpec, String> {
    PACKS
        .iter()
        .find(|p| p.id == pack_id)
        .ok_or_else(|| format!("Unknown OCR model pack: '{pack_id}'"))
}

fn is_dir_writable(dir: &Path) -> bool {
    if !dir.is_dir() && fs::create_dir_all(dir).is_err() {
        return false;
    }
    let probe = dir.join(format!(".write_probe_{}", Uuid::new_v4()));
    match fs::File::create(&probe) {
        Ok(mut f) => {
            let ok = f.write_all(b"ok").is_ok();
            drop(f);
            let _ = fs::remove_file(&probe);
            ok
        }
        Err(_) => false,
    }
}

fn detect_any_v6(dir: &Path) -> bool {
    for tier in ["small", "medium", "tiny"] {
        let det = dir.join(format!("PP-OCRv6_{tier}_det.onnx"));
        let rec = dir.join(format!("PP-OCRv6_{tier}_rec.onnx"));
        let yml = dir.join(format!("PP-OCRv6_{tier}_rec.yml"));
        let dict_tier = dir.join(format!("ppocrv6_{tier}_dict.txt"));
        let dict_generic = dir.join("ppocrv6_dict.txt");
        if det.is_file() && rec.is_file() && (yml.is_file() || dict_tier.is_file() || dict_generic.is_file()) {
            return true;
        }
    }
    false
}

fn detect_any_layout(dir: &Path) -> bool {
    [
        "PP-DocLayoutV4.onnx",
        "PP-DocLayoutV3.onnx",
        "PP-DocLayoutV2.onnx",
        "PP-DocLayout_plus-L.onnx",
        "PP-DocLayout-L.onnx",
        "PP-DocLayout-M.onnx",
        "PP-DocLayout-S.onnx",
    ]
    .iter()
    .any(|name| dir.join(name).is_file())
}

fn detect_any_table_model(dir: &Path) -> bool {
    ["SLANet_plus.onnx", "slanet_plus.onnx", "slanet.onnx"]
        .iter()
        .any(|name| dir.join(name).is_file())
}

pub fn get_status_in(dir: &Path) -> OcrModelsStatus {
    let has_v5_base = dir.join("ch_PP-OCRv5_mobile_det.onnx").is_file()
        && ((dir.join("latin_PP-OCRv5_rec_mobile_infer.onnx").is_file()
            && dir.join("ppocrv5_latin_dict.txt").is_file())
            || (dir.join("ch_PP-OCRv5_rec_mobile_infer.onnx").is_file()
                && dir.join("ppocrv5_dict.txt").is_file()));
    let has_v6 = detect_any_v6(dir);
    let has_neural_layout = detect_any_layout(dir);
    let has_table_structure = has_neural_layout && detect_any_table_model(dir);

    let packs = PACKS
        .iter()
        .map(|spec| {
            let mut present = 0usize;
            let mut total_size = 0u64;
            for f in spec.files {
                let p = dir.join(f.file_name);
                if let Ok(meta) = fs::metadata(&p) {
                    if meta.is_file() && meta.len() > 0 {
                        present += 1;
                        total_size = total_size.saturating_add(meta.len());
                    }
                }
            }
            OcrPackStatus {
                id: spec.id.to_string(),
                approx_mb: spec.approx_mb,
                installed: present == spec.files.len(),
                installed_bytes: total_size,
                files_present: present,
                files_total: spec.files.len(),
            }
        })
        .collect();

    OcrModelsStatus {
        models_dir: dir.to_string_lossy().to_string(),
        writable: is_dir_writable(dir),
        has_v5_base,
        has_v6,
        has_neural_layout,
        has_table_structure,
        packs,
    }
}

pub fn get_models_status() -> Result<OcrModelsStatus, String> {
    let dir = crate::ocr::resolved_models_dir()?;
    Ok(get_status_in(&dir))
}

pub async fn download_pack<F>(pack_id: &str, mut on_progress: F) -> Result<OcrModelsStatus, String>
where
    F: FnMut(OcrDownloadProgress),
{
    let spec = find_pack(pack_id)?;
    let dir = crate::ocr::resolved_models_dir()?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to prepare models directory {}: {e}", dir.display()))?;
    if !is_dir_writable(&dir) {
        return Err(format!(
            "Models directory is not writable: {}",
            dir.display()
        ));
    }

    let client = Client::builder()
        .timeout(Duration::from_secs(600))
        .build()
        .map_err(|e| format!("Failed to initialize download client: {e}"))?;

    let files_total = spec.files.len();
    for (idx, file_spec) in spec.files.iter().enumerate() {
        let dest = dir.join(file_spec.file_name);
        let tmp = dir.join(format!(".{}.part.{}", file_spec.file_name, Uuid::new_v4()));

        let mut resp = client
            .get(file_spec.url)
            .send()
            .await
            .map_err(|e| format!("Failed to download {}: {e}", file_spec.file_name))?;
        if !resp.status().is_success() {
            return Err(format!(
                "HTTP {} downloading {}",
                resp.status(),
                file_spec.file_name
            ));
        }

        let total_bytes = resp.content_length();
        let mut downloaded = 0u64;
        let mut last_emit_bytes = 0u64;
        let mut last_emit_at = Instant::now();

        let mut out = fs::File::create(&tmp)
            .map_err(|e| format!("Failed to create temp model file {}: {e}", tmp.display()))?;

        loop {
            match resp.chunk().await {
                Ok(Some(chunk)) => {
                    if let Err(e) = out.write_all(&chunk) {
                        let _ = fs::remove_file(&tmp);
                        return Err(format!("Failed writing {}: {e}", file_spec.file_name));
                    }
                    downloaded = downloaded.saturating_add(chunk.len() as u64);
                    if downloaded.saturating_sub(last_emit_bytes) >= 262_144
                        || last_emit_at.elapsed() >= Duration::from_millis(150)
                    {
                        last_emit_bytes = downloaded;
                        last_emit_at = Instant::now();
                        let percent = total_bytes.and_then(|t| {
                            if t > 0 {
                                Some(((downloaded.saturating_mul(100)) / t).min(100) as u8)
                            } else {
                                None
                            }
                        });
                        on_progress(OcrDownloadProgress {
                            pack_id: spec.id.to_string(),
                            file_name: file_spec.file_name.to_string(),
                            file_index: idx + 1,
                            files_total,
                            bytes_downloaded: downloaded,
                            total_bytes,
                            percent,
                            done: false,
                        });
                    }
                }
                Ok(None) => break,
                Err(e) => {
                    let _ = fs::remove_file(&tmp);
                    return Err(format!("Download interrupted for {}: {e}", file_spec.file_name));
                }
            }
        }

        if let Err(e) = out.sync_all() {
            let _ = fs::remove_file(&tmp);
            return Err(format!("Failed syncing {}: {e}", file_spec.file_name));
        }
        drop(out);

        if let Err(e) = fs::rename(&tmp, &dest) {
            let _ = fs::remove_file(&tmp);
            return Err(format!("Failed finalizing {}: {e}", file_spec.file_name));
        }

        on_progress(OcrDownloadProgress {
            pack_id: spec.id.to_string(),
            file_name: file_spec.file_name.to_string(),
            file_index: idx + 1,
            files_total,
            bytes_downloaded: downloaded,
            total_bytes: total_bytes.or(Some(downloaded)),
            percent: Some(100),
            done: idx + 1 == files_total,
        });
    }

    crate::ocr::invalidate_engine_cache();
    Ok(get_status_in(&dir))
}

pub fn delete_pack_in(dir: &Path, pack_id: &str) -> Result<OcrModelsStatus, String> {
    let spec = find_pack(pack_id)?;
    for f in spec.files {
        let p = dir.join(f.file_name);
        match fs::remove_file(&p) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("Failed to delete {}: {e}", p.display())),
        }
    }
    Ok(get_status_in(dir))
}

pub fn delete_pack(pack_id: &str) -> Result<OcrModelsStatus, String> {
    let dir = crate::ocr::resolved_models_dir()?;
    let status = delete_pack_in(&dir, pack_id)?;
    crate::ocr::invalidate_engine_cache();
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn test_pack_catalog_has_unique_ids_and_files() {
        let mut ids = HashSet::new();
        let mut files = HashSet::new();
        for p in PACKS {
            assert!(ids.insert(p.id), "duplicate pack id: {}", p.id);
            for f in p.files {
                assert!(files.insert(f.file_name), "duplicate file: {}", f.file_name);
                assert!(f.url.starts_with("https://"), "non-https URL: {}", f.url);
            }
        }
    }

    #[test]
    fn test_status_lifecycle_empty_installed_deleted() {
        let tmp = std::env::temp_dir().join(format!("ralvah_models_test_{}", Uuid::new_v4()));
        fs::create_dir_all(&tmp).unwrap();

        let empty = get_status_in(&tmp);
        assert!(empty.writable);
        assert!(!empty.has_v6);
        assert!(!empty.has_neural_layout);
        assert!(!empty.has_table_structure);
        assert!(empty.packs.iter().all(|p| !p.installed));

        for f in LAYOUT_TABLES_FILES {
            fs::write(tmp.join(f.file_name), b"dummy").unwrap();
        }
        let installed = get_status_in(&tmp);
        assert!(installed.has_neural_layout);
        assert!(installed.has_table_structure);
        let lp = installed.packs.iter().find(|p| p.id == "layout_tables").unwrap();
        assert!(lp.installed);
        assert_eq!(lp.files_present, lp.files_total);

        let after_del = delete_pack_in(&tmp, "layout_tables").unwrap();
        assert!(!after_del.has_neural_layout);
        assert!(!after_del.has_table_structure);
        let lp2 = after_del.packs.iter().find(|p| p.id == "layout_tables").unwrap();
        assert!(!lp2.installed);

        assert!(delete_pack_in(&tmp, "does_not_exist").is_err());
        let _ = fs::remove_dir_all(&tmp);
    }
}
