use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use uuid::Uuid;

const MAX_RECENT_FILES: usize = 20;
const MAX_AI_SESSIONS: usize = 30;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StoredAiToolEvent {
    pub name: String,
    pub ok: bool,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StoredAiMessage {
    pub id: String,
    pub role: String,
    pub content: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_events: Option<Vec<StoredAiToolEvent>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StoredAiSession {
    pub id: String,
    pub title: String,
    pub updated_at: u64,
    pub messages: Vec<StoredAiMessage>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct AppSettings {
    pub language: String,
    pub theme: String,
    pub recent_files: Vec<String>,
    pub ocr_mode: String,
    pub ocr_lang: String,
    pub ocr_model_version: String,
    pub ocr_layout_mode: String,
    pub gpu_mode: String,
    pub book_view: bool,
    pub ai_enabled: bool,
    pub ai_provider: String,
    pub ai_api_key: String,
    pub ai_model: String,
    pub ai_base_url: String,
    pub ai_tutorial_seen: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            language: "es".to_string(),
            theme: "dark".to_string(),
            recent_files: Vec::new(),
            ocr_mode: "flash".to_string(),
            ocr_lang: "latin".to_string(),
            ocr_model_version: "auto".to_string(),
            ocr_layout_mode: "auto".to_string(),
            gpu_mode: "auto".to_string(),
            book_view: false,
            ai_enabled: false,
            ai_provider: "gemini".to_string(),
            ai_api_key: String::new(),
            ai_model: "gemini-3.5-flash-lite".to_string(),
            ai_base_url: String::new(),
            ai_tutorial_seen: false,
        }
    }
}

pub fn settings_path() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("RAlvah")
        .join("settings.json")
}

fn legacy_settings_path() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("AlvahPDF")
        .join("settings.json")
}

pub fn load_settings() -> AppSettings {
    load_settings_with_fallback(&settings_path(), &legacy_settings_path())
}

pub fn save_settings(settings: &AppSettings) -> Result<(), String> {
    save_settings_to(&settings_path(), settings)
}

pub fn push_recent_file(path: &str) -> Result<(), String> {
    push_recent_file_in(&settings_path(), path)
}

pub fn ai_sessions_path() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("RAlvah")
        .join("ai_sessions.json")
}

pub fn load_ai_sessions() -> Vec<StoredAiSession> {
    load_ai_sessions_from(&ai_sessions_path())
}

pub fn save_ai_sessions(sessions: &[StoredAiSession]) -> Result<(), String> {
    save_ai_sessions_to(&ai_sessions_path(), sessions)
}

fn load_ai_sessions_from(path: &Path) -> Vec<StoredAiSession> {
    let raw = match fs::read_to_string(path) {
        Ok(s) => s,
        Err(_) => return Vec::new(),
    };
    serde_json::from_str::<Vec<StoredAiSession>>(&raw).unwrap_or_default()
}

fn save_ai_sessions_to(path: &Path, sessions: &[StoredAiSession]) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| format!("Invalid AI sessions path: {}", path.display()))?;
    fs::create_dir_all(parent)
        .map_err(|e| format!("Failed to create sessions directory {}: {e}", parent.display()))?;

    let capped = if sessions.len() > MAX_AI_SESSIONS {
        &sessions[..MAX_AI_SESSIONS]
    } else {
        sessions
    };

    let json = serde_json::to_string_pretty(capped)
        .map_err(|e| format!("Failed to serialize AI sessions: {e}"))?;

    let tmp_path = parent.join(format!(".ai_sessions-{}.tmp", Uuid::new_v4()));
    {
        let mut f = fs::File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temp sessions file: {e}"))?;
        f.write_all(json.as_bytes())
            .map_err(|e| format!("Failed to write temp sessions file: {e}"))?;
        f.sync_all()
            .map_err(|e| format!("Failed to sync temp sessions file: {e}"))?;
    }

    if let Err(e) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Failed to finalize AI sessions file {}: {e}", path.display()));
    }
    Ok(())
}

fn load_settings_with_fallback(primary: &Path, legacy: &Path) -> AppSettings {
    if primary.is_file() {
        load_settings_from(primary)
    } else if legacy.is_file() {
        load_settings_from(legacy)
    } else {
        AppSettings::default()
    }
}

