import { invoke } from "@tauri-apps/api/core";

export type OcrLang = "latin" | "auto" | "multi" | "cyrillic";

export interface AppSettings {
  language: string;
  theme: "dark" | "light";
  recent_files: string[];
  ocr_mode: "flash" | "precise";
  ocr_lang: OcrLang;
  gpu_mode: "auto" | "gpu" | "cpu";
  book_view: boolean;
  ai_enabled: boolean;
  ai_provider: "gemini" | "openai" | "anthropic" | "custom";
  ai_api_key: string;
  ai_model: string;
  ai_base_url: string;
  ai_tutorial_seen: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: "es",
  theme: "dark",
  recent_files: [],
  ocr_mode: "flash",
  ocr_lang: "latin",
  gpu_mode: "auto",
  book_view: false,
  ai_enabled: false,
  ai_provider: "gemini",
  ai_api_key: "",
  ai_model: "gemini-3.5-flash-lite",
  ai_base_url: "",
  ai_tutorial_seen: false,
};

export interface AiChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AiDocContext {
  path: string;
  name: string;
  kind: string;
  page_count: number;
  html?: string | null;
  plain_text?: string | null;
  sheets?: SheetData[] | null;
  slides?: SlideData[] | null;
}

export interface AiToolEvent {
  name: string;
  summary: string;
  ok: boolean;
}

export interface AiChatRequest {
  messages: AiChatMessage[];
  doc_context?: AiDocContext | null;
}

export interface AiChatResponse {
  reply: string;
  tool_events: AiToolEvent[];
  updated_html?: string | null;
  updated_sheets?: SheetData[] | null;
  updated_slides?: SlideData[] | null;
  open_file_path?: string | null;
  did_save_doc: boolean;
}

export interface HardwareInfo {
  cpu_name: string;
  cpu_cores: number;
  ram_total_mb: number;
  gpu_name: string | null;
  gpu_vram_mb: number;
  gpu_eligible: boolean;
  active_backend: string;
}

export interface SheetData {
  name: string;
  rows: string[][];
}

export interface SlideData {
  index: number;
  title: string;
  body: string;
}

export interface PageLayoutMeta {
  width_pt: number;
  height_pt: number;
  margin_top_pt: number;
  margin_right_pt: number;
  margin_bottom_pt: number;
  margin_left_pt: number;
}

export type EditableDocument =
  | {
      kind: "rich_text";
      format: string;
      html: string;
      plain_text: string;
      page_meta?: PageLayoutMeta;
    }
  | { kind: "spreadsheet"; format: string; sheets: SheetData[] }
  | { kind: "presentation"; format: string; slides: SlideData[] };

export type EditableTargetFormat =
  | "docx"
  | "txt"
  | "md"
  | "xlsx"
  | "pptx"
  | "html"
  | "odt";

export interface PdfInfo {
  path: string;
  page_count: number;
  encrypted: boolean;
  title: string;
  author: string;
  subject: string;
  keywords: string;
  file_size: number;
}

export interface PdfMetadataInput {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
}

export interface CompressResult {
  output_path: string;
  original_bytes: number;
  compressed_bytes: number;
}

export interface RedactResult {
  output_path: string;
  redactions: number;
}

export interface CompareResult {
  pages_a: number;
  pages_b: number;
  changed_pages: number[];
  summary: string;
}

export interface OcrResult {
  text: string;
  pages: number;
  backend: string;
  profile?: string;
  duration_ms: number;
}

export function getStartupFiles(): Promise<string[]> {
  return invoke<string[]>("get_startup_files");
}

export async function readFileBytes(path: string): Promise<Uint8Array> {
  const buf = await invoke<ArrayBuffer>("read_file_bytes", { path });
  return new Uint8Array(buf);
}

export function saveTextFile(path: string, content: string): Promise<string> {
  return invoke<string>("save_text_file", { path, content });
}

export function loadSettings(): Promise<AppSettings> {
  return invoke<AppSettings>("load_settings");
}

export function saveSettings(settings: AppSettings): Promise<void> {
  return invoke<void>("save_settings", { settings });
}

export function getHardwareInfo(): Promise<HardwareInfo> {
  return invoke<HardwareInfo>("get_hardware_info");
}

export async function checkInternetConnectivity(): Promise<boolean> {
  try {
    return await invoke<boolean>("check_internet_connectivity");
  } catch {
    return typeof navigator !== "undefined" ? navigator.onLine : true;
  }
}

export function loadEditableDocument(path: string): Promise<EditableDocument> {
  return invoke<EditableDocument>("load_editable_document", { path });
}

export function saveEditableDocument(
  path: string,
  doc: EditableDocument
): Promise<string> {
  return invoke<string>("save_editable_document", { path, doc });
}

export function convertPdfForEdit(
  pdfPath: string,
  targetFormat: EditableTargetFormat | string,
  outputPath?: string
): Promise<string> {
  return invoke<string>("convert_pdf_for_edit", {
    pdfPath,
    targetFormat,
    outputPath,
  });
}

export function officeToPdf(
  inputPath: string,
  outputPath?: string
): Promise<string> {
  return invoke<string>("office_to_pdf", { inputPath, outputPath });
}

export function htmlToPdf(
  inputPath: string,
  outputPath: string
): Promise<string> {
  return invoke<string>("html_to_pdf", { inputPath, outputPath });
}

export function pdfToPdfa(
  inputPath: string,
  outputPath: string
): Promise<string> {
  return invoke<string>("pdf_to_pdfa", { inputPath, outputPath });
}

export function pdfInfo(path: string): Promise<PdfInfo> {
  return invoke<PdfInfo>("pdf_info", { path });
}

export function mergePdfs(
  paths: string[],
  outputPath: string
): Promise<string> {
  return invoke<string>("merge_pdfs", { paths, outputPath });
}

