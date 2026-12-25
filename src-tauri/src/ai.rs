use crate::config::{self, AppSettings};
use crate::ocr;
use crate::office::{self, EditableDocument, SheetData, SlideData};
use crate::pdf_ops;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use regex::Regex;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::Path;
use std::time::Duration;

const MAX_TOOL_ROUNDS: usize = 8;
const MAX_PROMPT_DOC_CHARS: usize = 20_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiDocContext {
    pub path: String,
    pub name: String,
    pub kind: String,
    pub page_count: usize,
    pub html: Option<String>,
    pub plain_text: Option<String>,
    pub sheets: Option<Vec<SheetData>>,
    pub slides: Option<Vec<SlideData>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiChatRequest {
    pub messages: Vec<AiChatMessage>,
    pub doc_context: Option<AiDocContext>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiToolEvent {
    pub name: String,
    pub summary: String,
    pub ok: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiChatResponse {
    pub reply: String,
    pub tool_events: Vec<AiToolEvent>,
    pub updated_html: Option<String>,
    pub updated_sheets: Option<Vec<SheetData>>,
    pub updated_slides: Option<Vec<SlideData>>,
    pub open_file_path: Option<String>,
    pub did_save_doc: bool,
}

struct WorkingState {
    doc_path: Option<String>,
    doc_name: Option<String>,
    doc_kind: Option<String>,
    page_count: usize,
    html: Option<String>,
    html_dirty: bool,
    plain_text: Option<String>,
    sheets: Option<Vec<SheetData>>,
    sheets_dirty: bool,
    slides: Option<Vec<SlideData>>,
    slides_dirty: bool,
    open_file_path: Option<String>,
    did_save_doc: bool,
    tool_events: Vec<AiToolEvent>,
    ocr_mode: String,
    gpu_mode: String,
}

impl WorkingState {
    fn from_request(ctx: Option<AiDocContext>, settings: &AppSettings) -> Self {
        match ctx {
            Some(c) => Self {
                doc_path: Some(c.path),
                doc_name: Some(c.name),
                doc_kind: Some(c.kind),
                page_count: c.page_count,
                html: c.html,
                html_dirty: false,
                plain_text: c.plain_text,
                sheets: c.sheets,
                sheets_dirty: false,
                slides: c.slides,
                slides_dirty: false,
                open_file_path: None,
                did_save_doc: false,
                tool_events: Vec::new(),
                ocr_mode: settings.ocr_mode.clone(),
                gpu_mode: settings.gpu_mode.clone(),
            },
            None => Self {
                doc_path: None,
                doc_name: None,
                doc_kind: None,
                page_count: 0,
                html: None,
                html_dirty: false,
                plain_text: None,
                sheets: None,
                sheets_dirty: false,
                slides: None,
                slides_dirty: false,
                open_file_path: None,
                did_save_doc: false,
                tool_events: Vec::new(),
                ocr_mode: settings.ocr_mode.clone(),
                gpu_mode: settings.gpu_mode.clone(),
            },
        }
    }

    fn resolve_path(&self, arg: Option<&str>) -> Result<String, String> {
        if let Some(p) = arg.map(|s| s.trim()).filter(|s| !s.is_empty()) {
            return Ok(p.to_string());
        }
        self.doc_path
            .clone()
            .ok_or_else(|| "No hay documento abierto ni se especificó una ruta.".to_string())
    }
}

// ---------------------------------------------------------------------------
// Public Entry Point
// ---------------------------------------------------------------------------

pub async fn run_ai_chat_turn(request: AiChatRequest) -> Result<AiChatResponse, String> {
    let settings = config::load_settings();
    run_ai_chat_turn_with_settings(request, &settings).await
}

pub async fn run_ai_chat_turn_with_settings(
    request: AiChatRequest,
    settings: &AppSettings,
) -> Result<AiChatResponse, String> {
    if !settings.ai_enabled || settings.ai_api_key.trim().is_empty() {
        return Err(
            "El Asistente de IA no está activado. Configura y confirma tu API Key en Configuración."
                .to_string(),
        );
    }

    let mut state = WorkingState::from_request(request.doc_context, settings);
    let system_prompt = build_ralvah_system_prompt(settings, &state);
    let tools = build_tool_specs();

    let client = Client::builder()
        .timeout(Duration::from_secs(90))
        .build()
        .map_err(|e| format!("Error iniciando cliente HTTP: {e}"))?;

    let provider = settings.ai_provider.trim().to_lowercase();
    let api_key = settings.ai_api_key.trim();
    let model = default_model_if_empty(&provider, &settings.ai_model);

    let reply = match provider.as_str() {
        "gemini" => {
            run_gemini_loop(
                &client,
                api_key,
                &model,
                &system_prompt,
                &request.messages,
                &tools,
                &mut state,
            )
            .await?
        }
        "anthropic" => {
            run_anthropic_loop(
                &client,
                api_key,
                &model,
                &system_prompt,
                &request.messages,
                &tools,
                &mut state,
            )
            .await?
        }
        _ => {
            let base_url = if provider == "custom" && !settings.ai_base_url.trim().is_empty() {
                settings.ai_base_url.trim().trim_end_matches('/').to_string()
            } else {
                "https://api.openai.com/v1".to_string()
            };
            run_openai_loop(
                &client,
                &base_url,
                api_key,
                &model,
                &system_prompt,
                &request.messages,
                &tools,
                &mut state,
            )
            .await?
        }
    };

    Ok(AiChatResponse {
        reply,
        tool_events: state.tool_events,
        updated_html: if state.html_dirty { state.html } else { None },
        updated_sheets: if state.sheets_dirty { state.sheets } else { None },
        updated_slides: if state.slides_dirty { state.slides } else { None },
        open_file_path: state.open_file_path,
        did_save_doc: state.did_save_doc,
    })
}

fn default_model_if_empty(provider: &str, model: &str) -> String {
    let trimmed = model.trim();
    if !trimmed.is_empty() {
        return trimmed.to_string();
    }
    match provider {
        "gemini" => "gemini-2.5-flash".to_string(),
        "anthropic" => "claude-3-5-sonnet-latest".to_string(),
        "custom" => "llama3.2".to_string(),
        _ => "gpt-4o-mini".to_string(),
    }
}

// ---------------------------------------------------------------------------
// System Prompt
// ---------------------------------------------------------------------------

fn build_ralvah_system_prompt(settings: &AppSettings, state: &WorkingState) -> String {
    let lang_hint = if settings.language.eq_ignore_ascii_case("en") {
        "Respond concisely in English."
    } else {
        "Responde de forma clara, amable y concisa en español (o en el idioma del usuario si escribe en otro)."
    };

    let mut prompt = format!(
        "Eres el Asistente de IA integrado dentro de **RAlvah** (suite nativa en Rust para editar y procesar PDF, Word, Excel, PowerPoint, TXT, Markdown, HTML e imágenes).\n\
         {lang_hint}\n\n\
         ## Reglas de uso de herramientas\n\
         1. Para **editar documentos abiertos de texto enriquecido** (`.docx`, `.odt`, `.html`, `.md`, `.txt`), usa preferentemente las herramientas granulares para no perder el diseño existente:\n\
            - `doc_replace_text`: reemplazar palabras, letras o frases (solo en nodos de texto, nunca daña etiquetas ni imágenes base64).\n\
            - `doc_delete_text`: eliminar palabras, letras o frases.\n\
            - `doc_insert_paragraph`: insertar párrafos o títulos (`p`, `h1`, `h2`, `h3`) con formato opcional (`bold`, `italic`, `underline`, `color`, `bg_color`, `font_size_pt`, `align`).\n\
            - `doc_insert_callout_box`: insertar recuadros estilizados (`<div data-callout=\"true\">`) con título, cuerpo, fondo y borde.\n\
            - `doc_insert_table`: insertar tablas con encabezados, filas, bordes y color de cabecera.\n\
            - `doc_insert_image`: insertar una imagen local dentro del documento abierto.\n\
            - `doc_delete_element`: eliminar una imagen, recuadro, tabla o párrafo por índice.\n\
            - `doc_set_html`: usar únicamente si el usuario pide reescribir completamente la estructura del documento.\n\
            - `doc_save`: guardar el documento editado en disco cuando el usuario pida guardarlo.\n\
         2. Para **hojas de cálculo** (`.xlsx`, `.csv`) usa `doc_edit_spreadsheet`. Para **presentaciones** (`.pptx`) usa `doc_edit_presentation`.\n\
         3. Para **archivos PDF**: los PDFs no se editan directamente. Si el usuario pide modificar texto, recuadros o imágenes de un PDF abierto, primero conviértelo con `convert_pdf_for_edit` (`target_format: \"docx\"`, `open_in_editor: true`). Para operaciones directas sobre PDF usa `run_ocr`, `pdf_info`, `merge_pdfs`, `split_pdf`, `rotate_pdf`, `compress_pdf`, `protect_pdf`, `unlock_pdf`, `add_watermark`, `add_page_numbers`, `redact_pdf` u `office_to_pdf`.\n\
         4. Cuando el documento esté abierto en el editor y uses herramientas `doc_*`, los cambios se aplican **en vivo** dentro de la hoja visible del usuario (con soporte Ctrl+Z). Resume brevemente qué cambiaste o la ruta exacta generada.\n"
    );

    if let (Some(path), Some(name), Some(kind)) = (&state.doc_path, &state.doc_name, &state.doc_kind)
    {
        prompt.push_str(&format!(
            "\n## Documento actualmente abierto\n- Nombre: `{name}`\n- Ruta: `{path}`\n- Tipo: `{kind}`\n"
        ));
        if state.page_count > 0 {
            prompt.push_str(&format!("- Páginas: {}\n", state.page_count));
        }
        if let Some(ref html) = state.html {
            let preview = truncate_chars(html, MAX_PROMPT_DOC_CHARS);
            let truncated_note = if html.chars().count() > MAX_PROMPT_DOC_CHARS {
                "\n*(vista previa truncada; usa `doc_get_content` si necesitas más detalles)*"
            } else {
                ""
            };
            prompt.push_str(&format!(
                "\n### Vista previa HTML actual\n```html\n{preview}\n```{truncated_note}\n"
            ));
        } else if let Some(ref sheets) = state.sheets {
            let summary = sheets
                .iter()
                .map(|s| format!("Hoja '{}' ({} filas)", s.name, s.rows.len()))
                .collect::<Vec<_>>()
                .join(", ");
            prompt.push_str(&format!("\n### Hojas cargadas\n{summary}\nUsa `doc_get_content` para ver celdas.\n"));
        } else if let Some(ref slides) = state.slides {
            let summary = slides
                .iter()
                .map(|s| format!("#{}: {}", s.index + 1, s.title))
                .collect::<Vec<_>>()
                .join(" | ");
            prompt.push_str(&format!("\n### Diapositivas ({})\n{summary}\n", slides.len()));
        }
    } else {
        prompt.push_str("\n## Estado\nActualmente no hay ningún documento abierto (pantalla de Inicio).\n");
    }

    prompt
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        s.to_string()
    } else {
        s.chars().take(max_chars).collect()
    }
}

// ---------------------------------------------------------------------------
// Unified Tool Schema Definitions
// ---------------------------------------------------------------------------

struct ToolSpec {
    name: &'static str,
    description: &'static str,
    parameters: Value,
}

fn build_tool_specs() -> Vec<ToolSpec> {
    vec![
        ToolSpec {
            name: "doc_get_content",
            description: "Obtiene el contenido actual del documento abierto (HTML/texto/hojas/diapositivas).",
            parameters: json!({
                "type": "object",
                "properties": {
                    "max_chars": { "type": "integer", "description": "Máximo de caracteres a devolver (default 20000)." }
                }
            }),
        },
        ToolSpec {
            name: "doc_replace_text",
            description: "Reemplaza palabras, letras o frases únicamente en el texto visible del documento RichText abierto (sin afectar etiquetas HTML ni imágenes).",
            parameters: json!({
                "type": "object",
                "properties": {
                    "find": { "type": "string", "description": "Texto exacto a buscar." },
                    "replace": { "type": "string", "description": "Texto nuevo de reemplazo." },
                    "replace_all": { "type": "boolean", "description": "Reemplazar todas las apariciones (default true)." },
                    "case_sensitive": { "type": "boolean", "description": "Distinguir mayúsculas/minúsculas (default true)." }
                },
                "required": ["find", "replace"]
            }),
        },
        ToolSpec {
            name: "doc_delete_text",
            description: "Elimina palabras, letras o frases únicamente en el texto visible del documento RichText abierto.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "target": { "type": "string", "description": "Texto exacto a eliminar." },
                    "delete_all": { "type": "boolean", "description": "Eliminar todas las apariciones (default true)." },
                    "case_sensitive": { "type": "boolean", "description": "Distinguir mayúsculas/minúsculas (default true)." }
                },
                "required": ["target"]
            }),
        },
        ToolSpec {
            name: "doc_insert_paragraph",
            description: "Inserta un párrafo o encabezado en el documento RichText abierto con formato opcional.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "text": { "type": "string", "description": "Texto a insertar." },
                    "tag": { "type": "string", "description": "Etiqueta: p, h1, h2 o h3 (default p)." },
                    "position": { "type": "string", "description": "end, start, after_text o before_text (default end)." },
                    "anchor_text": { "type": "string", "description": "Texto ancla si position es after_text o before_text." },
                    "bold": { "type": "boolean" },
                    "italic": { "type": "boolean" },
                    "underline": { "type": "boolean" },
                    "color": { "type": "string", "description": "Color CSS hex, ej. #1E293B." },
                    "bg_color": { "type": "string", "description": "Color de fondo/resaltado hex." },
                    "font_size_pt": { "type": "number", "description": "Tamaño de fuente en puntos." },
                    "align": { "type": "string", "description": "left, center, right o justify." }
                },
                "required": ["text"]
            }),
        },
        ToolSpec {
            name: "doc_insert_callout_box",
            description: "Inserta un recuadro estilizado (callout box) con fondo, borde, título opcional y cuerpo.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "title": { "type": "string", "description": "Título en negrita opcional del recuadro." },
                    "body": { "type": "string", "description": "Contenido del recuadro." },
                    "bg_color": { "type": "string", "description": "Color de fondo hex (default #EFF6FF)." },
                    "border_color": { "type": "string", "description": "Color de borde hex (default #3B82F6)." },
                    "border_width_pt": { "type": "number", "description": "Grosor del borde en pt (default 1.0)." },
                    "position": { "type": "string", "description": "end, start, after_text o before_text (default end)." },
                    "anchor_text": { "type": "string" }
                },
                "required": ["body"]
            }),
        },
        ToolSpec {
            name: "doc_insert_table",
            description: "Inserta una tabla con encabezados y filas en el documento RichText abierto.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "headers": { "type": "array", "items": { "type": "string" } },
                    "rows": { "type": "array", "items": { "type": "array", "items": { "type": "string" } } },
                    "border_style": { "type": "string", "description": "grid, horizontal o none (default grid)." },
                    "header_bg": { "type": "string", "description": "Color hex de cabecera (default #F1F5F9)." },
                    "position": { "type": "string", "description": "end, start, after_text o before_text (default end)." },
                    "anchor_text": { "type": "string" }
                },
                "required": ["headers", "rows"]
            }),
        },
        ToolSpec {
            name: "doc_insert_image",
            description: "Lee una imagen local y la inserta en el documento RichText abierto.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "image_path": { "type": "string", "description": "Ruta absoluta del archivo de imagen." },
                    "width_pt": { "type": "number", "description": "Ancho deseado en puntos (default 240)." },
                    "align": { "type": "string", "description": "left, center o right (default left)." },
                    "position": { "type": "string", "description": "end, start, after_text o before_text (default end)." },
                    "anchor_text": { "type": "string" }
                },
                "required": ["image_path"]
            }),
        },
        ToolSpec {
            name: "doc_delete_element",
            description: "Elimina una imagen, recuadro, tabla o párrafo del documento RichText abierto por índice (0-based).",
            parameters: json!({
                "type": "object",
                "properties": {
                    "element_type": { "type": "string", "description": "image, callout, table o paragraph." },
                    "index": { "type": "integer", "description": "Índice 0-based del elemento." }
                },
                "required": ["element_type", "index"]
            }),
        },
        ToolSpec {
            name: "doc_set_html",
            description: "Reemplaza todo el HTML del documento RichText abierto (solo usar para reescrituras completas).",
            parameters: json!({
                "type": "object",
                "properties": {
                    "html": { "type": "string", "description": "Nuevo contenido HTML completo." }
                },
                "required": ["html"]
            }),
        },
        ToolSpec {
            name: "doc_edit_spreadsheet",
            description: "Edita una celda o añade una fila a la hoja de cálculo (.xlsx/.csv) abierta.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "sheet_index": { "type": "integer", "description": "Índice de hoja 0-based (default 0)." },
                    "row": { "type": "integer", "description": "Fila 0-based." },
                    "col": { "type": "integer", "description": "Columna 0-based." },
                    "value": { "type": "string", "description": "Valor de celda." },
                    "append_row": { "type": "array", "items": { "type": "string" }, "description": "Fila completa a añadir al final." }
                }
            }),
        },
        ToolSpec {
            name: "doc_edit_presentation",
            description: "Edita una diapositiva existente o añade una nueva en la presentación (.pptx) abierta.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "slide_index": { "type": "integer", "description": "Índice 0-based." },
                    "title": { "type": "string" },
                    "body": { "type": "string" },
                    "add_slide": { "type": "boolean", "description": "Si es true, agrega una nueva diapositiva al final." }
                }
            }),
        },
        ToolSpec {
            name: "doc_save",
            description: "Guarda en disco el documento actualmente editado (en su ruta actual u output_path).",
            parameters: json!({
                "type": "object",
                "properties": {
                    "output_path": { "type": "string", "description": "Ruta destino opcional." }
                }
            }),
        },
        ToolSpec {
            name: "convert_pdf_for_edit",
            description: "Convierte un PDF a un formato editable (docx, odt, xlsx, pptx, html, md, txt) usando el motor geométrico de RAlvah.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "pdf_path": { "type": "string", "description": "Ruta del PDF (opcional si hay uno abierto)." },
                    "target_format": { "type": "string", "description": "docx, odt, xlsx, pptx, html, md o txt." },
                    "output_path": { "type": "string" },
                    "open_in_editor": { "type": "boolean", "description": "Abrir resultado en RAlvah automáticamente (default true)." }
                },
                "required": ["target_format"]
            }),
        },
        ToolSpec {
            name: "office_to_pdf",
            description: "Convierte un documento Office (.docx, .xlsx, .pptx, .odt) a PDF mediante LibreOffice integrado.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "input_path": { "type": "string" },
                    "output_path": { "type": "string" },
                    "open_in_app": { "type": "boolean" }
                }
            }),
        },
        ToolSpec {
            name: "run_ocr",
            description: "Ejecuta OCR offline (PaddleOCR) sobre un PDF o imagen y devuelve el texto extraído.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "input_path": { "type": "string" },
                    "mode": { "type": "string", "description": "flash o precise." }
                }
            }),
        },
        ToolSpec {
            name: "pdf_info",
            description: "Obtiene metadatos, tamaño, cifrado y número de páginas de un PDF.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "path": { "type": "string" }
                }
            }),
        },
        ToolSpec {
            name: "merge_pdfs",
            description: "Combina varios archivos PDF en un solo PDF.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "paths": { "type": "array", "items": { "type": "string" } },
                    "output_path": { "type": "string" },
                    "open_in_app": { "type": "boolean" }
                },
                "required": ["paths", "output_path"]
            }),
        },
        ToolSpec {
            name: "split_pdf",
            description: "Divide un PDF por todas las páginas (all) o rangos (ranges).",
            parameters: json!({
                "type": "object",
                "properties": {
                    "path": { "type": "string" },
                    "output_dir": { "type": "string" },
                    "mode": { "type": "string", "description": "all o ranges." },
                    "ranges": { "type": "string", "description": "Ej. 1-3,5." }
                },
                "required": ["output_dir", "mode"]
            }),
        },
        ToolSpec {
            name: "rotate_pdf",
            description: "Rota páginas de un PDF (90, 180, 270 grados).",
            parameters: json!({
                "type": "object",
                "properties": {
                    "path": { "type": "string" },
                    "output_path": { "type": "string" },
                    "angle": { "type": "integer" },
                    "pages": { "type": "string", "description": "Ej. 1,3-5 (opcional: todas)." },
                    "open_in_app": { "type": "boolean" }
                },
                "required": ["output_path", "angle"]
            }),
        },
        ToolSpec {
            name: "compress_pdf",
            description: "Comprime un PDF reduciendo el peso de sus imágenes.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "path": { "type": "string" },
                    "output_path": { "type": "string" },
                    "quality": { "type": "integer", "description": "Calidad JPEG 20-95 (default 65)." },
                    "open_in_app": { "type": "boolean" }
                },
                "required": ["output_path"]
            }),
        },
        ToolSpec {
            name: "protect_pdf",
            description: "Cifra y protege un PDF con contraseña.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "path": { "type": "string" },
                    "output_path": { "type": "string" },
                    "password": { "type": "string" }
                },
                "required": ["output_path", "password"]
            }),
        },
        ToolSpec {
            name: "unlock_pdf",
            description: "Desbloquea un PDF protegido con contraseña.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "path": { "type": "string" },
                    "output_path": { "type": "string" },
                    "password": { "type": "string" },
                    "open_in_app": { "type": "boolean" }
                },
                "required": ["output_path", "password"]
            }),
        },
        ToolSpec {
            name: "add_watermark",
            description: "Añade una marca de agua de texto a un PDF.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "path": { "type": "string" },
                    "output_path": { "type": "string" },
                    "text": { "type": "string" },
                    "angle": { "type": "number" },
                    "opacity": { "type": "number" },
                    "font_size": { "type": "number" },
                    "open_in_app": { "type": "boolean" }
                },
                "required": ["output_path", "text"]
            }),
        },
        ToolSpec {
            name: "add_page_numbers",
            description: "Añade numeración de páginas a un PDF.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "path": { "type": "string" },
                    "output_path": { "type": "string" },
                    "position": { "type": "string", "description": "bottom-center, bottom-right, bottom-left, top-center, etc." },
                    "start_number": { "type": "integer" },
                    "open_in_app": { "type": "boolean" }
                },
                "required": ["output_path"]
            }),
        },
        ToolSpec {
            name: "redact_pdf",
            description: "Censura/tacha permanentemente términos de texto en un PDF.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "path": { "type": "string" },
                    "output_path": { "type": "string" },
                    "terms": { "type": "string", "description": "Término o texto a censurar." },
                    "open_in_app": { "type": "boolean" }
                },
                "required": ["output_path", "terms"]
            }),
        },
        ToolSpec {
            name: "open_file_in_app",
            description: "Abre un archivo PDF o editable en la ventana principal de RAlvah.",
            parameters: json!({
                "type": "object",
                "properties": {
                    "path": { "type": "string" }
                },
                "required": ["path"]
            }),
        },
    ]
}

