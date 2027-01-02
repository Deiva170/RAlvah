import { useEffect, useState } from "react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  BookCopy,
  Copy,
  Crop,
  Download,
  Droplets,
  EyeOff,
  FileCheck2,
  FileEdit,
  FolderOpen,
  FolderSync,
  GitCompare,
  Hash,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Minimize2,
  PenTool,
  Plus,
  Printer,
  RotateCw,
  ScanText,
  Scissors,
  ShieldCheck,
  Sparkles,
  Stamp,
  Table2,
  Tag,
  Trash2,
  Unlock,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import {
  addImageWatermark,
  addPageNumbers,
  addSignature,
  addWatermark,
  aiChatTurn,
  autoCropPdf,
  batchOcrFolder,
  comparePdfs,
  compressPdf,
  convertPdfForEdit,
  cropPdf,
  embedAttachment,
  extractAttachmentsToDir,
  extractBookmarks,
  extractImagesFromPdf,
  flattenPdf,
  getOcrModelsStatus,
  htmlToPdf,
  imagesToPdf,
  listAttachments,
  mergePdfs,
  officeToPdf,
  organizePdf,
  overlayPdf,
  pdfInfo,
  pdfToImages,
  pdfToPdfa,
  protectPdf,
  redactPdf,
  removeImagesFromPdf,
  repairPdf,
  rotatePdf,
  runOcrStructured,
  saveSearchablePdf,
  saveTextFile,
  setBookmarks,
  setMetadata,
  splitDoublePages,
  splitPdf,
  splitPdfByBookmarks,
  splitPdfBySize,
  unlockPdf,
  type AppSettings,
  type BookmarkEntry,
  type CompareResult,
  type CompressResult,
  type EditableTargetFormat,
  type HardwareInfo,
  type OcrLang,
  type OcrLayoutMode,
  type OcrModelsStatus,
  type OcrModelVersion,
  type OcrResult,
  type OcrStructuredResult,
  type PdfInfo,
} from "../lib/api";
import PageToolsPanel from "./PageToolsPanel";
import PrintToolsPanel from "./PrintToolsPanel";
import SanitizePanel from "./SanitizePanel";
import {
  appendSuffix,
  formatBytes,
  formatErrorMessage,
  getBaseName,
  getDirName,
  replaceExtension,
  type OpenDocument,
  type ToolId,
} from "../lib/types";
import { t } from "../i18n";

interface ToolInspectorPanelProps {
  tool: ToolId;
  activeDoc: OpenDocument | null;
  pdfPageCount: number;
  settings: AppSettings;
  hardwareInfo: HardwareInfo | null;
  onClose: () => void;
  onOpenDocument: (path: string) => void;
  onOpenConvertModal: () => void;
  onToast: (type: "success" | "error" | "info", message: string) => void;
}

const TOOL_META: Record<ToolId, { titleKey: string; icon: typeof FileEdit }> = {
  edit: { titleKey: "welcome_qa_edit", icon: FileEdit },
  ocr: { titleKey: "welcome_qa_ocr", icon: ScanText },
  organize: { titleKey: "welcome_qa_organize", icon: Layers },
  page_tools: { titleKey: "rail_page_tools", icon: BookCopy },
  merge: { titleKey: "welcome_qa_merge", icon: FileCheck2 },
  split: { titleKey: "tool_split_panel", icon: Scissors },
  rotate: { titleKey: "tool_rotate_panel", icon: RotateCw },
  crop: { titleKey: "tool_crop_panel", icon: Crop },
  watermark: { titleKey: "rail_watermark", icon: Droplets },
  sign: { titleKey: "tool_sign_panel", icon: PenTool },
  page_numbers: { titleKey: "tool_pn_panel", icon: Hash },
  security: { titleKey: "tool_security_panel", icon: Lock },
  compress: { titleKey: "welcome_qa_compress", icon: Minimize2 },
  redact: { titleKey: "tool_redact_panel", icon: EyeOff },
  sanitize: { titleKey: "rail_sanitize", icon: ShieldCheck },
  flatten: { titleKey: "tool_flatten_panel", icon: Stamp },
  metadata: { titleKey: "tool_metadata_panel", icon: Tag },
  compare: { titleKey: "welcome_qa_compare", icon: GitCompare },
  repair: { titleKey: "tool_repair_panel", icon: Wrench },
  convert: { titleKey: "tool_convert_panel", icon: ArrowLeftRight },
  images: { titleKey: "rail_images", icon: ImageIcon },
  print_tools: { titleKey: "rail_print_tools", icon: Printer },
  batch_ocr: { titleKey: "rail_batch_ocr", icon: FolderSync },
};

