use crate::pdf_ops::bind_pdfium;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use calamine::{open_workbook_auto, Data, Reader};
use image::ImageFormat;
use pdfium_render::prelude::{
    PdfDocument, PdfFontWeight, PdfMatrix, PdfPageObject, PdfPageObjectCommon,
    PdfPageObjectsCommon, PdfPageText, PdfPathFillMode,
};
use quick_xml::events::Event;
use quick_xml::Reader as XmlReader;
use regex::Regex;
use rust_xlsxwriter::Workbook;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use uuid::Uuid;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

// ---------------------------------------------------------------------------
// Public DTOs
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum EditableDocument {
    RichText {
        format: String,
        html: String,
        plain_text: String,
    },
    Spreadsheet {
        format: String,
        sheets: Vec<SheetData>,
    },
    Presentation {
        format: String,
        slides: Vec<SlideData>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SheetData {
    pub name: String,
    pub rows: Vec<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SlideData {
    pub index: usize,
    pub title: String,
    pub body: String,
}

// ---------------------------------------------------------------------------
// LibreOffice discovery & headless execution
// ---------------------------------------------------------------------------

pub fn find_libreoffice() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join(r"LibreOfficePortable\App\libreoffice\program\soffice.exe"));
            candidates.push(
                dir.join(r"resources\LibreOfficePortable\App\libreoffice\program\soffice.exe"),
            );
        }
    }
    // Read-only dev reuse (never modify AlvaPDF!).
    candidates.push(PathBuf::from(
        r"c:\Users\PC\Documents\A Projects\AlvaPDF\dist\AlvaPDF\LibreOfficePortable\App\libreoffice\program\soffice.exe",
    ));
    candidates.push(PathBuf::from(
        r"C:\Program Files\LibreOffice\program\soffice.exe",
    ));
    candidates.push(PathBuf::from(
        r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
    ));

    candidates.into_iter().find(|p| p.is_file())
}

fn run_libreoffice(args: &[String]) -> Result<(), String> {
    let soffice = find_libreoffice()
        .ok_or_else(|| "LibreOffice was not found on this system".to_string())?;
    let profile_dir = std::env::temp_dir().join(format!("alvahpdf_lo_{}", Uuid::new_v4()));
    fs::create_dir_all(&profile_dir)
        .map_err(|e| format!("Failed to create LibreOffice temp profile: {e}"))?;
    let profile_url = format!(
        "file:///{}",
        profile_dir.to_string_lossy().replace('\\', "/").trim_start_matches('/')
    );

    let output = Command::new(&soffice)
        .arg(format!("-env:UserInstallation={profile_url}"))
        .arg("--headless")
        .arg("--nologo")
        .arg("--nodefault")
        .arg("--nolockcheck")
        .arg("--nofirststartwizard")
        .args(args)
        .output()
        .map_err(|e| format!("Failed to execute LibreOffice ({}): {e}", soffice.display()))?;

    let _ = fs::remove_dir_all(&profile_dir);

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        return Err(format!(
            "LibreOffice conversion failed (exit {}): {} {}",
            output.status,
            stderr.trim(),
            stdout.trim()
        ));
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Atomic file helpers & XML/HTML utilities
// ---------------------------------------------------------------------------

fn ensure_parent_dir(path: &Path) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| {
                format!("Failed to create directory {}: {e}", parent.display())
            })?;
        }
    }
    Ok(())
}

fn write_bytes_atomic(path: &str, bytes: &[u8]) -> Result<String, String> {
    let target = Path::new(path);
    ensure_parent_dir(target)?;
    let parent = target.parent().unwrap_or_else(|| Path::new("."));
    let tmp = parent.join(format!(".alvahpdf_tmp_{}", Uuid::new_v4()));
    {
        let mut f = fs::File::create(&tmp)
            .map_err(|e| format!("Failed to create temp file: {e}"))?;
        f.write_all(bytes)
            .map_err(|e| format!("Failed to write temp file: {e}"))?;
        f.sync_all()
            .map_err(|e| format!("Failed to flush temp file: {e}"))?;
    }
    if let Err(e) = fs::rename(&tmp, target) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("Failed to rename temp file to {}: {e}", target.display()));
    }
    Ok(path.to_string())
}

fn file_ext_lower(path: &str) -> String {
    Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase()
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn escape_xml(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn unescape_html(s: &str) -> String {
    s.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
}

fn strip_html_tags(html: &str) -> String {
    let br_re = Regex::new(r"(?i)<br\s*/?>|</p>|</div>|</h[1-6]>|</li>|</tr>").unwrap();
    let tag_re = Regex::new(r"(?s)<[^>]*>").unwrap();
    let spaced = br_re.replace_all(html, "\n");
    let stripped = tag_re.replace_all(&spaced, "");
    let unescaped = unescape_html(&stripped);
    let multi_nl = Regex::new(r"\n{3,}").unwrap();
    multi_nl.replace_all(unescaped.trim(), "\n\n").to_string()
}

fn plain_text_to_html(text: &str) -> String {
    let normalized = text.replace("\r\n", "\n");
    let mut html = String::new();
    for para in normalized.split("\n\n") {
        let trimmed = para.trim();
        if trimmed.is_empty() {
            continue;
        }
        let body = trimmed
            .lines()
            .map(escape_html)
            .collect::<Vec<_>>()
            .join("<br/>");
        html.push_str("<p>");
        html.push_str(&body);
        html.push_str("</p>\n");
    }
    if html.is_empty() {
        "<p></p>".to_string()
    } else {
        html
    }
}

fn markdown_to_html(md: &str) -> String {
    let bold_re = Regex::new(r"\*\*([^*]+)\*\*").unwrap();
    let italic_re = Regex::new(r"\*([^*]+)\*").unwrap();
    let inline = |s: &str| -> String {
        let esc = escape_html(s);
        let b = bold_re.replace_all(&esc, "<strong>$1</strong>");
        italic_re.replace_all(&b, "<em>$1</em>").to_string()
    };

    let mut html = String::new();
    let mut in_ul = false;
    let mut in_ol = false;
    let ol_re = Regex::new(r"^\d+\.\s+(.*)$").unwrap();

    for raw_line in md.replace("\r\n", "\n").lines() {
        let line = raw_line.trim_end();
        let trimmed = line.trim();
        if trimmed.is_empty() {
            if in_ul {
                html.push_str("</ul>\n");
                in_ul = false;
            }
            if in_ol {
                html.push_str("</ol>\n");
                in_ol = false;
            }
            continue;
        }

        if let Some(rest) = trimmed.strip_prefix("### ") {
            if in_ul { html.push_str("</ul>\n"); in_ul = false; }
            if in_ol { html.push_str("</ol>\n"); in_ol = false; }
            html.push_str(&format!("<h3>{}</h3>\n", inline(rest)));
        } else if let Some(rest) = trimmed.strip_prefix("## ") {
            if in_ul { html.push_str("</ul>\n"); in_ul = false; }
            if in_ol { html.push_str("</ol>\n"); in_ol = false; }
            html.push_str(&format!("<h2>{}</h2>\n", inline(rest)));
        } else if let Some(rest) = trimmed.strip_prefix("# ") {
            if in_ul { html.push_str("</ul>\n"); in_ul = false; }
            if in_ol { html.push_str("</ol>\n"); in_ol = false; }
            html.push_str(&format!("<h1>{}</h1>\n", inline(rest)));
        } else if let Some(rest) = trimmed.strip_prefix("- ").or_else(|| trimmed.strip_prefix("* ")) {
            if in_ol { html.push_str("</ol>\n"); in_ol = false; }
            if !in_ul { html.push_str("<ul>\n"); in_ul = true; }
            html.push_str(&format!("<li>{}</li>\n", inline(rest)));
        } else if let Some(caps) = ol_re.captures(trimmed) {
            if in_ul { html.push_str("</ul>\n"); in_ul = false; }
            if !in_ol { html.push_str("<ol>\n"); in_ol = true; }
            html.push_str(&format!("<li>{}</li>\n", inline(&caps[1])));
        } else {
            if in_ul { html.push_str("</ul>\n"); in_ul = false; }
            if in_ol { html.push_str("</ol>\n"); in_ol = false; }
            html.push_str(&format!("<p>{}</p>\n", inline(trimmed)));
        }
    }
    if in_ul { html.push_str("</ul>\n"); }
    if in_ol { html.push_str("</ol>\n"); }
    if html.is_empty() { "<p></p>".to_string() } else { html }
}

fn html_to_markdown(html: &str) -> String {
    let mut s = html.to_string();
    for (pat, rep) in [
        (r"(?is)<h1[^>]*>(.*?)</h1>", "# $1\n\n"),
        (r"(?is)<h2[^>]*>(.*?)</h2>", "## $1\n\n"),
        (r"(?is)<h3[^>]*>(.*?)</h3>", "### $1\n\n"),
        (r"(?is)<(strong|b)[^>]*>(.*?)</(strong|b)>", "**$2**"),
        (r"(?is)<(em|i)[^>]*>(.*?)</(em|i)>", "*$2*"),
        (r"(?is)<li[^>]*>(.*?)</li>", "- $1\n"),
        (r"(?is)<br\s*/?>", "\n"),
        (r"(?is)<p[^>]*>(.*?)</p>", "$1\n\n"),
        (r"(?is)</?(ul|ol|div|table|thead|tbody|tr|th|td|u)[^>]*>", "\n"),
    ] {
        let re = Regex::new(pat).unwrap();
        s = re.replace_all(&s, rep).to_string();
    }
    let tag_re = Regex::new(r"(?s)<[^>]*>").unwrap();
    let plain = unescape_html(&tag_re.replace_all(&s, ""));
    let multi_nl = Regex::new(r"\n{3,}").unwrap();
    multi_nl.replace_all(plain.trim(), "\n\n").to_string()
}

fn local_name(raw: &[u8]) -> &[u8] {
    match raw.iter().rposition(|&b| b == b':') {
        Some(pos) => &raw[pos + 1..],
        None => raw,
    }
}

fn attr_value_by_local(e: &quick_xml::events::BytesStart<'_>, target: &[u8]) -> Option<String> {
    for a in e.attributes().flatten() {
        if local_name(a.key.as_ref()) == target {
            if let Ok(v) = a.unescape_value() {
                return Some(v.into_owned());
            }
        }
    }
    None
}

// ---------------------------------------------------------------------------
// Color, font & inline CSS style helpers
// ---------------------------------------------------------------------------

fn rgb_to_hex(r: u8, g: u8, b: u8) -> String {
    format!("#{:02X}{:02X}{:02X}", r, g, b)
}

fn is_near_white(r: u8, g: u8, b: u8) -> bool {
    r >= 245 && g >= 245 && b >= 245
}

fn normalize_css_color_hex(raw: &str) -> Option<String> {
    let s = raw.trim();
    if s.is_empty() {
        return None;
    }
    let lower = s.to_lowercase();
    if matches!(
        lower.as_str(),
        "auto" | "none" | "transparent" | "inherit" | "initial" | "unset" | "clear"
    ) {
        return None;
    }
    if let Some(hex) = s.strip_prefix('#') {
        let hex = hex.trim();
        if hex.len() == 3 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
            let mut out = String::with_capacity(6);
            for ch in hex.chars() {
                let u = ch.to_ascii_uppercase();
                out.push(u);
                out.push(u);
            }
            return Some(out);
        }
        if (hex.len() == 6 || hex.len() == 8) && hex.chars().all(|c| c.is_ascii_hexdigit()) {
            return Some(hex[..6].to_ascii_uppercase());
        }
        return None;
    }
    if lower.starts_with("rgb(") || lower.starts_with("rgba(") {
        let start = s.find('(')?;
        let end = s.rfind(')')?;
        let inner = &s[start + 1..end];
        let parts: Vec<&str> = inner.split(',').map(str::trim).collect();
        if parts.len() >= 3 {
            let r = parts[0].parse::<f32>().ok()?.round().clamp(0.0, 255.0) as u8;
            let g = parts[1].parse::<f32>().ok()?.round().clamp(0.0, 255.0) as u8;
            let b = parts[2].parse::<f32>().ok()?.round().clamp(0.0, 255.0) as u8;
            if parts.len() >= 4 {
                if let Ok(a) = parts[3].parse::<f32>() {
                    if a <= 0.05 {
                        return None;
                    }
                }
            }
            return Some(format!("{:02X}{:02X}{:02X}", r, g, b));
        }
        return None;
    }
    if s.len() == 6 && s.chars().all(|c| c.is_ascii_hexdigit()) {
        return Some(s.to_ascii_uppercase());
    }
    match lower.as_str() {
        "black" => Some("000000".to_string()),
        "white" => Some("FFFFFF".to_string()),
        "red" => Some("FF0000".to_string()),
        "green" => Some("008000".to_string()),
        "blue" => Some("0000FF".to_string()),
        "yellow" => Some("FFFF00".to_string()),
        "gray" | "grey" => Some("808080".to_string()),
        "navy" => Some("000080".to_string()),
        "orange" => Some("FFA500".to_string()),
        "purple" => Some("800080".to_string()),
        "cyan" | "aqua" => Some("00FFFF".to_string()),
        "magenta" | "fuchsia" => Some("FF00FF".to_string()),
        _ => None,
    }
}

fn map_word_highlight_to_hex(name: &str) -> Option<&'static str> {
    match name.trim().to_lowercase().as_str() {
        "yellow" => Some("FFFF00"),
        "green" => Some("00FF00"),
        "cyan" => Some("00FFFF"),
        "magenta" => Some("FF00FF"),
        "blue" => Some("0000FF"),
        "red" => Some("FF0000"),
        "darkblue" => Some("00008B"),
        "darkcyan" => Some("008B8B"),
        "darkgreen" => Some("006400"),
        "darkmagenta" => Some("8B008B"),
        "darkred" => Some("8B0000"),
        "darkyellow" => Some("808000"),
        "darkgray" | "darkgrey" => Some("A9A9A9"),
        "lightgray" | "lightgrey" => Some("D3D3D3"),
        "black" => Some("000000"),
        "white" => Some("FFFFFF"),
        _ => None,
    }
}

fn format_pt(pt: f32) -> String {
    let clamped = pt.clamp(6.0, 144.0);
    let rounded = (clamped * 2.0).round() / 2.0;
    if rounded.fract().abs() < 0.01 {
        format!("{:.0}pt", rounded)
    } else {
        format!("{:.1}pt", rounded)
    }
}

fn clean_pdf_font_family(raw_name: &str) -> String {
    let mut name = raw_name.trim().to_string();
    if name.is_empty() {
        return String::new();
    }
    // Strip subset prefix like "ABCDEF+Helvetica"
    if let Some(plus) = name.find('+') {
        if plus == 6 && name[..6].chars().all(|c| c.is_ascii_uppercase()) {
            name = name[plus + 1..].to_string();
        }
    }
    // Strip common style suffixes after '-' or ','
    if let Some(comma) = name.find(',') {
        name.truncate(comma);
    }
    let lower_full = name.to_lowercase();
    for suffix in [
        "-identity-h",
        "-bolditalic",
        "-boldoblique",
        "-semibolditalic",
        "-semibold",
        "-demibold",
        "-extrabold",
        "-ultrabold",
        "-bold",
        "-italic",
        "-oblique",
        "-regular",
        "-medium",
        "-light",
        "-thin",
        "-black",
        "-heavy",
        "-roman",
        "-psmt",
        "-mt",
        "-ps",
    ] {
        if lower_full.ends_with(suffix) && name.len() > suffix.len() {
            name.truncate(name.len() - suffix.len());
            break;
        }
    }
    let key: String = name
        .to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect();
    if key.starts_with("helvetica") || key.starts_with("arial") || key == "sans" {
        "Arial".to_string()
    } else if key.starts_with("times") {
        "Times New Roman".to_string()
    } else if key.starts_with("courier") {
        "Courier New".to_string()
    } else if key.starts_with("calibri") {
        "Calibri".to_string()
    } else if key.starts_with("cambria") {
        "Cambria".to_string()
    } else if key.starts_with("georgia") {
        "Georgia".to_string()
    } else if key.starts_with("verdana") {
        "Verdana".to_string()
    } else if key.starts_with("tahoma") {
        "Tahoma".to_string()
    } else if key.starts_with("trebuchet") {
        "Trebuchet MS".to_string()
    } else if key.starts_with("garamond") {
        "Garamond".to_string()
    } else if key.starts_with("roboto") {
        "Roboto".to_string()
    } else if key.starts_with("inter") {
        "Inter".to_string()
    } else if key.starts_with("segoe") {
        "Segoe UI".to_string()
    } else {
        name.replace(['"', '\''], "").trim().to_string()
    }
}

fn clean_css_font_family(raw: &str) -> Option<String> {
    let first = raw.split(',').next()?.trim();
    let unquoted = first.trim_matches(|c| c == '"' || c == '\'').trim();
    if unquoted.is_empty() {
        None
    } else {
        Some(unquoted.to_string())
    }
}

#[derive(Default, Clone, Debug)]
struct InlineStyle {
    color: Option<String>,
    bg_color: Option<String>,
    font_size_pt: Option<f32>,
    font_family: Option<String>,
    text_align: Option<String>,
    bold: Option<bool>,
    italic: Option<bool>,
}