export function splitPdf(
  path: string,
  outputDir: string,
  mode: "all" | "ranges",
  ranges?: string
): Promise<string[]> {
  return invoke<string[]>("split_pdf", { path, outputDir, mode, ranges });
}

export function rotatePdf(
  path: string,
  outputPath: string,
  angle: number,
  pages?: string
): Promise<string> {
  return invoke<string>("rotate_pdf", { path, outputPath, angle, pages });
}

export function organizePdf(
  path: string,
  outputPath: string,
  pageOrder: number[],
  rotations?: Record<string, number>
): Promise<string> {
  return invoke<string>("organize_pdf", {
    path,
    outputPath,
    pageOrder,
    rotations,
  });
}

export function cropPdf(
  path: string,
  outputPath: string,
  left: number,
  top: number,
  right: number,
  bottom: number,
  unit: "pt" | "pct"
): Promise<string> {
  return invoke<string>("crop_pdf", {
    path,
    outputPath,
    left,
    top,
    right,
    bottom,
    unit,
  });
}

export function addWatermark(
  path: string,
  outputPath: string,
  text: string,
  angle: number,
  opacity: number,
  fontSize: number
): Promise<string> {
  return invoke<string>("add_watermark", {
    path,
    outputPath,
    text,
    angle,
    opacity,
    fontSize,
  });
}

export function addSignature(
  path: string,
  outputPath: string,
  imagePath: string,
  page: number,
  xPct: number,
  yPct: number,
  widthPct: number
): Promise<string> {
  return invoke<string>("add_signature", {
    path,
    outputPath,
    imagePath,
    page,
    xPct,
    yPct,
    widthPct,
  });
}

export function addPageNumbers(
  path: string,
  outputPath: string,
  position: string,
  format: string,
  startNum: number
): Promise<string> {
  return invoke<string>("add_page_numbers", {
    path,
    outputPath,
    position,
    format,
    startNum,
  });
}

export function setMetadata(
  path: string,
  outputPath: string,
  meta: PdfMetadataInput
): Promise<string> {
  return invoke<string>("set_metadata", { path, outputPath, meta });
}

export function protectPdf(
  path: string,
  outputPath: string,
  userPassword: string,
  ownerPassword?: string
): Promise<string> {
  return invoke<string>("protect_pdf", {
    path,
    outputPath,
    userPassword,
    ownerPassword,
  });
}

export function unlockPdf(
  path: string,
  outputPath: string,
  password: string
): Promise<string> {
  return invoke<string>("unlock_pdf", { path, outputPath, password });
}

export function compressPdf(
  path: string,
  outputPath: string,
  quality: number,
  maxDpi: number
): Promise<CompressResult> {
  return invoke<CompressResult>("compress_pdf", {
    path,
    outputPath,
    quality,
    maxDpi,
  });
}

export function redactPdf(
  path: string,
  outputPath: string,
  query: string,
  page?: number
): Promise<RedactResult> {
  return invoke<RedactResult>("redact_pdf", { path, outputPath, query, page });
}

export function flattenPdf(
  path: string,
  outputPath: string
): Promise<string> {
  return invoke<string>("flatten_pdf", { path, outputPath });
}

export function repairPdf(path: string, outputPath: string): Promise<string> {
  return invoke<string>("repair_pdf", { path, outputPath });
}

export function comparePdfs(
  pathA: string,
  pathB: string
): Promise<CompareResult> {
  return invoke<CompareResult>("compare_pdfs", { pathA, pathB });
}

export function imagesToPdf(
  imagePaths: string[],
  outputPath: string
): Promise<string> {
  return invoke<string>("images_to_pdf", { imagePaths, outputPath });
}

export function pdfToImages(
  path: string,
  outputDir: string,
  format: "png" | "jpg",
  dpi: number
): Promise<string[]> {
  return invoke<string[]>("pdf_to_images", { path, outputDir, format, dpi });
}

export function runOcr(
  path: string,
  mode: "flash" | "precise",
  gpuMode: "auto" | "gpu" | "cpu",
  ocrLang?: OcrLang
): Promise<OcrResult> {
  return invoke<OcrResult>("run_ocr", { path, mode, gpuMode, ocrLang });
}

export function saveSearchablePdf(
  path: string,
  outputPath: string,
  mode: "flash" | "precise",
  gpuMode: "auto" | "gpu" | "cpu",
  ocrLang?: OcrLang
): Promise<string> {
  return invoke<string>("save_searchable_pdf", {
    path,
    outputPath,
    mode,
    gpuMode,
    ocrLang,
  });
}

export function batchOcrFolder(
  inputDir: string,
  outputDir: string,
  mode: "flash" | "precise",
  gpuMode: "auto" | "gpu" | "cpu",
  ocrLang?: OcrLang
): Promise<string[]> {
  return invoke<string[]>("batch_ocr_folder", {
    inputDir,
    outputDir,
    mode,
    gpuMode,
    ocrLang,
  });
}

export interface ImagePreviewPayload {
  width: number;
  height: number;
  format: string;
  file_size: number;
  data_url: string;
}

export function loadImagePreview(path: string): Promise<ImagePreviewPayload> {
  return invoke<ImagePreviewPayload>("load_image_preview", { path });
}

export function saveImageDataUrl(
  path: string,
  dataUrl: string
): Promise<string> {
  return invoke<string>("save_image_data_url", { path, dataUrl });
}

export function writeTempImageDataUrl(dataUrl: string): Promise<string> {
  return invoke<string>("write_temp_image_data_url", { dataUrl });
}

export function aiChatTurn(request: AiChatRequest): Promise<AiChatResponse> {
  return invoke<AiChatResponse>("ai_chat_turn", { request });
}