fn load_settings_from(path: &Path) -> AppSettings {
    let raw = match fs::read_to_string(path) {
        Ok(s) => s,
        Err(_) => return AppSettings::default(),
    };
    serde_json::from_str::<AppSettings>(&raw).unwrap_or_default()
}

fn save_settings_to(path: &Path, settings: &AppSettings) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| format!("Invalid settings path: {}", path.display()))?;
    fs::create_dir_all(parent)
        .map_err(|e| format!("Failed to create settings directory {}: {e}", parent.display()))?;

    let mut sanitized = settings.clone();
    if sanitized.ai_api_key.trim().is_empty() {
        sanitized.ai_enabled = false;
    }

    let json = serde_json::to_string_pretty(&sanitized)
        .map_err(|e| format!("Failed to serialize settings: {e}"))?;

    let tmp_name = format!(".settings-{}.tmp", Uuid::new_v4());
    let tmp_path = parent.join(tmp_name);
    {
        let mut f = fs::File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temp settings file: {e}"))?;
        f.write_all(json.as_bytes())
            .map_err(|e| format!("Failed to write temp settings file: {e}"))?;
        f.sync_all()
            .map_err(|e| format!("Failed to sync temp settings file: {e}"))?;
    }

    if let Err(e) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Failed to finalize settings file {}: {e}", path.display()));
    }
    Ok(())
}