fn uppercase_gemini_schema_types(val: &Value) -> Value {
    match val {
        Value::Object(map) => {
            let mut out = serde_json::Map::new();
            for (k, v) in map {
                if k == "type" {
                    if let Value::String(s) = v {
                        out.insert(k.clone(), Value::String(s.to_uppercase()));
                        continue;
                    }
                }
                out.insert(k.clone(), uppercase_gemini_schema_types(v));
            }
            Value::Object(out)
        }
        Value::Array(arr) => {
            Value::Array(arr.iter().map(uppercase_gemini_schema_types).collect())
        }
        other => other.clone(),
    }
}

// ---------------------------------------------------------------------------
// HTML Safe Text-Node Manipulation Helpers
// ---------------------------------------------------------------------------

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn transform_html_text_nodes(
    html: &str,
    find: &str,
    replace: &str,
    replace_all: bool,
    case_sensitive: bool,
) -> (String, usize) {
    if find.is_empty() {
        return (html.to_string(), 0);
    }
    let pattern = if case_sensitive {
        regex::escape(find)
    } else {
        format!("(?i){}", regex::escape(find))
    };
    let Ok(re) = Regex::new(&pattern) else {
        return (html.to_string(), 0);
    };

    let mut out = String::with_capacity(html.len() + 32);
    let mut count = 0usize;
    let mut cursor = 0usize;
    let bytes = html.as_bytes();

    while cursor < bytes.len() {
        if bytes[cursor] == b'<' {
            // Copy tag verbatim until '>'
            if let Some(rel_end) = html[cursor..].find('>') {
                let end = cursor + rel_end + 1;
                out.push_str(&html[cursor..end]);
                cursor = end;
            } else {
                out.push_str(&html[cursor..]);
                break;
            }
        } else {
            let end = html[cursor..]
                .find('<')
                .map(|r| cursor + r)
                .unwrap_or(html.len());
            let segment = &html[cursor..end];
            if !replace_all && count > 0 {
                out.push_str(segment);
            } else {
                let escaped_rep = escape_html(replace);
                let replaced = if replace_all {
                    let hits = re.find_iter(segment).count();
                    count += hits;
                    re.replace_all(segment, escaped_rep.as_str()).into_owned()
                } else if re.is_match(segment) {
                    count += 1;
                    re.replace(segment, escaped_rep.as_str()).into_owned()
                } else {
                    segment.to_string()
                };
                out.push_str(&replaced);
            }
            cursor = end;
        }
    }
    (out, count)
}

