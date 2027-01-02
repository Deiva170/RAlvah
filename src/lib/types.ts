export type ToolId =
  | "edit"
  | "ocr"
  | "organize"
  | "page_tools"
  | "merge"
  | "split"
  | "rotate"
  | "crop"
  | "watermark"
  | "sign"
  | "page_numbers"
  | "security"
  | "compress"
  | "redact"
  | "sanitize"
  | "flatten"
  | "metadata"
  | "compare"
  | "repair"
  | "convert"
  | "images"
  | "print_tools"
  | "batch_ocr";

export type DocumentKind = "pdf" | "rich_text" | "spreadsheet" | "presentation" | "image";

export interface OpenDocument {
  path: string;
  name: string;
  ext: string;
  kind: DocumentKind;
}

export interface WorkspaceTab {
  id: string;
  doc: OpenDocument;
  dirty: boolean;
  pdfPageCount: number;
}

export interface ToastItem {
  id: number;
  type: "success" | "error" | "info";
  message: string;
}

export const PDF_EXTENSIONS = ["pdf"] as const;
export const RICH_TEXT_EXTENSIONS = ["docx", "doc", "odt", "rtf", "txt", "md", "html", "htm"] as const;
export const SPREADSHEET_EXTENSIONS = ["xlsx", "xls", "csv"] as const;
export const PRESENTATION_EXTENSIONS = ["pptx", "ppt"] as const;
export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "bmp", "tif", "tiff"] as const;

export const ALL_SUPPORTED_EXTENSIONS = [
  ...PDF_EXTENSIONS,
  ...RICH_TEXT_EXTENSIONS,
  ...SPREADSHEET_EXTENSIONS,
  ...PRESENTATION_EXTENSIONS,
  ...IMAGE_EXTENSIONS,
];

export const EDITABLE_EXTENSIONS = [
  ...RICH_TEXT_EXTENSIONS,
  ...SPREADSHEET_EXTENSIONS,
  ...PRESENTATION_EXTENSIONS,
];

export function getFileExtension(path: string): string {
  const name = getBaseName(path);
  const idx = name.lastIndexOf(".");
  if (idx <= 0 || idx === name.length - 1) return "";
  return name.slice(idx + 1).toLowerCase();
}

export function getBaseName(path: string): string {
  if (!path) return "";
  const normalized = path.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

export function getDirName(path: string): string {
  const sep = path.includes("\\") ? "\\" : "/";
  const idx = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  return idx >= 0 ? path.slice(0, idx) : "";
}

export function joinPath(dir: string, fileName: string): string {
  if (!dir) return fileName;
  const sep = dir.includes("\\") ? "\\" : "/";
  const trimmed = dir.endsWith(sep) ? dir.slice(0, -1) : dir;
  return `${trimmed}${sep}${fileName}`;
}

export function replaceExtension(path: string, newExt: string): string {
  const cleanExt = newExt.startsWith(".") ? newExt.slice(1) : newExt;
  const dir = getDirName(path);
  const base = getBaseName(path);
  const dotIdx = base.lastIndexOf(".");
  const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  return joinPath(dir, `${stem}.${cleanExt}`);
}

export function appendSuffix(path: string, suffix: string, newExt?: string): string {
  const dir = getDirName(path);
  const base = getBaseName(path);
  const dotIdx = base.lastIndexOf(".");
  const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  const ext = newExt ? newExt.replace(/^\./, "") : dotIdx > 0 ? base.slice(dotIdx + 1) : "pdf";
  return joinPath(dir, `${stem}${suffix}.${ext}`);
}

export function getDocumentKind(path: string): DocumentKind {
  const ext = getFileExtension(path);
  if (ext === "pdf") return "pdf";
  if ((SPREADSHEET_EXTENSIONS as readonly string[]).includes(ext)) return "spreadsheet";
  if ((PRESENTATION_EXTENSIONS as readonly string[]).includes(ext)) return "presentation";
  if ((IMAGE_EXTENSIONS as readonly string[]).includes(ext)) return "image";
  return "rich_text";
}

export function isPdfFile(path: string): boolean {
  return getFileExtension(path) === "pdf";
}

export function isEditableFile(path: string): boolean {
  const ext = getFileExtension(path);
  return (EDITABLE_EXTENSIONS as readonly string[]).includes(ext);
}

export function isImageFile(path: string): boolean {
  const ext = getFileExtension(path);
  return (IMAGE_EXTENSIONS as readonly string[]).includes(ext);
}

export function toOpenDocument(path: string): OpenDocument {
  return {
    path,
    name: getBaseName(path),
    ext: getFileExtension(path),
    kind: getDocumentKind(path),
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let val = bytes;
  let unit = 0;
  while (val >= 1024 && unit < units.length - 1) {
    val /= 1024;
    unit++;
  }
  return `${val < 10 && unit > 0 ? val.toFixed(1) : Math.round(val)} ${units[unit]}`;
}

export function formatErrorMessage(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

export function colIndexToLetter(index: number): string {
  let n = index;
  let s = "";
  while (n >= 0) {
    s = String.fromCharCode((n % 26) + 65) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}