fn push_recent_file_in(settings_file: &Path, file_path: &str) -> Result<(), String> {
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    let mut settings = load_settings_from(settings_file);
    let normalized = trimmed.replace('\\', "/").to_lowercase();
    settings
        .recent_files
        .retain(|p| p.replace('\\', "/").to_lowercase() != normalized);
    settings.recent_files.insert(0, trimmed.to_string());
    settings.recent_files.truncate(MAX_RECENT_FILES);
    save_settings_to(settings_file, &settings)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_settings_file() -> (PathBuf, PathBuf) {
        let dir = std::env::temp_dir().join(format!("ralvah_cfg_test_{}", Uuid::new_v4()));
        let file = dir.join("settings.json");
        (dir, file)
    }

    #[test]
    fn test_settings_path_uses_ralvah() {
        let p = settings_path();
        assert_eq!(p.file_name().and_then(|s| s.to_str()), Some("settings.json"));
        assert_eq!(
            p.parent().and_then(|d| d.file_name()).and_then(|s| s.to_str()),
            Some("RAlvah")
        );
    }

    #[test]
    fn test_load_settings_falls_back_to_legacy_path() {
        let base = std::env::temp_dir().join(format!("ralvah_cfg_legacy_{}", Uuid::new_v4()));
        let primary = base.join("RAlvah").join("settings.json");
        let legacy = base.join("AlvahPDF").join("settings.json");
        let legacy_settings = AppSettings {
            language: "en".to_string(),
            theme: "light".to_string(),
            recent_files: vec!["C:/docs/legacy.pdf".to_string()],
            ocr_mode: "pro".to_string(),
            gpu_mode: "force".to_string(),
            book_view: true,
            ..Default::default()
        };
        save_settings_to(&legacy, &legacy_settings).unwrap();
        assert_eq!(load_settings_with_fallback(&primary, &legacy), legacy_settings);

        // Once primary exists, it takes precedence over legacy
        let mut primary_settings = legacy_settings.clone();
        primary_settings.language = "es".to_string();
        save_settings_to(&primary, &primary_settings).unwrap();
        assert_eq!(load_settings_with_fallback(&primary, &legacy), primary_settings);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn test_default_settings() {
        let s = AppSettings::default();
        assert_eq!(s.language, "es");
        assert_eq!(s.theme, "dark");
        assert!(s.recent_files.is_empty());
        assert_eq!(s.ocr_mode, "flash");
        assert_eq!(s.gpu_mode, "auto");
        assert!(!s.book_view);
    }

    #[test]
    fn test_atomic_save_and_load_roundtrip() {
        let (dir, file) = temp_settings_file();
        let original = AppSettings {
            language: "en".to_string(),
            theme: "light".to_string(),
            recent_files: vec!["C:/docs/a.pdf".to_string()],
            ocr_mode: "pro".to_string(),
            gpu_mode: "force".to_string(),
            book_view: true,
            ..Default::default()
        };
        save_settings_to(&file, &original).expect("save should succeed");
        let loaded = load_settings_from(&file);
        assert_eq!(loaded, original);

        // Overwrite existing file atomically
        let mut updated = original.clone();
        updated.language = "es".to_string();
        save_settings_to(&file, &updated).expect("overwrite should succeed");
        assert_eq!(load_settings_from(&file), updated);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_load_missing_or_corrupt_returns_default() {
        let (dir, file) = temp_settings_file();
        assert_eq!(load_settings_from(&file), AppSettings::default());

        fs::create_dir_all(&dir).unwrap();
        fs::write(&file, "{ invalid json").unwrap();
        assert_eq!(load_settings_from(&file), AppSettings::default());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_ai_settings_clear_key_disables_ai() {
        let (dir, file) = temp_settings_file();
        let active = AppSettings {
            ai_enabled: true,
            ai_provider: "openai".to_string(),
            ai_api_key: "sk-test-12345".to_string(),
            ai_model: "gpt-4o-mini".to_string(),
            ..Default::default()
        };
        save_settings_to(&file, &active).unwrap();
        let loaded = load_settings_from(&file);
        assert!(loaded.ai_enabled);
        assert_eq!(loaded.ai_api_key, "sk-test-12345");

        let cleared = AppSettings {
            ai_enabled: true, // should be forced false when key is blank
            ai_api_key: "   ".to_string(),
            ..loaded
        };
        save_settings_to(&file, &cleared).unwrap();
        let loaded_cleared = load_settings_from(&file);
        assert!(!loaded_cleared.ai_enabled);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_push_recent_file_dedup_and_cap() {
        let (dir, file) = temp_settings_file();
        for i in 0..25 {
            push_recent_file_in(&file, &format!("C:/docs/file_{i}.pdf")).unwrap();
        }
        let s = load_settings_from(&file);
        assert_eq!(s.recent_files.len(), 20);
        assert_eq!(s.recent_files[0], "C:/docs/file_24.pdf");

        // Case-insensitive & slash-normalized dedup moves item to front
        push_recent_file_in(&file, r"c:\docs\FILE_10.pdf").unwrap();
        let s2 = load_settings_from(&file);
        assert_eq!(s2.recent_files.len(), 20);
        assert_eq!(s2.recent_files[0], r"c:\docs\FILE_10.pdf");
        let count_10 = s2
            .recent_files
            .iter()
            .filter(|p| p.to_lowercase().contains("file_10.pdf"))
            .count();
        assert_eq!(count_10, 1);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_settings_backcompat_ocr_0_3_defaults() {
        let legacy_json = r#"{
            "language": "es",
            "theme": "dark",
            "ocr_mode": "precise",
            "ocr_lang": "latin",
            "gpu_mode": "auto"
        }"#;
        let parsed: AppSettings = serde_json::from_str(legacy_json).unwrap();
        assert_eq!(parsed.ocr_mode, "precise");
        assert_eq!(parsed.ocr_lang, "latin");
        assert_eq!(parsed.ocr_model_version, "auto");
        assert_eq!(parsed.ocr_layout_mode, "auto");
    }

    #[test]
    fn test_ai_sessions_atomic_roundtrip_and_cap() {
        let dir = std::env::temp_dir().join(format!("ralvah_ai_sess_{}", Uuid::new_v4()));
        let file = dir.join("ai_sessions.json");

        let sessions: Vec<StoredAiSession> = (0..35)
            .map(|i| StoredAiSession {
                id: format!("chat_{i}"),
                title: format!("Session {i}"),
                updated_at: 1000 + i as u64,
                messages: vec![StoredAiMessage {
                    id: format!("m_{i}"),
                    role: "user".to_string(),
                    content: "Hello".to_string(),
                    tool_events: None,
                    error: None,
                }],
            })
            .collect();

        save_ai_sessions_to(&file, &sessions).unwrap();
        let loaded = load_ai_sessions_from(&file);
        assert_eq!(loaded.len(), MAX_AI_SESSIONS);
        assert_eq!(loaded[0].id, "chat_0");
        assert_eq!(loaded[MAX_AI_SESSIONS - 1].id, "chat_29");

        // Verify camelCase serialization matches TypeScript DTO
        let raw = fs::read_to_string(&file).unwrap();
        assert!(raw.contains("\"updatedAt\""));

        let _ = fs::remove_dir_all(&dir);
    }
}