export default function ToolInspectorPanel({
  tool,
  activeDoc,
  pdfPageCount,
  settings,
  hardwareInfo,
  onClose,
  onOpenDocument,
  onOpenConvertModal,
  onToast,
}: ToolInspectorPanelProps) {
  const activePdfPath = activeDoc?.kind === "pdf" ? activeDoc.path : "";
  const meta = TOOL_META[tool];
  const HeaderIcon = meta.icon;

  const [busy, setBusy] = useState(false);

  // Common OCR state
  const [ocrMode, setOcrMode] = useState<"flash" | "precise">(settings.ocr_mode);
  const [ocrLang, setOcrLang] = useState<OcrLang>(settings.ocr_lang || "latin");
  const [ocrModelVersion, setOcrModelVersion] = useState<OcrModelVersion>(
    settings.ocr_model_version || "auto"
  );
  const [ocrLayoutMode, setOcrLayoutMode] = useState<OcrLayoutMode>(
    settings.ocr_layout_mode || "auto"
  );
  const [modelsStatus, setModelsStatus] = useState<OcrModelsStatus | null>(null);
  const [ocrStructured, setOcrStructured] = useState<OcrStructuredResult | null>(null);
  const [selectedTableIdx, setSelectedTableIdx] = useState(0);
  const [ocrResult, setOcrResult] = useState<OcrResult | null>(null);
  const [ocrRawBackup, setOcrRawBackup] = useState<string | null>(null);
  const [aiPolishing, setAiPolishing] = useState(false);

  // Merge state
  const [mergeList, setMergeList] = useState<string[]>(activePdfPath ? [activePdfPath] : []);

  // Split state
  const [splitMode, setSplitMode] = useState<"all" | "ranges" | "size" | "bookmarks" | "double">("all");
  const [splitRanges, setSplitRanges] = useState("1-3");
  const [splitMaxMb, setSplitMaxMb] = useState(2);
  const [splitMaxLevel, setSplitMaxLevel] = useState(1);
  const [splitAxis, setSplitAxis] = useState<"vertical" | "horizontal">("vertical");
  const [splitRtl, setSplitRtl] = useState(false);
  const [splitOnlyLand, setSplitOnlyLand] = useState(true);
  const [splitOutDir, setSplitOutDir] = useState(activePdfPath ? getDirName(activePdfPath) : "");

  // Rotate state
  const [rotateAngle, setRotateAngle] = useState(90);
  const [rotatePages, setRotatePages] = useState("");

  // Organize state
  const [orgPages, setOrgPages] = useState<Array<{ orig: number; rot: number }>>([]);

  // Crop state
  const [cropUnit, setCropUnit] = useState<"pt" | "pct">("pt");
  const [cropLeft, setCropLeft] = useState(18);
  const [cropTop, setCropTop] = useState(18);
  const [cropRight, setCropRight] = useState(18);
  const [cropBottom, setCropBottom] = useState(18);
  const [autoCropThreshold, setAutoCropThreshold] = useState(248);
  const [autoCropPad, setAutoCropPad] = useState(6);
  const [autoCropDpi, setAutoCropDpi] = useState(100);

  // Watermark state
  const [wmTab, setWmTab] = useState<"text" | "image" | "overlay">("text");
  const [wmText, setWmText] = useState("CONFIDENCIAL");
  const [wmAngle, setWmAngle] = useState(45);
  const [wmOpacity, setWmOpacity] = useState(0.25);
  const [wmFontSize, setWmFontSize] = useState(48);
  const [wmImgPath, setWmImgPath] = useState("");
  const [wmImgScale, setWmImgScale] = useState(0.35);
  const [wmImgTile, setWmImgTile] = useState(false);
  const [wmImgX, setWmImgX] = useState(50);
  const [wmImgY, setWmImgY] = useState(50);
  const [wmImgPages, setWmImgPages] = useState("");
  const [ovPdfPath, setOvPdfPath] = useState("");
  const [ovPos, setOvPos] = useState<"foreground" | "background">("foreground");
  const [ovRepeat, setOvRepeat] = useState<"repeat_all" | "first_page_only" | "match_pages">("repeat_all");

  // Sign state
  const [sigImagePath, setSigImagePath] = useState("");
  const [sigPage, setSigPage] = useState(1);
  const [sigX, setSigX] = useState(65);
  const [sigY, setSigY] = useState(80);
  const [sigW, setSigW] = useState(25);

  // Page numbers state
  const [pnPosition, setPnPosition] = useState("bottom-center");
  const [pnFormat, setPnFormat] = useState("{n} / {total}");
  const [pnStart, setPnStart] = useState(1);

  // Security state
  const [secTab, setSecTab] = useState<"protect" | "unlock">("protect");
  const [userPass, setUserPass] = useState("");
  const [ownerPass, setOwnerPass] = useState("");
  const [unlockPass, setUnlockPass] = useState("");

  // Compress state
  const [compQuality, setCompQuality] = useState(72);
  const [compMaxDpi, setCompMaxDpi] = useState(150);
  const [compResult, setCompResult] = useState<CompressResult | null>(null);

  // Redact state
  const [redactQuery, setRedactQuery] = useState("");
  const [redactPage, setRedactPage] = useState("");

  // Metadata state
  const [metaTab, setMetaTab] = useState<"props" | "bookmarks" | "attachments">("props");
  const [metaInfo, setMetaInfo] = useState<PdfInfo | null>(null);
  const [metaTitle, setMetaTitle] = useState("");
  const [metaAuthor, setMetaAuthor] = useState("");
  const [metaSubject, setMetaSubject] = useState("");
  const [metaKeywords, setMetaKeywords] = useState("");
  const [bookmarksList, setBookmarksList] = useState<BookmarkEntry[]>([]);
  const [newBmTitle, setNewBmTitle] = useState("");
  const [newBmPage, setNewBmPage] = useState(1);
  const [attachmentsList, setAttachmentsList] = useState<string[]>([]);

  // Compare state
  const [compareA, setCompareA] = useState(activePdfPath);
  const [compareB, setCompareB] = useState("");
  const [compareResult, setCompareResult] = useState<CompareResult | null>(null);

  // Convert state
  const [convertTarget, setConvertTarget] = useState<EditableTargetFormat>("docx");
  const [officeInput, setOfficeInput] = useState(
    activeDoc && activeDoc.kind !== "pdf" && activeDoc.kind !== "image" ? activeDoc.path : ""
  );

  // Images state
  const [imgTab, setImgTab] = useState<"to_pdf" | "from_pdf" | "extract" | "remove">("to_pdf");
  const [imgList, setImgList] = useState<string[]>([]);
  const [pdfImgFormat, setPdfImgFormat] = useState<"png" | "jpg">("png");
  const [pdfImgDpi, setPdfImgDpi] = useState(150);

  // Batch OCR state
  const [batchInDir, setBatchInDir] = useState("");
  const [batchOutDir, setBatchOutDir] = useState("");
  const [batchResult, setBatchResult] = useState<string[] | null>(null);

  // Sync defaults when active doc or tool changes
  useEffect(() => {
    setOcrMode(settings.ocr_mode);
  }, [settings.ocr_mode]);

  useEffect(() => {
    setOcrLang(settings.ocr_lang || "latin");
  }, [settings.ocr_lang]);

  useEffect(() => {
    setOcrModelVersion(settings.ocr_model_version || "auto");
  }, [settings.ocr_model_version]);

  useEffect(() => {
    setOcrLayoutMode(settings.ocr_layout_mode || "auto");
  }, [settings.ocr_layout_mode]);

  useEffect(() => {
    if (tool === "ocr") {
      getOcrModelsStatus()
        .then(setModelsStatus)
        .catch(() => {});
    }
  }, [tool]);

  useEffect(() => {
    if (activePdfPath) {
      setMergeList((prev) => (prev.length === 0 ? [activePdfPath] : prev));
      setSplitOutDir((prev) => prev || getDirName(activePdfPath));
      setCompareA((prev) => prev || activePdfPath);
    }
  }, [activePdfPath]);

  useEffect(() => {
    if (tool === "organize" && activePdfPath) {
      const count = Math.max(0, pdfPageCount);
      if (count > 0) {
        setOrgPages(Array.from({ length: count }, (_, i) => ({ orig: i + 1, rot: 0 })));
      } else {
        pdfInfo(activePdfPath)
          .then((info) => {
            setOrgPages(
              Array.from({ length: info.page_count }, (_, i) => ({ orig: i + 1, rot: 0 }))
            );
          })
          .catch(() => {});
      }
    }
    if (tool === "metadata" && activePdfPath) {
      pdfInfo(activePdfPath)
        .then((info) => {
          setMetaInfo(info);
          setMetaTitle(info.title || "");
          setMetaAuthor(info.author || "");
          setMetaSubject(info.subject || "");
          setMetaKeywords(info.keywords || "");
        })
        .catch((err) => onToast("error", formatErrorMessage(err)));
    }
  }, [activePdfPath, onToast, pdfPageCount, tool]);

  const activeBackend = hardwareInfo?.active_backend || settings.gpu_mode || "cpu";
  const isGpuBackend =
    activeBackend.toLowerCase().includes("gpu") ||
    activeBackend.toLowerCase().includes("directml") ||
    activeBackend.toLowerCase().includes("dml") ||
    activeBackend.toLowerCase().includes("cuda");

  const pickSavePdf = async (suffix: string): Promise<string | null> => {
    const def = activePdfPath ? appendSuffix(activePdfPath, suffix, "pdf") : `ralvah${suffix}.pdf`;
    return saveDialog({
      defaultPath: def,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
  };

  const requirePdfNotice = () => (
    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-4 text-center text-xs text-[var(--text-secondary)]">
      {t("tool_require_pdf")}
    </div>
  );

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      onToast("error", formatErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const renderBody = () => {
    switch (tool) {
      case "edit":
        return (
          <div className="flex flex-col gap-3">
            {activeDoc?.kind === "pdf" ? (
              <>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {t("tool_edit_pdf_desc")}
                </p>
                <button
                  type="button"
                  onClick={onOpenConvertModal}
                  className="glass-btn glass-btn-primary w-full"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>{t("convert_before_edit_title")}</span>
                </button>
              </>
            ) : activeDoc && activeDoc.kind !== "image" ? (
              <div className="rounded-xl border border-[var(--success)]/30 bg-[var(--success-soft)] p-3.5 text-xs text-[var(--text-primary)]">
                {t("tool_edit_active_msg", activeDoc.name)}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">
                {t("tool_edit_empty_desc")}
              </p>
            )}
          </div>
        );

      case "ocr":
        return (
          <div className="flex flex-col gap-3.5">
            {!activeDoc && requirePdfNotice()}
            <div className="flex items-center justify-between rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] px-3 py-2">
              <span className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                <Zap className="h-3.5 w-3.5 text-[var(--accent)]" />
                {t("tool_ocr_engine")}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  isGpuBackend
                    ? "bg-[var(--success-soft)] text-[var(--success)]"
                    : "bg-[var(--accent-soft)] text-[var(--accent)]"
                }`}
              >
                {activeBackend}
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t("tool_ocr_rec_mode")}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(["flash", "precise"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setOcrMode(m)}
                    className={`glass-btn text-xs ${ocrMode === m ? "glass-btn-active" : ""}`}
                  >
                    {m === "flash" ? t("tool_ocr_flash_fast") : t("Precise")}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {t("settings_ocr_profile")}
              </label>
              <select
                value={ocrLang}
                onChange={(e) => setOcrLang(e.target.value as OcrLang)}
                className="glass-select h-8 py-0 text-xs"
              >
                <option value="latin">{t("ocr_lang_latin")}</option>
                <option value="auto">{t("ocr_lang_auto")}</option>
                <option value="multi">{t("ocr_lang_multi")}</option>
                <option value="cyrillic">{t("ocr_lang_cyrillic")}</option>
                <option value="korean">{t("ocr_lang_korean")}</option>
                <option value="arabic">{t("ocr_lang_arabic")}</option>
                <option value="devanagari">{t("ocr_lang_devanagari")}</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t("settings_ocr_engine_version")}
                </label>
                <select
                  value={ocrModelVersion}
                  onChange={(e) => setOcrModelVersion(e.target.value as OcrModelVersion)}
                  className="glass-select h-8 py-0 text-xs"
                >
                  <option value="auto">{t("settings_accel_auto")}</option>
                  <option value="v5">PP-OCRv5</option>
                  <option value="v6">PP-OCRv6</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t("settings_ocr_layout_mode")}
                </label>
                <select
                  value={ocrLayoutMode}
                  onChange={(e) => setOcrLayoutMode(e.target.value as OcrLayoutMode)}
                  className="glass-select h-8 py-0 text-xs"
                >
                  <option value="auto">{t("ocr_layout_auto")}</option>
                  <option value="geometric">{t("ocr_layout_geometric")}</option>
                  <option value="neural">{t("ocr_layout_neural")}</option>
                </select>
              </div>
            </div>

            {modelsStatus && ocrModelVersion === "v6" && !modelsStatus.has_v6 && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span className="min-w-0 break-words">{t("tool_ocr_missing_v6")}</span>
              </div>
            )}

            {modelsStatus && ocrLayoutMode === "neural" && !modelsStatus.has_neural_layout && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span className="min-w-0 break-words">{t("tool_ocr_missing_layout")}</span>
              </div>
            )}

            <button
              type="button"
              disabled={busy || !activeDoc}
              onClick={() =>
                runAction(async () => {
                  if (!activeDoc) return;
                  const structured = await runOcrStructured(
                    activeDoc.path,
                    ocrMode,
                    settings.gpu_mode,
                    ocrLang,
                    ocrModelVersion,
                    ocrLayoutMode
                  );
                  setOcrStructured(structured);
                  setSelectedTableIdx(0);
                  const res = structured.summary;
                  setOcrResult(res);
                  setOcrRawBackup(null);
                  onToast(
                    "success",
                    t(
                      "tool_ocr_done_toast",
                      res.pages,
                      (res.duration_ms / 1000).toFixed(1),
                      res.profile || res.backend
                    )
                  );
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanText className="h-4 w-4" />}
              <span>{t("tool_ocr_run")}</span>
            </button>

            {ocrResult && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span>
                    {t(
                      "tool_ocr_summary",
                      ocrResult.pages,
                      ocrResult.profile || ocrResult.backend,
                      (ocrResult.duration_ms / 1000).toFixed(1)
                    )}
                  </span>
                </div>
                <textarea
                  readOnly
                  value={ocrResult.text}
                  rows={9}
                  className="glass-textarea glass-scrollbar font-mono text-[11px] leading-relaxed"
                />
                {settings.ai_enabled && settings.ai_api_key.trim().length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={aiPolishing || !ocrResult.text.trim()}
                      onClick={async () => {
                        setAiPolishing(true);
                        try {
                          const baseText = ocrRawBackup ?? ocrResult.text;
                          const aiRes = await aiChatTurn({
                            messages: [
                              {
                                role: "user",
                                content:
                                  "Corrige únicamente errores evidentes de OCR (tildes, ñ, letras confundidas y puntuación) manteniendo el idioma original, los saltos de línea y exactamente los encabezados `=== Página N ===` y `--- Imagen N ---`. No agregues explicaciones, devuelve SOLO el texto corregido:\n\n" +
                                  baseText,
                              },
                            ],
                          });
                          if (aiRes.reply?.trim()) {
                            if (ocrRawBackup === null) setOcrRawBackup(ocrResult.text);
                            setOcrResult({ ...ocrResult, text: aiRes.reply.trim() });
                            onToast("success", t("tool_ocr_ai_done"));
                          }
                        } catch (err) {
                          onToast("error", formatErrorMessage(err));
                        } finally {
                          setAiPolishing(false);
                        }
                      }}
                      className="glass-btn flex-1 border-emerald-500/40 text-xs text-emerald-400 hover:border-emerald-400"
                    >
                      {aiPolishing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>{t("tool_ocr_ai_polish")}</span>
                    </button>
                    {ocrRawBackup !== null && (
                      <button
                        type="button"
                        onClick={() => {
                          setOcrResult({ ...ocrResult, text: ocrRawBackup });
                          setOcrRawBackup(null);
                        }}
                        className="glass-btn text-xs"
                      >
                        {t("tool_ocr_original")}
                      </button>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(ocrResult.text).catch(() => {});
                      onToast("info", t("toast_copied_clipboard"));
                    }}
                    className="glass-btn text-xs"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{t("common_copy")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      runAction(async () => {
                        if (!activeDoc) return;
                        const dest = await saveDialog({
                          defaultPath: replaceExtension(activeDoc.path, "txt"),
                          filters: [{ name: "TXT", extensions: ["txt"] }],
                        });
                        if (!dest) return;
                        await saveTextFile(dest, ocrResult.text);
                        onToast("success", t("toast_txt_saved", getBaseName(dest)));
                      })
                    }
                    className="glass-btn text-xs"
                  >
                    <span>{t("common_save_txt")}</span>
                  </button>
                </div>

                {(() => {
                  const tables =
                    ocrStructured?.pages.flatMap((p) =>
                      (p.tables || []).map((tbl) => ({
                        pageNumber: p.page_index + 1,
                        table: tbl,
                      }))
                    ) ?? [];
                  if (tables.length === 0) return null;
                  const safeIdx = Math.min(selectedTableIdx, tables.length - 1);
                  const active = tables[safeIdx];
                  const rowCount = active.table.rows.length;
                  const colCount = active.table.rows.reduce(
                    (max, row) => Math.max(max, row.length),
                    0
                  );
                  const wrapHtmlDoc = (fragment: string) =>
                    `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{font-family:system-ui,sans-serif;padding:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd5e1;padding:6px 10px;text-align:left}</style></head><body>${fragment}</body></html>`;

                  return (
                    <div className="mt-1 flex flex-col gap-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                          <Table2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                          <span>{t("tool_ocr_tables_title", tables.length)}</span>
                        </span>
                        <span className="text-[10.5px] text-[var(--text-muted)]">
                          {t("tool_ocr_table_meta", active.pageNumber, rowCount, colCount)}
                        </span>
                      </div>

                      {tables.length > 1 && (
                        <select
                          value={safeIdx}
                          onChange={(e) => setSelectedTableIdx(Number(e.target.value))}
                          className="glass-select h-7 py-0 text-[11px]"
                        >
                          {tables.map((item, idx) => (
                            <option key={`${item.pageNumber}-${idx}`} value={idx}>
                              {t(
                                "tool_ocr_table_option",
                                idx + 1,
                                item.pageNumber,
                                item.table.rows.length
                              )}
                            </option>
                          ))}
                        </select>
                      )}

                      <textarea
                        readOnly
                        value={active.table.markdown}
                        rows={5}
                        className="glass-textarea glass-scrollbar font-mono text-[10.5px] leading-relaxed"
                      />

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard
                              .writeText(active.table.markdown)
                              .catch(() => {});
                            onToast("info", t("toast_copied_clipboard"));
                          }}
                          className="glass-btn h-7 text-[11px]"
                        >
                          <Copy className="h-3 w-3" />
                          <span>{t("tool_ocr_copy_md")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            runAction(async () => {
                              if (!activeDoc) return;
                              const dest = await saveDialog({
                                defaultPath: appendSuffix(
                                  activeDoc.path,
                                  `_table_${safeIdx + 1}`,
                                  "md"
                                ),
                                filters: [{ name: "Markdown", extensions: ["md"] }],
                              });
                              if (!dest) return;
                              await saveTextFile(dest, active.table.markdown);
                              onToast("success", t("tool_ocr_table_saved", getBaseName(dest)));
                            })
                          }
                          className="glass-btn h-7 text-[11px]"
                        >
                          <Download className="h-3 w-3" />
                          <span>{t("tool_ocr_save_md")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(active.table.html).catch(() => {});
                            onToast("info", t("toast_copied_clipboard"));
                          }}
                          className="glass-btn h-7 text-[11px]"
                        >
                          <Copy className="h-3 w-3" />
                          <span>{t("tool_ocr_copy_html")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            runAction(async () => {
                              if (!activeDoc) return;
                              const dest = await saveDialog({
                                defaultPath: appendSuffix(
                                  activeDoc.path,
                                  `_table_${safeIdx + 1}`,
                                  "html"
                                ),
                                filters: [{ name: "HTML", extensions: ["html"] }],
                              });
                              if (!dest) return;
                              await saveTextFile(dest, wrapHtmlDoc(active.table.html));
                              onToast("success", t("tool_ocr_table_saved", getBaseName(dest)));
                            })
                          }
                          className="glass-btn h-7 text-[11px]"
                        >
                          <Download className="h-3 w-3" />
                          <span>{t("tool_ocr_save_html")}</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}

            {activeDoc && (activeDoc.kind === "pdf" || activeDoc.kind === "image") && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    const base = activeDoc.path;
                    const out = await saveDialog({
                      defaultPath: appendSuffix(base, "_ocr", "pdf"),
                      filters: [{ name: "PDF", extensions: ["pdf"] }],
                    });
                    if (!out) return;
                    const res = await saveSearchablePdf(
                      base,
                      out,
                      ocrMode,
                      settings.gpu_mode,
                      ocrLang,
                      ocrModelVersion,
                      ocrLayoutMode
                    );
                    onToast("success", t("toast_searchable_pdf_created", getBaseName(res)));
                    onOpenDocument(res);
                  })
                }
                className="glass-btn w-full text-xs"
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                <span>{t("common_save_searchable_pdf")}</span>
              </button>
            )}
          </div>
        );

      case "merge":
        return (
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={async () => {
                const picked = await openDialog({
                  multiple: true,
                  filters: [{ name: "PDF", extensions: ["pdf"] }],
                });
                if (!picked) return;
                const paths = Array.isArray(picked) ? picked : [picked];
                setMergeList((prev) => [...prev, ...paths]);
              }}
              className="glass-btn w-full text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t("tool_merge_add")}</span>
            </button>

            <div className="flex flex-col gap-1.5">
              {mergeList.length === 0 && (
                <div className="rounded-xl border border-dashed border-[var(--glass-border-strong)] p-4 text-center text-xs text-[var(--text-muted)]">
                  {t("tool_merge_empty")}
                </div>
              )}
              {mergeList.map((p, idx) => (
                <div
                  key={`${p}-${idx}`}
                  className="flex items-center gap-1.5 rounded-lg border border-[var(--glass-border)] bg-[var(--glass-surface)] px-2.5 py-1.5 text-xs"
                >
                  <span className="truncate flex-1" title={p}>
                    {idx + 1}. {getBaseName(p)}
                  </span>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => {
                      const next = [...mergeList];
                      [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                      setMergeList(next);
                    }}
                    className="rounded p-1 hover:bg-[var(--glass-hover)] disabled:opacity-30"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === mergeList.length - 1}
                    onClick={() => {
                      const next = [...mergeList];
                      [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                      setMergeList(next);
                    }}
                    className="rounded p-1 hover:bg-[var(--glass-hover)] disabled:opacity-30"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMergeList((prev) => prev.filter((_, i) => i !== idx))}
                    className="rounded p-1 text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              disabled={busy || mergeList.length < 2}
              onClick={() =>
                runAction(async () => {
                  const out = await saveDialog({
                    defaultPath: "fusionado.pdf",
                    filters: [{ name: "PDF", extensions: ["pdf"] }],
                  });
                  if (!out) return;
                  const res = await mergePdfs(mergeList, out);
                  onToast("success", t("tool_merge_done", getBaseName(res)));
                  onOpenDocument(res);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileCheck2 className="h-4 w-4" />}
              <span>{t("tool_merge_btn", mergeList.length)}</span>
            </button>
          </div>
        );

      case "page_tools":
        return (
          <PageToolsPanel
            activePdfPath={activePdfPath}
            busy={busy}
            runAction={runAction}
            pickSavePdf={pickSavePdf}
            onOpenDocument={onOpenDocument}
            onToast={onToast}
            requirePdfNotice={requirePdfNotice}
          />
        );

      case "sanitize":
        return (
          <SanitizePanel
            activePdfPath={activePdfPath}
            busy={busy}
            runAction={runAction}
            pickSavePdf={pickSavePdf}
            onOpenDocument={onOpenDocument}
            onToast={onToast}
            requirePdfNotice={requirePdfNotice}
          />
        );

      case "print_tools":
        return (
          <PrintToolsPanel
            activePdfPath={activePdfPath}
            busy={busy}
            runAction={runAction}
            pickSavePdf={pickSavePdf}
            onOpenDocument={onOpenDocument}
            onToast={onToast}
            requirePdfNotice={requirePdfNotice}
          />
        );

      case "split":
        return (
          <div className="flex flex-col gap-3">
            {!activePdfPath && requirePdfNotice()}
            <div className="flex flex-wrap gap-1.5">
              {([
                { id: "all", labelKey: "tool_split_all" },
                { id: "ranges", labelKey: "tool_split_ranges" },
                { id: "size", labelKey: "sp_mode_size" },
                { id: "bookmarks", labelKey: "sp_mode_bookmarks" },
                { id: "double", labelKey: "sp_mode_double" },
              ] as const).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSplitMode(m.id)}
                  className={`glass-btn h-7 px-2.5 text-[11px] ${
                    splitMode === m.id ? "glass-btn-active" : ""
                  }`}
                >
                  {t(m.labelKey)}
                </button>
              ))}
            </div>

            {splitMode === "ranges" && (
              <div className="space-y-1">
                <label className="text-[11px] text-[var(--text-muted)]">{t("tool_split_ranges_label")}</label>
                <input
                  type="text"
                  value={splitRanges}
                  onChange={(e) => setSplitRanges(e.target.value)}
                  className="glass-input"
                  placeholder="1-3, 5, 7-9"
                />
              </div>
            )}

            {splitMode === "size" && (
              <div className="space-y-1">
                <label className="text-[11px] text-[var(--text-muted)]">{t("sp_max_mb")}</label>
                <input
                  type="number"
                  min={0.1}
                  step={0.5}
                  value={splitMaxMb}
                  onChange={(e) => setSplitMaxMb(Math.max(0.1, Number(e.target.value) || 2))}
                  className="glass-input"
                />
              </div>
            )}

            {splitMode === "bookmarks" && (
              <div className="space-y-1">
                <label className="text-[11px] text-[var(--text-muted)]">{t("sp_max_level")}</label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={splitMaxLevel}
                  onChange={(e) => setSplitMaxLevel(Math.max(1, Number(e.target.value) || 1))}
                  className="glass-input"
                />
              </div>
            )}

            {splitMode === "double" && (
              <div className="flex flex-col gap-2">
                <select
                  value={splitAxis}
                  onChange={(e) => setSplitAxis(e.target.value as "vertical" | "horizontal")}
                  className="glass-select h-8 py-0 text-xs"
                >
                  <option value="vertical">{t("sp_axis_vertical")}</option>
                  <option value="horizontal">{t("sp_axis_horizontal")}</option>
                </select>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={splitRtl}
                    onChange={(e) => setSplitRtl(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span>{t("sp_rtl")}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={splitOnlyLand}
                    onChange={(e) => setSplitOnlyLand(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span>{t("sp_only_landscape")}</span>
                </label>
              </div>
            )}

            {splitMode !== "double" && (
              <div className="space-y-1">
                <label className="text-[11px] text-[var(--text-muted)]">{t("tool_output_folder")}</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={splitOutDir}
                    onChange={(e) => setSplitOutDir(e.target.value)}
                    className="glass-input flex-1 text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const dir = await openDialog({ directory: true });
                      if (typeof dir === "string") setSplitOutDir(dir);
                    }}
                    className="glass-icon-btn h-9 w-9 border border-[var(--glass-border)] bg-[var(--glass-surface)] text-[var(--text-primary)] hover:bg-[var(--glass-elevated)]"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={busy || !activePdfPath || (splitMode !== "double" && !splitOutDir)}
              onClick={() =>
                runAction(async () => {
                  if (splitMode === "size") {
                    const files = await splitPdfBySize(activePdfPath, splitOutDir, splitMaxMb);
                    onToast("success", t("tool_split_done", files.length));
                  } else if (splitMode === "bookmarks") {
                    const files = await splitPdfByBookmarks(activePdfPath, splitOutDir, splitMaxLevel);
                    onToast("success", t("tool_split_done", files.length));
                  } else if (splitMode === "double") {
                    const out = await pickSavePdf("_single_pages");
                    if (!out) return;
                    const res = await splitDoublePages(
                      activePdfPath,
                      out,
                      splitAxis,
                      splitRtl,
                      splitOnlyLand
                    );
                    onToast("success", t("pt_done_saved", getBaseName(res)));
                    onOpenDocument(res);
                  } else {
                    const files = await splitPdf(
                      activePdfPath,
                      splitOutDir,
                      splitMode,
                      splitMode === "ranges" ? splitRanges : undefined
                    );
                    onToast("success", t("tool_split_done", files.length));
                  }
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Scissors className="h-4 w-4" />}
              <span>{t("tool_split_panel")}</span>
            </button>
          </div>
        );

      case "rotate":
        return (
          <div className="flex flex-col gap-3">
            {!activePdfPath && requirePdfNotice()}
            <div className="space-y-1.5">
              <label className="text-[11px] text-[var(--text-muted)]">{t("tool_rotate_angle")}</label>
              <div className="grid grid-cols-4 gap-1.5">
                {[90, 180, 270, -90].map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setRotateAngle(a)}
                    className={`glass-btn px-1 text-xs ${rotateAngle === a ? "glass-btn-active" : ""}`}
                  >
                    {a}°
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">
                {t("tool_rotate_pages")}
              </label>
              <input
                type="text"
                value={rotatePages}
                onChange={(e) => setRotatePages(e.target.value)}
                placeholder={t("tool_rotate_pages_ph")}
                className="glass-input"
              />
            </div>
            <button
              type="button"
              disabled={busy || !activePdfPath}
              onClick={() =>
                runAction(async () => {
                  const out = await pickSavePdf("_rotado");
                  if (!out) return;
                  const res = await rotatePdf(
                    activePdfPath,
                    out,
                    rotateAngle,
                    rotatePages.trim() || undefined
                  );
                  onToast("success", t("tool_rotate_done", getBaseName(res)));
                  onOpenDocument(res);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCw className="h-4 w-4" />}
              <span>{t("tool_rotate_apply")}</span>
            </button>
          </div>
        );

      case "organize":
        return (
          <div className="flex flex-col gap-3">
            {!activePdfPath && requirePdfNotice()}
            {activePdfPath && (
              <>
                <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                  <span>{t("tool_org_count", orgPages.length)}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setOrgPages(
                        Array.from({ length: pdfPageCount || orgPages.length }, (_, i) => ({
                          orig: i + 1,
                          rot: 0,
                        }))
                      )
                    }
                    className="text-[11px] text-[var(--accent)] hover:underline"
                  >
                    {t("img_reset")}
                  </button>
                </div>

                <div className="glass-scrollbar flex max-h-[340px] flex-col gap-1.5 overflow-y-auto pr-1">
                  {orgPages.map((p, idx) => (
                    <div
                      key={`${p.orig}-${idx}`}
                      className="flex items-center gap-1.5 rounded-lg border border-[var(--glass-border)] bg-[var(--glass-surface)] px-2.5 py-1.5 text-xs"
                    >
                      <span className="flex-1 font-medium">
                        {t("pdf_page_n", p.orig)}
                        {p.rot !== 0 && (
                          <span className="ml-1.5 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] text-[var(--accent)]">
                            {p.rot}°
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setOrgPages((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, rot: (item.rot + 90) % 360 } : item
                            )
                          )
                        }
                        data-tip={t("tool_org_rotate_tip")}
                        data-tip-side="left"
                        aria-label={t("tool_org_rotate_tip")}
                        className="rounded p-1 hover:bg-[var(--glass-hover)]"
                      >
                        <RotateCw className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => {
                          const next = [...orgPages];
                          [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                          setOrgPages(next);
                        }}
                        className="rounded p-1 hover:bg-[var(--glass-hover)] disabled:opacity-30"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === orgPages.length - 1}
                        onClick={() => {
                          const next = [...orgPages];
                          [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                          setOrgPages(next);
                        }}
                        className="rounded p-1 hover:bg-[var(--glass-hover)] disabled:opacity-30"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={orgPages.length <= 1}
                        onClick={() => setOrgPages((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded p-1 text-[var(--danger)] hover:bg-[var(--danger-soft)] disabled:opacity-30"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={busy || orgPages.length === 0}
                  onClick={() =>
                    runAction(async () => {
                      const out = await pickSavePdf("_organizado");
                      if (!out) return;
                      const order = orgPages.map((p) => p.orig);
                      const rotations: Record<string, number> = {};
                      orgPages.forEach((p, idx) => {
                        if (p.rot !== 0) rotations[String(idx + 1)] = p.rot;
                      });
                      const res = await organizePdf(activePdfPath, out, order, rotations);
                      onToast("success", t("tool_org_done", getBaseName(res)));
                      onOpenDocument(res);
                    })
                  }
                  className="glass-btn glass-btn-primary w-full"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" />}
                  <span>{t("tool_org_save")}</span>
                </button>
              </>
            )}
          </div>
        );

      case "crop":
        return (
          <div className="flex flex-col gap-3">
            {!activePdfPath && requirePdfNotice()}
            <div className="grid grid-cols-2 gap-2">
              {(["pt", "pct"] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setCropUnit(u)}
                  className={`glass-btn text-xs ${cropUnit === u ? "glass-btn-active" : ""}`}
                >
                  {u === "pt" ? t("tool_crop_pt") : t("tool_crop_pct")}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { label: t("tool_crop_left"), val: cropLeft, set: setCropLeft },
                { label: t("tool_crop_right"), val: cropRight, set: setCropRight },
                { label: t("tool_crop_top"), val: cropTop, set: setCropTop },
                { label: t("tool_crop_bottom"), val: cropBottom, set: setCropBottom },
              ].map((f) => (
                <div key={f.label} className="space-y-1">
                  <label className="text-[11px] text-[var(--text-muted)]">
                    {f.label} ({cropUnit})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={f.val}
                    onChange={(e) => f.set(Number(e.target.value) || 0)}
                    className="glass-input"
                  />
                </div>
              ))}
            </div>
            <button
              type="button"
              disabled={busy || !activePdfPath}
              onClick={() =>
                runAction(async () => {
                  const out = await pickSavePdf("_recortado");
                  if (!out) return;
                  const res = await cropPdf(
                    activePdfPath,
                    out,
                    cropLeft,
                    cropTop,
                    cropRight,
                    cropBottom,
                    cropUnit
                  );
                  onToast("success", t("tool_crop_done", getBaseName(res)));
                  onOpenDocument(res);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crop className="h-4 w-4" />}
              <span>{t("img_apply_crop")}</span>
            </button>

            <div className="mt-1 flex flex-col gap-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-3">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                {t("cr_auto_title")}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <div className="space-y-1">
                  <label className="text-[10px] text-[var(--text-muted)]">{t("cr_auto_thresh")}</label>
                  <input
                    type="number"
                    min={180}
                    max={255}
                    value={autoCropThreshold}
                    onChange={(e) => setAutoCropThreshold(Number(e.target.value) || 248)}
                    className="glass-input h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-[var(--text-muted)]">{t("cr_auto_pad")}</label>
                  <input
                    type="number"
                    min={0}
                    value={autoCropPad}
                    onChange={(e) => setAutoCropPad(Number(e.target.value) || 0)}
                    className="glass-input h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] text-[var(--text-muted)]">DPI</label>
                  <input
                    type="number"
                    min={50}
                    max={200}
                    value={autoCropDpi}
                    onChange={(e) => setAutoCropDpi(Number(e.target.value) || 100)}
                    className="glass-input h-8 text-xs"
                  />
                </div>
              </div>
              <button
                type="button"
                disabled={busy || !activePdfPath}
                onClick={() =>
                  runAction(async () => {
                    const out = await pickSavePdf("_autocrop");
                    if (!out) return;
                    const res = await autoCropPdf(
                      activePdfPath,
                      out,
                      autoCropThreshold,
                      autoCropPad,
                      autoCropDpi
                    );
                    onToast("success", t("tool_crop_done", getBaseName(res)));
                    onOpenDocument(res);
                  })
                }
                className="glass-btn w-full text-xs"
              >
                <Crop className="h-3.5 w-3.5" />
                <span>{t("cr_auto_btn")}</span>
              </button>
            </div>
          </div>
        );

      case "watermark":
        return (
          <div className="flex flex-col gap-3">
            {!activePdfPath && requirePdfNotice()}
            <div className="grid grid-cols-3 gap-1.5">
              {([
                { id: "text", labelKey: "wm_tab_text" },
                { id: "image", labelKey: "wm_tab_image" },
                { id: "overlay", labelKey: "wm_tab_overlay" },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setWmTab(tab.id)}
                  className={`glass-btn h-7 px-2 text-[11px] ${
                    wmTab === tab.id ? "glass-btn-active" : ""
                  }`}
                >
                  {t(tab.labelKey)}
                </button>
              ))}
            </div>

            {wmTab === "text" && (
              <>
                <div className="space-y-1">
                  <label className="text-[11px] text-[var(--text-muted)]">{t("tool_wm_text")}</label>
                  <input
                    type="text"
                    value={wmText}
                    onChange={(e) => setWmText(e.target.value)}
                    className="glass-input"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[11px] text-[var(--text-muted)]">{t("tool_wm_angle")}</label>
                    <input
                      type="number"
                      value={wmAngle}
                      onChange={(e) => setWmAngle(Number(e.target.value) || 0)}
                      className="glass-input"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-[var(--text-muted)]">{t("tool_wm_size")}</label>
                    <input
                      type="number"
                      min={8}
                      max={200}
                      value={wmFontSize}
                      onChange={(e) => setWmFontSize(Number(e.target.value) || 36)}
                      className="glass-input"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                    <span>{t("tool_wm_opacity")}</span>
                    <span>{Math.round(wmOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={wmOpacity}
                    onChange={(e) => setWmOpacity(Number(e.target.value))}
                    className="glass-range"
                  />
                </div>
                <button
                  type="button"
                  disabled={busy || !activePdfPath || !wmText.trim()}
                  onClick={() =>
                    runAction(async () => {
                      const out = await pickSavePdf("_marca");
                      if (!out) return;
                      const res = await addWatermark(
                        activePdfPath,
                        out,
                        wmText,
                        wmAngle,
                        wmOpacity,
                        wmFontSize
                      );
                      onToast("success", t("tool_wm_done", getBaseName(res)));
                      onOpenDocument(res);
                    })
                  }
                  className="glass-btn glass-btn-primary w-full"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Droplets className="h-4 w-4" />}
                  <span>{t("tool_wm_apply")}</span>
                </button>
              </>
            )}

            {wmTab === "image" && (
              <>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    readOnly
                    value={wmImgPath ? getBaseName(wmImgPath) : ""}
                    placeholder={t("wm_pick_img")}
                    className="glass-input flex-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const picked = await openDialog({
                        multiple: false,
                        filters: [{ name: "PNG / JPG", extensions: ["png", "jpg", "jpeg"] }],
                      });
                      if (typeof picked === "string") setWmImgPath(picked);
                    }}
                    className="glass-icon-btn h-9 w-9 border border-[var(--glass-border)] bg-[var(--glass-surface)] text-[var(--text-primary)]"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[11px] text-[var(--text-muted)]">{t("tool_wm_angle")}</label>
                    <input
                      type="number"
                      value={wmAngle}
                      onChange={(e) => setWmAngle(Number(e.target.value) || 0)}
                      className="glass-input"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-[var(--text-muted)]">{t("wm_scale")}</label>
                    <input
                      type="number"
                      min={0.05}
                      max={1.2}
                      step={0.05}
                      value={wmImgScale}
                      onChange={(e) => setWmImgScale(Number(e.target.value) || 0.35)}
                      className="glass-input"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                    <span>{t("tool_wm_opacity")}</span>
                    <span>{Math.round(wmOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={wmOpacity}
                    onChange={(e) => setWmOpacity(Number(e.target.value))}
                    className="glass-range"
                  />
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={wmImgTile}
                    onChange={(e) => setWmImgTile(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span>{t("wm_tile")}</span>
                </label>
                {!wmImgTile && (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-[11px] text-[var(--text-muted)]">X (%)</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={wmImgX}
                        onChange={(e) => setWmImgX(Number(e.target.value) || 50)}
                        className="glass-input"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[var(--text-muted)]">Y (%)</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={wmImgY}
                        onChange={(e) => setWmImgY(Number(e.target.value) || 50)}
                        className="glass-input"
                      />
                    </div>
                  </div>
                )}
                <input
                  type="text"
                  value={wmImgPages}
                  onChange={(e) => setWmImgPages(e.target.value)}
                  placeholder={t("tool_rotate_pages")}
                  className="glass-input text-xs"
                />
                <button
                  type="button"
                  disabled={busy || !activePdfPath || !wmImgPath}
                  onClick={() =>
                    runAction(async () => {
                      const out = await pickSavePdf("_img_wm");
                      if (!out) return;
                      const res = await addImageWatermark(
                        activePdfPath,
                        wmImgPath,
                        out,
                        wmOpacity,
                        wmImgScale,
                        wmAngle,
                        wmImgTile,
                        wmImgX,
                        wmImgY,
                        wmImgPages || undefined
                      );
                      onToast("success", t("tool_wm_done", getBaseName(res)));
                      onOpenDocument(res);
                    })
                  }
                  className="glass-btn glass-btn-primary w-full"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />}
                  <span>{t("tool_wm_apply")}</span>
                </button>
              </>
            )}

            {wmTab === "overlay" && (
              <>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    readOnly
                    value={ovPdfPath ? getBaseName(ovPdfPath) : ""}
                    placeholder={t("ov_pick_pdf")}
                    className="glass-input flex-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const picked = await openDialog({
                        multiple: false,
                        filters: [{ name: "PDF", extensions: ["pdf"] }],
                      });
                      if (typeof picked === "string") setOvPdfPath(picked);
                    }}
                    className="glass-icon-btn h-9 w-9 border border-[var(--glass-border)] bg-[var(--glass-surface)] text-[var(--text-primary)]"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={ovPos}
                    onChange={(e) => setOvPos(e.target.value as "foreground" | "background")}
                    className="glass-select h-8 py-0 text-xs"
                  >
                    <option value="foreground">{t("ov_pos_fg")}</option>
                    <option value="background">{t("ov_pos_bg")}</option>
                  </select>
                  <select
                    value={ovRepeat}
                    onChange={(e) =>
                      setOvRepeat(
                        e.target.value as "repeat_all" | "first_page_only" | "match_pages"
                      )
                    }
                    className="glass-select h-8 py-0 text-xs"
                  >
                    <option value="repeat_all">{t("ov_rep_all")}</option>
                    <option value="first_page_only">{t("ov_rep_first")}</option>
                    <option value="match_pages">{t("ov_rep_match")}</option>
                  </select>
                </div>
                <button
                  type="button"
                  disabled={busy || !activePdfPath || !ovPdfPath}
                  onClick={() =>
                    runAction(async () => {
                      const out = await pickSavePdf("_overlay");
                      if (!out) return;
                      const res = await overlayPdf(activePdfPath, ovPdfPath, out, ovPos, ovRepeat);
                      onToast("success", t("pt_done_saved", getBaseName(res)));
                      onOpenDocument(res);
                    })
                  }
                  className="glass-btn glass-btn-primary w-full"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" />}
                  <span>{t("ov_apply")}</span>
                </button>
              </>
            )}
          </div>
        );

      case "sign":
        return (
          <div className="flex flex-col gap-3">
            {!activePdfPath && requirePdfNotice()}
            <button
              type="button"
              onClick={async () => {
                const picked = await openDialog({
                  multiple: false,
                  filters: [{ name: t("dialog_filter_images"), extensions: ["png", "jpg", "jpeg", "webp"] }],
                });
                if (typeof picked === "string") setSigImagePath(picked);
              }}
              className="glass-btn w-full text-xs"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span className="truncate">
                {sigImagePath ? getBaseName(sigImagePath) : t("tool_sign_pick_img")}
              </span>
            </button>

            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("pdf_page_label")}</label>
              <input
                type="number"
                min={1}
                max={pdfPageCount || 999}
                value={sigPage}
                onChange={(e) => setSigPage(Math.max(1, Number(e.target.value) || 1))}
                className="glass-input"
              />
            </div>

            {[
              { label: t("tool_sign_x"), val: sigX, set: setSigX },
              { label: t("tool_sign_y"), val: sigY, set: setSigY },
              { label: t("tool_sign_w"), val: sigW, set: setSigW },
            ].map((s) => (
              <div key={s.label} className="space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                  <span>{s.label}</span>
                  <span>{s.val}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={95}
                  value={s.val}
                  onChange={(e) => s.set(Number(e.target.value))}
                  className="glass-range"
                />
              </div>
            ))}

            {/* Visual miniature page preview */}
            <div className="relative mx-auto aspect-[210/297] w-28 rounded border border-[var(--glass-border-strong)] bg-white shadow">
              <div
                className="absolute flex h-4 items-center justify-center rounded border border-blue-500 bg-blue-500/20 text-[8px] font-bold text-blue-700"
                style={{
                  left: `${sigX}%`,
                  top: `${sigY}%`,
                  width: `${sigW}%`,
                  transform: "translate(-50%, -50%)",
                }}
              >
                {t("tool_sign_badge")}
              </div>
            </div>

            <button
              type="button"
              disabled={busy || !activePdfPath || !sigImagePath}
              onClick={() =>
                runAction(async () => {
                  const out = await pickSavePdf("_firmado");
                  if (!out) return;
                  const res = await addSignature(
                    activePdfPath,
                    out,
                    sigImagePath,
                    sigPage,
                    sigX,
                    sigY,
                    sigW
                  );
                  onToast("success", t("tool_sign_done", getBaseName(res)));
                  onOpenDocument(res);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PenTool className="h-4 w-4" />}
              <span>{t("tool_sign_apply")}</span>
            </button>
          </div>
        );

      case "page_numbers":
        return (
          <div className="flex flex-col gap-3">
            {!activePdfPath && requirePdfNotice()}
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("tool_pn_position")}</label>
              <select
                value={pnPosition}
                onChange={(e) => setPnPosition(e.target.value)}
                className="glass-select"
              >
                <option value="bottom-center">{t("pos_bottom_center")}</option>
                <option value="bottom-left">{t("pos_bottom_left")}</option>
                <option value="bottom-right">{t("pos_bottom_right")}</option>
                <option value="top-center">{t("pos_top_center")}</option>
                <option value="top-left">{t("pos_top_left")}</option>
                <option value="top-right">{t("pos_top_right")}</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("tool_pn_format")}</label>
              <input
                type="text"
                value={pnFormat}
                onChange={(e) => setPnFormat(e.target.value)}
                className="glass-input"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("tool_pn_start")}</label>
              <input
                type="number"
                min={1}
                value={pnStart}
                onChange={(e) => setPnStart(Math.max(1, Number(e.target.value) || 1))}
                className="glass-input"
              />
            </div>
            <button
              type="button"
              disabled={busy || !activePdfPath}
              onClick={() =>
                runAction(async () => {
                  const out = await pickSavePdf("_numerado");
                  if (!out) return;
                  const res = await addPageNumbers(
                    activePdfPath,
                    out,
                    pnPosition,
                    pnFormat,
                    pnStart
                  );
                  onToast("success", t("tool_pn_done", getBaseName(res)));
                  onOpenDocument(res);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Hash className="h-4 w-4" />}
              <span>{t("tool_pn_apply")}</span>
            </button>
          </div>
        );

      case "security":
        return (
          <div className="flex flex-col gap-3">
            {!activePdfPath && requirePdfNotice()}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSecTab("protect")}
                className={`glass-btn text-xs ${secTab === "protect" ? "glass-btn-active" : ""}`}
              >
                <Lock className="h-3.5 w-3.5" />
                <span>{t("tool_sec_protect")}</span>
              </button>
              <button
                type="button"
                onClick={() => setSecTab("unlock")}
                className={`glass-btn text-xs ${secTab === "unlock" ? "glass-btn-active" : ""}`}
              >
                <Unlock className="h-3.5 w-3.5" />
                <span>{t("tool_sec_unlock")}</span>
              </button>
            </div>

            {secTab === "protect" ? (
              <>
                <input
                  type="password"
                  value={userPass}
                  onChange={(e) => setUserPass(e.target.value)}
                  placeholder={t("tool_sec_user_pw")}
                  className="glass-input"
                />
                <input
                  type="password"
                  value={ownerPass}
                  onChange={(e) => setOwnerPass(e.target.value)}
                  placeholder={t("tool_sec_owner_pw")}
                  className="glass-input"
                />
                <button
                  type="button"
                  disabled={busy || !activePdfPath || !userPass}
                  onClick={() =>
                    runAction(async () => {
                      const out = await pickSavePdf("_protegido");
                      if (!out) return;
                      const res = await protectPdf(
                        activePdfPath,
                        out,
                        userPass,
                        ownerPass || undefined
                      );
                      onToast("success", t("tool_sec_protect_done", getBaseName(res)));
                    })
                  }
                  className="glass-btn glass-btn-primary w-full"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
                  <span>{t("tool_sec_protect_btn")}</span>
                </button>
              </>
            ) : (
              <>
                <input
                  type="password"
                  value={unlockPass}
                  onChange={(e) => setUnlockPass(e.target.value)}
                  placeholder={t("tool_sec_current_pw")}
                  className="glass-input"
                />
                <button
                  type="button"
                  disabled={busy || !activePdfPath || !unlockPass}
                  onClick={() =>
                    runAction(async () => {
                      const out = await pickSavePdf("_desbloqueado");
                      if (!out) return;
                      const res = await unlockPdf(activePdfPath, out, unlockPass);
                      onToast("success", t("tool_sec_unlock_done", getBaseName(res)));
                      onOpenDocument(res);
                    })
                  }
                  className="glass-btn glass-btn-primary w-full"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unlock className="h-4 w-4" />}
                  <span>{t("Unlock PDF")}</span>
                </button>
              </>
            )}
          </div>
        );

      case "compress":
        return (
          <div className="flex flex-col gap-3">
            {!activePdfPath && requirePdfNotice()}
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { label: t("tool_comp_high"), q: 45, dpi: 96 },
                { label: t("tool_comp_med"), q: 72, dpi: 150 },
                { label: t("tool_comp_soft"), q: 88, dpi: 220 },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setCompQuality(p.q);
                    setCompMaxDpi(p.dpi);
                  }}
                  className={`glass-btn text-xs ${
                    compQuality === p.q && compMaxDpi === p.dpi ? "glass-btn-active" : ""
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                <span>{t("tool_comp_quality")}</span>
                <span>{compQuality}%</span>
              </div>
              <input
                type="range"
                min={20}
                max={95}
                value={compQuality}
                onChange={(e) => setCompQuality(Number(e.target.value))}
                className="glass-range"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("tool_comp_max_dpi")}</label>
              <select
                value={compMaxDpi}
                onChange={(e) => setCompMaxDpi(Number(e.target.value))}
                className="glass-select"
              >
                {[72, 96, 150, 200, 300].map((d) => (
                  <option key={d} value={d}>
                    {d} DPI
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={busy || !activePdfPath}
              onClick={() =>
                runAction(async () => {
                  const out = await pickSavePdf("_comprimido");
                  if (!out) return;
                  const res = await compressPdf(activePdfPath, out, compQuality, compMaxDpi);
                  setCompResult(res);
                  onToast("success", t("tool_comp_done", getBaseName(res.output_path)));
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Minimize2 className="h-4 w-4" />}
              <span>{t("welcome_qa_compress")}</span>
            </button>

            {compResult && (
              <div className="rounded-xl border border-[var(--success)]/30 bg-[var(--success-soft)] p-3 text-xs">
                <div className="font-semibold text-[var(--text-primary)]">
                  {t("tool_comp_result")}
                </div>
                <div className="mt-1 flex justify-between text-[var(--text-secondary)]">
                  <span>{t("tool_comp_original", formatBytes(compResult.original_bytes))}</span>
                  <span>{t("tool_comp_final", formatBytes(compResult.compressed_bytes))}</span>
                </div>
                {compResult.original_bytes > 0 && (
                  <div className="mt-1 font-semibold text-[var(--success)]">
                    {t(
                      "tool_comp_saved",
                      Math.max(
                        0,
                        Math.round(
                          (1 - compResult.compressed_bytes / compResult.original_bytes) * 100
                        )
                      )
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );

      case "redact":
        return (
          <div className="flex flex-col gap-3">
            {!activePdfPath && requirePdfNotice()}
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("tool_redact_label")}</label>
              <input
                type="text"
                value={redactQuery}
                onChange={(e) => setRedactQuery(e.target.value)}
                placeholder={t("tool_redact_ph")}
                className="glass-input"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">
                {t("tool_redact_page_opt")}
              </label>
              <input
                type="number"
                min={1}
                value={redactPage}
                onChange={(e) => setRedactPage(e.target.value)}
                placeholder={t("tool_redact_all")}
                className="glass-input"
              />
            </div>
            <button
              type="button"
              disabled={busy || !activePdfPath || !redactQuery.trim()}
              onClick={() =>
                runAction(async () => {
                  const out = await pickSavePdf("_censurado");
                  if (!out) return;
                  const p = redactPage.trim() ? parseInt(redactPage, 10) : undefined;
                  const res = await redactPdf(
                    activePdfPath,
                    out,
                    redactQuery,
                    Number.isFinite(p) ? p : undefined
                  );
                  onToast("success", t("tool_redact_done", res.redactions));
                  onOpenDocument(res.output_path);
                })
              }
              className="glass-btn glass-btn-danger w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <EyeOff className="h-4 w-4" />}
              <span>{t("tool_redact_btn")}</span>
            </button>
          </div>
        );

      case "flatten":
        return (
          <div className="flex flex-col gap-3">
            {!activePdfPath && requirePdfNotice()}
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {t("tool_flatten_desc")}
            </p>
            <button
              type="button"
              disabled={busy || !activePdfPath}
              onClick={() =>
                runAction(async () => {
                  const out = await pickSavePdf("_aplanado");
                  if (!out) return;
                  const res = await flattenPdf(activePdfPath, out);
                  onToast("success", t("tool_flatten_done", getBaseName(res)));
                  onOpenDocument(res);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Stamp className="h-4 w-4" />}
              <span>{t("tool_flatten_panel")}</span>
            </button>
          </div>
        );

      case "metadata":
        return (
          <div className="flex flex-col gap-2.5">
            {!activePdfPath && requirePdfNotice()}
            <div className="grid grid-cols-3 gap-1.5">
              {([
                { id: "props", labelKey: "meta_tab_props" },
                { id: "bookmarks", labelKey: "meta_tab_bookmarks" },
                { id: "attachments", labelKey: "meta_tab_attachments" },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setMetaTab(tab.id);
                    if (activePdfPath && tab.id === "bookmarks") {
                      extractBookmarks(activePdfPath)
                        .then(setBookmarksList)
                        .catch(() => {});
                    } else if (activePdfPath && tab.id === "attachments") {
                      listAttachments(activePdfPath)
                        .then(setAttachmentsList)
                        .catch(() => {});
                    }
                  }}
                  className={`glass-btn h-7 px-2 text-[11px] ${
                    metaTab === tab.id ? "glass-btn-active" : ""
                  }`}
                >
                  {t(tab.labelKey)}
                </button>
              ))}
            </div>

            {metaTab === "props" && (
              <>
                {metaInfo && (
                  <div className="rounded-lg bg-[var(--glass-hover)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                    {t("tool_meta_summary", metaInfo.page_count, formatBytes(metaInfo.file_size))}
                  </div>
                )}
                <input
                  type="text"
                  value={metaTitle}
                  onChange={(e) => setMetaTitle(e.target.value)}
                  placeholder={t("tool_meta_title_ph")}
                  className="glass-input"
                />
                <input
                  type="text"
                  value={metaAuthor}
                  onChange={(e) => setMetaAuthor(e.target.value)}
                  placeholder={t("tool_meta_author_ph")}
                  className="glass-input"
                />
                <input
                  type="text"
                  value={metaSubject}
                  onChange={(e) => setMetaSubject(e.target.value)}
                  placeholder={t("tool_meta_subject_ph")}
                  className="glass-input"
                />
                <input
                  type="text"
                  value={metaKeywords}
                  onChange={(e) => setMetaKeywords(e.target.value)}
                  placeholder={t("tool_meta_keywords_ph")}
                  className="glass-input"
                />
                <button
                  type="button"
                  disabled={busy || !activePdfPath}
                  onClick={() =>
                    runAction(async () => {
                      const out = await pickSavePdf("_meta");
                      if (!out) return;
                      const res = await setMetadata(activePdfPath, out, {
                        title: metaTitle,
                        author: metaAuthor,
                        subject: metaSubject,
                        keywords: metaKeywords,
                      });
                      onToast("success", t("tool_meta_done", getBaseName(res)));
                    })
                  }
                  className="glass-btn glass-btn-primary w-full"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Tag className="h-4 w-4" />}
                  <span>{t("tool_meta_save")}</span>
                </button>
              </>
            )}

            {metaTab === "bookmarks" && (
              <div className="flex flex-col gap-2">
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newBmTitle}
                    onChange={(e) => setNewBmTitle(e.target.value)}
                    placeholder={t("bm_title_ph")}
                    className="glass-input flex-1 text-xs"
                  />
                  <input
                    type="number"
                    min={1}
                    value={newBmPage}
                    onChange={(e) => setNewBmPage(Math.max(1, Number(e.target.value) || 1))}
                    className="glass-input w-16 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newBmTitle.trim()) return;
                      setBookmarksList((prev) => [
                        ...prev,
                        { title: newBmTitle.trim(), page: newBmPage, children: [] },
                      ]);
                      setNewBmTitle("");
                    }}
                    className="glass-icon-btn h-9 w-9 border border-[var(--glass-border)] bg-[var(--glass-surface)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="glass-scrollbar max-h-40 space-y-1 overflow-y-auto">
                  {bookmarksList.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[var(--glass-border-strong)] p-3 text-center text-[11px] text-[var(--text-muted)]">
                      {t("bm_empty")}
                    </div>
                  ) : (
                    bookmarksList.map((bm, i) => (
                      <div
                        key={`${bm.title}-${i}`}
                        className="flex items-center gap-2 rounded bg-[var(--glass-hover)] px-2 py-1 text-[11px]"
                      >
                        <span className="flex-1 truncate">{bm.title}</span>
                        <span className="shrink-0 text-[var(--text-muted)]">p.{bm.page}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setBookmarksList((prev) => prev.filter((_, idx) => idx !== i))
                          }
                          className="text-[var(--danger)]"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <button
                  type="button"
                  disabled={busy || !activePdfPath}
                  onClick={() =>
                    runAction(async () => {
                      const out = await pickSavePdf("_bookmarks");
                      if (!out) return;
                      const res = await setBookmarks(activePdfPath, out, bookmarksList);
                      onToast("success", t("pt_done_saved", getBaseName(res)));
                      onOpenDocument(res);
                    })
                  }
                  className="glass-btn glass-btn-primary w-full"
                >
                  {t("bm_save")}
                </button>
              </div>
            )}

            {metaTab === "attachments" && (
              <div className="flex flex-col gap-2">
                <div className="glass-scrollbar max-h-40 space-y-1 overflow-y-auto">
                  {attachmentsList.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[var(--glass-border-strong)] p-3 text-center text-[11px] text-[var(--text-muted)]">
                      {t("att_empty")}
                    </div>
                  ) : (
                    attachmentsList.map((name, i) => (
                      <div
                        key={`${name}-${i}`}
                        className="truncate rounded bg-[var(--glass-hover)] px-2.5 py-1.5 text-[11px]"
                      >
                        {name}
                      </div>
                    ))
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={busy || !activePdfPath || attachmentsList.length === 0}
                    onClick={() =>
                      runAction(async () => {
                        const dir = await openDialog({ directory: true });
                        if (typeof dir !== "string") return;
                        const files = await extractAttachmentsToDir(activePdfPath, dir);
                        onToast("success", t("att_extracted", files.length));
                      })
                    }
                    className="glass-btn text-xs"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{t("att_extract_all")}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy || !activePdfPath}
                    onClick={() =>
                      runAction(async () => {
                        const picked = await openDialog({ multiple: false });
                        if (typeof picked !== "string") return;
                        const out = await pickSavePdf("_attached");
                        if (!out) return;
                        const res = await embedAttachment(activePdfPath, picked, out);
                        onToast("success", t("pt_done_saved", getBaseName(res)));
                        onOpenDocument(res);
                      })
                    }
                    className="glass-btn glass-btn-primary text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t("att_embed")}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        );

      case "compare":
        return (
          <div className="flex flex-col gap-3">
            {[
              { label: "PDF A", val: compareA, set: setCompareA },
              { label: "PDF B", val: compareB, set: setCompareB },
            ].map((slot) => (
              <div key={slot.label} className="space-y-1">
                <label className="text-[11px] text-[var(--text-muted)]">{slot.label}</label>
                <button
                  type="button"
                  onClick={async () => {
                    const picked = await openDialog({
                      multiple: false,
                      filters: [{ name: "PDF", extensions: ["pdf"] }],
                    });
                    if (typeof picked === "string") slot.set(picked);
                  }}
                  className="glass-btn w-full justify-start text-xs"
                >
                  <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {slot.val ? getBaseName(slot.val) : t("tool_compare_pick", slot.label)}
                  </span>
                </button>
              </div>
            ))}

            <button
              type="button"
              disabled={busy || !compareA || !compareB}
              onClick={() =>
                runAction(async () => {
                  const res = await comparePdfs(compareA, compareB);
                  setCompareResult(res);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <GitCompare className="h-4 w-4" />}
              <span>{t("welcome_qa_compare")}</span>
            </button>

            {compareResult && (
              <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-3 text-xs">
                <div className="flex justify-between text-[var(--text-muted)]">
                  <span>{t("tool_compare_pages_a", compareResult.pages_a)}</span>
                  <span>{t("tool_compare_pages_b", compareResult.pages_b)}</span>
                </div>
                <p className="mt-2 leading-relaxed text-[var(--text-primary)]">
                  {compareResult.summary}
                </p>
                {compareResult.changed_pages.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {compareResult.changed_pages.map((p) => (
                      <span
                        key={p}
                        className="rounded bg-[var(--warning-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--warning)]"
                      >
                        {t("tool_compare_page_short", p)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        );

      case "repair":
        return (
          <div className="flex flex-col gap-3">
            {!activePdfPath && requirePdfNotice()}
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {t("tool_repair_desc")}
            </p>
            <button
              type="button"
              disabled={busy || !activePdfPath}
              onClick={() =>
                runAction(async () => {
                  const out = await pickSavePdf("_reparado");
                  if (!out) return;
                  const res = await repairPdf(activePdfPath, out);
                  onToast("success", t("tool_repair_done", getBaseName(res)));
                  onOpenDocument(res);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wrench className="h-4 w-4" />}
              <span>{t("tool_repair_panel")}</span>
            </button>
          </div>
        );

      case "convert":
        return (
          <div className="flex flex-col gap-4">
            {/* PDF -> Editable */}
            <div className="space-y-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-3">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                {t("tool_conv_pdf_to_edit")}
              </div>
              <select
                value={convertTarget}
                onChange={(e) => setConvertTarget(e.target.value as EditableTargetFormat)}
                className="glass-select"
              >
                <option value="docx">Word (.docx)</option>
                <option value="xlsx">Excel (.xlsx)</option>
                <option value="pptx">PowerPoint (.pptx)</option>
                <option value="txt">{t("fmt_txt")} (.txt)</option>
                <option value="md">Markdown (.md)</option>
                <option value="html">HTML (.html)</option>
                <option value="odt">OpenDocument (.odt)</option>
              </select>
              <button
                type="button"
                disabled={busy || !activePdfPath}
                onClick={() =>
                  runAction(async () => {
                    const out = await convertPdfForEdit(activePdfPath, convertTarget);
                    onToast("success", t("tool_conv_done", getBaseName(out)));
                    onOpenDocument(out);
                  })
                }
                className="glass-btn glass-btn-primary w-full text-xs"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowLeftRight className="h-3.5 w-3.5" />}
                <span>{t("tool_conv_and_open")}</span>
              </button>
            </div>

            {/* Office/HTML -> PDF */}
            <div className="space-y-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-3">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Office / HTML → PDF
              </div>
              <button
                type="button"
                onClick={async () => {
                  const picked = await openDialog({
                    multiple: false,
                    filters: [
                      {
                        name: t("dialog_filter_docs"),
                        extensions: ["docx", "doc", "xlsx", "xls", "pptx", "ppt", "odt", "html", "htm"],
                      },
                    ],
                  });
                  if (typeof picked === "string") setOfficeInput(picked);
                }}
                className="glass-btn w-full justify-start text-xs"
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {officeInput ? getBaseName(officeInput) : t("tool_conv_pick_office")}
                </span>
              </button>
              <button
                type="button"
                disabled={busy || !officeInput}
                onClick={() =>
                  runAction(async () => {
                    const out = await saveDialog({
                      defaultPath: replaceExtension(officeInput, "pdf"),
                      filters: [{ name: "PDF", extensions: ["pdf"] }],
                    });
                    if (!out) return;
                    const isHtml = /\.(html|htm)$/i.test(officeInput);
                    const res = isHtml
                      ? await htmlToPdf(officeInput, out)
                      : await officeToPdf(officeInput, out);
                    onToast("success", t("toast_pdf_generated", getBaseName(res)));
                    onOpenDocument(res);
                  })
                }
                className="glass-btn w-full text-xs"
              >
                {t("tool_conv_to_pdf")}
              </button>
            </div>

            {/* PDF -> PDF/A */}
            {activePdfPath && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    const out = await pickSavePdf("_pdfa");
                    if (!out) return;
                    const res = await pdfToPdfa(activePdfPath, out);
                    onToast("success", t("tool_conv_pdfa_done", getBaseName(res)));
                  })
                }
                className="glass-btn w-full text-xs"
              >
                {t("tool_conv_to_pdfa")}
              </button>
            )}
          </div>
        );

      case "images":
        return (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setImgTab("to_pdf")}
                className={`glass-btn h-7 text-[11px] ${imgTab === "to_pdf" ? "glass-btn-active" : ""}`}
              >
                {t("tool_img_to_pdf")}
              </button>
              <button
                type="button"
                onClick={() => setImgTab("from_pdf")}
                className={`glass-btn h-7 text-[11px] ${imgTab === "from_pdf" ? "glass-btn-active" : ""}`}
              >
                {t("tool_pdf_to_img")}
              </button>
              <button
                type="button"
                onClick={() => setImgTab("extract")}
                className={`glass-btn h-7 text-[11px] ${imgTab === "extract" ? "glass-btn-active" : ""}`}
              >
                {t("img_tab_extract")}
              </button>
              <button
                type="button"
                onClick={() => setImgTab("remove")}
                className={`glass-btn h-7 text-[11px] ${imgTab === "remove" ? "glass-btn-active" : ""}`}
              >
                {t("img_tab_remove")}
              </button>
            </div>

            {imgTab === "to_pdf" && (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    const picked = await openDialog({
                      multiple: true,
                      filters: [{ name: t("dialog_filter_images"), extensions: ["png", "jpg", "jpeg", "webp", "bmp"] }],
                    });
                    if (!picked) return;
                    const list = Array.isArray(picked) ? picked : [picked];
                    setImgList((prev) => [...prev, ...list]);
                  }}
                  className="glass-btn w-full text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t("tool_img_add", imgList.length)}</span>
                </button>
                {imgList.length > 0 && (
                  <div className="glass-scrollbar max-h-40 space-y-1 overflow-y-auto">
                    {imgList.map((p, i) => (
                      <div
                        key={`${p}-${i}`}
                        className="flex items-center justify-between rounded bg-[var(--glass-hover)] px-2 py-1 text-[11px]"
                      >
                        <span className="truncate">{getBaseName(p)}</span>
                        <button
                          type="button"
                          onClick={() => setImgList((prev) => prev.filter((_, idx) => idx !== i))}
                          className="text-[var(--danger)]"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  disabled={busy || imgList.length === 0}
                  onClick={() =>
                    runAction(async () => {
                      const out = await saveDialog({
                        defaultPath: "imagenes.pdf",
                        filters: [{ name: "PDF", extensions: ["pdf"] }],
                      });
                      if (!out) return;
                      const res = await imagesToPdf(imgList, out);
                      onToast("success", t("tool_img_pdf_created", getBaseName(res)));
                      onOpenDocument(res);
                    })
                  }
                  className="glass-btn glass-btn-primary w-full"
                >
                  {t("tool_img_create_pdf")}
                </button>
              </>
            )}

            {imgTab === "from_pdf" && (
              <>
                {!activePdfPath && requirePdfNotice()}
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={pdfImgFormat}
                    onChange={(e) => setPdfImgFormat(e.target.value as "png" | "jpg")}
                    className="glass-select"
                  >
                    <option value="png">PNG</option>
                    <option value="jpg">JPG</option>
                  </select>
                  <select
                    value={pdfImgDpi}
                    onChange={(e) => setPdfImgDpi(Number(e.target.value))}
                    className="glass-select"
                  >
                    {[96, 150, 200, 300].map((d) => (
                      <option key={d} value={d}>
                        {d} DPI
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  disabled={busy || !activePdfPath}
                  onClick={() =>
                    runAction(async () => {
                      const dir = await openDialog({ directory: true });
                      if (typeof dir !== "string") return;
                      const files = await pdfToImages(activePdfPath, dir, pdfImgFormat, pdfImgDpi);
                      onToast("success", t("tool_img_exported", files.length));
                    })
                  }
                  className="glass-btn glass-btn-primary w-full"
                >
                  {t("tool_img_export_pages")}
                </button>
              </>
            )}

            {imgTab === "extract" && (
              <>
                {!activePdfPath && requirePdfNotice()}
                <p className="text-[11px] leading-snug text-[var(--text-muted)]">
                  {t("img_extract_desc")}
                </p>
                <button
                  type="button"
                  disabled={busy || !activePdfPath}
                  onClick={() =>
                    runAction(async () => {
                      const dir = await openDialog({ directory: true });
                      if (typeof dir !== "string") return;
                      const files = await extractImagesFromPdf(activePdfPath, dir);
                      onToast("success", t("tool_img_exported", files.length));
                    })
                  }
                  className="glass-btn glass-btn-primary w-full"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  <span>{t("img_extract_btn")}</span>
                </button>
              </>
            )}

            {imgTab === "remove" && (
              <>
                {!activePdfPath && requirePdfNotice()}
                <p className="text-[11px] leading-snug text-[var(--text-muted)]">
                  {t("img_remove_desc")}
                </p>
                <button
                  type="button"
                  disabled={busy || !activePdfPath}
                  onClick={() =>
                    runAction(async () => {
                      const out = await pickSavePdf("_no_images");
                      if (!out) return;
                      const res = await removeImagesFromPdf(activePdfPath, out);
                      onToast("success", t("pt_done_saved", getBaseName(res)));
                      onOpenDocument(res);
                    })
                  }
                  className="glass-btn glass-btn-primary w-full"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  <span>{t("img_remove_btn")}</span>
                </button>
              </>
            )}
          </div>
        );

      case "batch_ocr":
        return (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] px-3 py-2 text-xs">
              <span className="text-[var(--text-secondary)]">{t("tool_batch_backend")}</span>
              <span className="font-semibold uppercase text-[var(--accent)]">{activeBackend}</span>
            </div>

            <button
              type="button"
              onClick={async () => {
                const dir = await openDialog({ directory: true });
                if (typeof dir === "string") setBatchInDir(dir);
              }}
              className="glass-btn w-full justify-start text-xs"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{batchInDir || t("tool_batch_in_folder")}</span>
            </button>

            <button
              type="button"
              onClick={async () => {
                const dir = await openDialog({ directory: true });
                if (typeof dir === "string") setBatchOutDir(dir);
              }}
              className="glass-btn w-full justify-start text-xs"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{batchOutDir || t("tool_output_folder")}</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              {(["flash", "precise"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setOcrMode(m)}
                  className={`glass-btn text-xs ${ocrMode === m ? "glass-btn-active" : ""}`}
                >
                  {m === "flash" ? t("Flash") : t("Precise")}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={busy || !batchInDir || !batchOutDir}
              onClick={() =>
                runAction(async () => {
                  const files = await batchOcrFolder(
                    batchInDir,
                    batchOutDir,
                    ocrMode,
                    settings.gpu_mode,
                    ocrLang
                  );
                  setBatchResult(files);
                  onToast("success", t("tool_batch_done", files.length));
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderSync className="h-4 w-4" />}
              <span>{t("welcome_process_folder")}</span>
            </button>

            {batchResult && (
              <div className="rounded-xl border border-[var(--success)]/30 bg-[var(--success-soft)] p-3 text-xs text-[var(--text-primary)]">
                {t("tool_batch_result", batchResult.length)}
              </div>
            )}
          </div>
        );
    }
  };

  return (
    <aside
      className="glass-panel animate-drawer-in flex h-full w-[332px] shrink-0 flex-col border-y-0 border-r-0"
      style={{ borderRadius: 0 }}
    >
      {/* Header */}
      <div className="flex h-[50px] shrink-0 items-center justify-between border-b border-[var(--glass-border)] px-4">
        <div className="flex min-w-0 items-center gap-2">
          <HeaderIcon className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          <h3 className="truncate text-sm font-semibold text-[var(--text-primary)]">
            {t(meta.titleKey)}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          data-tip={t("tool_close_panel")}
          data-tip-side="left"
          aria-label={t("tool_close_panel")}
          className="glass-icon-btn h-7 w-7 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Tool Controls */}
      <div className="glass-scrollbar flex-1 overflow-y-auto p-4">{renderBody()}</div>
    </aside>
  );
}
