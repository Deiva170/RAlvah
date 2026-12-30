import { useEffect, useState } from "react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Copy,
  Crop,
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
  RotateCw,
  ScanText,
  Scissors,
  Sparkles,
  Stamp,
  Tag,
  Trash2,
  Unlock,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import {
  addPageNumbers,
  addSignature,
  addWatermark,
  aiChatTurn,
  batchOcrFolder,
  comparePdfs,
  compressPdf,
  convertPdfForEdit,
  cropPdf,
  flattenPdf,
  htmlToPdf,
  imagesToPdf,
  mergePdfs,
  officeToPdf,
  organizePdf,
  pdfInfo,
  pdfToImages,
  pdfToPdfa,
  protectPdf,
  redactPdf,
  repairPdf,
  rotatePdf,
  runOcr,
  saveSearchablePdf,
  saveTextFile,
  setMetadata,
  splitPdf,
  unlockPdf,
  type AppSettings,
  type CompareResult,
  type CompressResult,
  type EditableTargetFormat,
  type HardwareInfo,
  type OcrLang,
  type OcrResult,
  type PdfInfo,
} from "../lib/api";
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

const TOOL_META: Record<ToolId, { title: string; icon: typeof FileEdit }> = {
  edit: { title: "Editar documento", icon: FileEdit },
  ocr: { title: "Escáner OCR", icon: ScanText },
  organize: { title: "Organizar páginas", icon: Layers },
  merge: { title: "Fusionar PDF", icon: FileCheck2 },
  split: { title: "Dividir PDF", icon: Scissors },
  rotate: { title: "Rotar páginas", icon: RotateCw },
  crop: { title: "Recortar PDF", icon: Crop },
  watermark: { title: "Marca de agua", icon: Droplets },
  sign: { title: "Firmar PDF", icon: PenTool },
  page_numbers: { title: "Números de página", icon: Hash },
  security: { title: "Proteger / Desbloquear", icon: Lock },
  compress: { title: "Comprimir PDF", icon: Minimize2 },
  redact: { title: "Censurar texto", icon: EyeOff },
  flatten: { title: "Aplanar PDF", icon: Stamp },
  metadata: { title: "Metadatos PDF", icon: Tag },
  compare: { title: "Comparar PDFs", icon: GitCompare },
  repair: { title: "Reparar PDF", icon: Wrench },
  convert: { title: "Convertir formatos", icon: ArrowLeftRight },
  images: { title: "Imágenes ↔ PDF", icon: ImageIcon },
  batch_ocr: { title: "OCR por lotes", icon: FolderSync },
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
  const [ocrResult, setOcrResult] = useState<OcrResult | null>(null);
  const [ocrRawBackup, setOcrRawBackup] = useState<string | null>(null);
  const [aiPolishing, setAiPolishing] = useState(false);

  // Merge state
  const [mergeList, setMergeList] = useState<string[]>(activePdfPath ? [activePdfPath] : []);

  // Split state
  const [splitMode, setSplitMode] = useState<"all" | "ranges">("all");
  const [splitRanges, setSplitRanges] = useState("1-3");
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

  // Watermark state
  const [wmText, setWmText] = useState("CONFIDENCIAL");
  const [wmAngle, setWmAngle] = useState(45);
  const [wmOpacity, setWmOpacity] = useState(0.25);
  const [wmFontSize, setWmFontSize] = useState(48);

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
  const [metaInfo, setMetaInfo] = useState<PdfInfo | null>(null);
  const [metaTitle, setMetaTitle] = useState("");
  const [metaAuthor, setMetaAuthor] = useState("");
  const [metaSubject, setMetaSubject] = useState("");
  const [metaKeywords, setMetaKeywords] = useState("");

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
  const [imgTab, setImgTab] = useState<"to_pdf" | "from_pdf">("to_pdf");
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
      Abre un archivo PDF para usar esta herramienta directamente.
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
                  Los PDFs tienen diseño fijo. Conviértelo a un formato editable (.docx, .txt, .md,
                  .xlsx, .pptx, .html u .odt) para modificarlo directamente en la hoja central.
                </p>
                <button
                  type="button"
                  onClick={onOpenConvertModal}
                  className="glass-btn glass-btn-primary w-full"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>Convertir PDF para editar</span>
                </button>
              </>
            ) : activeDoc && activeDoc.kind !== "image" ? (
              <div className="rounded-xl border border-[var(--success)]/30 bg-[var(--success-soft)] p-3.5 text-xs text-[var(--text-primary)]">
                El editor directo ya está activo en la hoja central para{" "}
                <span className="font-semibold">{activeDoc.name}</span>. Usa{" "}
                <kbd className="rounded bg-black/20 px-1 py-0.5 font-mono text-[10px]">Ctrl+S</kbd>{" "}
                para guardar.
              </div>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">
                Abre cualquier documento editable (.docx, .xlsx, .pptx, .txt, .md, .html, .odt) o un
                PDF para comenzar a editar.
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
                Motor activo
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
                Modo de reconocimiento
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(["flash", "precise"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setOcrMode(m)}
                    className={`glass-btn text-xs ${ocrMode === m ? "glass-btn-active" : ""}`}
                  >
                    {m === "flash" ? "Flash (Rápido)" : "Preciso"}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Idioma / perfil (PP-OCRv5)
              </label>
              <select
                value={ocrLang}
                onChange={(e) => setOcrLang(e.target.value as OcrLang)}
                className="glass-select h-8 py-0 text-xs"
              >
                <option value="latin">Latino (32 idiomas: ES, EN, PT…)</option>
                <option value="auto">Auto multilingüe (Latino → CJK)</option>
                <option value="multi">CJK + Latino (Chino, Japonés)</option>
                <option value="cyrillic">Cirílico (Ruso, Ucraniano…)</option>
              </select>
            </div>

            <button
              type="button"
              disabled={busy || !activeDoc}
              onClick={() =>
                runAction(async () => {
                  if (!activeDoc) return;
                  const res = await runOcr(activeDoc.path, ocrMode, settings.gpu_mode, ocrLang);
                  setOcrResult(res);
                  setOcrRawBackup(null);
                  onToast(
                    "success",
                    `OCR completado (${res.pages} págs. en ${(res.duration_ms / 1000).toFixed(1)}s · ${res.profile || res.backend}).`
                  );
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanText className="h-4 w-4" />}
              <span>Ejecutar OCR</span>
            </button>

            {ocrResult && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span>
                    {ocrResult.pages} págs. · {ocrResult.profile || ocrResult.backend} ·{" "}
                    {(ocrResult.duration_ms / 1000).toFixed(1)}s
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
                            onToast("success", "Texto OCR pulido con IA.");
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
                      <span>Mejorar con IA</span>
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
                        Original
                      </button>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(ocrResult.text).catch(() => {});
                      onToast("info", "Texto copiado al portapapeles.");
                    }}
                    className="glass-btn text-xs"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copiar</span>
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
                        onToast("success", `TXT guardado: ${getBaseName(dest)}`);
                      })
                    }
                    className="glass-btn text-xs"
                  >
                    <span>Guardar TXT</span>
                  </button>
                </div>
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
                    const res = await saveSearchablePdf(base, out, ocrMode, settings.gpu_mode, ocrLang);
                    onToast("success", `PDF buscable creado: ${getBaseName(res)}`);
                    onOpenDocument(res);
                  })
                }
                className="glass-btn w-full text-xs"
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                <span>Guardar PDF buscable</span>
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
              <span>Agregar archivos PDF</span>
            </button>

            <div className="flex flex-col gap-1.5">
              {mergeList.length === 0 && (
                <div className="rounded-xl border border-dashed border-[var(--glass-border-strong)] p-4 text-center text-xs text-[var(--text-muted)]">
                  Agrega al menos dos PDFs para fusionar.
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
                  onToast("success", `PDFs fusionados: ${getBaseName(res)}`);
                  onOpenDocument(res);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileCheck2 className="h-4 w-4" />}
              <span>Fusionar ({mergeList.length})</span>
            </button>
          </div>
        );

      case "split":
        return (
          <div className="flex flex-col gap-3">
            {!activePdfPath && requirePdfNotice()}
            <div className="grid grid-cols-2 gap-2">
              {(["all", "ranges"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSplitMode(m)}
                  className={`glass-btn text-xs ${splitMode === m ? "glass-btn-active" : ""}`}
                >
                  {m === "all" ? "Todas las páginas" : "Por rangos"}
                </button>
              ))}
            </div>

            {splitMode === "ranges" && (
              <div className="space-y-1">
                <label className="text-[11px] text-[var(--text-muted)]">Rangos (ej. 1-3, 5, 7-9)</label>
                <input
                  type="text"
                  value={splitRanges}
                  onChange={(e) => setSplitRanges(e.target.value)}
                  className="glass-input"
                  placeholder="1-3, 5, 7-9"
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">Carpeta de salida</label>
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

            <button
              type="button"
              disabled={busy || !activePdfPath || !splitOutDir}
              onClick={() =>
                runAction(async () => {
                  const files = await splitPdf(
                    activePdfPath,
                    splitOutDir,
                    splitMode,
                    splitMode === "ranges" ? splitRanges : undefined
                  );
                  onToast("success", `PDF dividido en ${files.length} archivos.`);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Scissors className="h-4 w-4" />}
              <span>Dividir PDF</span>
            </button>
          </div>
        );

      case "rotate":
        return (
          <div className="flex flex-col gap-3">
            {!activePdfPath && requirePdfNotice()}
            <div className="space-y-1.5">
              <label className="text-[11px] text-[var(--text-muted)]">Ángulo de rotación</label>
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
                Páginas (opcional, vacío = todas)
              </label>
              <input
                type="text"
                value={rotatePages}
                onChange={(e) => setRotatePages(e.target.value)}
                placeholder="ej. 1, 3-5"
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
                  onToast("success", `PDF rotado: ${getBaseName(res)}`);
                  onOpenDocument(res);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCw className="h-4 w-4" />}
              <span>Aplicar rotación</span>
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
                  <span>{orgPages.length} páginas en orden</span>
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
                    Restablecer
                  </button>
                </div>

                <div className="glass-scrollbar flex max-h-[340px] flex-col gap-1.5 overflow-y-auto pr-1">
                  {orgPages.map((p, idx) => (
                    <div
                      key={`${p.orig}-${idx}`}
                      className="flex items-center gap-1.5 rounded-lg border border-[var(--glass-border)] bg-[var(--glass-surface)] px-2.5 py-1.5 text-xs"
                    >
                      <span className="flex-1 font-medium">
                        Página {p.orig}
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
                        data-tip="Rotar 90°"
                        data-tip-side="left"
                        aria-label="Rotar 90°"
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
                      onToast("success", `PDF organizado: ${getBaseName(res)}`);
                      onOpenDocument(res);
                    })
                  }
                  className="glass-btn glass-btn-primary w-full"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" />}
                  <span>Guardar organización</span>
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
                  {u === "pt" ? "Puntos (pt)" : "Porcentaje (%)"}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { label: "Izquierda", val: cropLeft, set: setCropLeft },
                { label: "Derecha", val: cropRight, set: setCropRight },
                { label: "Superior", val: cropTop, set: setCropTop },
                { label: "Inferior", val: cropBottom, set: setCropBottom },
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
                  onToast("success", `PDF recortado: ${getBaseName(res)}`);
                  onOpenDocument(res);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crop className="h-4 w-4" />}
              <span>Aplicar recorte</span>
            </button>
          </div>
        );

      case "watermark":
        return (
          <div className="flex flex-col gap-3">
            {!activePdfPath && requirePdfNotice()}
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">Texto</label>
              <input
                type="text"
                value={wmText}
                onChange={(e) => setWmText(e.target.value)}
                className="glass-input"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[11px] text-[var(--text-muted)]">Ángulo (°)</label>
                <input
                  type="number"
                  value={wmAngle}
                  onChange={(e) => setWmAngle(Number(e.target.value) || 0)}
                  className="glass-input"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-[var(--text-muted)]">Tamaño (pt)</label>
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
                <span>Opacidad</span>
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
                  onToast("success", `Marca de agua agregada: ${getBaseName(res)}`);
                  onOpenDocument(res);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Droplets className="h-4 w-4" />}
              <span>Aplicar marca de agua</span>
            </button>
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
                  filters: [{ name: "Imagen", extensions: ["png", "jpg", "jpeg", "webp"] }],
                });
                if (typeof picked === "string") setSigImagePath(picked);
              }}
              className="glass-btn w-full text-xs"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              <span className="truncate">
                {sigImagePath ? getBaseName(sigImagePath) : "Seleccionar imagen de firma"}
              </span>
            </button>

            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">Página</label>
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
              { label: "Posición X", val: sigX, set: setSigX },
              { label: "Posición Y", val: sigY, set: setSigY },
              { label: "Ancho", val: sigW, set: setSigW },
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
                FIRMA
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
                  onToast("success", `PDF firmado: ${getBaseName(res)}`);
                  onOpenDocument(res);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PenTool className="h-4 w-4" />}
              <span>Estampar firma</span>
            </button>
          </div>
        );

      case "page_numbers":
        return (
          <div className="flex flex-col gap-3">
            {!activePdfPath && requirePdfNotice()}
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">Posición</label>
              <select
                value={pnPosition}
                onChange={(e) => setPnPosition(e.target.value)}
                className="glass-select"
              >
                <option value="bottom-center">Inferior centro</option>
                <option value="bottom-left">Inferior izquierda</option>
                <option value="bottom-right">Inferior derecha</option>
                <option value="top-center">Superior centro</option>
                <option value="top-left">Superior izquierda</option>
                <option value="top-right">Superior derecha</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">Formato</label>
              <input
                type="text"
                value={pnFormat}
                onChange={(e) => setPnFormat(e.target.value)}
                className="glass-input"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">Número inicial</label>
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
                  onToast("success", `Números agregados: ${getBaseName(res)}`);
                  onOpenDocument(res);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Hash className="h-4 w-4" />}
              <span>Agregar números</span>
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
                <span>Proteger</span>
              </button>
              <button
                type="button"
                onClick={() => setSecTab("unlock")}
                className={`glass-btn text-xs ${secTab === "unlock" ? "glass-btn-active" : ""}`}
              >
                <Unlock className="h-3.5 w-3.5" />
                <span>Desbloquear</span>
              </button>
            </div>

            {secTab === "protect" ? (
              <>
                <input
                  type="password"
                  value={userPass}
                  onChange={(e) => setUserPass(e.target.value)}
                  placeholder="Contraseña de apertura"
                  className="glass-input"
                />
                <input
                  type="password"
                  value={ownerPass}
                  onChange={(e) => setOwnerPass(e.target.value)}
                  placeholder="Contraseña propietario (opcional)"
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
                      onToast("success", `PDF protegido: ${getBaseName(res)}`);
                    })
                  }
                  className="glass-btn glass-btn-primary w-full"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
                  <span>Proteger PDF</span>
                </button>
              </>
            ) : (
              <>
                <input
                  type="password"
                  value={unlockPass}
                  onChange={(e) => setUnlockPass(e.target.value)}
                  placeholder="Contraseña actual del PDF"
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
                      onToast("success", `PDF desbloqueado: ${getBaseName(res)}`);
                      onOpenDocument(res);
                    })
                  }
                  className="glass-btn glass-btn-primary w-full"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unlock className="h-4 w-4" />}
                  <span>Desbloquear PDF</span>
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
                { label: "Alta", q: 45, dpi: 96 },
                { label: "Media", q: 72, dpi: 150 },
                { label: "Suave", q: 88, dpi: 220 },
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
                <span>Calidad JPEG</span>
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
              <label className="text-[11px] text-[var(--text-muted)]">DPI máximo</label>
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
                  onToast("success", `PDF comprimido: ${getBaseName(res.output_path)}`);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Minimize2 className="h-4 w-4" />}
              <span>Comprimir PDF</span>
            </button>

            {compResult && (
              <div className="rounded-xl border border-[var(--success)]/30 bg-[var(--success-soft)] p-3 text-xs">
                <div className="font-semibold text-[var(--text-primary)]">
                  Resultado de compresión
                </div>
                <div className="mt-1 flex justify-between text-[var(--text-secondary)]">
                  <span>Original: {formatBytes(compResult.original_bytes)}</span>
                  <span>Final: {formatBytes(compResult.compressed_bytes)}</span>
                </div>
                {compResult.original_bytes > 0 && (
                  <div className="mt-1 font-semibold text-[var(--success)]">
                    Ahorro:{" "}
                    {Math.max(
                      0,
                      Math.round(
                        (1 - compResult.compressed_bytes / compResult.original_bytes) * 100
                      )
                    )}
                    %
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
              <label className="text-[11px] text-[var(--text-muted)]">Texto a censurar</label>
              <input
                type="text"
                value={redactQuery}
                onChange={(e) => setRedactQuery(e.target.value)}
                placeholder="Palabra o frase sensible…"
                className="glass-input"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">
                Página (opcional, vacío = todas)
              </label>
              <input
                type="number"
                min={1}
                value={redactPage}
                onChange={(e) => setRedactPage(e.target.value)}
                placeholder="Todas"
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
                  onToast("success", `${res.redactions} censuras aplicadas.`);
                  onOpenDocument(res.output_path);
                })
              }
              className="glass-btn glass-btn-danger w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <EyeOff className="h-4 w-4" />}
              <span>Censurar permanentemente</span>
            </button>
          </div>
        );

      case "flatten":
        return (
          <div className="flex flex-col gap-3">
            {!activePdfPath && requirePdfNotice()}
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Convierte anotaciones, sellos y formularios en contenido fijo del PDF para evitar
              modificaciones accidentales.
            </p>
            <button
              type="button"
              disabled={busy || !activePdfPath}
              onClick={() =>
                runAction(async () => {
                  const out = await pickSavePdf("_aplanado");
                  if (!out) return;
                  const res = await flattenPdf(activePdfPath, out);
                  onToast("success", `PDF aplanado: ${getBaseName(res)}`);
                  onOpenDocument(res);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Stamp className="h-4 w-4" />}
              <span>Aplanar PDF</span>
            </button>
          </div>
        );

      case "metadata":
        return (
          <div className="flex flex-col gap-2.5">
            {!activePdfPath && requirePdfNotice()}
            {metaInfo && (
              <div className="rounded-lg bg-[var(--glass-hover)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                {metaInfo.page_count} páginas · {formatBytes(metaInfo.file_size)}
              </div>
            )}
            <input
              type="text"
              value={metaTitle}
              onChange={(e) => setMetaTitle(e.target.value)}
              placeholder="Título"
              className="glass-input"
            />
            <input
              type="text"
              value={metaAuthor}
              onChange={(e) => setMetaAuthor(e.target.value)}
              placeholder="Autor"
              className="glass-input"
            />
            <input
              type="text"
              value={metaSubject}
              onChange={(e) => setMetaSubject(e.target.value)}
              placeholder="Asunto"
              className="glass-input"
            />
            <input
              type="text"
              value={metaKeywords}
              onChange={(e) => setMetaKeywords(e.target.value)}
              placeholder="Palabras clave"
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
                  onToast("success", `Metadatos guardados: ${getBaseName(res)}`);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Tag className="h-4 w-4" />}
              <span>Guardar metadatos</span>
            </button>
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
                    {slot.val ? getBaseName(slot.val) : `Elegir ${slot.label}`}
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
              <span>Comparar PDFs</span>
            </button>

            {compareResult && (
              <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-3 text-xs">
                <div className="flex justify-between text-[var(--text-muted)]">
                  <span>A: {compareResult.pages_a} págs.</span>
                  <span>B: {compareResult.pages_b} págs.</span>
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
                        Pág. {p}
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
              Reconstruye la tabla de referencias cruzadas y estructura de un PDF dañado o mal
              formado.
            </p>
            <button
              type="button"
              disabled={busy || !activePdfPath}
              onClick={() =>
                runAction(async () => {
                  const out = await pickSavePdf("_reparado");
                  if (!out) return;
                  const res = await repairPdf(activePdfPath, out);
                  onToast("success", `PDF reparado: ${getBaseName(res)}`);
                  onOpenDocument(res);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wrench className="h-4 w-4" />}
              <span>Reparar PDF</span>
            </button>
          </div>
        );

      case "convert":
        return (
          <div className="flex flex-col gap-4">
            {/* PDF -> Editable */}
            <div className="space-y-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-3">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                PDF → Formato editable
              </div>
              <select
                value={convertTarget}
                onChange={(e) => setConvertTarget(e.target.value as EditableTargetFormat)}
                className="glass-select"
              >
                <option value="docx">Word (.docx)</option>
                <option value="xlsx">Excel (.xlsx)</option>
                <option value="pptx">PowerPoint (.pptx)</option>
                <option value="txt">Texto (.txt)</option>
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
                    onToast("success", `Convertido: ${getBaseName(out)}`);
                    onOpenDocument(out);
                  })
                }
                className="glass-btn glass-btn-primary w-full text-xs"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowLeftRight className="h-3.5 w-3.5" />}
                <span>Convertir y abrir</span>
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
                        name: "Documentos",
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
                  {officeInput ? getBaseName(officeInput) : "Elegir archivo Office/HTML"}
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
                    onToast("success", `PDF generado: ${getBaseName(res)}`);
                    onOpenDocument(res);
                  })
                }
                className="glass-btn w-full text-xs"
              >
                Convertir a PDF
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
                    onToast("success", `PDF/A generado: ${getBaseName(res)}`);
                  })
                }
                className="glass-btn w-full text-xs"
              >
                Convertir activo a PDF/A (Archivo)
              </button>
            )}
          </div>
        );

      case "images":
        return (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setImgTab("to_pdf")}
                className={`glass-btn text-xs ${imgTab === "to_pdf" ? "glass-btn-active" : ""}`}
              >
                Imágenes → PDF
              </button>
              <button
                type="button"
                onClick={() => setImgTab("from_pdf")}
                className={`glass-btn text-xs ${imgTab === "from_pdf" ? "glass-btn-active" : ""}`}
              >
                PDF → Imágenes
              </button>
            </div>

            {imgTab === "to_pdf" ? (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    const picked = await openDialog({
                      multiple: true,
                      filters: [{ name: "Imágenes", extensions: ["png", "jpg", "jpeg", "webp", "bmp"] }],
                    });
                    if (!picked) return;
                    const list = Array.isArray(picked) ? picked : [picked];
                    setImgList((prev) => [...prev, ...list]);
                  }}
                  className="glass-btn w-full text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Agregar imágenes ({imgList.length})</span>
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
                      onToast("success", `PDF creado: ${getBaseName(res)}`);
                      onOpenDocument(res);
                    })
                  }
                  className="glass-btn glass-btn-primary w-full"
                >
                  Crear PDF
                </button>
              </>
            ) : (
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
                      onToast("success", `${files.length} imágenes exportadas.`);
                    })
                  }
                  className="glass-btn glass-btn-primary w-full"
                >
                  Exportar páginas
                </button>
              </>
            )}
          </div>
        );

      case "batch_ocr":
        return (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] px-3 py-2 text-xs">
              <span className="text-[var(--text-secondary)]">Backend OCR</span>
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
              <span className="truncate">{batchInDir || "Carpeta de entrada"}</span>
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
              <span className="truncate">{batchOutDir || "Carpeta de salida"}</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              {(["flash", "precise"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setOcrMode(m)}
                  className={`glass-btn text-xs ${ocrMode === m ? "glass-btn-active" : ""}`}
                >
                  {m === "flash" ? "Flash" : "Preciso"}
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
                  onToast("success", `OCR por lotes completado (${files.length} archivos).`);
                })
              }
              className="glass-btn glass-btn-primary w-full"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderSync className="h-4 w-4" />}
              <span>Procesar carpeta</span>
            </button>

            {batchResult && (
              <div className="rounded-xl border border-[var(--success)]/30 bg-[var(--success-soft)] p-3 text-xs text-[var(--text-primary)]">
                {batchResult.length} archivos procesados correctamente.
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
            {meta.title}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          data-tip="Cerrar panel"
          data-tip-side="left"
          aria-label="Cerrar panel"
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