fn insert_html_fragment(html: &str, fragment: &str, position: &str, anchor_text: Option<&str>) -> String {
    match position {
        "start" => format!("{fragment}\n{html}"),
        "after_text" | "before_text" => {
            if let Some(anchor) = anchor_text.filter(|s| !s.trim().is_empty()) {
                // Locate anchor inside plain text outside tags
                if let Some(idx) = find_anchor_block_boundary(html, anchor, position == "after_text")
                {
                    let mut out = String::with_capacity(html.len() + fragment.len() + 2);
                    out.push_str(&html[..idx]);
                    if position == "after_text" {
                        out.push('\n');
                        out.push_str(fragment);
                    } else {
                        out.push_str(fragment);
                        out.push('\n');
                    }
                    out.push_str(&html[idx..]);
                    return out;
                }
            }
            format!("{html}\n{fragment}")
        }
        _ => format!("{html}\n{fragment}"),
    }
}

fn find_anchor_block_boundary(html: &str, anchor: &str, after: bool) -> Option<usize> {
    let pos = html.find(anchor)?;
    if after {
        for tag in ["</p>", "</h1>", "</h2>", "</h3>", "</div>", "</table>", "</li>"] {
            if let Some(rel) = html[pos..].find(tag) {
                return Some(pos + rel + tag.len());
            }
        }
        Some(pos + anchor.len())
    } else {
        for tag in ["<p", "<h1", "<h2", "<h3", "<div", "<table", "<li"] {
            if let Some(idx) = html[..pos].rfind(tag) {
                return Some(idx);
            }
        }
        Some(pos)
    }
}