fn parse_inline_style(style_attr: &str) -> InlineStyle {
    let mut out = InlineStyle::default();
    for decl in style_attr.split(';') {
        let Some((k, v)) = decl.split_once(':') else {
            continue;
        };
        let key = k.trim().to_lowercase();
        let val = v.trim();
        if val.is_empty() {
            continue;
        }
        match key.as_str() {
            "color" => {
                out.color = normalize_css_color_hex(val);
            }
            "background-color" | "background" => {
                if let Some(hex) = normalize_css_color_hex(val) {
                    out.bg_color = Some(hex);
                } else {
                    for token in val.split_whitespace() {
                        if let Some(hex) = normalize_css_color_hex(token) {
                            out.bg_color = Some(hex);
                            break;
                        }
                    }
                }
            }
            "font-size" => {
                let vl = val.to_lowercase();
                if let Some(num) = vl.strip_suffix("pt") {
                    if let Ok(pt) = num.trim().parse::<f32>() {
                        if pt.is_finite() && pt > 0.0 {
                            out.font_size_pt = Some(pt.clamp(6.0, 144.0));
                        }
                    }
                } else if let Some(num) = vl.strip_suffix("px") {
                    if let Ok(px) = num.trim().parse::<f32>() {
                        if px.is_finite() && px > 0.0 {
                            out.font_size_pt = Some((px * 0.75).clamp(6.0, 144.0));
                        }
                    }
                } else if let Ok(pt) = vl.parse::<f32>() {
                    if pt.is_finite() && pt > 0.0 {
                        out.font_size_pt = Some(pt.clamp(6.0, 144.0));
                    }
                }
            }
            "font-family" => {
                out.font_family = clean_css_font_family(val);
            }
            "text-align" => {
                let vl = val.to_lowercase();
                out.text_align = match vl.as_str() {
                    "left" | "start" => Some("left".to_string()),
                    "center" => Some("center".to_string()),
                    "right" | "end" => Some("right".to_string()),
                    "justify" | "both" => Some("justify".to_string()),
                    _ => None,
                };
            }
            "font-weight" => {
                let vl = val.to_lowercase();
                if vl == "bold" || vl == "bolder" {
                    out.bold = Some(true);
                } else if vl == "normal" || vl == "lighter" {
                    out.bold = Some(false);
                } else if let Ok(w) = vl.parse::<u32>() {
                    out.bold = Some(w >= 600);
                }
            }
            "font-style" => {
                let vl = val.to_lowercase();
                if vl == "italic" || vl == "oblique" {
                    out.italic = Some(true);
                } else if vl == "normal" {
                    out.italic = Some(false);
                }
            }
            _ => {}
        }
    }
    out
}

fn extract_html_attr(attrs: &str, name: &str) -> Option<String> {
    let pattern = format!(
        r#"(?is)(?:^|\s){}\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))"#,
        regex::escape(name)
    );
    let re = Regex::new(&pattern).ok()?;
    let caps = re.captures(attrs)?;
    let val = caps
        .get(1)
        .or_else(|| caps.get(2))
        .or_else(|| caps.get(3))?
        .as_str();
    Some(unescape_html(val))
}

fn mime_from_media_path(path: &str) -> &'static str {
    match Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase()
        .as_str()
    {
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        _ => "image/png",
    }
}

fn ext_and_mime_from_data_mime(mime: &str) -> (&'static str, &'static str) {
    match mime.trim().to_lowercase().as_str() {
        "image/jpeg" | "image/jpg" => ("jpg", "image/jpeg"),
        "image/gif" => ("gif", "image/gif"),
        "image/webp" => ("webp", "image/webp"),
        "image/bmp" => ("bmp", "image/bmp"),
        _ => ("png", "image/png"),
    }
}

fn parse_data_image_url(url: &str) -> Option<(&'static str, &'static str, Vec<u8>)> {
    let rest = url.trim().strip_prefix("data:")?;
    let (meta, payload) = rest.split_once(',')?;
    if !meta.to_lowercase().contains(";base64") {
        return None;
    }
    let mime = meta.split(';').next()?.trim();
    if !mime.to_lowercase().starts_with("image/") {
        return None;
    }
    let cleaned: String = payload.chars().filter(|c| !c.is_whitespace()).collect();
    let bytes = BASE64.decode(&cleaned).ok()?;
    let (ext, canon_mime) = ext_and_mime_from_data_mime(mime);
    Some((ext, canon_mime, bytes))
}

// ---------------------------------------------------------------------------
// DOCX reader (Full-fidelity: styles, colors, shading, fonts, align, images)
// ---------------------------------------------------------------------------

#[derive(Default, Clone, Debug)]
struct DocxRun {
    text: String,
    bold: bool,
    italic: bool,
    underline: bool,
    color: Option<String>,        // uppercase RRGGBB
    bg_color: Option<String>,     // uppercase RRGGBB
    font_size_pt: Option<f32>,    // points
    font_family: Option<String>,
    image_data_url: Option<String>,
}

#[derive(Default, Clone)]
struct DocxParagraph {
    heading_level: Option<u8>,
    is_list_item: bool,
    align: Option<String>,
    bg_color: Option<String>,
    runs: Vec<DocxRun>,
    page_break_before: bool,
}

impl DocxParagraph {
    fn plain(&self) -> String {
        self.runs.iter().map(|r| r.text.as_str()).collect()
    }

    fn is_empty(&self) -> bool {
        self.runs
            .iter()
            .all(|r| r.text.is_empty() && r.image_data_url.is_none())
    }