fn delete_html_element_by_index(html: &str, element_type: &str, index: usize) -> (String, bool) {
    let pat = match element_type {
        "image" => r"(?is)<p[^>]*>\s*<img\b[^>]*?/?>\s*</p>|<img\b[^>]*?/?>",
        "callout" => r#"(?is)<div\b[^>]*data-callout="true"[^>]*>.*?</div>"#,
        "table" => r"(?is)<table\b[^>]*>.*?</table>",
        "paragraph" => r"(?is)<p\b[^>]*>.*?</p>",
        _ => return (html.to_string(), false),
    };
    let Ok(re) = Regex::new(pat) else {
        return (html.to_string(), false);
    };
    let span = re.find_iter(html).nth(index).map(|m| (m.start(), m.end()));
    if let Some((start, end)) = span {
        let mut out = String::with_capacity(html.len());
        out.push_str(&html[..start]);
        out.push_str(&html[end..]);
        (out, true)
    } else {
        (html.to_string(), false)
    }
}

fn image_mime_from_ext(path: &str) -> &'static str {
    let ext = Path::new(path)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("png")
        .to_lowercase();
    match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        _ => "image/png",
    }
}

// ---------------------------------------------------------------------------
// Tool Execution Dispatcher
// ---------------------------------------------------------------------------

fn execute_tool(name: &str, args: &Value, state: &mut WorkingState) -> Value {
    let res = execute_tool_inner(name, args, state);
    match res {
        Ok((val, summary)) => {
            state.tool_events.push(AiToolEvent {
                name: name.to_string(),
                summary,
                ok: true,
            });
            val
        }
        Err(err) => {
            state.tool_events.push(AiToolEvent {
                name: name.to_string(),
                summary: err.clone(),
                ok: false,
            });
            json!({ "ok": false, "error": err })
        }
    }
}

fn execute_tool_inner(
    name: &str,
    args: &Value,
    state: &mut WorkingState,
) -> Result<(Value, String), String> {
    let s = |k: &str| args.get(k).and_then(|v| v.as_str());
    let b = |k: &str, def: bool| args.get(k).and_then(|v| v.as_bool()).unwrap_or(def);

    match name {
        "doc_get_content" => {
            let max_chars = args
                .get("max_chars")
                .and_then(|v| v.as_u64())
                .unwrap_or(MAX_PROMPT_DOC_CHARS as u64) as usize;
            if let Some(ref html) = state.html {
                let txt = truncate_chars(html, max_chars);
                return Ok((
                    json!({ "ok": true, "kind": "rich_text", "html": txt, "total_chars": html.chars().count() }),
                    "Contenido leído".to_string(),
                ));
            }
            if let Some(ref sheets) = state.sheets {
                return Ok((
                    json!({ "ok": true, "kind": "spreadsheet", "sheets": sheets }),
                    format!("{} hoja(s) leída(s)", sheets.len()),
                ));
            }
            if let Some(ref slides) = state.slides {
                return Ok((
                    json!({ "ok": true, "kind": "presentation", "slides": slides }),
                    format!("{} diapositiva(s) leída(s)", slides.len()),
                ));
            }
            if let Some(ref plain) = state.plain_text {
                return Ok((
                    json!({ "ok": true, "kind": state.doc_kind, "text": truncate_chars(plain, max_chars) }),
                    "Texto leído".to_string(),
                ));
            }
            Err("No hay contenido editable cargado en memoria.".to_string())
        }
        "doc_replace_text" => {
            let html = state
                .html
                .as_deref()
                .ok_or("No hay documento RichText abierto para reemplazar texto.")?;
            let find = s("find").ok_or("Falta 'find'")?;
            let replace = s("replace").unwrap_or("");
            let (updated, count) = transform_html_text_nodes(
                html,
                find,
                replace,
                b("replace_all", true),
                b("case_sensitive", true),
            );
            state.html = Some(updated);
            if count > 0 {
                state.html_dirty = true;
            }
            Ok((
                json!({ "ok": true, "replacements": count }),
                format!("{count} reemplazo(s): '{find}' → '{replace}'"),
            ))
        }
        "doc_delete_text" => {
            let html = state
                .html
                .as_deref()
                .ok_or("No hay documento RichText abierto para eliminar texto.")?;
            let target = s("target").ok_or("Falta 'target'")?;
            let (updated, count) = transform_html_text_nodes(
                html,
                target,
                "",
                b("delete_all", true),
                b("case_sensitive", true),
            );
            state.html = Some(updated);
            if count > 0 {
                state.html_dirty = true;
            }
            Ok((
                json!({ "ok": true, "deletions": count }),
                format!("{count} eliminación(es) de '{target}'"),
            ))
        }
        "doc_insert_paragraph" => {
            let html = state
                .html
                .as_deref()
                .ok_or("No hay documento RichText abierto.")?;
            let text = s("text").ok_or("Falta 'text'")?;
            let tag = match s("tag").unwrap_or("p") {
                "h1" => "h1",
                "h2" => "h2",
                "h3" => "h3",
                _ => "p",
            };
            let mut inner = escape_html(text);
            let mut span_styles = Vec::new();
            if let Some(c) = s("color") {
                span_styles.push(format!("color:{c}"));
            }
            if let Some(sz) = args.get("font_size_pt").and_then(|v| v.as_f64()) {
                span_styles.push(format!("font-size:{sz}pt"));
            }
            if !span_styles.is_empty() {
                inner = format!(r#"<span style="{};">{inner}</span>"#, span_styles.join("; "));
            }
            if let Some(bg) = s("bg_color") {
                inner = format!(r#"<mark data-color="{bg}" style="background-color:{bg};">{inner}</mark>"#);
            }
            if b("underline", false) {
                inner = format!("<u>{inner}</u>");
            }
            if b("italic", false) {
                inner = format!("<em>{inner}</em>");
            }
            if b("bold", false) {
                inner = format!("<strong>{inner}</strong>");
            }
            let p_style = s("align")
                .map(|al| format!(r#" style="text-align:{al};""#))
                .unwrap_or_default();
            let frag = format!("<{tag}{p_style}>{inner}</{tag}>");
            let updated = insert_html_fragment(html, &frag, s("position").unwrap_or("end"), s("anchor_text"));
            state.html = Some(updated);
            state.html_dirty = true;
            Ok((
                json!({ "ok": true, "tag": tag }),
                format!("Insertado <{tag}>"),
            ))
        }
        "doc_insert_callout_box" => {
            let html = state
                .html
                .as_deref()
                .ok_or("No hay documento RichText abierto.")?;
            let body = s("body").ok_or("Falta 'body'")?;
            let bg = s("bg_color").unwrap_or("#EFF6FF");
            let bc = s("border_color").unwrap_or("#3B82F6");
            let bw = args
                .get("border_width_pt")
                .and_then(|v| v.as_f64())
                .unwrap_or(1.0)
                .clamp(0.5, 4.0);
            let mut inner = String::new();
            if let Some(title) = s("title").filter(|t| !t.trim().is_empty()) {
                inner.push_str(&format!("<p><strong>{}</strong></p>", escape_html(title)));
            }
            inner.push_str(&format!(
                "<p>{}</p>",
                escape_html(body).replace('\n', "<br/>")
            ));
            let frag = format!(
                r#"<div data-callout="true" style="background-color:{bg}; border:{bw:.1}pt solid {bc}; padding:8pt 12pt; border-radius:4pt;">{inner}</div>"#
            );
            let updated = insert_html_fragment(html, &frag, s("position").unwrap_or("end"), s("anchor_text"));
            state.html = Some(updated);
            state.html_dirty = true;
            Ok((
                json!({ "ok": true }),
                "Recuadro estilizado insertado".to_string(),
            ))
        }
        "doc_insert_table" => {
            let html = state
                .html
                .as_deref()
                .ok_or("No hay documento RichText abierto.")?;
            let headers = args
                .get("headers")
                .and_then(|v| v.as_array())
                .ok_or("Falta 'headers'")?;
            let rows = args
                .get("rows")
                .and_then(|v| v.as_array())
                .ok_or("Falta 'rows'")?;
            let bstyle = match s("border_style").unwrap_or("grid") {
                "horizontal" => "horizontal",
                "none" => "none",
                _ => "grid",
            };
            let hbg = s("header_bg").unwrap_or("#F1F5F9");
            let mut tbl = format!(
                r##"<table data-border-style="{bstyle}" data-border-color="#CBD5E1" style="--tbl-border:#CBD5E1;"><tbody><tr>"##
            );
            for h in headers {
                let txt = h.as_str().unwrap_or("");
                tbl.push_str(&format!(
                    r#"<th style="background-color:{hbg};">{}</th>"#,
                    escape_html(txt)
                ));
            }
            tbl.push_str("</tr>");
            for r in rows {
                tbl.push_str("<tr>");
                if let Some(cells) = r.as_array() {
                    for c in cells {
                        tbl.push_str(&format!("<td>{}</td>", escape_html(c.as_str().unwrap_or(""))));
                    }
                }
                tbl.push_str("</tr>");
            }
            tbl.push_str("</tbody></table>");
            let updated = insert_html_fragment(html, &tbl, s("position").unwrap_or("end"), s("anchor_text"));
            state.html = Some(updated);
            state.html_dirty = true;
            Ok((
                json!({ "ok": true, "cols": headers.len(), "rows": rows.len() }),
                format!("Tabla {}×{} insertada", rows.len() + 1, headers.len()),
            ))
        }
        "doc_insert_image" => {
            let html = state
                .html
                .as_deref()
                .ok_or("No hay documento RichText abierto.")?;
            let img_path = s("image_path").ok_or("Falta 'image_path'")?;
            let bytes = fs::read(img_path)
                .map_err(|e| format!("No se pudo leer la imagen '{img_path}': {e}"))?;
            let mime = image_mime_from_ext(img_path);
            let data_url = format!("data:{mime};base64,{}", BASE64.encode(&bytes));
            let w_pt = args
                .get("width_pt")
                .and_then(|v| v.as_f64())
                .unwrap_or(240.0)
                .clamp(24.0, 560.0);
            let align_attr = s("align")
                .filter(|a| *a != "left")
                .map(|a| format!(r#" style="text-align:{a};""#))
                .unwrap_or_default();
            let frag = format!(
                r#"<p{align_attr}><img src="{data_url}" style="width:{w_pt:.0}pt; max-width:100%; height:auto;" data-pdf-w-pt="{w_pt:.0}" /></p>"#
            );
            let updated = insert_html_fragment(html, &frag, s("position").unwrap_or("end"), s("anchor_text"));
            state.html = Some(updated);
            state.html_dirty = true;
            Ok((
                json!({ "ok": true, "width_pt": w_pt }),
                format!("Imagen insertada ({w_pt:.0}pt)"),
            ))
        }
        "doc_delete_element" => {
            let html = state
                .html
                .as_deref()
                .ok_or("No hay documento RichText abierto.")?;
            let etype = s("element_type").ok_or("Falta 'element_type'")?;
            let idx = args.get("index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            let (updated, removed) = delete_html_element_by_index(html, etype, idx);
            if removed {
                state.html = Some(updated);
                state.html_dirty = true;
            }
            Ok((
                json!({ "ok": removed, "element_type": etype, "index": idx }),
                if removed {
                    format!("Eliminado {etype} #{idx}")
                } else {
                    format!("No se encontró {etype} #{idx}")
                },
            ))
        }
        "doc_set_html" => {
            let new_html = s("html").ok_or("Falta 'html'")?;
            state.html = Some(new_html.to_string());
            state.html_dirty = true;
            Ok((
                json!({ "ok": true }),
                "HTML del documento reemplazado".to_string(),
            ))
        }
        "doc_edit_spreadsheet" => {
            let sheets = state
                .sheets
                .as_mut()
                .ok_or("No hay hoja de cálculo abierta.")?;
            if sheets.is_empty() {
                sheets.push(SheetData {
                    name: "Sheet1".to_string(),
                    rows: Vec::new(),
                });
            }
            let si = args
                .get("sheet_index")
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as usize;
            let sheet = sheets
                .get_mut(si)
                .ok_or_else(|| format!("Índice de hoja inválido: {si}"))?;
            if let Some(append) = args.get("append_row").and_then(|v| v.as_array()) {
                let row: Vec<String> = append
                    .iter()
                    .map(|c| c.as_str().map(|x| x.to_string()).unwrap_or_else(|| c.to_string()))
                    .collect();
                sheet.rows.push(row);
                state.sheets_dirty = true;
                return Ok((
                    json!({ "ok": true, "rows": sheet.rows.len() }),
                    format!("Fila añadida a '{}'", sheet.name),
                ));
            }
            let r = args.get("row").and_then(|v| v.as_u64()).ok_or("Falta 'row'")? as usize;
            let c = args.get("col").and_then(|v| v.as_u64()).ok_or("Falta 'col'")? as usize;
            let val = s("value").unwrap_or("").to_string();
            while sheet.rows.len() <= r {
                sheet.rows.push(Vec::new());
            }
            while sheet.rows[r].len() <= c {
                sheet.rows[r].push(String::new());
            }
            sheet.rows[r][c] = val.clone();
            state.sheets_dirty = true;
            Ok((
                json!({ "ok": true, "row": r, "col": c }),
                format!("Celda ({r},{c}) = '{val}'"),
            ))
        }
        "doc_edit_presentation" => {
            let slides = state
                .slides
                .as_mut()
                .ok_or("No hay presentación abierta.")?;
            if b("add_slide", false) {
                let idx = slides.len();
                slides.push(SlideData {
                    index: idx,
                    title: s("title").unwrap_or("Nueva diapositiva").to_string(),
                    body: s("body").unwrap_or("").to_string(),
                });
                state.slides_dirty = true;
                return Ok((
                    json!({ "ok": true, "slides": slides.len() }),
                    format!("Diapositiva #{} añadida", idx + 1),
                ));
            }
            let si = args
                .get("slide_index")
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as usize;
            let sl = slides
                .get_mut(si)
                .ok_or_else(|| format!("Índice de diapositiva inválido: {si}"))?;
            if let Some(t) = s("title") {
                sl.title = t.to_string();
            }
            if let Some(body) = s("body") {
                sl.body = body.to_string();
            }
            state.slides_dirty = true;
            Ok((
                json!({ "ok": true, "slide_index": si }),
                format!("Diapositiva #{} actualizada", si + 1),
            ))
        }
        "doc_save" => {
            let target = state.resolve_path(s("output_path"))?;
            let ext = Path::new(&target)
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("docx")
                .to_lowercase();
            let doc = if let Some(ref html) = state.html {
                EditableDocument::RichText {
                    format: ext,
                    html: html.clone(),
                    plain_text: state.plain_text.clone().unwrap_or_default(),
                    page_meta: None,
                }
            } else if let Some(ref sheets) = state.sheets {
                EditableDocument::Spreadsheet {
                    format: ext,
                    sheets: sheets.clone(),
                }
            } else if let Some(ref slides) = state.slides {
                EditableDocument::Presentation {
                    format: ext,
                    slides: slides.clone(),
                }
            } else {
                return Err("No hay documento editable cargado para guardar.".to_string());
            };
            let saved = office::save_editable_document(&target, &doc)?;
            state.did_save_doc = true;
            Ok((
                json!({ "ok": true, "saved_path": saved }),
                format!("Guardado en {saved}"),
            ))
        }
        "convert_pdf_for_edit" => {
            let pdf_path = state.resolve_path(s("pdf_path"))?;
            let fmt = s("target_format").ok_or("Falta 'target_format'")?;
            let out = office::convert_pdf_for_edit(&pdf_path, fmt, s("output_path"))?;
            if b("open_in_editor", true) {
                state.open_file_path = Some(out.clone());
            }
            Ok((
                json!({ "ok": true, "output_path": out }),
                format!("Convertido a .{fmt}: {out}"),
            ))
        }
        "office_to_pdf" => {
            let input = state.resolve_path(s("input_path"))?;
            let out = office::office_to_pdf(&input, s("output_path"))?;
            if b("open_in_app", false) {
                state.open_file_path = Some(out.clone());
            }
            Ok((
                json!({ "ok": true, "output_path": out }),
                format!("Exportado a PDF: {out}"),
            ))
        }
        "run_ocr" => {
            let input = state.resolve_path(s("input_path"))?;
            let mode = s("mode").unwrap_or(&state.ocr_mode);
            let res = ocr::run_ocr(&input, mode, &state.gpu_mode)?;
            Ok((
                json!({ "ok": true, "text": truncate_chars(&res.text, 16_000), "pages": res.pages, "backend": res.backend }),
                format!("OCR completado ({} págs., {})", res.pages, res.backend),
            ))
        }
        "pdf_info" => {
            let p = state.resolve_path(s("path"))?;
            let info = pdf_ops::pdf_info(&p)?;
            Ok((
                serde_json::to_value(&info).unwrap_or(json!({ "ok": true })),
                format!("PDF info: {} págs.", info.page_count),
            ))
        }
        "merge_pdfs" => {
            let paths: Vec<String> = args
                .get("paths")
                .and_then(|v| v.as_array())
                .ok_or("Falta 'paths'")?
                .iter()
                .filter_map(|v| v.as_str().map(|x| x.to_string()))
                .collect();
            let out_p = s("output_path").ok_or("Falta 'output_path'")?;
            let out = pdf_ops::merge_pdfs(&paths, out_p)?;
            if b("open_in_app", false) {
                state.open_file_path = Some(out.clone());
            }
            Ok((
                json!({ "ok": true, "output_path": out }),
                format!("{} PDFs fusionados", paths.len()),
            ))
        }
        "split_pdf" => {
            let p = state.resolve_path(s("path"))?;
            let out_dir = s("output_dir").ok_or("Falta 'output_dir'")?;
            let mode = s("mode").unwrap_or("all");
            let outs = pdf_ops::split_pdf(&p, out_dir, mode, s("ranges"))?;
            Ok((
                json!({ "ok": true, "outputs": outs }),
                format!("Dividido en {} archivo(s)", outs.len()),
            ))
        }
        "rotate_pdf" => {
            let p = state.resolve_path(s("path"))?;
            let out_p = s("output_path").ok_or("Falta 'output_path'")?;
            let angle = args.get("angle").and_then(|v| v.as_i64()).unwrap_or(90);
            let out = pdf_ops::rotate_pdf(&p, out_p, angle, s("pages"))?;
            if b("open_in_app", false) {
                state.open_file_path = Some(out.clone());
            }
            Ok((
                json!({ "ok": true, "output_path": out }),
                format!("Rotado {angle}°"),
            ))
        }
        "compress_pdf" => {
            let p = state.resolve_path(s("path"))?;
            let out_p = s("output_path").ok_or("Falta 'output_path'")?;
            let q = args.get("quality").and_then(|v| v.as_u64()).unwrap_or(65) as u8;
            let res = pdf_ops::compress_pdf(&p, out_p, q, 150)?;
            if b("open_in_app", false) {
                state.open_file_path = Some(res.output_path.clone());
            }
            Ok((
                serde_json::to_value(&res).unwrap_or(json!({ "ok": true })),
                format!("Comprimido: {} → {} bytes", res.original_bytes, res.compressed_bytes),
            ))
        }
        "protect_pdf" => {
            let p = state.resolve_path(s("path"))?;
            let out_p = s("output_path").ok_or("Falta 'output_path'")?;
            let pw = s("password").ok_or("Falta 'password'")?;
            let out = pdf_ops::protect_pdf(&p, out_p, pw, None)?;
            Ok((
                json!({ "ok": true, "output_path": out }),
                "PDF protegido con contraseña".to_string(),
            ))
        }
        "unlock_pdf" => {
            let p = state.resolve_path(s("path"))?;
            let out_p = s("output_path").ok_or("Falta 'output_path'")?;
            let pw = s("password").ok_or("Falta 'password'")?;
            let out = pdf_ops::unlock_pdf(&p, out_p, pw)?;
            if b("open_in_app", false) {
                state.open_file_path = Some(out.clone());
            }
            Ok((
                json!({ "ok": true, "output_path": out }),
                "PDF desbloqueado".to_string(),
            ))
        }
        "add_watermark" => {
            let p = state.resolve_path(s("path"))?;
            let out_p = s("output_path").ok_or("Falta 'output_path'")?;
            let text = s("text").ok_or("Falta 'text'")?;
            let angle = args.get("angle").and_then(|v| v.as_f64()).unwrap_or(45.0) as f32;
            let opacity = args.get("opacity").and_then(|v| v.as_f64()).unwrap_or(0.25) as f32;
            let fs_pt = args.get("font_size").and_then(|v| v.as_f64()).unwrap_or(42.0) as f32;
            let out = pdf_ops::add_watermark(&p, out_p, text, angle, opacity, fs_pt)?;
            if b("open_in_app", false) {
                state.open_file_path = Some(out.clone());
            }
            Ok((
                json!({ "ok": true, "output_path": out }),
                format!("Marca de agua añadida: '{text}'"),
            ))
        }
        "add_page_numbers" => {
            let p = state.resolve_path(s("path"))?;
            let out_p = s("output_path").ok_or("Falta 'output_path'")?;
            let pos = s("position").unwrap_or("bottom-center");
            let start = args.get("start_number").and_then(|v| v.as_u64()).unwrap_or(1) as u32;
            let out = pdf_ops::add_page_numbers(&p, out_p, pos, "{n}", start)?;
            if b("open_in_app", false) {
                state.open_file_path = Some(out.clone());
            }
            Ok((
                json!({ "ok": true, "output_path": out }),
                "Numeración de páginas añadida".to_string(),
            ))
        }
        "redact_pdf" => {
            let p = state.resolve_path(s("path"))?;
            let out_p = s("output_path").ok_or("Falta 'output_path'")?;
            let terms = s("terms").ok_or("Falta 'terms'")?;
            let res = pdf_ops::redact_pdf(&p, out_p, terms, None)?;
            if b("open_in_app", false) {
                state.open_file_path = Some(res.output_path.clone());
            }
            Ok((
                serde_json::to_value(&res).unwrap_or(json!({ "ok": true })),
                format!("{} redacción(es) aplicada(s)", res.redactions),
            ))
        }
        "open_file_in_app" => {
            let p = s("path").ok_or("Falta 'path'")?;
            if !Path::new(p).is_file() {
                return Err(format!("El archivo no existe: {p}"));
            }
            state.open_file_path = Some(p.to_string());
            Ok((
                json!({ "ok": true, "path": p }),
                format!("Abriendo {p}"),
            ))
        }
        _ => Err(format!("Herramienta desconocida: {name}")),
    }
}

// ---------------------------------------------------------------------------
// Provider Loops: OpenAI/Custom, Gemini, Anthropic
// ---------------------------------------------------------------------------

async fn run_openai_loop(
    client: &Client,
    base_url: &str,
    api_key: &str,
    model: &str,
    system_prompt: &str,
    history: &[AiChatMessage],
    tools: &[ToolSpec],
    state: &mut WorkingState,
) -> Result<String, String> {
    let url = format!("{base_url}/chat/completions");
    let oa_tools: Vec<Value> = tools
        .iter()
        .map(|t| {
            json!({
                "type": "function",
                "function": {
                    "name": t.name,
                    "description": t.description,
                    "parameters": t.parameters
                }
            })
        })
        .collect();

    let mut messages = vec![json!({ "role": "system", "content": system_prompt })];
    for m in history {
        let role = if m.role == "assistant" { "assistant" } else { "user" };
        messages.push(json!({ "role": role, "content": m.content }));
    }

    for _ in 0..MAX_TOOL_ROUNDS {
        let body = json!({
            "model": model,
            "messages": messages,
            "tools": oa_tools,
            "tool_choice": "auto"
        });
        let resp = client
            .post(&url)
            .bearer_auth(api_key)
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Error de red con OpenAI/API: {e}"))?;
        let status = resp.status();
        let data: Value = resp
            .json()
            .await
            .map_err(|e| format!("Respuesta JSON inválida ({status}): {e}"))?;
        if !status.is_success() {
            let msg = data
                .pointer("/error/message")
                .and_then(|v| v.as_str())
                .unwrap_or("Error del proveedor de IA");
            return Err(format!("HTTP {status}: {msg}"));
        }

        let Some(choice_msg) = data.pointer("/choices/0/message").cloned() else {
            return Err("La API no devolvió ningún mensaje.".to_string());
        };
        let tool_calls = choice_msg
            .get("tool_calls")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();

        if tool_calls.is_empty() {
            let text = choice_msg
                .get("content")
                .and_then(|v| v.as_str())
                .unwrap_or("Listo.")
                .trim()
                .to_string();
            return Ok(if text.is_empty() { "Listo.".to_string() } else { text });
        }

        messages.push(choice_msg);
        for tc in tool_calls {
            let call_id = tc.get("id").and_then(|v| v.as_str()).unwrap_or("");
            let fn_name = tc
                .pointer("/function/name")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let args_str = tc
                .pointer("/function/arguments")
                .and_then(|v| v.as_str())
                .unwrap_or("{}");
            let args_val: Value = serde_json::from_str(args_str).unwrap_or_else(|_| json!({}));
            let tool_out = execute_tool(fn_name, &args_val, state);
            messages.push(json!({
                "role": "tool",
                "tool_call_id": call_id,
                "content": tool_out.to_string()
            }));
        }
    }

    Ok("Se completó el máximo de pasos de herramientas para este turno.".to_string())
}

async fn run_gemini_loop(
    client: &Client,
    api_key: &str,
    model: &str,
    system_prompt: &str,
    history: &[AiChatMessage],
    tools: &[ToolSpec],
    state: &mut WorkingState,
) -> Result<String, String> {
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    );
    let decls: Vec<Value> = tools
        .iter()
        .map(|t| {
            json!({
                "name": t.name,
                "description": t.description,
                "parameters": uppercase_gemini_schema_types(&t.parameters)
            })
        })
        .collect();

    let mut contents: Vec<Value> = history
        .iter()
        .map(|m| {
            let role = if m.role == "assistant" { "model" } else { "user" };
            json!({
                "role": role,
                "parts": [{ "text": m.content }]
            })
        })
        .collect();

    for _ in 0..MAX_TOOL_ROUNDS {
        let body = json!({
            "systemInstruction": { "parts": [{ "text": system_prompt }] },
            "contents": contents,
            "tools": [{ "functionDeclarations": decls }]
        });
        let resp = client
            .post(&url)
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Error de red con Gemini API: {e}"))?;
        let status = resp.status();
        let data: Value = resp
            .json()
            .await
            .map_err(|e| format!("Respuesta JSON inválida ({status}): {e}"))?;
        if !status.is_success() {
            let msg = data
                .pointer("/error/message")
                .and_then(|v| v.as_str())
                .unwrap_or("Error de Gemini API");
            return Err(format!("HTTP {status}: {msg}"));
        }

        let Some(model_content) = data.pointer("/candidates/0/content").cloned() else {
            return Err("Gemini no devolvió contenido.".to_string());
        };
        let parts = model_content
            .get("parts")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();

        let fn_calls: Vec<Value> = parts
            .iter()
            .filter_map(|p| p.get("functionCall").cloned())
            .collect();

        if fn_calls.is_empty() {
            let text: String = parts
                .iter()
                .filter_map(|p| p.get("text").and_then(|v| v.as_str()))
                .collect::<Vec<_>>()
                .join("\n")
                .trim()
                .to_string();
            return Ok(if text.is_empty() { "Listo.".to_string() } else { text });
        }

        contents.push(model_content);
        let mut resp_parts = Vec::new();
        for fc in fn_calls {
            let fn_name = fc.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let args_val = fc.get("args").cloned().unwrap_or_else(|| json!({}));
            let tool_out = execute_tool(fn_name, &args_val, state);
            resp_parts.push(json!({
                "functionResponse": {
                    "name": fn_name,
                    "response": tool_out
                }
            }));
        }
        contents.push(json!({ "role": "user", "parts": resp_parts }));
    }

    Ok("Se completó el máximo de pasos de herramientas para este turno.".to_string())
}

async fn run_anthropic_loop(
    client: &Client,
    api_key: &str,
    model: &str,
    system_prompt: &str,
    history: &[AiChatMessage],
    tools: &[ToolSpec],
    state: &mut WorkingState,
) -> Result<String, String> {
    let url = "https://api.anthropic.com/v1/messages";
    let an_tools: Vec<Value> = tools
        .iter()
        .map(|t| {
            json!({
                "name": t.name,
                "description": t.description,
                "input_schema": t.parameters
            })
        })
        .collect();

    let mut messages: Vec<Value> = history
        .iter()
        .map(|m| {
            let role = if m.role == "assistant" { "assistant" } else { "user" };
            json!({ "role": role, "content": m.content })
        })
        .collect();

    for _ in 0..MAX_TOOL_ROUNDS {
        let body = json!({
            "model": model,
            "max_tokens": 4096,
            "system": system_prompt,
            "tools": an_tools,
            "messages": messages
        });
        let resp = client
            .post(url)
            .header("x-api-key", api_key)
            .header("anthropic-version", "2023-06-01")
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Error de red con Anthropic API: {e}"))?;
        let status = resp.status();
        let data: Value = resp
            .json()
            .await
            .map_err(|e| format!("Respuesta JSON inválida ({status}): {e}"))?;
        if !status.is_success() {
            let msg = data
                .pointer("/error/message")
                .and_then(|v| v.as_str())
                .unwrap_or("Error de Anthropic API");
            return Err(format!("HTTP {status}: {msg}"));
        }

        let content_arr = data
            .get("content")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();

        let tool_uses: Vec<Value> = content_arr
            .iter()
            .filter(|blk| blk.get("type").and_then(|v| v.as_str()) == Some("tool_use"))
            .cloned()
            .collect();

        if tool_uses.is_empty() {
            let text: String = content_arr
                .iter()
                .filter(|blk| blk.get("type").and_then(|v| v.as_str()) == Some("text"))
                .filter_map(|blk| blk.get("text").and_then(|v| v.as_str()))
                .collect::<Vec<_>>()
                .join("\n")
                .trim()
                .to_string();
            return Ok(if text.is_empty() { "Listo.".to_string() } else { text });
        }

        messages.push(json!({ "role": "assistant", "content": content_arr }));
        let mut results = Vec::new();
        for tu in tool_uses {
            let id = tu.get("id").and_then(|v| v.as_str()).unwrap_or("");
            let fn_name = tu.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let args_val = tu.get("input").cloned().unwrap_or_else(|| json!({}));
            let tool_out = execute_tool(fn_name, &args_val, state);
            results.push(json!({
                "type": "tool_result",
                "tool_use_id": id,
                "content": tool_out.to_string()
            }));
        }
        messages.push(json!({ "role": "user", "content": results }));
    }

    Ok("Se completó el máximo de pasos de herramientas para este turno.".to_string())
}

// ---------------------------------------------------------------------------
// Unit Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_html_text_node_replace_preserves_tags_and_styles() {
        let html = r#"<p><span style="color:#123456; font-size:12pt;">Hola span mundo</span></p><p><img src="data:image/png;base64,aaaaSPANbbbb" /></p>"#;
        let (out, count) = transform_html_text_nodes(html, "span", "BLOQUE", true, false);
        assert_eq!(count, 1, "only text node 'span' should be replaced");
        assert!(out.contains(r#"<span style="color:#123456; font-size:12pt;">Hola BLOQUE mundo</span>"#));
        assert!(out.contains(r#"data:image/png;base64,aaaaSPANbbbb"#));
    }

    #[test]
    fn test_doc_tools_insert_callout_delete_text_and_table() {
        let settings = AppSettings::default();
        let ctx = AiDocContext {
            path: "C:/tmp/test.docx".to_string(),
            name: "test.docx".to_string(),
            kind: "rich_text".to_string(),
            page_count: 1,
            html: Some("<p>Texto inicial de prueba</p>".to_string()),
            plain_text: Some("Texto inicial de prueba".to_string()),
            sheets: None,
            slides: None,
        };
        let mut state = WorkingState::from_request(Some(ctx), &settings);

        let r1 = execute_tool(
            "doc_insert_callout_box",
            &json!({ "title": "Nota", "body": "Importante" }),
            &mut state,
        );
        assert_eq!(r1["ok"], true);
        assert!(state.html.as_deref().unwrap().contains(r#"data-callout="true""#));

        let r2 = execute_tool(
            "doc_insert_table",
            &json!({ "headers": ["Col1", "Col2"], "rows": [["A", "B"]] }),
            &mut state,
        );
        assert_eq!(r2["ok"], true);
        assert!(state.html.as_deref().unwrap().contains("<table"));

        let r3 = execute_tool("doc_delete_text", &json!({ "target": "inicial " }), &mut state);
        assert_eq!(r3["deletions"], 1);
        assert!(state.html.as_deref().unwrap().contains("Texto de prueba"));

        let r4 = execute_tool(
            "doc_delete_element",
            &json!({ "element_type": "callout", "index": 0 }),
            &mut state,
        );
        assert_eq!(r4["ok"], true);
        assert!(!state.html.as_deref().unwrap().contains(r#"data-callout="true""#));
    }

    #[test]
    fn test_ai_refuses_when_not_confirmed() {
        let rt = tokio::runtime::Runtime::new().unwrap();
        let settings = AppSettings {
            ai_enabled: false,
            ai_api_key: "sk-key-not-confirmed".to_string(),
            ..Default::default()
        };
        let req = AiChatRequest {
            messages: vec![AiChatMessage {
                role: "user".to_string(),
                content: "Hola".to_string(),
            }],
            doc_context: None,
        };
        let res = rt.block_on(run_ai_chat_turn_with_settings(req, &settings));
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("Configuración"));
    }
}