    fn to_inner_html(&self) -> String {
        let mut out = String::new();
        for r in &self.runs {
            if let Some(ref url) = r.image_data_url {
                out.push_str(&format!(
                    r#"<img src="{}" style="max-width:100%; height:auto;" />"#,
                    escape_html(url)
                ));
            }
            if r.text.is_empty() {
                continue;
            }
            let mut chunk = escape_html(&r.text).replace('\n', "<br/>");
            let mut styles = Vec::new();
            if let Some(ref c) = r.color {
                styles.push(format!("color:#{c}"));
            }
            if let Some(sz) = r.font_size_pt {
                styles.push(format!("font-size:{}", format_pt(sz)));
            }
            if let Some(ref ff) = r.font_family {
                styles.push(format!("font-family:{}", escape_html(ff)));
            }
            if !styles.is_empty() {
                chunk = format!(r#"<span style="{};">{chunk}</span>"#, styles.join("; "));
            }
            if let Some(ref bg) = r.bg_color {
                chunk = format!(
                    r##"<mark data-color="#{bg}" style="background-color:#{bg};">{chunk}</mark>"##
                );
            }
            if r.underline {
                chunk = format!("<u>{chunk}</u>");
            }
            if r.italic {
                chunk = format!("<em>{chunk}</em>");
            }
            if r.bold {
                chunk = format!("<strong>{chunk}</strong>");
            }
            out.push_str(&chunk);
        }
        out
    }

    fn block_style_attr(&self) -> String {
        let mut parts = Vec::new();
        if let Some(ref al) = self.align {
            if al != "left" {
                parts.push(format!("text-align:{al}"));
            }
        }
        if let Some(ref bg) = self.bg_color {
            parts.push(format!("background-color:#{bg}"));
        }
        if parts.is_empty() {
            String::new()
        } else {
            format!(r#" style="{};""#, parts.join("; "))
        }
    }
}

#[derive(Default, Clone)]
struct ParsedDocxCell {
    paras: Vec<String>,
    bg_color: Option<String>,
    colspan: usize,
}

#[derive(Default)]
struct DocxTableState {
    rows: Vec<Vec<ParsedDocxCell>>,
    cur_row: Vec<ParsedDocxCell>,
    in_cell: bool,
    cur_cell: ParsedDocxCell,
    in_tcpr: bool,
}

fn parse_docx_rels(rels_xml: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let mut reader = XmlReader::from_str(rels_xml);
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Empty(e)) | Ok(Event::Start(e)) => {
                if local_name(e.name().as_ref()) == b"Relationship" {
                    let id = attr_value_by_local(&e, b"Id");
                    let target = attr_value_by_local(&e, b"Target");
                    let mode = attr_value_by_local(&e, b"TargetMode");
                    if let (Some(id), Some(target)) = (id, target) {
                        if mode
                            .as_deref()
                            .map(|m| m.eq_ignore_ascii_case("External"))
                            .unwrap_or(false)
                        {
                            continue;
                        }
                        let norm = if let Some(stripped) = target.strip_prefix('/') {
                            stripped.to_string()
                        } else if target.starts_with("word/") {
                            target
                        } else {
                            format!("word/{}", target.trim_start_matches("./"))
                        };
                        map.insert(id, norm);
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(_) => break,
            _ => {}
        }
        buf.clear();
    }
    map
}

fn load_docx_media_data_url(
    zip: &mut ZipArchive<fs::File>,
    rels: &HashMap<String, String>,
    cache: &mut HashMap<String, String>,
    rid: &str,
) -> Option<String> {
    if let Some(cached) = cache.get(rid) {
        return Some(cached.clone());
    }
    let target = rels.get(rid)?.clone();
    let candidates = [
        target.clone(),
        target.trim_start_matches("word/").to_string(),
        format!("word/{}", target.trim_start_matches("word/")),
    ];
    for cand in candidates {
        if let Ok(mut entry) = zip.by_name(&cand) {
            let mut bytes = Vec::new();
            if entry.read_to_end(&mut bytes).is_ok() && !bytes.is_empty() {
                let mime = mime_from_media_path(&cand);
                let url = format!("data:{mime};base64,{}", BASE64.encode(&bytes));
                cache.insert(rid.to_string(), url.clone());
                return Some(url);
            }
        }
    }
    None
}

fn parse_docx_bytes(path: &str) -> Result<(String, String), String> {
    let file = fs::File::open(path).map_err(|e| format!("Failed to open DOCX '{path}': {e}"))?;
    let mut zip = ZipArchive::new(file).map_err(|e| format!("Invalid DOCX archive '{path}': {e}"))?;

    let rels: HashMap<String, String> = match zip.by_name("word/_rels/document.xml.rels") {
        Ok(mut entry) => {
            let mut s = String::new();
            let _ = entry.read_to_string(&mut s);
            parse_docx_rels(&s)
        }
        Err(_) => HashMap::new(),
    };

    let mut doc_xml = String::new();
    zip.by_name("word/document.xml")
        .map_err(|e| format!("Missing word/document.xml in '{path}': {e}"))?
        .read_to_string(&mut doc_xml)
        .map_err(|e| format!("Failed reading word/document.xml: {e}"))?;

    let mut media_cache: HashMap<String, String> = HashMap::new();

    let mut reader = XmlReader::from_str(&doc_xml);
    reader.config_mut().trim_text(false);
    let mut buf = Vec::new();

    let mut html = String::new();
    let mut plain = String::new();

    let mut tbl_stack: Vec<DocxTableState> = Vec::new();
    let mut p_stack: Vec<DocxParagraph> = Vec::new();

    let mut in_list = false;
    let mut in_ppr_depth: usize = 0;
    let mut run_stack: Vec<DocxRun> = Vec::new();
    let mut in_rpr_depth: usize = 0;
    let mut in_t_depth: usize = 0;

    let flush_list = |in_list: &mut bool, html: &mut String| {
        if *in_list {
            html.push_str("</ul>\n");
            *in_list = false;
        }
    };

    let render_table_html = |rows: Vec<Vec<ParsedDocxCell>>| -> String {
        let mut out = String::from("<table><tbody>\n");
        let first_row_has_bg = rows
            .first()
            .map(|r| r.iter().any(|c| c.bg_color.is_some()))
            .unwrap_or(false);
        for (ri, row) in rows.into_iter().enumerate() {
            out.push_str("<tr>");
            let tag = if ri == 0 && first_row_has_bg { "th" } else { "td" };
            for cell in row {
                let mut attrs = String::new();
                if cell.colspan > 1 {
                    attrs.push_str(&format!(r#" colspan="{}""#, cell.colspan));
                }
                if let Some(ref bg) = cell.bg_color {
                    attrs.push_str(&format!(r#" style="background-color:#{bg};""#));
                }
                let inner = cell.paras.join("<br/>");
                out.push_str(&format!("<{tag}{attrs}>{inner}</{tag}>"));
            }
            out.push_str("</tr>\n");
        }
        out.push_str("</tbody></table>\n");
        out
    };

    let apply_rpr_elem = |ln: &[u8],
                          e: &quick_xml::events::BytesStart<'_>,
                          run: &mut DocxRun| match ln {
        b"b" => {
            let off = attr_value_by_local(e, b"val")
                .map(|v| v == "0" || v.eq_ignore_ascii_case("false"))
                .unwrap_or(false);
            run.bold = !off;
        }
        b"i" => {
            let off = attr_value_by_local(e, b"val")
                .map(|v| v == "0" || v.eq_ignore_ascii_case("false"))
                .unwrap_or(false);
            run.italic = !off;
        }
        b"u" => {
            let off = attr_value_by_local(e, b"val")
                .map(|v| v.eq_ignore_ascii_case("none") || v == "0")
                .unwrap_or(false);
            run.underline = !off;
        }
        b"color" => {
            if let Some(val) = attr_value_by_local(e, b"val") {
                run.color = normalize_css_color_hex(&val);
            }
        }
        b"shd" => {
            if let Some(val) = attr_value_by_local(e, b"fill") {
                if let Some(hex) = normalize_css_color_hex(&val) {
                    run.bg_color = Some(hex);
                }
            }
        }
        b"highlight" => {
            if let Some(val) = attr_value_by_local(e, b"val") {
                if let Some(hex) = map_word_highlight_to_hex(&val) {
                    run.bg_color = Some(hex.to_string());
                }
            }
        }
        b"sz" => {
            if let Some(val) = attr_value_by_local(e, b"val") {
                if let Ok(halfpts) = val.trim().parse::<f32>() {
                    if halfpts > 0.0 {
                        run.font_size_pt = Some((halfpts / 2.0).clamp(6.0, 144.0));
                    }
                }
            }
        }
        b"rFonts" => {
            let family = attr_value_by_local(e, b"ascii")
                .or_else(|| attr_value_by_local(e, b"hAnsi"))
                .or_else(|| attr_value_by_local(e, b"cs"));
            if let Some(ff) = family {
                if !ff.trim().is_empty() {
                    run.font_family = Some(ff.trim().to_string());
                }
            }
        }
        _ => {}
    };

    let apply_ppr_elem = |ln: &[u8],
                          e: &quick_xml::events::BytesStart<'_>,
                          p: &mut DocxParagraph| match ln {
        b"pStyle" => {
            if let Some(val) = attr_value_by_local(e, b"val") {
                p.heading_level = map_heading_style(&val);
            }
        }
        b"numPr" => {
            p.is_list_item = true;
        }
        b"jc" => {
            if let Some(val) = attr_value_by_local(e, b"val") {
                p.align = match val.trim().to_lowercase().as_str() {
                    "center" => Some("center".to_string()),
                    "right" | "end" => Some("right".to_string()),
                    "both" | "distribute" | "justify" => Some("justify".to_string()),
                    "left" | "start" => Some("left".to_string()),
                    _ => None,
                };
            }
        }
        b"shd" => {
            if let Some(val) = attr_value_by_local(e, b"fill") {
                if let Some(hex) = normalize_css_color_hex(&val) {
                    p.bg_color = Some(hex);
                }
            }
        }
        _ => {}
    };

    let apply_tcpr_elem = |ln: &[u8],
                           e: &quick_xml::events::BytesStart<'_>,
                           cell: &mut ParsedDocxCell| match ln {
        b"shd" => {
            if let Some(val) = attr_value_by_local(e, b"fill") {
                if let Some(hex) = normalize_css_color_hex(&val) {
                    cell.bg_color = Some(hex);
                }
            }
        }
        b"gridSpan" => {
            if let Some(val) = attr_value_by_local(e, b"val") {
                if let Ok(n) = val.trim().parse::<usize>() {
                    if n >= 1 {
                        cell.colspan = n;
                    }
                }
            }
        }
        _ => {}
    };

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let qn = e.name();
                let ln = local_name(qn.as_ref());
                match ln {
                    b"tbl" => {
                        if tbl_stack.is_empty() {
                            flush_list(&mut in_list, &mut html);
                        }
                        tbl_stack.push(DocxTableState::default());
                    }
                    b"tr" => {
                        if let Some(t) = tbl_stack.last_mut() {
                            t.cur_row.clear();
                        }
                    }
                    b"tc" => {
                        if let Some(t) = tbl_stack.last_mut() {
                            t.in_cell = true;
                            t.cur_cell = ParsedDocxCell {
                                colspan: 1,
                                ..Default::default()
                            };
                        }
                    }
                    b"tcPr" => {
                        if let Some(t) = tbl_stack.last_mut() {
                            if t.in_cell && in_ppr_depth == 0 && in_rpr_depth == 0 {
                                t.in_tcpr = true;
                            }
                        }
                    }
                    b"p" => {
                        p_stack.push(DocxParagraph::default());
                    }
                    b"pPr" if !p_stack.is_empty() && in_rpr_depth == 0 => {
                        in_ppr_depth += 1;
                    }
                    b"r" if !p_stack.is_empty() => {
                        run_stack.push(DocxRun::default());
                    }
                    b"rPr" if !run_stack.is_empty() => {
                        in_rpr_depth += 1;
                    }
                    b"t" if !run_stack.is_empty() => {
                        in_t_depth += 1;
                    }
                    b"blip" => {
                        if let Some(rid) = attr_value_by_local(&e, b"embed") {
                            if let Some(url) =
                                load_docx_media_data_url(&mut zip, &rels, &mut media_cache, &rid)
                            {
                                let img_run = DocxRun {
                                    image_data_url: Some(url),
                                    ..Default::default()
                                };
                                if let Some(p) = p_stack.last_mut() {
                                    p.runs.push(img_run);
                                }
                            }
                        }
                    }
                    b"imagedata" => {
                        if let Some(rid) = attr_value_by_local(&e, b"id") {
                            if let Some(url) =
                                load_docx_media_data_url(&mut zip, &rels, &mut media_cache, &rid)
                            {
                                let img_run = DocxRun {
                                    image_data_url: Some(url),
                                    ..Default::default()
                                };
                                if let Some(p) = p_stack.last_mut() {
                                    p.runs.push(img_run);
                                }
                            }
                        }
                    }
                    _ => {
                        if in_rpr_depth > 0 {
                            if let Some(run) = run_stack.last_mut() {
                                apply_rpr_elem(ln, &e, run);
                            }
                        } else if in_ppr_depth > 0 {
                            if let Some(p) = p_stack.last_mut() {
                                apply_ppr_elem(ln, &e, p);
                            }
                        } else if let Some(t) = tbl_stack.last_mut() {
                            if t.in_tcpr {
                                apply_tcpr_elem(ln, &e, &mut t.cur_cell);
                            }
                        }
                    }
                }
            }
            Ok(Event::Empty(e)) => {
                let qn = e.name();
                let ln = local_name(qn.as_ref());
                match ln {
                    b"br" if !run_stack.is_empty() => {
                        let is_page = attr_value_by_local(&e, b"type")
                            .map(|t| t.eq_ignore_ascii_case("page"))
                            .unwrap_or(false);
                        if is_page {
                            if let Some(p) = p_stack.last_mut() {
                                p.page_break_before = true;
                            }
                        } else if let Some(run) = run_stack.last_mut() {
                            run.text.push('\n');
                        }
                    }
                    b"tab" if !run_stack.is_empty() => {
                        if let Some(run) = run_stack.last_mut() {
                            run.text.push('\t');
                        }
                    }
                    b"blip" => {
                        if let Some(rid) = attr_value_by_local(&e, b"embed") {
                            if let Some(url) =
                                load_docx_media_data_url(&mut zip, &rels, &mut media_cache, &rid)
                            {
                                let img_run = DocxRun {
                                    image_data_url: Some(url),
                                    ..Default::default()
                                };
                                if let Some(p) = p_stack.last_mut() {
                                    p.runs.push(img_run);
                                }
                            }
                        }
                    }
                    b"imagedata" => {
                        if let Some(rid) = attr_value_by_local(&e, b"id") {
                            if let Some(url) =
                                load_docx_media_data_url(&mut zip, &rels, &mut media_cache, &rid)
                            {
                                let img_run = DocxRun {
                                    image_data_url: Some(url),
                                    ..Default::default()
                                };
                                if let Some(p) = p_stack.last_mut() {
                                    p.runs.push(img_run);
                                }
                            }
                        }
                    }
                    _ => {
                        if in_rpr_depth > 0 {
                            if let Some(run) = run_stack.last_mut() {
                                apply_rpr_elem(ln, &e, run);
                            }
                        } else if in_ppr_depth > 0 {
                            if let Some(p) = p_stack.last_mut() {
                                apply_ppr_elem(ln, &e, p);
                            }
                        } else if let Some(t) = tbl_stack.last_mut() {
                            if t.in_tcpr {
                                apply_tcpr_elem(ln, &e, &mut t.cur_cell);
                            }
                        }
                    }
                }
            }
            Ok(Event::Text(e)) => {
                if in_t_depth > 0 {
                    if let Ok(t) = e.unescape() {
                        if let Some(run) = run_stack.last_mut() {
                            run.text.push_str(&t);
                        }
                    }
                }
            }
            Ok(Event::End(e)) => {
                let qn = e.name();
                let ln = local_name(qn.as_ref());
                match ln {
                    b"t" => {
                        in_t_depth = in_t_depth.saturating_sub(1);
                    }
                    b"rPr" => {
                        in_rpr_depth = in_rpr_depth.saturating_sub(1);
                    }
                    b"pPr" => {
                        in_ppr_depth = in_ppr_depth.saturating_sub(1);
                    }
                    b"tcPr" => {
                        if let Some(t) = tbl_stack.last_mut() {
                            t.in_tcpr = false;
                        }
                    }
                    b"r" => {
                        if let Some(run) = run_stack.pop() {
                            if let Some(p) = p_stack.last_mut() {
                                p.runs.push(run);
                            }
                        }
                    }
                    b"p" => {
                        if let Some(finished_p) = p_stack.pop() {
                            // If nested inside another <w:p> (e.g. textbox), append content cleanly.
                            if let Some(parent_p) = p_stack.last_mut() {
                                if !finished_p.is_empty() {
                                    if !parent_p.is_empty() {
                                        parent_p.runs.push(DocxRun {
                                            text: "\n".to_string(),
                                            ..Default::default()
                                        });
                                    }
                                    parent_p.runs.extend(finished_p.runs);
                                }
                            } else if let Some(t) = tbl_stack.last_mut() {
                                if t.in_cell {
                                    let p_plain = finished_p.plain();
                                    let p_html = finished_p.to_inner_html();
                                    if !p_html.is_empty() {
                                        t.cur_cell.paras.push(p_html);
                                    }
                                    if !p_plain.trim().is_empty() {
                                        plain.push_str(p_plain.trim());
                                        plain.push('\t');
                                    }
                                }
                            } else {
                                if finished_p.page_break_before {
                                    flush_list(&mut in_list, &mut html);
                                    html.push_str("<hr data-page-break=\"true\" />\n");
                                }
                                let p_plain = finished_p.plain();
                                let p_html = finished_p.to_inner_html();
                                let style_attr = finished_p.block_style_attr();
                                if finished_p.is_list_item {
                                    if !in_list {
                                        html.push_str("<ul>\n");
                                        in_list = true;
                                    }
                                    html.push_str(&format!("<li{style_attr}>{p_html}</li>\n"));
                                    if !p_plain.trim().is_empty() {
                                        plain.push_str("- ");
                                        plain.push_str(p_plain.trim());
                                        plain.push('\n');
                                    }
                                } else {
                                    flush_list(&mut in_list, &mut html);
                                    if let Some(lvl) = finished_p.heading_level {
                                        html.push_str(&format!(
                                            "<h{lvl}{style_attr}>{p_html}</h{lvl}>\n"
                                        ));
                                    } else if !p_html.is_empty() {
                                        html.push_str(&format!("<p{style_attr}>{p_html}</p>\n"));
                                    }
                                    if !p_plain.trim().is_empty() {
                                        plain.push_str(p_plain.trim());
                                        plain.push('\n');
                                    }
                                }
                            }
                        }
                    }
                    b"tc" => {
                        if let Some(t) = tbl_stack.last_mut() {
                            if t.in_cell {
                                let finished_cell = std::mem::take(&mut t.cur_cell);
                                t.cur_row.push(finished_cell);
                                t.in_cell = false;
                                t.in_tcpr = false;
                            }
                        }
                    }
                    b"tr" => {
                        if let Some(t) = tbl_stack.last_mut() {
                            let row = std::mem::take(&mut t.cur_row);
                            if !row.is_empty() {
                                t.rows.push(row);
                                plain.push('\n');
                            }
                        }
                    }
                    b"tbl" => {
                        if let Some(t) = tbl_stack.pop() {
                            if !t.rows.is_empty() {
                                let table_html = render_table_html(t.rows);
                                if let Some(parent_t) = tbl_stack.last_mut() {
                                    if parent_t.in_cell {
                                        parent_t.cur_cell.paras.push(table_html);
                                    }
                                } else {
                                    html.push_str(&table_html);
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => return Err(format!("XML parse error in DOCX: {e}")),
            _ => {}
        }
        buf.clear();
    }

    flush_list(&mut in_list, &mut html);
    if html.trim().is_empty() {
        html = "<p></p>".to_string();
    }
    Ok((html, plain.trim().to_string()))
}

fn map_heading_style(style: &str) -> Option<u8> {
    let s = style.trim().to_lowercase();
    match s.as_str() {
        "title" | "heading1" | "heading 1" | "h1" | "titulo1" | "ttulo1" => Some(1),
        "subtitle" | "heading2" | "heading 2" | "h2" | "titulo2" | "ttulo2" => Some(2),
        "heading3" | "heading 3" | "h3" | "titulo3" | "ttulo3" => Some(3),
        "heading4" | "heading 4" | "h4" => Some(4),
        "heading5" | "heading 5" | "h5" => Some(5),
        "heading6" | "heading 6" | "h6" => Some(6),
        _ => None,
    }
}

// ---------------------------------------------------------------------------
// DOCX writer (HTML -> full-fidelity valid OOXML .docx)
// ---------------------------------------------------------------------------

#[derive(Default, Clone)]
struct RunStyle {
    bold: bool,
    italic: bool,
    underline: bool,
    color: Option<String>,
    bg_color: Option<String>,
    font_size_pt: Option<f32>,
    font_family: Option<String>,
}

struct StyleFrame {
    tag: String,
    style: RunStyle,
}

#[derive(Default, Clone)]
struct DocxCell {
    runs: Vec<DocxRun>,
    bg_color: Option<String>,
    colspan: usize,
    align: Option<String>,
}

enum DocxBlock {
    Paragraph {
        style: Option<&'static str>,
        ordered: Option<bool>,
        align: Option<String>,
        bg_color: Option<String>,
        runs: Vec<DocxRun>,
    },
    Table(Vec<Vec<DocxCell>>),
    PageBreak,
}

struct EmbeddedImage {
    rid: String,
    ext: &'static str,
    mime: &'static str,
    zip_path: String,
    rel_target: String,
    bytes: Vec<u8>,
}

fn parse_html_to_docx_blocks(html: &str) -> Vec<DocxBlock> {
    let mut blocks: Vec<DocxBlock> = Vec::new();
    let mut cur_runs: Vec<DocxRun> = Vec::new();
    let mut cur_style: Option<&'static str> = None;
    let mut cur_ordered: Option<bool> = None;
    let mut cur_align: Option<String> = None;
    let mut cur_bg_color: Option<String> = None;
    let mut list_stack: Vec<bool> = Vec::new();

    let mut style_stack: Vec<StyleFrame> = vec![StyleFrame {
        tag: "__root__".to_string(),
        style: RunStyle::default(),
    }];

    let mut in_table = false;
    let mut table_rows: Vec<Vec<DocxCell>> = Vec::new();
    let mut cur_row: Vec<DocxCell> = Vec::new();
    let mut in_cell = false;
    let mut cur_cell = DocxCell::default();

    let current_style = |stack: &[StyleFrame]| -> RunStyle {
        stack.last().map(|f| f.style.clone()).unwrap_or_default()
    };

    let push_style_frame = |stack: &mut Vec<StyleFrame>, tag: &str, new_style: RunStyle| {
        stack.push(StyleFrame {
            tag: tag.to_string(),
            style: new_style,
        });
    };

    let pop_style_frame = |stack: &mut Vec<StyleFrame>, tag: &str| {
        if let Some(pos) = stack.iter().rposition(|f| f.tag == tag && f.tag != "__root__") {
            stack.remove(pos);
        }
    };

    let flush_para = |blocks: &mut Vec<DocxBlock>,
                      runs: &mut Vec<DocxRun>,
                      style: &mut Option<&'static str>,
                      ordered: &mut Option<bool>,
                      align: &mut Option<String>,
                      bg_color: &mut Option<String>| {
        if !runs.is_empty() || style.is_some() || ordered.is_some() {
            blocks.push(DocxBlock::Paragraph {
                style: style.take(),
                ordered: ordered.take(),
                align: align.take(),
                bg_color: bg_color.take(),
                runs: std::mem::take(runs),
            });
        } else {
            *align = None;
            *bg_color = None;
        }
    };

    let push_text = |txt: &str,
                     in_cell: bool,
                     cell_runs: &mut Vec<DocxRun>,
                     cur_runs: &mut Vec<DocxRun>,
                     st: &RunStyle| {
        if txt.is_empty() {
            return;
        }
        let target = if in_cell { cell_runs } else { cur_runs };
        target.push(DocxRun {
            text: txt.to_string(),
            bold: st.bold,
            italic: st.italic,
            underline: st.underline,
            color: st.color.clone(),
            bg_color: st.bg_color.clone(),
            font_size_pt: st.font_size_pt,
            font_family: st.font_family.clone(),
            image_data_url: None,
        });
    };

    let apply_inline_to_run_style = |mut st: RunStyle, inline: &InlineStyle, apply_bg: bool| {
        if let Some(ref c) = inline.color {
            st.color = Some(c.clone());
        }
        if apply_bg {
            if let Some(ref bg) = inline.bg_color {
                st.bg_color = Some(bg.clone());
            }
        }
        if let Some(sz) = inline.font_size_pt {
            st.font_size_pt = Some(sz);
        }
        if let Some(ref ff) = inline.font_family {
            st.font_family = Some(ff.clone());
        }
        if let Some(b) = inline.bold {
            st.bold = b;
        }
        if let Some(i) = inline.italic {
            st.italic = i;
        }
        st
    };

    let token_re = Regex::new(r"(?s)<(/?)([a-zA-Z0-9]+)((?:\s+[^>]*)?)(/?)>|([^<]+)").unwrap();
    for cap in token_re.captures_iter(html) {
        if let Some(txt_m) = cap.get(5) {
            let decoded = unescape_html(txt_m.as_str());
            if decoded.trim().is_empty() && !in_cell && cur_runs.is_empty() {
                continue;
            }
            let st = current_style(&style_stack);
            push_text(&decoded, in_cell, &mut cur_cell.runs, &mut cur_runs, &st);
            continue;
        }

        let is_close = cap.get(1).map(|m| m.as_str() == "/").unwrap_or(false);
        let tag = cap.get(2).map(|m| m.as_str().to_lowercase()).unwrap_or_default();
        let attrs = cap.get(3).map(|m| m.as_str()).unwrap_or("");
        let is_self_closing = cap.get(4).map(|m| m.as_str() == "/").unwrap_or(false);

        match (is_close, tag.as_str()) {
            (false, "hr") => {
                if !in_cell {
                    flush_para(
                        &mut blocks,
                        &mut cur_runs,
                        &mut cur_style,
                        &mut cur_ordered,
                        &mut cur_align,
                        &mut cur_bg_color,
                    );
                    blocks.push(DocxBlock::PageBreak);
                }
            }
            (false, "img") => {
                if let Some(src) = extract_html_attr(attrs, "src") {
                    if src.trim().starts_with("data:image/") {
                        let target = if in_cell { &mut cur_cell.runs } else { &mut cur_runs };
                        target.push(DocxRun {
                            image_data_url: Some(src),
                            ..Default::default()
                        });
                    }
                }
            }
            (false, "h1" | "h2" | "h3" | "h4" | "h5" | "h6") => {
                let inline = parse_inline_style(&extract_html_attr(attrs, "style").unwrap_or_default());
                if in_cell {
                    if !cur_cell.runs.is_empty() {
                        let st = current_style(&style_stack);
                        push_text("\n", true, &mut cur_cell.runs, &mut cur_runs, &st);
                    }
                    let mut st = apply_inline_to_run_style(current_style(&style_stack), &inline, false);
                    st.bold = true;
                    if let Some(ref al) = inline.text_align {
                        cur_cell.align = Some(al.clone());
                    }
                    if let Some(ref bg) = inline.bg_color {
                        cur_cell.bg_color = Some(bg.clone());
                    }
                    push_style_frame(&mut style_stack, &tag, st);
                } else {
                    flush_para(
                        &mut blocks,
                        &mut cur_runs,
                        &mut cur_style,
                        &mut cur_ordered,
                        &mut cur_align,
                        &mut cur_bg_color,
                    );
                    cur_style = Some(match tag.as_str() {
                        "h1" => "Heading1",
                        "h2" => "Heading2",
                        _ => "Heading3",
                    });
                    cur_align = inline.text_align.clone();
                    cur_bg_color = inline.bg_color.clone();
                    let st = apply_inline_to_run_style(current_style(&style_stack), &inline, false);
                    push_style_frame(&mut style_stack, &tag, st);
                }
            }
            (true, "h1" | "h2" | "h3" | "h4" | "h5" | "h6") => {
                pop_style_frame(&mut style_stack, &tag);
                if !in_cell {
                    flush_para(
                        &mut blocks,
                        &mut cur_runs,
                        &mut cur_style,
                        &mut cur_ordered,
                        &mut cur_align,
                        &mut cur_bg_color,
                    );
                }
            }
            (false, "p" | "div") => {
                let inline = parse_inline_style(&extract_html_attr(attrs, "style").unwrap_or_default());
                if in_cell {
                    if !cur_cell.runs.is_empty() && tag == "p" {
                        let st = current_style(&style_stack);
                        push_text("\n", true, &mut cur_cell.runs, &mut cur_runs, &st);
                    }
                    let st = apply_inline_to_run_style(current_style(&style_stack), &inline, false);
                    if let Some(ref al) = inline.text_align {
                        cur_cell.align = Some(al.clone());
                    }
                    if let Some(ref bg) = inline.bg_color {
                        cur_cell.bg_color = Some(bg.clone());
                    }
                    push_style_frame(&mut style_stack, &tag, st);
                } else {
                    flush_para(
                        &mut blocks,
                        &mut cur_runs,
                        &mut cur_style,
                        &mut cur_ordered,
                        &mut cur_align,
                        &mut cur_bg_color,
                    );
                    cur_align = inline.text_align.clone();
                    cur_bg_color = inline.bg_color.clone();
                    let st = apply_inline_to_run_style(current_style(&style_stack), &inline, false);
                    push_style_frame(&mut style_stack, &tag, st);
                }
            }
            (true, "p" | "div") => {
                pop_style_frame(&mut style_stack, &tag);
                if !in_cell {
                    flush_para(
                        &mut blocks,
                        &mut cur_runs,
                        &mut cur_style,
                        &mut cur_ordered,
                        &mut cur_align,
                        &mut cur_bg_color,
                    );
                }
            }
            (false, "ul") => {
                flush_para(
                    &mut blocks,
                    &mut cur_runs,
                    &mut cur_style,
                    &mut cur_ordered,
                    &mut cur_align,
                    &mut cur_bg_color,
                );
                list_stack.push(false);
            }
            (false, "ol") => {
                flush_para(
                    &mut blocks,
                    &mut cur_runs,
                    &mut cur_style,
                    &mut cur_ordered,
                    &mut cur_align,
                    &mut cur_bg_color,
                );
                list_stack.push(true);
            }
            (true, "ul" | "ol") => {
                flush_para(
                    &mut blocks,
                    &mut cur_runs,
                    &mut cur_style,
                    &mut cur_ordered,
                    &mut cur_align,
                    &mut cur_bg_color,
                );
                list_stack.pop();
            }
            (false, "li") => {
                flush_para(
                    &mut blocks,
                    &mut cur_runs,
                    &mut cur_style,
                    &mut cur_ordered,
                    &mut cur_align,
                    &mut cur_bg_color,
                );
                cur_ordered = Some(*list_stack.last().unwrap_or(&false));
                let inline = parse_inline_style(&extract_html_attr(attrs, "style").unwrap_or_default());
                cur_align = inline.text_align.clone();
                cur_bg_color = inline.bg_color.clone();
                let st = apply_inline_to_run_style(current_style(&style_stack), &inline, false);
                push_style_frame(&mut style_stack, &tag, st);
            }
            (true, "li") => {
                pop_style_frame(&mut style_stack, &tag);
                flush_para(
                    &mut blocks,
                    &mut cur_runs,
                    &mut cur_style,
                    &mut cur_ordered,
                    &mut cur_align,
                    &mut cur_bg_color,
                );
            }
            (false, "table") => {
                flush_para(
                    &mut blocks,
                    &mut cur_runs,
                    &mut cur_style,
                    &mut cur_ordered,
                    &mut cur_align,
                    &mut cur_bg_color,
                );
                in_table = true;
                table_rows.clear();
            }
            (true, "table") if in_table => {
                if !table_rows.is_empty() {
                    blocks.push(DocxBlock::Table(std::mem::take(&mut table_rows)));
                }
                in_table = false;
            }
            (false, "tr") if in_table => {
                cur_row.clear();
            }
            (true, "tr") if in_table => {
                if !cur_row.is_empty() {
                    table_rows.push(std::mem::take(&mut cur_row));
                }
            }
            (false, "td" | "th") if in_table => {
                in_cell = true;
                let inline = parse_inline_style(&extract_html_attr(attrs, "style").unwrap_or_default());
                let colspan = extract_html_attr(attrs, "colspan")
                    .and_then(|v| v.trim().parse::<usize>().ok())
                    .filter(|&n| n >= 1)
                    .unwrap_or(1);
                cur_cell = DocxCell {
                    runs: Vec::new(),
                    bg_color: inline.bg_color.clone(),
                    colspan,
                    align: inline.text_align.clone(),
                };
                let mut st = apply_inline_to_run_style(current_style(&style_stack), &inline, false);
                if tag == "th" {
                    st.bold = true;
                }
                push_style_frame(&mut style_stack, &tag, st);
            }
            (true, "td" | "th") if in_table => {
                pop_style_frame(&mut style_stack, &tag);
                cur_row.push(std::mem::take(&mut cur_cell));
                in_cell = false;
            }
            (false, "span" | "font") if !is_self_closing => {
                let inline = parse_inline_style(&extract_html_attr(attrs, "style").unwrap_or_default());
                let mut st = apply_inline_to_run_style(current_style(&style_stack), &inline, true);
                if tag == "font" {
                    if let Some(c) = extract_html_attr(attrs, "color").and_then(|v| normalize_css_color_hex(&v)) {
                        st.color = Some(c);
                    }
                    if let Some(f) = extract_html_attr(attrs, "face").and_then(|v| clean_css_font_family(&v)) {
                        st.font_family = Some(f);
                    }
                }
                push_style_frame(&mut style_stack, &tag, st);
            }
            (true, "span" | "font") => pop_style_frame(&mut style_stack, &tag),
            (false, "mark") if !is_self_closing => {
                let inline = parse_inline_style(&extract_html_attr(attrs, "style").unwrap_or_default());
                let mut st = apply_inline_to_run_style(current_style(&style_stack), &inline, true);
                if st.bg_color.is_none() {
                    if let Some(dc) = extract_html_attr(attrs, "data-color")
                        .and_then(|v| normalize_css_color_hex(&v))
                    {
                        st.bg_color = Some(dc);
                    }
                }
                push_style_frame(&mut style_stack, &tag, st);
            }
            (true, "mark") => pop_style_frame(&mut style_stack, &tag),
            (false, "strong" | "b") if !is_self_closing => {
                let mut st = current_style(&style_stack);
                st.bold = true;
                push_style_frame(&mut style_stack, &tag, st);
            }
            (true, "strong" | "b") => pop_style_frame(&mut style_stack, &tag),
            (false, "em" | "i") if !is_self_closing => {
                let mut st = current_style(&style_stack);
                st.italic = true;
                push_style_frame(&mut style_stack, &tag, st);
            }
            (true, "em" | "i") => pop_style_frame(&mut style_stack, &tag),
            (false, "u") if !is_self_closing => {
                let mut st = current_style(&style_stack);
                st.underline = true;
                push_style_frame(&mut style_stack, &tag, st);
            }
            (true, "u") => pop_style_frame(&mut style_stack, &tag),
            (false, "br") => {
                let st = current_style(&style_stack);
                push_text("\n", in_cell, &mut cur_cell.runs, &mut cur_runs, &st);
            }
            _ => {}
        }
    }

    flush_para(
        &mut blocks,
        &mut cur_runs,
        &mut cur_style,
        &mut cur_ordered,
        &mut cur_align,
        &mut cur_bg_color,
    );
    if blocks.is_empty() {
        blocks.push(DocxBlock::Paragraph {
            style: None,
            ordered: None,
            align: None,
            bg_color: None,
            runs: Vec::new(),
        });
    }
    blocks
}

fn register_embedded_image(
    data_url: &str,
    images: &mut Vec<EmbeddedImage>,
    next_rid: &mut usize,
) -> Option<(String, usize, &'static str, u64, u64)> {
    let (ext, mime, bytes) = parse_data_image_url(data_url)?;
    let (w_px, h_px) = match image::load_from_memory(&bytes) {
        Ok(img) => (img.width().max(1) as f64, img.height().max(1) as f64),
        Err(_) => (320.0, 200.0),
    };
    const EMU_PER_PX_96DPI: f64 = 9525.0;
    const MAX_WIDTH_EMU: f64 = 5_486_400.0; // ~6.0 in
    let mut cx = w_px * EMU_PER_PX_96DPI;
    let mut cy = h_px * EMU_PER_PX_96DPI;
    if cx > MAX_WIDTH_EMU {
        let scale = MAX_WIDTH_EMU / cx;
        cx = MAX_WIDTH_EMU;
        cy *= scale;
    }
    let cx_emu = cx.round().max(1.0) as u64;
    let cy_emu = cy.round().max(1.0) as u64;

    let img_idx = images.len() + 1;
    let rid = format!("rId{}", *next_rid);
    *next_rid += 1;
    let zip_path = format!("word/media/image{img_idx}.{ext}");
    let rel_target = format!("media/image{img_idx}.{ext}");
    images.push(EmbeddedImage {
        rid: rid.clone(),
        ext,
        mime,
        zip_path,
        rel_target,
        bytes,
    });
    Some((rid, img_idx, ext, cx_emu, cy_emu))
}

fn render_docx_runs(
    runs: &[DocxRun],
    images: &mut Vec<EmbeddedImage>,
    next_rid: &mut usize,
) -> String {
    let mut xml = String::new();
    for r in runs {
        if let Some(ref url) = r.image_data_url {
            if let Some((rid, doc_pr_id, ext, cx, cy)) = register_embedded_image(url, images, next_rid) {
                xml.push_str(&format!(
                    r#"<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{cx}" cy="{cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="{doc_pr_id}" name="Picture {doc_pr_id}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="{doc_pr_id}" name="image{doc_pr_id}.{ext}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>"#
                ));
            }
        }
        if r.text.is_empty() {
            continue;
        }
        let mut rpr = String::new();
        if let Some(ref ff) = r.font_family {
            let eff = escape_xml(ff);
            rpr.push_str(&format!(
                r#"<w:rFonts w:ascii="{eff}" w:hAnsi="{eff}" w:cs="{eff}"/>"#
            ));
        }
        if r.bold {
            rpr.push_str("<w:b/>");
        }
        if r.italic {
            rpr.push_str("<w:i/>");
        }
        if r.underline {
            rpr.push_str(r#"<w:u w:val="single"/>"#);
        }
        if let Some(ref c) = r.color {
            rpr.push_str(&format!(r#"<w:color w:val="{c}"/>"#));
        }
        if let Some(sz) = r.font_size_pt {
            let halfpts = (sz.clamp(6.0, 144.0) * 2.0).round() as u32;
            rpr.push_str(&format!(
                r#"<w:sz w:val="{halfpts}"/><w:szCs w:val="{halfpts}"/>"#
            ));
        }
        if let Some(ref bg) = r.bg_color {
            rpr.push_str(&format!(
                r#"<w:shd w:val="clear" w:color="auto" w:fill="{bg}"/>"#
            ));
        }
        let rpr_xml = if rpr.is_empty() {
            String::new()
        } else {
            format!("<w:rPr>{rpr}</w:rPr>")
        };
        let parts: Vec<&str> = r.text.split('\n').collect();
        xml.push_str("<w:r>");
        xml.push_str(&rpr_xml);
        for (pi, part) in parts.iter().enumerate() {
            if pi > 0 {
                xml.push_str("<w:br/>");
            }
            if !part.is_empty() {
                xml.push_str(&format!(
                    r#"<w:t xml:space="preserve">{}</w:t>"#,
                    escape_xml(part)
                ));
            }
        }
        xml.push_str("</w:r>");
    }
    xml
}

fn jc_xml_val(align: &str) -> Option<&'static str> {
    match align {
        "center" => Some("center"),
        "right" => Some("right"),
        "justify" => Some("both"),
        "left" => Some("left"),
        _ => None,
    }
}

fn build_docx_bytes(html: &str) -> Result<Vec<u8>, String> {
    let blocks = parse_html_to_docx_blocks(html);
    let mut body_xml = String::new();
    let mut images: Vec<EmbeddedImage> = Vec::new();
    let mut next_rid: usize = 3; // rId1 = styles, rId2 = numbering

    for block in blocks {
        match block {
            DocxBlock::PageBreak => {
                body_xml.push_str(r#"<w:p><w:r><w:br w:type="page"/></w:r></w:p>"#);
            }
            DocxBlock::Paragraph {
                style,
                ordered,
                align,
                bg_color,
                runs,
            } => {
                body_xml.push_str("<w:p>");
                let mut ppr = String::new();
                if let Some(st) = style {
                    ppr.push_str(&format!(r#"<w:pStyle w:val="{st}"/>"#));
                }
                if let Some(is_ord) = ordered {
                    let num_id = if is_ord { 2 } else { 1 };
                    ppr.push_str(&format!(
                        r#"<w:numPr><w:ilvl w:val="0"/><w:numId w:val="{num_id}"/></w:numPr>"#
                    ));
                }
                if let Some(ref al) = align {
                    if let Some(jc) = jc_xml_val(al) {
                        ppr.push_str(&format!(r#"<w:jc w:val="{jc}"/>"#));
                    }
                }
                if let Some(ref bg) = bg_color {
                    ppr.push_str(&format!(
                        r#"<w:shd w:val="clear" w:color="auto" w:fill="{bg}"/>"#
                    ));
                }
                if !ppr.is_empty() {
                    body_xml.push_str(&format!("<w:pPr>{ppr}</w:pPr>"));
                }
                body_xml.push_str(&render_docx_runs(&runs, &mut images, &mut next_rid));
                body_xml.push_str("</w:p>");
            }
            DocxBlock::Table(rows) => {
                body_xml.push_str(
                    r#"<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:color="CBD5E1"/></w:tblBorders><w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tblCellMar></w:tblPr>"#,
                );
                for row in rows {
                    body_xml.push_str("<w:tr>");
                    for cell in row {
                        body_xml.push_str("<w:tc>");
                        let mut tcpr = String::new();
                        if cell.colspan > 1 {
                            tcpr.push_str(&format!(r#"<w:gridSpan w:val="{}"/>"#, cell.colspan));
                        }
                        if let Some(ref bg) = cell.bg_color {
                            tcpr.push_str(&format!(
                                r#"<w:shd w:val="clear" w:color="auto" w:fill="{bg}"/>"#
                            ));
                        }
                        if !tcpr.is_empty() {
                            body_xml.push_str(&format!("<w:tcPr>{tcpr}</w:tcPr>"));
                        }
                        body_xml.push_str("<w:p>");
                        if let Some(ref al) = cell.align {
                            if let Some(jc) = jc_xml_val(al) {
                                body_xml.push_str(&format!(r#"<w:pPr><w:jc w:val="{jc}"/></w:pPr>"#));
                            }
                        }
                        body_xml.push_str(&render_docx_runs(&cell.runs, &mut images, &mut next_rid));
                        body_xml.push_str("</w:p></w:tc>");
                    }
                    body_xml.push_str("</w:tr>");
                }
                body_xml.push_str("</w:tbl>");
            }
        }
    }

    let document_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
    {body_xml}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
  </w:body>
</w:document>"#
    );

    let mut seen_exts: HashSet<&'static str> = HashSet::new();
    let mut media_defaults = String::new();
    let mut media_rels = String::new();
    for img in &images {
        if seen_exts.insert(img.ext) {
            media_defaults.push_str(&format!(
                r#"  <Default Extension="{}" ContentType="{}"/>
"#,
                img.ext, img.mime
            ));
        }
        media_rels.push_str(&format!(
            r#"  <Relationship Id="{}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="{}"/>
"#,
            img.rid, img.rel_target
        ));
    }

    let content_types = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
{media_defaults}  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
</Types>"#
    );

    let root_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"#;

    let doc_rels = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
{media_rels}</Relationships>"#
    );

    let styles_xml = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style>
</w:styles>"#;

    let numbering_xml = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/></w:lvl></w:abstractNum>
  <w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/></w:lvl></w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>"#;

    let mut cursor = Cursor::new(Vec::new());
    {
        let mut zip = ZipWriter::new(&mut cursor);
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        for (name, data) in [
            ("[Content_Types].xml", content_types.as_bytes()),
            ("_rels/.rels", root_rels.as_bytes()),
            ("word/_rels/document.xml.rels", doc_rels.as_bytes()),
            ("word/styles.xml", styles_xml.as_bytes()),
            ("word/numbering.xml", numbering_xml.as_bytes()),
            ("word/document.xml", document_xml.as_bytes()),
        ] {
            zip.start_file(name, opts)
                .map_err(|e| format!("ZIP entry error for {name}: {e}"))?;
            zip.write_all(data)
                .map_err(|e| format!("ZIP write error for {name}: {e}"))?;
        }
        for img in &images {
            zip.start_file(&img.zip_path, opts)
                .map_err(|e| format!("ZIP entry error for {}: {e}", img.zip_path))?;
            zip.write_all(&img.bytes)
                .map_err(|e| format!("ZIP write error for {}: {e}", img.zip_path))?;
        }
        zip.finish()
            .map_err(|e| format!("ZIP finish error: {e}"))?;
    }
    Ok(cursor.into_inner())
}

// ---------------------------------------------------------------------------
// PPTX reader & writer
// ---------------------------------------------------------------------------

fn parse_pptx_slides(path: &str) -> Result<Vec<SlideData>, String> {
    let file = fs::File::open(path).map_err(|e| format!("Failed to open PPTX '{path}': {e}"))?;
    let mut zip = ZipArchive::new(file).map_err(|e| format!("Invalid PPTX archive '{path}': {e}"))?;
    let slide_re = Regex::new(r"^ppt/slides/slide(\d+)\.xml$").unwrap();

    let mut indexed_names: BTreeMap<usize, String> = BTreeMap::new();
    for i in 0..zip.len() {
        let name = zip
            .by_index(i)
            .map_err(|e| format!("ZIP index error: {e}"))?
            .name()
            .to_string();
        if let Some(caps) = slide_re.captures(&name) {
            if let Ok(n) = caps[1].parse::<usize>() {
                indexed_names.insert(n, name);
            }
        }
    }

    let mut slides = Vec::new();
    for (order_idx, (_num, name)) in indexed_names.into_iter().enumerate() {
        let mut xml = String::new();
        zip.by_name(&name)
            .map_err(|e| format!("Failed to read {name}: {e}"))?
            .read_to_string(&mut xml)
            .map_err(|e| format!("Failed to decode {name}: {e}"))?;

        let mut reader = XmlReader::from_str(&xml);
        reader.config_mut().trim_text(false);
        let mut buf = Vec::new();

        let mut shapes: Vec<(bool, Vec<String>)> = Vec::new();
        let mut in_sp = false;
        let mut is_title_shape = false;
        let mut cur_paras: Vec<String> = Vec::new();
        let mut cur_para = String::new();
        let mut in_p = false;
        let mut in_t = false;

        loop {
            match reader.read_event_into(&mut buf) {
                Ok(Event::Start(e)) => {
                    match local_name(e.name().as_ref()) {
                        b"sp" => {
                            in_sp = true;
                            is_title_shape = false;
                            cur_paras.clear();
                        }
                        b"ph" if in_sp => {
                            if let Some(t) = attr_value_by_local(&e, b"type") {
                                let tl = t.to_lowercase();
                                if tl == "title" || tl == "ctrtitle" {
                                    is_title_shape = true;
                                }
                            }
                        }
                        b"p" if in_sp => {
                            in_p = true;
                            cur_para.clear();
                        }
                        b"t" if in_p => {
                            in_t = true;
                        }
                        _ => {}
                    }
                }
                Ok(Event::Empty(e)) => {
                    if in_sp && local_name(e.name().as_ref()) == b"ph" {
                        if let Some(t) = attr_value_by_local(&e, b"type") {
                            let tl = t.to_lowercase();
                            if tl == "title" || tl == "ctrtitle" {
                                is_title_shape = true;
                            }
                        }
                    }
                }
                Ok(Event::Text(e)) => {
                    if in_t {
                        if let Ok(t) = e.unescape() {
                            cur_para.push_str(&t);
                        }
                    }
                }
                Ok(Event::End(e)) => {
                    match local_name(e.name().as_ref()) {
                        b"t" => in_t = false,
                        b"p" if in_p => {
                            let trimmed = cur_para.trim();
                            if !trimmed.is_empty() {
                                cur_paras.push(trimmed.to_string());
                            }
                            in_p = false;
                        }
                        b"sp" if in_sp => {
                            if !cur_paras.is_empty() {
                                shapes.push((is_title_shape, std::mem::take(&mut cur_paras)));
                            }
                            in_sp = false;
                        }
                        _ => {}
                    }
                }
                Ok(Event::Eof) => break,
                Err(_) => break,
                _ => {}
            }
            buf.clear();
        }

        let mut title = String::new();
        let mut body_parts = Vec::new();
        for (is_title, paras) in shapes {
            if is_title && title.is_empty() {
                title = paras.join(" ");
            } else {
                body_parts.push(paras.join("\n"));
            }
        }
        if title.is_empty() && !body_parts.is_empty() {
            title = body_parts.remove(0);
        }
        slides.push(SlideData {
            index: order_idx + 1,
            title,
            body: body_parts.join("\n\n"),
        });
    }

    Ok(slides)
}

fn build_pptx_bytes(slides: &[SlideData]) -> Result<Vec<u8>, String> {
    let effective: Vec<SlideData> = if slides.is_empty() {
        vec![SlideData {
            index: 1,
            title: String::new(),
            body: String::new(),
        }]
    } else {
        slides.to_vec()
    };

    let mut content_overrides = String::new();
    let mut sld_ids = String::new();
    let mut pres_rels = String::from(
        r#"  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>
"#,
    );

    for (i, _s) in effective.iter().enumerate() {
        let n = i + 1;
        let rid = format!("rId{}", n + 2);
        let sld_id = 256 + i;
        content_overrides.push_str(&format!(
            r#"  <Override PartName="/ppt/slides/slide{n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
"#
        ));
        sld_ids.push_str(&format!(r#"    <p:sldId id="{sld_id}" r:id="{rid}"/>"#));
        sld_ids.push('\n');
        pres_rels.push_str(&format!(
            r#"  <Relationship Id="{rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide{n}.xml"/>
"#
        ));
    }

    let content_types = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
{content_overrides}</Types>"#
    );

    let root_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>"#;

    let presentation_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst>
{sld_ids}  </p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000" type="screen16x9"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>"#
    );

    let pres_rels_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
{pres_rels}</Relationships>"#
    );

    let master_xml = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>"#;

    let master_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>"#;

    let layout_xml = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="obj">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
</p:sldLayout>"#;

    let layout_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>"#;

    let theme_xml = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="AlvahTheme">
  <a:themeElements>
    <a:clrScheme name="Alvah">
      <a:dk1><a:srgbClr val="111111"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
      <a:dk2><a:srgbClr val="334155"/></a:dk2><a:lt2><a:srgbClr val="F8FAFC"/></a:lt2>
      <a:accent1><a:srgbClr val="3B82F6"/></a:accent1><a:accent2><a:srgbClr val="6366F1"/></a:accent2>
      <a:accent3><a:srgbClr val="10B981"/></a:accent3><a:accent4><a:srgbClr val="F59E0B"/></a:accent4>
      <a:accent5><a:srgbClr val="EF4444"/></a:accent5><a:accent6><a:srgbClr val="8B5CF6"/></a:accent6>
      <a:hlink><a:srgbClr val="2563EB"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="Alvah">
      <a:majorFont><a:latin typeface="Calibri"/></a:majorFont>
      <a:minorFont><a:latin typeface="Calibri"/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="Alvah"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
  </a:themeElements>
</a:theme>"#;

    let slide_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
</Relationships>"#;

    let mut cursor = Cursor::new(Vec::new());
    {
        let mut zip = ZipWriter::new(&mut cursor);
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        for (name, data) in [
            ("[Content_Types].xml", content_types.as_bytes()),
            ("_rels/.rels", root_rels.as_bytes()),
            ("ppt/presentation.xml", presentation_xml.as_bytes()),
            ("ppt/_rels/presentation.xml.rels", pres_rels_xml.as_bytes()),
            ("ppt/slideMasters/slideMaster1.xml", master_xml.as_bytes()),
            ("ppt/slideMasters/_rels/slideMaster1.xml.rels", master_rels.as_bytes()),
            ("ppt/slideLayouts/slideLayout1.xml", layout_xml.as_bytes()),
            ("ppt/slideLayouts/_rels/slideLayout1.xml.rels", layout_rels.as_bytes()),
            ("ppt/theme/theme1.xml", theme_xml.as_bytes()),
        ] {
            zip.start_file(name, opts)
                .map_err(|e| format!("ZIP error {name}: {e}"))?;
            zip.write_all(data)
                .map_err(|e| format!("ZIP write error {name}: {e}"))?;
        }

        for (i, slide) in effective.iter().enumerate() {
            let n = i + 1;
            let body_paras: String = slide
                .body
                .replace("\r\n", "\n")
                .lines()
                .map(|line| {
                    format!(
                        r#"<a:p><a:r><a:rPr lang="es-ES" sz="2000"/><a:t>{}</a:t></a:r></a:p>"#,
                        escape_xml(line)
                    )
                })
                .collect();
            let body_xml = if body_paras.is_empty() {
                r#"<a:p><a:endParaRPr lang="es-ES"/></a:p>"#.to_string()
            } else {
                body_paras
            };

            let slide_xml = format!(
                r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="609600" y="457200"/><a:ext cx="10972800" cy="1143000"/></a:xfrm></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="es-ES" sz="3600" b="1"/><a:t>{}</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Content"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="609600" y="1828800"/><a:ext cx="10972800" cy="4572000"/></a:xfrm></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/>{body_xml}</p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>"#,
                escape_xml(&slide.title)
            );

            let sname = format!("ppt/slides/slide{n}.xml");
            zip.start_file(&sname, opts)
                .map_err(|e| format!("ZIP error {sname}: {e}"))?;
            zip.write_all(slide_xml.as_bytes())
                .map_err(|e| format!("ZIP write error {sname}: {e}"))?;

            let rname = format!("ppt/slides/_rels/slide{n}.xml.rels");
            zip.start_file(&rname, opts)
                .map_err(|e| format!("ZIP error {rname}: {e}"))?;
            zip.write_all(slide_rels.as_bytes())
                .map_err(|e| format!("ZIP write error {rname}: {e}"))?;
        }
        zip.finish()
            .map_err(|e| format!("ZIP finish error: {e}"))?;
    }
    Ok(cursor.into_inner())
}

// ---------------------------------------------------------------------------
// Spreadsheet reader & writer
// ---------------------------------------------------------------------------

fn cell_to_string(cell: &Data) -> String {
    match cell {
        Data::Empty => String::new(),
        Data::String(s) => s.clone(),
        Data::Int(i) => i.to_string(),
        Data::Float(f) => {
            if f.fract() == 0.0 && f.abs() < 1e15 {
                format!("{:.0}", f)
            } else {
                f.to_string()
            }
        }
        Data::Bool(b) => b.to_string(),
        Data::DateTime(dt) => dt.to_string(),
        Data::DateTimeIso(s) | Data::DurationIso(s) => s.clone(),
        Data::Error(e) => format!("{e:?}"),
    }
}

fn load_spreadsheet_calamine(path: &str, format: &str) -> Result<EditableDocument, String> {
    let mut wb = open_workbook_auto(path)
        .map_err(|e| format!("Failed to open spreadsheet '{path}': {e}"))?;
    let names = wb.sheet_names().to_vec();
    let mut sheets = Vec::with_capacity(names.len());
    for name in names {
        if let Ok(range) = wb.worksheet_range(&name) {
            let rows = range
                .rows()
                .map(|r| r.iter().map(cell_to_string).collect())
                .collect();
            sheets.push(SheetData { name, rows });
        }
    }
    Ok(EditableDocument::Spreadsheet {
        format: format.to_string(),
        sheets,
    })
}

fn build_xlsx_bytes(sheets: &[SheetData]) -> Result<Vec<u8>, String> {
    let mut wb = Workbook::new();
    let effective: Vec<SheetData> = if sheets.is_empty() {
        vec![SheetData {
            name: "Sheet1".to_string(),
            rows: Vec::new(),
        }]
    } else {
        sheets.to_vec()
    };

    for (idx, sheet) in effective.iter().enumerate() {
        let ws = wb.add_worksheet();
        let safe_name = sanitize_sheet_name(&sheet.name, idx + 1);
        let _ = ws.set_name(&safe_name);
        for (ri, row) in sheet.rows.iter().enumerate() {
            for (ci, val) in row.iter().enumerate() {
                let trimmed = val.trim();
                let is_leading_zero_code =
                    trimmed.len() > 1 && trimmed.starts_with('0') && !trimmed.starts_with("0.");
                if !is_leading_zero_code && !trimmed.is_empty() {
                    if let Ok(num) = trimmed.parse::<f64>() {
                        if num.is_finite() {
                            ws.write_number(ri as u32, ci as u16, num)
                                .map_err(|e| format!("XLSX write number error: {e}"))?;
                            continue;
                        }
                    }
                }
                ws.write_string(ri as u32, ci as u16, val)
                    .map_err(|e| format!("XLSX write string error: {e}"))?;
            }
        }
    }

    wb.save_to_buffer()
        .map_err(|e| format!("Failed to serialize XLSX workbook: {e}"))
}

fn sanitize_sheet_name(name: &str, fallback_idx: usize) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| !matches!(c, '\\' | '/' | '?' | '*' | '[' | ']' | ':'))
        .take(31)
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        format!("Sheet{fallback_idx}")
    } else {
        trimmed.to_string()
    }
}

// ---------------------------------------------------------------------------
// Public Document Loading / Saving
// ---------------------------------------------------------------------------

pub fn load_editable_document(path: &str) -> Result<EditableDocument, String> {
    if !Path::new(path).is_file() {
        return Err(format!("File not found: '{path}'"));
    }
    let ext = file_ext_lower(path);
    match ext.as_str() {
        "txt" => {
            let text = fs::read_to_string(path)
                .map_err(|e| format!("Failed to read text file '{path}': {e}"))?;
            Ok(EditableDocument::RichText {
                format: "txt".to_string(),
                html: plain_text_to_html(&text),
                plain_text: text,
            })
        }
        "md" | "markdown" => {
            let text = fs::read_to_string(path)
                .map_err(|e| format!("Failed to read markdown file '{path}': {e}"))?;
            Ok(EditableDocument::RichText {
                format: "md".to_string(),
                html: markdown_to_html(&text),
                plain_text: text,
            })
        }
        "html" | "htm" => {
            let raw = fs::read_to_string(path)
                .map_err(|e| format!("Failed to read HTML file '{path}': {e}"))?;
            let script_re = Regex::new(r"(?is)<script[^>]*>.*?</script>").unwrap();
            let safe = script_re.replace_all(&raw, "").to_string();
            let body_re = Regex::new(r"(?is)<body[^>]*>(.*?)</body>").unwrap();
            let html = body_re
                .captures(&safe)
                .map(|c| c[1].trim().to_string())
                .unwrap_or_else(|| safe.trim().to_string());
            let plain_text = strip_html_tags(&html);
            Ok(EditableDocument::RichText {
                format: ext,
                html,
                plain_text,
            })
        }
        "docx" => {
            let (html, plain_text) = parse_docx_bytes(path)?;
            Ok(EditableDocument::RichText {
                format: "docx".to_string(),
                html,
                plain_text,
            })
        }
        "doc" | "odt" | "rtf" => {
            let tmp_dir = std::env::temp_dir().join(format!("alvahpdf_doc_{}", Uuid::new_v4()));
            fs::create_dir_all(&tmp_dir)
                .map_err(|e| format!("Failed to create temp dir: {e}"))?;
            run_libreoffice(&[
                "--convert-to".to_string(),
                "docx".to_string(),
                "--outdir".to_string(),
                tmp_dir.to_string_lossy().to_string(),
                path.to_string(),
            ])?;
            let stem = Path::new(path)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("doc");
            let tmp_docx = tmp_dir.join(format!("{stem}.docx"));
            let res = parse_docx_bytes(&tmp_docx.to_string_lossy());
            let _ = fs::remove_dir_all(&tmp_dir);
            let (html, plain_text) = res?;
            Ok(EditableDocument::RichText {
                format: ext,
                html,
                plain_text,
            })
        }
        "xlsx" | "xls" | "ods" => load_spreadsheet_calamine(path, &ext),
        "csv" => {
            let mut rdr = csv::ReaderBuilder::new()
                .has_headers(false)
                .flexible(true)
                .from_path(path)
                .map_err(|e| format!("Failed to open CSV '{path}': {e}"))?;
            let mut rows = Vec::new();
            for rec in rdr.records() {
                let record = rec.map_err(|e| format!("CSV parse error: {e}"))?;
                rows.push(record.iter().map(|s| s.to_string()).collect());
            }
            let name = Path::new(path)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("Sheet1")
                .to_string();
            Ok(EditableDocument::Spreadsheet {
                format: "csv".to_string(),
                sheets: vec![SheetData { name, rows }],
            })
        }
        "pptx" => {
            let slides = parse_pptx_slides(path)?;
            Ok(EditableDocument::Presentation {
                format: "pptx".to_string(),
                slides,
            })
        }
        "ppt" | "odp" => {
            let tmp_dir = std::env::temp_dir().join(format!("alvahpdf_ppt_{}", Uuid::new_v4()));
            fs::create_dir_all(&tmp_dir)
                .map_err(|e| format!("Failed to create temp dir: {e}"))?;
            run_libreoffice(&[
                "--convert-to".to_string(),
                "pptx".to_string(),
                "--outdir".to_string(),
                tmp_dir.to_string_lossy().to_string(),
                path.to_string(),
            ])?;
            let stem = Path::new(path)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("pres");
            let tmp_pptx = tmp_dir.join(format!("{stem}.pptx"));
            let res = parse_pptx_slides(&tmp_pptx.to_string_lossy());
            let _ = fs::remove_dir_all(&tmp_dir);
            let slides = res?;
            Ok(EditableDocument::Presentation {
                format: ext,
                slides,
            })
        }
        other => Err(format!("Unsupported editable document format '.{other}'")),
    }
}

pub fn save_editable_document(path: &str, doc: &EditableDocument) -> Result<String, String> {
    let ext = file_ext_lower(path);
    match doc {
        EditableDocument::RichText {
            html, plain_text, ..
        } => match ext.as_str() {
            "txt" => {
                let text = if !plain_text.is_empty() {
                    plain_text.clone()
                } else {
                    strip_html_tags(html)
                };
                write_bytes_atomic(path, text.as_bytes())
            }
            "md" | "markdown" => {
                let md = html_to_markdown(html);
                write_bytes_atomic(path, md.as_bytes())
            }
            "html" | "htm" => {
                let doc_html = format!(
                    "<!DOCTYPE html>\n<html lang=\"es\">\n<head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Document</title></head>\n<body>\n{html}\n</body>\n</html>\n"
                );
                write_bytes_atomic(path, doc_html.as_bytes())
            }
            "docx" => {
                let bytes = build_docx_bytes(html)?;
                write_bytes_atomic(path, &bytes)
            }
            other => Err(format!("Cannot save RichText document as '.{other}'")),
        },
        EditableDocument::Spreadsheet { sheets, .. } => match ext.as_str() {
            "xlsx" => {
                let bytes = build_xlsx_bytes(sheets)?;
                write_bytes_atomic(path, &bytes)
            }
            "csv" => {
                let mut wtr = csv::Writer::from_writer(Vec::new());
                if let Some(sheet) = sheets.first() {
                    for row in &sheet.rows {
                        wtr.write_record(row)
                            .map_err(|e| format!("CSV write error: {e}"))?;
                    }
                }
                let data = wtr
                    .into_inner()
                    .map_err(|e| format!("CSV flush error: {e}"))?;
                write_bytes_atomic(path, &data)
            }
            other => Err(format!("Cannot save Spreadsheet document as '.{other}'")),
        },
        EditableDocument::Presentation { slides, .. } => match ext.as_str() {
            "pptx" => {
                let bytes = build_pptx_bytes(slides)?;
                write_bytes_atomic(path, &bytes)
            }
            other => Err(format!("Cannot save Presentation document as '.{other}'")),
        },
    }
}

// ---------------------------------------------------------------------------
// Conversions
// ---------------------------------------------------------------------------

fn convert_via_libreoffice(
    input_path: &str,
    filter: &str,
    target_ext: &str,
    output_path: &str,
) -> Result<String, String> {
    let tmp_dir = std::env::temp_dir().join(format!("alvahpdf_conv_{}", Uuid::new_v4()));
    fs::create_dir_all(&tmp_dir)
        .map_err(|e| format!("Failed to create temp conversion dir: {e}"))?;

    let args = vec![
        "--convert-to".to_string(),
        filter.to_string(),
        "--outdir".to_string(),
        tmp_dir.to_string_lossy().to_string(),
        input_path.to_string(),
    ];
    let run_res = run_libreoffice(&args);
    if let Err(e) = run_res {
        let _ = fs::remove_dir_all(&tmp_dir);
        return Err(e);
    }

    let stem = Path::new(input_path)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("output");
    let expected = tmp_dir.join(format!("{stem}.{target_ext}"));
    let produced = if expected.is_file() {
        expected
    } else {
        fs::read_dir(&tmp_dir)
            .ok()
            .and_then(|it| {
                it.filter_map(|e| e.ok())
                    .map(|e| e.path())
                    .find(|p| p.extension().and_then(|x| x.to_str()).map(|x| x.eq_ignore_ascii_case(target_ext)).unwrap_or(false))
            })
            .ok_or_else(|| {
                let _ = fs::remove_dir_all(&tmp_dir);
                format!("LibreOffice did not produce a .{target_ext} output file")
            })?
    };

    let bytes = fs::read(&produced).map_err(|e| {
        let _ = fs::remove_dir_all(&tmp_dir);
        format!("Failed to read converted output: {e}")
    })?;
    let _ = fs::remove_dir_all(&tmp_dir);
    write_bytes_atomic(output_path, &bytes)
}

pub fn office_to_pdf(input_path: &str, output_path: Option<&str>) -> Result<String, String> {
    let default_out = Path::new(input_path).with_extension("pdf");
    let out = output_path
        .map(PathBuf::from)
        .unwrap_or(default_out)
        .to_string_lossy()
        .to_string();
    convert_via_libreoffice(input_path, "pdf", "pdf", &out)
}

pub fn html_to_pdf(input_path: &str, output_path: &str) -> Result<String, String> {
    convert_via_libreoffice(input_path, "pdf", "pdf", output_path)
}

pub fn pdf_to_pdfa(input_path: &str, output_path: &str) -> Result<String, String> {
    let ext = file_ext_lower(input_path);
    let pdfa2b_json = r#"{"SelectPdfVersion":{"type":"long","value":"2"}}"#;
    let primary_filter = match ext.as_str() {
        "xls" | "xlsx" | "ods" | "csv" | "tsv" => format!("pdf:calc_pdf_Export:{pdfa2b_json}"),
        "ppt" | "pptx" | "odp" => format!("pdf:impress_pdf_Export:{pdfa2b_json}"),
        "pdf" => format!("pdf:draw_pdf_Export:{pdfa2b_json}"),
        _ => format!("pdf:writer_pdf_Export:{pdfa2b_json}"),
    };

    if let Ok(saved) = convert_via_libreoffice(input_path, &primary_filter, "pdf", output_path) {
        return Ok(saved);
    }

    // Fallback for slimmed LibreOffice without pdfimport: reconstruct visual DOCX, then export PDF/A-2b via Writer
    if ext == "pdf" {
        let visual_html = extract_pdf_visual_html(input_path)?;
        let docx_bytes = build_docx_bytes(&visual_html)?;
        let tmp_docx = std::env::temp_dir().join(format!("ralvah_pdfa_stage_{}.docx", Uuid::new_v4()));
        fs::write(&tmp_docx, &docx_bytes)
            .map_err(|e| format!("Failed to stage temp DOCX for PDF/A: {e}"))?;
        let tmp_docx_str = tmp_docx.to_string_lossy().to_string();
        let writer_pdfa = format!("pdf:writer_pdf_Export:{pdfa2b_json}");
        let res = convert_via_libreoffice(&tmp_docx_str, &writer_pdfa, "pdf", output_path)
            .or_else(|_| convert_via_libreoffice(&tmp_docx_str, "pdf", "pdf", output_path));
        let _ = fs::remove_file(&tmp_docx);
        return res;
    }

    convert_via_libreoffice(input_path, "pdf", "pdf", output_path)
}

fn extract_pdf_page_texts(pdf_path: &str) -> Result<Vec<String>, String> {
    let pdfium = bind_pdfium()?;
    let doc = pdfium
        .load_pdf_from_file(pdf_path, None)
        .map_err(|e| format!("Failed to open PDF '{pdf_path}': {e}"))?;
    let count = doc.pages().len();
    let mut pages = Vec::with_capacity(count as usize);
    for i in 0..count {
        let page = doc
            .pages()
            .get(i)
            .map_err(|e| format!("Failed to read page {}: {e}", i + 1))?;
        let text = page
            .text()
            .map(|t| t.all().replace("\r\n", "\n"))
            .unwrap_or_default();
        pages.push(text);
    }
    Ok(pages)
}

// ---------------------------------------------------------------------------
// Native Rust PDFium Visual Reconstructor (PDF -> styled HTML with tables/imgs)
// ---------------------------------------------------------------------------

#[derive(Clone, Debug)]
struct PdfBox {
    left: f32,
    bottom: f32,
    right: f32,
    top: f32,
}

impl PdfBox {
    fn width(&self) -> f32 {
        (self.right - self.left).max(0.0)
    }
    fn height(&self) -> f32 {
        (self.top - self.bottom).max(0.0)
    }
    fn area(&self) -> f32 {
        self.width() * self.height()
    }
    fn cx(&self) -> f32 {
        (self.left + self.right) * 0.5
    }
    fn cy(&self) -> f32 {
        (self.bottom + self.top) * 0.5
    }
    fn contains_point(&self, x: f32, y: f32, tol: f32) -> bool {
        x >= self.left - tol && x <= self.right + tol && y >= self.bottom - tol && y <= self.top + tol
    }
}

#[derive(Clone, Debug)]
struct PdfRectFill {
    bbox: PdfBox,
    color_hex: String, // e.g. "#0F3373"
}

#[derive(Clone, Debug)]
struct PdfTextSpan {
    text: String,
    bbox: PdfBox,
    font_size: f32,
    font_family: String,
    color_hex: String, // e.g. "#0040D9"
    bg_color_hex: Option<String>,
    bg_rect_idx: Option<usize>,
    bold: bool,
    italic: bool,
}

#[derive(Clone, Debug)]
struct PdfImageBlock {
    bbox: PdfBox,
    data_url: String, // "data:image/png;base64,..."
}

#[derive(Clone, Debug)]
struct CellGroup {
    spans: Vec<PdfTextSpan>,
    left: f32,
    right: f32,
    bg_color_hex: Option<String>,
}

struct VisualRow {
    spans: Vec<PdfTextSpan>,
    cy: f32,
    top: f32,
    max_font_size: f32,
}

struct VisualBlock {
    top_y: f32,
    html: String,
}

fn transformed_object_box(obj: &PdfPageObject<'_>, parent_matrix: PdfMatrix) -> Option<PdfBox> {
    let quad = obj.bounds().ok()?;
    let rect = quad.transform(parent_matrix).to_rect();
    let left = rect.left().value;
    let bottom = rect.bottom().value;
    let right = rect.right().value;
    let top = rect.top().value;
    if !left.is_finite() || !bottom.is_finite() || !right.is_finite() || !top.is_finite() {
        return None;
    }
    Some(PdfBox {
        left: left.min(right),
        bottom: bottom.min(top),
        right: left.max(right),
        top: bottom.max(top),
    })
}

fn is_bold_font(weight: Option<PdfFontWeight>, raw_name: &str, family: &str) -> bool {
    if let Some(w) = weight {
        match w {
            PdfFontWeight::Weight600
            | PdfFontWeight::Weight700Bold
            | PdfFontWeight::Weight800
            | PdfFontWeight::Weight900 => return true,
            PdfFontWeight::Custom(v) if v >= 600 => return true,
            _ => {}
        }
    }
    let combined = format!("{raw_name} {family}").to_lowercase();
    ["bold", "black", "heavy", "semibold", "semi-bold", "demibold", "demi"]
        .iter()
        .any(|kw| combined.contains(kw))
}

fn is_italic_font(is_italic_flag: bool, italic_angle: Option<i32>, raw_name: &str, family: &str) -> bool {
    if is_italic_flag || italic_angle.map(|a| a != 0).unwrap_or(false) {
        return true;
    }
    let combined = format!("{raw_name} {family}").to_lowercase();
    ["italic", "oblique", "slanted"]
        .iter()
        .any(|kw| combined.contains(kw))
}

#[allow(clippy::too_many_arguments)]
fn collect_page_objects(
    doc: &PdfDocument<'_>,
    page_text: Option<&PdfPageText<'_>>,
    obj: &PdfPageObject<'_>,
    parent_matrix: PdfMatrix,
    page_w: f32,
    page_h: f32,
    rects: &mut Vec<PdfRectFill>,
    spans: &mut Vec<PdfTextSpan>,
    images: &mut Vec<PdfImageBlock>,
    depth: usize,
) {
    if depth > 8 {
        return;
    }
    match obj {
        PdfPageObject::XObjectForm(form_obj) => {
            let child_matrix = form_obj
                .matrix()
                .map(|m| m * parent_matrix)
                .unwrap_or(parent_matrix);
            for child in form_obj.iter() {
                collect_page_objects(
                    doc,
                    page_text,
                    &child,
                    child_matrix,
                    page_w,
                    page_h,
                    rects,
                    spans,
                    images,
                    depth + 1,
                );
            }
        }
        PdfPageObject::Path(path_obj) => {
            let fill_mode = path_obj.fill_mode().unwrap_or(PdfPathFillMode::None);
            if fill_mode == PdfPathFillMode::None {
                return;
            }
            let Ok(color) = path_obj.fill_color() else {
                return;
            };
            if color.alpha() <= 24 {
                return;
            }
            let (r, g, b) = (color.red(), color.green(), color.blue());
            if is_near_white(r, g, b) {
                return;
            }
            let Some(bbox) = transformed_object_box(obj, parent_matrix) else {
                return;
            };
            if bbox.width() < 2.0 || bbox.height() < 2.0 {
                return;
            }
            // Ignore giant full-page background rects
            if page_w > 0.0
                && page_h > 0.0
                && bbox.width() >= page_w * 0.96
                && bbox.height() >= page_h * 0.96
            {
                return;
            }
            rects.push(PdfRectFill {
                bbox,
                color_hex: rgb_to_hex(r, g, b),
            });
        }
        PdfPageObject::Text(text_obj) => {
            if !text_obj.is_visible() {
                return;
            }
            let raw_text = page_text
                .map(|pt| pt.for_object(text_obj))
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| text_obj.text());
            if raw_text.trim().is_empty() {
                return;
            }
            let Some(bbox) = transformed_object_box(obj, parent_matrix) else {
                return;
            };
            let color_hex = match text_obj.fill_color() {
                Ok(c) if c.alpha() > 16 => rgb_to_hex(c.red(), c.green(), c.blue()),
                _ => "#111111".to_string(),
            };
            let base_sz = text_obj.unscaled_font_size().value.abs();
            let scaled_sz = text_obj.scaled_font_size().value.abs();
            let parent_vscale = (parent_matrix.c().powi(2) + parent_matrix.d().powi(2)).sqrt();
            let raw_sz = if scaled_sz > 0.5 { scaled_sz } else { base_sz };
            let font_size = (raw_sz * if parent_vscale > 0.01 { parent_vscale } else { 1.0 })
                .clamp(6.0, 144.0);

            let font = text_obj.font();
            let raw_name = font.name();
            let family = font.family();
            let bold = is_bold_font(font.weight().ok(), &raw_name, &family);
            let italic = is_italic_font(
                font.is_italic(),
                font.italic_angle().ok(),
                &raw_name,
                &family,
            );
            let font_family = clean_pdf_font_family(if !raw_name.is_empty() {
                &raw_name
            } else {
                &family
            });

            spans.push(PdfTextSpan {
                text: raw_text.replace(['\r', '\n'], " "),
                bbox,
                font_size,
                font_family,
                color_hex,
                bg_color_hex: None,
                bg_rect_idx: None,
                bold,
                italic,
            });
        }
        PdfPageObject::Image(img_obj) => {
            let Some(bbox) = transformed_object_box(obj, parent_matrix) else {
                return;
            };
            if bbox.width() < 2.0 || bbox.height() < 2.0 {
                return;
            }
            let dyn_img = match img_obj
                .get_processed_image(doc)
                .or_else(|_| img_obj.get_raw_image())
            {
                Ok(img) => img,
                Err(_) => return,
            };
            if dyn_img.width() == 0 || dyn_img.height() == 0 {
                return;
            }
            let mut png_bytes = Vec::new();
            if dyn_img
                .write_to(&mut Cursor::new(&mut png_bytes), ImageFormat::Png)
                .is_err()
                || png_bytes.is_empty()
            {
                return;
            }
            let data_url = format!("data:image/png;base64,{}", BASE64.encode(&png_bytes));
            images.push(PdfImageBlock { bbox, data_url });
        }
        _ => {}
    }
}

fn compute_median_font_size(spans: &[PdfTextSpan]) -> f32 {
    if spans.is_empty() {
        return 12.0;
    }
    let mut weighted: Vec<(f32, usize)> = spans
        .iter()
        .map(|s| ((s.font_size * 2.0).round() / 2.0, s.text.chars().count().max(1)))
        .collect();
    weighted.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    let total: usize = weighted.iter().map(|(_, w)| *w).sum();
    let mid = total / 2;
    let mut acc = 0usize;
    for (sz, w) in weighted {
        acc += w;
        if acc >= mid {
            return sz;
        }
    }
    12.0
}

fn render_styled_span_html(span: &PdfTextSpan, include_bg_mark: bool) -> String {
    let mut styles = Vec::new();
    styles.push(format!("color:{}", span.color_hex));
    styles.push(format!("font-size:{}", format_pt(span.font_size)));
    if !span.font_family.is_empty() {
        styles.push(format!("font-family:{}", escape_html(&span.font_family)));
    }
    let mut out = format!(
        r#"<span style="{};">{}</span>"#,
        styles.join("; "),
        escape_html(&span.text)
    );
    if include_bg_mark {
        if let Some(ref bg) = span.bg_color_hex {
            out = format!(
                r#"<mark data-color="{bg}" style="background-color:{bg};">{out}</mark>"#
            );
        }
    }
    if span.italic {
        out = format!("<em>{out}</em>");
    }
    if span.bold {
        out = format!("<strong>{out}</strong>");
    }
    out
}

fn render_span_sequence_html(spans: &[PdfTextSpan], cell_bg: Option<&str>) -> String {
    let mut out = String::new();
    for (i, span) in spans.iter().enumerate() {
        if i > 0 {
            let prev = &spans[i - 1];
            let gap = span.bbox.left - prev.bbox.right;
            let ref_sz = prev.font_size.min(span.font_size).max(6.0);
            let prev_ends_ws = prev.text.chars().last().map(|c| c.is_whitespace()).unwrap_or(false);
            let cur_starts_ws = span.text.chars().next().map(|c| c.is_whitespace()).unwrap_or(false);
            if gap > ref_sz * 0.15 && !prev_ends_ws && !cur_starts_ws {
                out.push(' ');
            }
        }
        let include_bg_mark = match (cell_bg, span.bg_color_hex.as_deref()) {
            (Some(cb), Some(sb)) => !cb.eq_ignore_ascii_case(sb),
            (None, Some(_)) => true,
            _ => false,
        };
        out.push_str(&render_styled_span_html(span, include_bg_mark));
    }
    out
}

fn detect_row_alignment(spans: &[PdfTextSpan], page_w: f32) -> &'static str {
    if spans.is_empty() || page_w <= 10.0 {
        return "left";
    }
    let left = spans
        .iter()
        .map(|s| s.bbox.left)
        .fold(f32::INFINITY, f32::min);
    let right = spans
        .iter()
        .map(|s| s.bbox.right)
        .fold(f32::NEG_INFINITY, f32::max);
    let width = (right - left).max(0.0);
    if width >= page_w * 0.80 {
        return "left";
    }
    let mid = (left + right) * 0.5;
    let left_margin = left;
    let right_margin = page_w - right;
    if (mid - page_w * 0.5).abs() <= page_w * 0.06
        && left_margin > page_w * 0.12
        && right_margin > page_w * 0.12
    {
        "center"
    } else if left_margin > page_w * 0.35 && right_margin < page_w * 0.18 {
        "right"
    } else {
        "left"
    }
}

fn split_row_into_cells(row: &VisualRow) -> (Vec<CellGroup>, bool) {
    let distinct_rects: HashSet<usize> = row.spans.iter().filter_map(|s| s.bg_rect_idx).collect();
    if distinct_rects.len() >= 2 {
        let mut cells: Vec<CellGroup> = Vec::new();
        for span in &row.spans {
            let start_new = match cells.last() {
                None => true,
                Some(prev_cell) => {
                    let prev_idx = prev_cell.spans.last().and_then(|s| s.bg_rect_idx);
                    prev_idx != span.bg_rect_idx
                }
            };
            if start_new {
                cells.push(CellGroup {
                    spans: vec![span.clone()],
                    left: span.bbox.left,
                    right: span.bbox.right,
                    bg_color_hex: span.bg_color_hex.clone(),
                });
            } else if let Some(c) = cells.last_mut() {
                c.left = c.left.min(span.bbox.left);
                c.right = c.right.max(span.bbox.right);
                c.spans.push(span.clone());
            }
        }
        return (cells, true);
    }

    let mut cells: Vec<CellGroup> = Vec::new();
    let gap_threshold = (row.max_font_size * 1.4).max(12.0);
    for span in &row.spans {
        let start_new = match cells.last() {
            None => true,
            Some(prev_cell) => (span.bbox.left - prev_cell.right) > gap_threshold,
        };
        if start_new {
            cells.push(CellGroup {
                spans: vec![span.clone()],
                left: span.bbox.left,
                right: span.bbox.right,
                bg_color_hex: span.bg_color_hex.clone(),
            });
        } else if let Some(c) = cells.last_mut() {
            c.left = c.left.min(span.bbox.left);
            c.right = c.right.max(span.bbox.right);
            if c.bg_color_hex != span.bg_color_hex {
                c.bg_color_hex = None;
            }
            c.spans.push(span.clone());
        }
    }
    (cells, false)
}

fn rows_share_column_alignment(a: &[CellGroup], b: &[CellGroup]) -> bool {
    if a.len() < 2 || b.len() < 2 {
        return false;
    }
    let mut aligned = 0usize;
    for ca in a {
        let hits = b.iter().any(|cb| {
            (ca.left - cb.left).abs() <= 28.0
                || (ca.left < cb.right && ca.right > cb.left)
        });
        if hits {
            aligned += 1;
        }
    }
    aligned >= 2
}

fn render_table_cells_html(table_rows: &[Vec<CellGroup>]) -> String {
    let first_is_header = if let Some(first) = table_rows.first() {
        let first_bg = first.iter().find_map(|c| c.bg_color_hex.as_deref());
        let second_bg = table_rows
            .get(1)
            .and_then(|r| r.iter().find_map(|c| c.bg_color_hex.as_deref()));
        let all_bold = first
            .iter()
            .flat_map(|c| c.spans.iter())
            .all(|s| s.bold);
        (first_bg.is_some() && first_bg != second_bg) || (table_rows.len() >= 2 && all_bold)
    } else {
        false
    };

    let mut out = String::from("<table><tbody>\n");
    for (ri, row) in table_rows.iter().enumerate() {
        let tag = if ri == 0 && first_is_header { "th" } else { "td" };
        out.push_str("<tr>");
        for cell in row {
            let mut styles = Vec::new();
            if let Some(ref bg) = cell.bg_color_hex {
                styles.push(format!("background-color:{bg}"));
            }
            if let Some(first_span) = cell.spans.first() {
                if cell
                    .spans
                    .iter()
                    .all(|s| s.color_hex.eq_ignore_ascii_case(&first_span.color_hex))
                {
                    styles.push(format!("color:{}", first_span.color_hex));
                }
            }
            let style_attr = if styles.is_empty() {
                String::new()
            } else {
                format!(r#" style="{};""#, styles.join("; "))
            };
            let inner = render_span_sequence_html(&cell.spans, cell.bg_color_hex.as_deref());
            out.push_str(&format!("<{tag}{style_attr}>{inner}</{tag}>"));
        }
        out.push_str("</tr>\n");
    }
    out.push_str("</tbody></table>\n");
    out
}

fn render_single_row_block(row: &VisualRow, page_w: f32, median_sz: f32) -> VisualBlock {
    // Check if the entire row sits inside a single non-white filled rectangle (banner / callout).
    let single_rect_idx = row
        .spans
        .first()
        .and_then(|s| s.bg_rect_idx)
        .filter(|idx| row.spans.iter().all(|s| s.bg_rect_idx == Some(*idx)));
    if single_rect_idx.is_some() {
        if let Some(bg) = row.spans.first().and_then(|s| s.bg_color_hex.as_deref()) {
            let align = detect_row_alignment(&row.spans, page_w);
            let mut cell_styles = vec![format!("background-color:{bg}")];
            if align != "left" {
                cell_styles.push(format!("text-align:{align}"));
            }
            if let Some(first_span) = row.spans.first() {
                if row
                    .spans
                    .iter()
                    .all(|s| s.color_hex.eq_ignore_ascii_case(&first_span.color_hex))
                {
                    cell_styles.push(format!("color:{}", first_span.color_hex));
                }
            }
            let inner = render_span_sequence_html(&row.spans, Some(bg));
            let html = format!(
                "<table><tbody>\n<tr><td style=\"{};\">{inner}</td></tr>\n</tbody></table>\n",
                cell_styles.join("; ")
            );
            return VisualBlock {
                top_y: row.top,
                html,
            };
        }
    }

    let tag = if row.max_font_size >= median_sz * 1.6 {
        "h1"
    } else if row.max_font_size >= median_sz * 1.35 {
        "h2"
    } else if row.max_font_size >= median_sz * 1.25 {
        "h3"
    } else {
        "p"
    };
    let align = detect_row_alignment(&row.spans, page_w);
    let style_attr = if align != "left" {
        format!(r#" style="text-align:{align};""#)
    } else {
        String::new()
    };
    let inner = render_span_sequence_html(&row.spans, None);
    VisualBlock {
        top_y: row.top,
        html: format!("<{tag}{style_attr}>{inner}</{tag}>\n"),
    }
}

pub fn extract_pdf_visual_html(pdf_path: &str) -> Result<String, String> {
    let pdfium = bind_pdfium()?;
    let doc = pdfium
        .load_pdf_from_file(pdf_path, None)
        .map_err(|e| format!("Failed to open PDF '{pdf_path}': {e}"))?;
    let count = doc.pages().len();
    let mut page_htmls: Vec<String> = Vec::with_capacity(count as usize);

    for page_idx in 0..count {
        let page = doc
            .pages()
            .get(page_idx)
            .map_err(|e| format!("Failed to read page {}: {e}", page_idx + 1))?;
        let page_w = page.width().value.max(1.0);
        let page_h = page.height().value.max(1.0);
        let page_text = page.text().ok();

        let mut rects: Vec<PdfRectFill> = Vec::new();
        let mut spans: Vec<PdfTextSpan> = Vec::new();
        let mut images: Vec<PdfImageBlock> = Vec::new();

        for obj in page.objects().iter() {
            collect_page_objects(
                &doc,
                page_text.as_ref(),
                &obj,
                PdfMatrix::IDENTITY,
                page_w,
                page_h,
                &mut rects,
                &mut spans,
                &mut images,
                0,
            );
        }

        // 1. Match each text span against smallest enclosing non-white filled rectangle.
        for span in &mut spans {
            let cx = span.bbox.cx();
            let cy = span.bbox.cy();
            let mut best: Option<(usize, f32)> = None;
            for (idx, rect) in rects.iter().enumerate() {
                if rect.bbox.height() >= span.font_size * 0.5
                    && rect.bbox.contains_point(cx, cy, 1.5)
                {
                    let area = rect.bbox.area();
                    if best.map(|(_, a)| area < a).unwrap_or(true) {
                        best = Some((idx, area));
                    }
                }
            }
            if let Some((idx, _)) = best {
                span.bg_rect_idx = Some(idx);
                span.bg_color_hex = Some(rects[idx].color_hex.clone());
            }
        }

        // 2. Sort spans top-to-bottom (descending PDF y) and group into horizontal rows.
        spans.sort_by(|a, b| {
            b.bbox
                .cy()
                .partial_cmp(&a.bbox.cy())
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| {
                    a.bbox
                        .left
                        .partial_cmp(&b.bbox.left)
                        .unwrap_or(std::cmp::Ordering::Equal)
                })
        });

        let median_sz = compute_median_font_size(&spans);

        let mut rows: Vec<VisualRow> = Vec::new();
        for span in spans {
            let cy = span.bbox.cy();
            let joined = if let Some(last) = rows.last_mut() {
                let tol = last.max_font_size.max(span.font_size) * 0.65;
                if (last.cy - cy).abs() <= tol {
                    let n = last.spans.len() as f32;
                    last.cy = (last.cy * n + cy) / (n + 1.0);
                    last.top = last.top.max(span.bbox.top);
                    last.max_font_size = last.max_font_size.max(span.font_size);
                    last.spans.push(span.clone());
                    true
                } else {
                    false
                }
            } else {
                false
            };
            if !joined {
                rows.push(VisualRow {
                    top: span.bbox.top,
                    cy,
                    max_font_size: span.font_size,
                    spans: vec![span],
                });
            }
        }
        for row in &mut rows {
            row.spans.sort_by(|a, b| {
                a.bbox
                    .left
                    .partial_cmp(&b.bbox.left)
                    .unwrap_or(std::cmp::Ordering::Equal)
            });
        }

        // 3. Detect table blocks vs single rows (headings, paragraphs, colored banners).
        let row_cells: Vec<(Vec<CellGroup>, bool)> =
            rows.iter().map(split_row_into_cells).collect();

        let mut blocks: Vec<VisualBlock> = Vec::new();
        let mut i = 0usize;
        while i < rows.len() {
            let (ref cells_i, rect_celled_i) = row_cells[i];
            if cells_i.len() >= 2 {
                let mut end = i + 1;
                while end < rows.len() {
                    let (ref cells_e, rect_celled_e) = row_cells[end];
                    let prev_cells = &row_cells[end - 1].0;
                    if cells_e.len() >= 2
                        && (rect_celled_e
                            || row_cells[end - 1].1
                            || rows_share_column_alignment(prev_cells, cells_e))
                    {
                        end += 1;
                    } else {
                        break;
                    }
                }
                if end - i >= 2 || rect_celled_i {
                    let tbl_slice: Vec<Vec<CellGroup>> =
                        row_cells[i..end].iter().map(|(c, _)| c.clone()).collect();
                    blocks.push(VisualBlock {
                        top_y: rows[i].top,
                        html: render_table_cells_html(&tbl_slice),
                    });
                    i = end;
                    continue;
                }
            }
            blocks.push(render_single_row_block(&rows[i], page_w, median_sz));
            i += 1;
        }

        // 4. Interleave embedded images at their vertical reading position.
        for img in images {
            blocks.push(VisualBlock {
                top_y: img.bbox.top,
                html: format!(
                    "<p><img src=\"{}\" style=\"max-width:100%; height:auto;\" /></p>\n",
                    escape_html(&img.data_url)
                ),
            });
        }

        blocks.sort_by(|a, b| {
            b.top_y
                .partial_cmp(&a.top_y)
                .unwrap_or(std::cmp::Ordering::Equal)
        });

        let mut p_html = String::new();
        for blk in blocks {
            p_html.push_str(&blk.html);
        }
        if p_html.trim().is_empty() {
            // Fallback to raw PDFium text if page had no inspectable objects
            if let Some(pt) = page_text {
                let fallback = pt.all().replace("\r\n", "\n");
                if !fallback.trim().is_empty() {
                    p_html = plain_text_to_html(&fallback);
                }
            }
        }
        page_htmls.push(p_html);
    }

    let joined = page_htmls.join("<hr data-page-break=\"true\" />\n");
    if joined.trim().is_empty() {
        Ok("<p></p>".to_string())
    } else {
        Ok(joined)
    }
}

pub fn convert_pdf_for_edit(
    pdf_path: &str,
    target_format: &str,
    output_path: Option<&str>,
) -> Result<String, String> {
    let fmt = target_format.trim().trim_start_matches('.').to_lowercase();
    let out = output_path
        .map(PathBuf::from)
        .unwrap_or_else(|| Path::new(pdf_path).with_extension(&fmt))
        .to_string_lossy()
        .to_string();

    match fmt.as_str() {
        "txt" => {
            let pages = extract_pdf_page_texts(pdf_path)?;
            let joined = pages.join("\n\n--- Page Break ---\n\n");
            write_bytes_atomic(&out, joined.as_bytes())
        }
        "md" | "markdown" => {
            let pages = extract_pdf_page_texts(pdf_path)?;
            let md = pages
                .iter()
                .enumerate()
                .map(|(i, t)| format!("## Page {}\n\n{}", i + 1, t.trim()))
                .collect::<Vec<_>>()
                .join("\n\n");
            write_bytes_atomic(&out, md.as_bytes())
        }
        "html" | "htm" => {
            let body_html = extract_pdf_visual_html(pdf_path)?;
            let doc_html = format!(
                "<!DOCTYPE html>\n<html lang=\"es\">\n<head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Converted PDF</title><style>body{{font-family:Arial,sans-serif;line-height:1.4;margin:24px;color:#111;}}table{{border-collapse:collapse;width:100%;margin:8px 0;}}th,td{{border:1px solid #cbd5e1;padding:6px 8px;vertical-align:top;}}hr[data-page-break=\"true\"]{{border:0;border-top:2px dashed #94a3b8;margin:24px 0;page-break-after:always;}}img{{max-width:100%;height:auto;}}</style></head>\n<body>\n{body_html}\n</body>\n</html>\n"
            );
            write_bytes_atomic(&out, doc_html.as_bytes())
        }
        "docx" => {
            let visual_html = extract_pdf_visual_html(pdf_path)?;
            let bytes = build_docx_bytes(&visual_html)?;
            write_bytes_atomic(&out, &bytes)
        }
        "odt" => {
            // Reconstruct visual DOCX natively (preserves colors, shading, tables, images), then convert DOCX -> ODT
            let visual_html = extract_pdf_visual_html(pdf_path)?;
            let docx_bytes = build_docx_bytes(&visual_html)?;
            let tmp_docx = std::env::temp_dir().join(format!("ralvah_odt_stage_{}.docx", Uuid::new_v4()));
            fs::write(&tmp_docx, &docx_bytes)
                .map_err(|e| format!("Failed to stage temp DOCX for ODT: {e}"))?;
            let res = convert_via_libreoffice(&tmp_docx.to_string_lossy(), "odt", "odt", &out);
            let _ = fs::remove_file(&tmp_docx);
            res.map_err(|e| format!("PDF to ODT conversion failed: {e}"))
        }
        "xlsx" => {
            let pages = extract_pdf_page_texts(pdf_path)?;
            let col_re = Regex::new(r"\s{2,}|\t+").unwrap();
            let mut sheets = Vec::with_capacity(pages.len());
            for (i, ptext) in pages.iter().enumerate() {
                let rows: Vec<Vec<String>> = ptext
                    .lines()
                    .map(str::trim)
                    .filter(|l| !l.is_empty())
                    .map(|l| col_re.split(l).map(|c| c.trim().to_string()).collect())
                    .collect();
                sheets.push(SheetData {
                    name: format!("Page {}", i + 1),
                    rows,
                });
            }
            let bytes = build_xlsx_bytes(&sheets)?;
            write_bytes_atomic(&out, &bytes)
        }
        "pptx" => {
            let pages = extract_pdf_page_texts(pdf_path)?;
            let slides: Vec<SlideData> = pages
                .iter()
                .enumerate()
                .map(|(i, ptext)| {
                    let lines: Vec<&str> = ptext
                        .lines()
                        .map(str::trim)
                        .filter(|l| !l.is_empty())
                        .collect();
                    let (title, body) = if let Some((first, rest)) = lines.split_first() {
                        (first.to_string(), rest.join("\n"))
                    } else {
                        (format!("Slide {}", i + 1), String::new())
                    };
                    SlideData {
                        index: i + 1,
                        title,
                        body,
                    }
                })
                .collect();
            let bytes = build_pptx_bytes(&slides)?;
            write_bytes_atomic(&out, &bytes)
        }
        other => Err(format!("Unsupported target format '{other}' for convert_pdf_for_edit")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pdf_ops::create_sample_pdf;

    fn temp_dir() -> PathBuf {
        let d = std::env::temp_dir().join(format!("alvahpdf_office_test_{}", Uuid::new_v4()));
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn test_txt_md_html_roundtrips() {
        let d = temp_dir();

        // TXT
        let txt_path = d.join("note.txt");
        let txt_doc = EditableDocument::RichText {
            format: "txt".into(),
            html: "<p>Hello</p><p>World</p>".into(),
            plain_text: "Hello\n\nWorld".into(),
        };
        save_editable_document(&txt_path.to_string_lossy(), &txt_doc).unwrap();
        let loaded_txt = load_editable_document(&txt_path.to_string_lossy()).unwrap();
        match loaded_txt {
            EditableDocument::RichText { plain_text, html, .. } => {
                assert!(plain_text.contains("Hello"));
                assert!(html.contains("<p>Hello</p>"));
            }
            _ => panic!("Expected RichText"),
        }

        // MD
        let md_path = d.join("doc.md");
        fs::write(&md_path, "# Title\n\nSome **bold** and *italic* text.\n\n- Item A\n- Item B\n")
            .unwrap();
        let loaded_md = load_editable_document(&md_path.to_string_lossy()).unwrap();
        match &loaded_md {
            EditableDocument::RichText { html, .. } => {
                assert!(html.contains("<h1>Title</h1>"));
                assert!(html.contains("<strong>bold</strong>"));
                assert!(html.contains("<em>italic</em>"));
                assert!(html.contains("<li>Item A</li>"));
            }
            _ => panic!("Expected RichText"),
        }
        let md_out = d.join("doc_out.md");
        save_editable_document(&md_out.to_string_lossy(), &loaded_md).unwrap();
        let md_saved = fs::read_to_string(&md_out).unwrap();
        assert!(md_saved.contains("# Title"));
        assert!(md_saved.contains("**bold**"));

        // HTML (verify <script> stripped on load)
        let html_path = d.join("page.html");
        fs::write(
            &html_path,
            "<html><body><script>alert(1)</script><p>Safe content</p></body></html>",
        )
        .unwrap();
        let loaded_html = load_editable_document(&html_path.to_string_lossy()).unwrap();
        match &loaded_html {
            EditableDocument::RichText { html, .. } => {
                assert!(!html.contains("<script"));
                assert!(html.contains("Safe content"));
            }
            _ => panic!("Expected RichText"),
        }
        let html_out = d.join("page_out.html");
        save_editable_document(&html_out.to_string_lossy(), &loaded_html).unwrap();
        assert!(fs::read_to_string(&html_out).unwrap().contains("<!DOCTYPE html>"));

        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn test_docx_roundtrip_headings_bold_list_table() {
        let d = temp_dir();
        let docx_path = d.join("rich.docx");
        let original_html = "<h1>Report</h1><p>This is <strong>bold</strong> and <em>italic</em> and <u>under</u>.</p><ul><li>First</li><li>Second</li></ul><table><tr><th>Name</th><th>Score</th></tr><tr><td>Ana</td><td>98</td></tr></table>";

        let doc = EditableDocument::RichText {
            format: "docx".into(),
            html: original_html.into(),
            plain_text: String::new(),
        };
        save_editable_document(&docx_path.to_string_lossy(), &doc).unwrap();
        let loaded = load_editable_document(&docx_path.to_string_lossy()).unwrap();
        match loaded {
            EditableDocument::RichText { html, plain_text, .. } => {
                assert!(html.contains("<h1>Report</h1>"), "got: {html}");
                assert!(html.contains("<strong>bold</strong>"), "got: {html}");
                assert!(html.contains("<em>italic</em>"), "got: {html}");
                assert!(html.contains("<u>under</u>"), "got: {html}");
                assert!(html.contains("<li>First</li>"), "got: {html}");
                assert!(html.contains("<table>"), "got: {html}");
                assert!(html.contains("Ana") && html.contains("98"), "got: {html}");
                assert!(plain_text.contains("Report"));
            }
            _ => panic!("Expected RichText"),
        }

        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn test_xlsx_and_csv_roundtrips() {
        let d = temp_dir();
        let sheets = vec![
            SheetData {
                name: "Sales".into(),
                rows: vec![
                    vec!["Item".into(), "Qty".into(), "Code".into()],
                    vec!["Widget".into(), "42".into(), "00123".into()],
                ],
            },
            SheetData {
                name: "Summary".into(),
                rows: vec![vec!["Total".into(), "42.5".into()]],
            },
        ];
        let xlsx_path = d.join("data.xlsx");
        save_editable_document(
            &xlsx_path.to_string_lossy(),
            &EditableDocument::Spreadsheet {
                format: "xlsx".into(),
                sheets: sheets.clone(),
            },
        )
        .unwrap();

        let loaded_xlsx = load_editable_document(&xlsx_path.to_string_lossy()).unwrap();
        match loaded_xlsx {
            EditableDocument::Spreadsheet { sheets: s, .. } => {
                assert_eq!(s.len(), 2);
                assert_eq!(s[0].name, "Sales");
                assert_eq!(s[0].rows[1][1], "42");
                assert_eq!(s[0].rows[1][2], "00123"); // leading zero preserved as string
                assert_eq!(s[1].rows[0][1], "42.5");
            }
            _ => panic!("Expected Spreadsheet"),
        }

        let csv_path = d.join("data.csv");
        save_editable_document(
            &csv_path.to_string_lossy(),
            &EditableDocument::Spreadsheet {
                format: "csv".into(),
                sheets: vec![sheets[0].clone()],
            },
        )
        .unwrap();
        let loaded_csv = load_editable_document(&csv_path.to_string_lossy()).unwrap();
        match loaded_csv {
            EditableDocument::Spreadsheet { sheets: s, .. } => {
                assert_eq!(s.len(), 1);
                assert_eq!(s[0].rows[1][0], "Widget");
                assert_eq!(s[0].rows[1][1], "42");
            }
            _ => panic!("Expected Spreadsheet"),
        }

        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn test_pptx_roundtrip_multiple_slides() {
        let d = temp_dir();
        let pptx_path = d.join("deck.pptx");
        let slides = vec![
            SlideData {
                index: 1,
                title: "Welcome".into(),
                body: "First line\nSecond line".into(),
            },
            SlideData {
                index: 2,
                title: "Results".into(),
                body: "Revenue grew 35%".into(),
            },
        ];
        save_editable_document(
            &pptx_path.to_string_lossy(),
            &EditableDocument::Presentation {
                format: "pptx".into(),
                slides: slides.clone(),
            },
        )
        .unwrap();
        let loaded = load_editable_document(&pptx_path.to_string_lossy()).unwrap();
        match loaded {
            EditableDocument::Presentation { slides: s, .. } => {
                assert_eq!(s.len(), 2);
                assert_eq!(s[0].title, "Welcome");
                assert!(s[0].body.contains("First line"));
                assert_eq!(s[1].title, "Results");
                assert!(s[1].body.contains("35%"));
            }
            _ => panic!("Expected Presentation"),
        }

        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn test_convert_pdf_for_edit_txt_and_docx() {
        let d = temp_dir();
        let pdf = d.join("sample.pdf");
        create_sample_pdf(&pdf, &["Chapter One\nHello PDF Edit", "Chapter Two\nPage two body"]);

        let txt_out = d.join("sample.txt");
        convert_pdf_for_edit(&pdf.to_string_lossy(), "txt", Some(&txt_out.to_string_lossy()))
            .unwrap();
        let txt_content = fs::read_to_string(&txt_out).unwrap();
        assert!(txt_content.contains("Hello PDF Edit"));
        assert!(txt_content.contains("Page two body"));

        let docx_out = d.join("sample.docx");
        convert_pdf_for_edit(&pdf.to_string_lossy(), "docx", Some(&docx_out.to_string_lossy()))
            .unwrap();
        let loaded_docx = load_editable_document(&docx_out.to_string_lossy()).unwrap();
        match loaded_docx {
            EditableDocument::RichText { plain_text, .. } => {
                assert!(plain_text.contains("Hello PDF Edit"));
            }
            _ => panic!("Expected RichText from converted DOCX"),
        }

        let xlsx_out = d.join("sample.xlsx");
        convert_pdf_for_edit(&pdf.to_string_lossy(), "xlsx", Some(&xlsx_out.to_string_lossy()))
            .unwrap();
        let loaded_xlsx = load_editable_document(&xlsx_out.to_string_lossy()).unwrap();
        assert!(matches!(loaded_xlsx, EditableDocument::Spreadsheet { .. }));

        let pptx_out = d.join("sample.pptx");
        convert_pdf_for_edit(&pdf.to_string_lossy(), "pptx", Some(&pptx_out.to_string_lossy()))
            .unwrap();
        let loaded_pptx = load_editable_document(&pptx_out.to_string_lossy()).unwrap();
        match loaded_pptx {
            EditableDocument::Presentation { slides, .. } => {
                assert_eq!(slides.len(), 2);
                assert!(slides[0].title.contains("Chapter One"));
            }
            _ => panic!("Expected Presentation from converted PPTX"),
        }

        let _ = fs::remove_dir_all(&d);
    }

    fn contains_hex_near(haystack: &str, target: (u8, u8, u8), tol: i16) -> bool {
        let re = Regex::new(r"#([0-9A-Fa-f]{6})").unwrap();
        for cap in re.captures_iter(haystack) {
            let h = &cap[1];
            let r = u8::from_str_radix(&h[0..2], 16).unwrap() as i16;
            let g = u8::from_str_radix(&h[2..4], 16).unwrap() as i16;
            let b = u8::from_str_radix(&h[4..6], 16).unwrap() as i16;
            if (r - target.0 as i16).abs() <= tol
                && (g - target.1 as i16).abs() <= tol
                && (b - target.2 as i16).abs() <= tol
            {
                return true;
            }
        }
        false
    }

    fn build_rich_synthetic_pdf(path: &Path) {
        use lopdf::content::{Content, Operation};
        use lopdf::{dictionary, Document, Object, Stream};

        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();

        let font_regular = doc.add_object(dictionary! {
            "Type" => "Font",
            "Subtype" => "Type1",
            "BaseFont" => "Helvetica",
        });
        let font_bold = doc.add_object(dictionary! {
            "Type" => "Font",
            "Subtype" => "Type1",
            "BaseFont" => "Helvetica-Bold",
        });

        // Create a 40x24 colorful RGB image XObject
        let w: u32 = 40;
        let h: u32 = 24;
        let mut rgb_bytes = Vec::with_capacity((w * h * 3) as usize);
        for y in 0..h {
            for x in 0..w {
                let r = ((x * 255) / w) as u8;
                let g = ((y * 255) / h) as u8;
                let b = 180u8;
                rgb_bytes.extend_from_slice(&[r, g, b]);
            }
        }
        let img_stream = Stream::new(
            dictionary! {
                "Type" => "XObject",
                "Subtype" => "Image",
                "Width" => w as i64,
                "Height" => h as i64,
                "ColorSpace" => "DeviceRGB",
                "BitsPerComponent" => 8,
            },
            rgb_bytes,
        );
        let img_id = doc.add_object(img_stream);

        let resources_id = doc.add_object(dictionary! {
            "Font" => dictionary! {
                "F1" => font_regular,
                "F2" => font_bold,
            },
            "XObject" => dictionary! {
                "Im1" => img_id,
            },
        });

        let ops = vec![
            // Large blue heading (0, 0.25, 0.85) -> ~(0, 64, 217) #0040D9
            Operation::new("BT", vec![]),
            Operation::new("rg", vec![0.0.into(), 0.25.into(), 0.85.into()]),
            Operation::new("Tf", vec!["F2".into(), 24.into()]),
            Operation::new("Td", vec![72.into(), 720.into()]),
            Operation::new("Tj", vec![Object::string_literal("Project Report")]),
            Operation::new("ET", vec![]),
            // Red body text (0.85, 0.1, 0.1) -> ~(217, 26, 26) #D91A1A
            Operation::new("BT", vec![]),
            Operation::new("rg", vec![0.85.into(), 0.1.into(), 0.1.into()]),
            Operation::new("Tf", vec!["F1".into(), 12.into()]),
            Operation::new("Td", vec![72.into(), 680.into()]),
            Operation::new("Tj", vec![Object::string_literal("Critical status update in red.")]),
            Operation::new("ET", vec![]),
            // Solid dark-blue banner rectangle (0.06, 0.20, 0.45) -> ~(15, 51, 115) #0F3373
            Operation::new("q", vec![]),
            Operation::new("rg", vec![0.06.into(), 0.20.into(), 0.45.into()]),
            Operation::new("re", vec![72.into(), 620.into(), 468.into(), 28.into()]),
            Operation::new("f", vec![]),
            Operation::new("Q", vec![]),
            // White text inside banner
            Operation::new("BT", vec![]),
            Operation::new("rg", vec![1.0.into(), 1.0.into(), 1.0.into()]),
            Operation::new("Tf", vec!["F2".into(), 13.into()]),
            Operation::new("Td", vec![82.into(), 629.into()]),
            Operation::new("Tj", vec![Object::string_literal("Executive Summary Banner")]),
            Operation::new("ET", vec![]),
            // Embedded image XObject placed at (72, 500) scaled to 160x96 pt
            Operation::new("q", vec![]),
            Operation::new(
                "cm",
                vec![
                    160.into(),
                    0.into(),
                    0.into(),
                    96.into(),
                    72.into(),
                    500.into(),
                ],
            ),
            Operation::new("Do", vec!["Im1".into()]),
            Operation::new("Q", vec![]),
        ];

        let content_bytes = Content { operations: ops }.encode().unwrap();
        let content_id = doc.add_object(Stream::new(dictionary! {}, content_bytes));
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "Resources" => resources_id,
            "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
            "Contents" => content_id,
        });
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Kids" => vec![page_id.into()],
                "Count" => 1,
            }),
        );
        let catalog_id = doc.add_object(dictionary! {
            "Type" => "Catalog",
            "Pages" => pages_id,
        });
        doc.trailer.set("Root", catalog_id);
        doc.compress();
        doc.save(path).unwrap();
    }

    #[test]
    fn test_pdf_to_docx_preserves_colors_shading_fonts_and_images() {
        let d = temp_dir();
        let pdf_path = d.join("rich_visual.pdf");
        build_rich_synthetic_pdf(&pdf_path);

        let docx_out = d.join("rich_visual.docx");
        convert_pdf_for_edit(
            &pdf_path.to_string_lossy(),
            "docx",
            Some(&docx_out.to_string_lossy()),
        )
        .unwrap();

        let loaded = load_editable_document(&docx_out.to_string_lossy()).unwrap();
        let html = match &loaded {
            EditableDocument::RichText { html, plain_text, .. } => {
                assert!(plain_text.contains("Project Report"), "plain: {plain_text}");
                assert!(plain_text.contains("Critical status update"), "plain: {plain_text}");
                assert!(plain_text.contains("Executive Summary Banner"), "plain: {plain_text}");
                html.clone()
            }
            _ => panic!("Expected RichText from converted DOCX"),
        };

        assert!(
            contains_hex_near(&html, (0, 64, 217), 3),
            "expected blue heading color in HTML: {html}"
        );
        assert!(
            contains_hex_near(&html, (217, 26, 26), 3),
            "expected red body color in HTML: {html}"
        );
        assert!(
            html.contains("background-color:#") && contains_hex_near(&html, (15, 51, 115), 3),
            "expected dark-blue banner background shading in HTML: {html}"
        );
        assert!(
            html.contains("font-size:24pt") && html.contains("font-size:12pt"),
            "expected font sizes in pt in HTML: {html}"
        );
        assert!(
            html.contains(r#"<img src="data:image/png;base64,"#),
            "expected embedded PNG data URL image in HTML: {html}"
        );

        // Save -> load roundtrip confirming styles, shading, fonts, and inline image all survive!
        let docx_rt = d.join("rich_visual_rt.docx");
        save_editable_document(&docx_rt.to_string_lossy(), &loaded).unwrap();
        let reloaded = load_editable_document(&docx_rt.to_string_lossy()).unwrap();
        let rt_html = match reloaded {
            EditableDocument::RichText { html, .. } => html,
            _ => panic!("Expected RichText from roundtripped DOCX"),
        };

        assert!(
            contains_hex_near(&rt_html, (0, 64, 217), 3),
            "roundtrip lost blue color: {rt_html}"
        );
        assert!(
            contains_hex_near(&rt_html, (217, 26, 26), 3),
            "roundtrip lost red color: {rt_html}"
        );
        assert!(
            rt_html.contains("background-color:#") && contains_hex_near(&rt_html, (15, 51, 115), 3),
            "roundtrip lost banner background shading: {rt_html}"
        );
        assert!(
            rt_html.contains("font-size:24pt") && rt_html.contains("font-size:12pt"),
            "roundtrip lost font sizes: {rt_html}"
        );
        assert!(
            rt_html.contains(r#"<img src="data:image/png;base64,"#),
            "roundtrip lost embedded PNG image: {rt_html}"
        );

        // Also verify HTML export preserves the same rich output.
        let html_out = d.join("rich_visual.html");
        convert_pdf_for_edit(
            &pdf_path.to_string_lossy(),
            "html",
            Some(&html_out.to_string_lossy()),
        )
        .unwrap();
        let html_file = fs::read_to_string(&html_out).unwrap();
        assert!(html_file.contains("<!DOCTYPE html>"));
        assert!(html_file.contains(r#"<img src="data:image/png;base64,"#));
        assert!(contains_hex_near(&html_file, (15, 51, 115), 3));

        let _ = fs::remove_dir_all(&d);
    }
}
