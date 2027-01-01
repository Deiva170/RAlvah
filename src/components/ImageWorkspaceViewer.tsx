import { useCallback, useEffect, useRef, useState } from "react";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  Check,
  Copy,
  Crop,
  FileDown,
  FileText,
  FlipHorizontal2,
  FlipVertical2,
  Loader2,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  Save,
  SaveAll,
  ScanText,
  SlidersHorizontal,
  Sparkles,
  X,
  ZoomIn,
} from "lucide-react";
import {
  imagesToPdf,
  loadImagePreview,
  runOcr,
  saveImageDataUrl,
  saveSearchablePdf,
  saveTextFile,
  writeTempImageDataUrl,
  type OcrLang,
  type OcrResult,
} from "../lib/api";
import {
  appendSuffix,
  formatBytes,
  formatErrorMessage,
  getBaseName,
  replaceExtension,
} from "../lib/types";
import { t } from "../i18n";

interface CropRect {
  x: number; // normalized 0..1 relative to transformed (rotated+flipped) canvas
  y: number;
  w: number;
  h: number;
}

interface ImageEdits {
  rotation: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  brightness: number; // 50..180
  contrast: number; // 50..200
  grayscale: boolean;
  crop: CropRect | null;
}

const DEFAULT_EDITS: ImageEdits = {
  rotation: 0,
  flipH: false,
  flipV: false,
  brightness: 100,
  contrast: 100,
  grayscale: false,
  crop: null,
};

function isEdited(edits: ImageEdits): boolean {
  return (
    edits.rotation !== 0 ||
    edits.flipH ||
    edits.flipV ||
    edits.brightness !== 100 ||
    edits.contrast !== 100 ||
    edits.grayscale ||
    edits.crop !== null
  );
}

interface ImageWorkspaceViewerProps {
  path: string;
  ocrMode: "flash" | "precise";
  ocrLang?: OcrLang;
  gpuMode: "auto" | "gpu" | "cpu";
  isActivePane?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onSavedPath?: (savedPath: string) => void;
  onOpenNewTab?: (path: string) => void;
  onToast: (type: "success" | "error" | "info", message: string) => void;
}

export default function ImageWorkspaceViewer({
  path,
  ocrMode,
  ocrLang = "latin",
  gpuMode,
  isActivePane = true,
  onDirtyChange,
  onSavedPath,
  onOpenNewTab,
  onToast,
}: ImageWorkspaceViewerProps) {
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [imgMeta, setImgMeta] = useState<{
    width: number;
    height: number;
    format: string;
    fileSize: number;
  } | null>(null);

  const [edits, setEdits] = useState<ImageEdits>(DEFAULT_EDITS);
  const [zoom, setZoom] = useState(1);
  const [fitMode, setFitMode] = useState(true);
  const [showAdjust, setShowAdjust] = useState(false);

  // Interactive crop state
  const [cropMode, setCropMode] = useState(false);
  const [draftCrop, setDraftCrop] = useState<CropRect | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  // Action & OCR states
  const [saving, setSaving] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrResult, setOcrResult] = useState<OcrResult | null>(null);
  const [ocrPanelOpen, setOcrPanelOpen] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const dirty = isEdited(edits);
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;

  useEffect(() => {
    onDirtyChangeRef.current?.(dirty);
  }, [dirty]);

  // Load image via Rust backend (supports PNG, JPG, WebP, BMP, TIFF, GIF)
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    setEdits(DEFAULT_EDITS);
    setCropMode(false);
    setDraftCrop(null);
    setOcrResult(null);
    setOcrPanelOpen(false);
    setFitMode(true);

    loadImagePreview(path)
      .then((payload) => {
        if (cancelled) return;
        const el = new Image();
        el.onload = () => {
          if (cancelled) return;
          imgRef.current = el;
          setImgMeta({
            width: payload.width,
            height: payload.height,
            format: payload.format,
            fileSize: payload.file_size,
          });
          setLoading(false);
        };
        el.onerror = () => {
          if (cancelled) return;
          setErrorMsg(t("img_decode_error"));
          setLoading(false);
        };
        el.src = payload.data_url;
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(formatErrorMessage(err));
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [path]);

  // Compute rendered canvas dimensions (after rotation + applied crop)
  const getWorkingDimensions = useCallback(
    (cur: ImageEdits) => {
      const img = imgRef.current;
      if (!img) return { w: 0, h: 0, fullW: 0, fullH: 0 };
      const rot90 = cur.rotation === 90 || cur.rotation === 270;
      const fullW = rot90 ? img.naturalHeight : img.naturalWidth;
      const fullH = rot90 ? img.naturalWidth : img.naturalHeight;
      if (cur.crop) {
        return {
          w: Math.max(1, Math.round(fullW * cur.crop.w)),
          h: Math.max(1, Math.round(fullH * cur.crop.h)),
          fullW,
          fullH,
        };
      }
      return { w: fullW, h: fullH, fullW, fullH };
    },
    []
  );

  // Render full-resolution image with transforms + filters to any target canvas
  const renderToCanvas = useCallback(
    (target: HTMLCanvasElement, cur: ImageEdits, ignoreCrop = false) => {
      const img = imgRef.current;
      if (!img) return false;
      const rot90 = cur.rotation === 90 || cur.rotation === 270;
      const fullW = rot90 ? img.naturalHeight : img.naturalWidth;
      const fullH = rot90 ? img.naturalWidth : img.naturalHeight;
      if (fullW <= 0 || fullH <= 0) return false;

      const fullCanvas = document.createElement("canvas");
      fullCanvas.width = fullW;
      fullCanvas.height = fullH;
      const fctx = fullCanvas.getContext("2d");
      if (!fctx) return false;

      const filters: string[] = [];
      if (cur.brightness !== 100) filters.push(`brightness(${cur.brightness}%)`);
      if (cur.contrast !== 100) filters.push(`contrast(${cur.contrast}%)`);
      if (cur.grayscale) filters.push("grayscale(100%)");
      fctx.filter = filters.length > 0 ? filters.join(" ") : "none";

      fctx.save();
      fctx.translate(fullW / 2, fullH / 2);
      fctx.rotate((cur.rotation * Math.PI) / 180);
      fctx.scale(cur.flipH ? -1 : 1, cur.flipV ? -1 : 1);
      fctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      fctx.restore();

      const crop = !ignoreCrop ? cur.crop : null;
      if (crop) {
        const sx = Math.max(0, Math.round(crop.x * fullW));
        const sy = Math.max(0, Math.round(crop.y * fullH));
        const sw = Math.max(1, Math.min(fullW - sx, Math.round(crop.w * fullW)));
        const sh = Math.max(1, Math.min(fullH - sy, Math.round(crop.h * fullH)));
        target.width = sw;
        target.height = sh;
        const ctx = target.getContext("2d");
        if (!ctx) return false;
        ctx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
      } else {
        target.width = fullW;
        target.height = fullH;
        const ctx = target.getContext("2d");
        if (!ctx) return false;
        ctx.drawImage(fullCanvas, 0, 0);
      }
      return true;
    },
    []
  );

  // Sync display canvas whenever edits or loaded image change
  useEffect(() => {
    if (loading || errorMsg || !canvasRef.current || !imgRef.current) return;
    renderToCanvas(canvasRef.current, edits, cropMode);
  }, [cropMode, edits, errorMsg, loading, renderToCanvas]);

  // Fit zoom helper
  const computeFitZoom = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp || !imgRef.current) return;
    const dims = getWorkingDimensions(cropMode ? { ...edits, crop: null } : edits);
    if (dims.w <= 0 || dims.h <= 0) return;
    const availW = Math.max(160, vp.clientWidth - 64);
    const availH = Math.max(160, vp.clientHeight - 64);
    const next = Math.min(2.0, Math.max(0.1, Math.min(availW / dims.w, availH / dims.h)));
    setZoom(Number(next.toFixed(3)));
  }, [cropMode, edits, getWorkingDimensions]);

  useEffect(() => {
    if (!loading && !errorMsg && fitMode) {
      computeFitZoom();
    }
  }, [computeFitZoom, errorMsg, fitMode, loading, edits.rotation, edits.crop]);

  useEffect(() => {
    if (!fitMode) return;
    const vp = viewportRef.current;
    if (!vp) return;
    const ro = new ResizeObserver(() => {
      computeFitZoom();
    });
    ro.observe(vp);
    return () => ro.disconnect();
  }, [computeFitZoom, fitMode]);

  const exportCanvasDataUrl = useCallback((): string | null => {
    const off = document.createElement("canvas");
    if (!renderToCanvas(off, edits, false)) return null;
    return off.toDataURL("image/png");
  }, [edits, renderToCanvas]);

  const getWorkingImagePathForBackend = useCallback(async (): Promise<{
    path: string;
    isTemp: boolean;
  }> => {
    if (!isEdited(edits)) {
      return { path, isTemp: false };
    }
    const dataUrl = exportCanvasDataUrl();
    if (!dataUrl) {
      throw new Error(t("img_export_error"));
    }
    const tempPath = await writeTempImageDataUrl(dataUrl);
    return { path: tempPath, isTemp: true };
  }, [edits, exportCanvasDataUrl, path]);

  const handleSave = useCallback(
    async (destPath?: string) => {
      const target = destPath || path;
      const dataUrl = exportCanvasDataUrl();
      if (!dataUrl) return;
      setSaving(true);
      try {
        const saved = await saveImageDataUrl(target, dataUrl);
        onToast("success", t("img_saved_toast", getBaseName(saved)));
        if (saved === path) {
          // Reload fresh image baseline so dirty resets cleanly
          const el = new Image();
          el.onload = () => {
            imgRef.current = el;
            setEdits(DEFAULT_EDITS);
            setCropMode(false);
            setDraftCrop(null);
            setImgMeta((prev) =>
              prev ? { ...prev, width: el.naturalWidth, height: el.naturalHeight } : prev
            );
          };
          el.src = dataUrl;
        }
        onSavedPath?.(saved);
      } catch (err) {
        onToast("error", t("img_save_error", formatErrorMessage(err)));
      } finally {
        setSaving(false);
      }
    },
    [exportCanvasDataUrl, onSavedPath, onToast, path]
  );

  const handleSaveAs = useCallback(async () => {
    const picked = await saveDialog({
      defaultPath: appendSuffix(path, "_editada", imgMeta?.format || "png"),
      filters: [
        { name: "PNG", extensions: ["png"] },
        { name: "JPEG", extensions: ["jpg", "jpeg"] },
        { name: "WebP", extensions: ["webp"] },
      ],
    });
    if (picked) {
      await handleSave(picked);
    }
  }, [handleSave, imgMeta?.format, path]);

  // Ctrl+S shortcut scoped to active pane
  useEffect(() => {
    if (!isActivePane) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSave, isActivePane]);

  const handleRunOcr = useCallback(async () => {
    setOcrBusy(true);
    setOcrPanelOpen(true);
    try {
      const work = await getWorkingImagePathForBackend();
      const res = await runOcr(work.path, ocrMode, gpuMode, ocrLang);
      setOcrResult(res);
      onToast(
        "success",
        t("img_ocr_done_toast", (res.duration_ms / 1000).toFixed(1), res.profile || res.backend)
      );
    } catch (err) {
      onToast("error", t("img_ocr_error", formatErrorMessage(err)));
    } finally {
      setOcrBusy(false);
    }
  }, [getWorkingImagePathForBackend, gpuMode, ocrLang, ocrMode, onToast]);

  const handleSaveSearchablePdf = useCallback(async () => {
    const out = await saveDialog({
      defaultPath: appendSuffix(path, "_ocr", "pdf"),
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (!out) return;
    setOcrBusy(true);
    try {
      const work = await getWorkingImagePathForBackend();
      const savedPdf = await saveSearchablePdf(work.path, out, ocrMode, gpuMode, ocrLang);
      onToast("success", t("toast_searchable_pdf_created", getBaseName(savedPdf)));
      onOpenNewTab?.(savedPdf);
    } catch (err) {
      onToast("error", t("toast_searchable_pdf_error", formatErrorMessage(err)));
    } finally {
      setOcrBusy(false);
    }
  }, [getWorkingImagePathForBackend, gpuMode, ocrMode, onOpenNewTab, onToast, path]);

  const handleExportPdf = useCallback(async () => {
    const out = await saveDialog({
      defaultPath: replaceExtension(path, "pdf"),
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (!out) return;
    setExportingPdf(true);
    try {
      const work = await getWorkingImagePathForBackend();
      const savedPdf = await imagesToPdf([work.path], out);
      onToast("success", t("toast_pdf_generated", getBaseName(savedPdf)));
      onOpenNewTab?.(savedPdf);
    } catch (err) {
      onToast("error", t("toast_pdf_convert_error", formatErrorMessage(err)));
    } finally {
      setExportingPdf(false);
    }
  }, [getWorkingImagePathForBackend, onOpenNewTab, onToast, path]);

  // Interactive crop drag handlers
  const getNormalizedPoint = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  };

  const onCropPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cropMode) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getNormalizedPoint(e);
    dragStartRef.current = pt;
    setDraftCrop({ x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const onCropPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cropMode || !dragStartRef.current) return;
    const pt = getNormalizedPoint(e);
    const sx = dragStartRef.current.x;
    const sy = dragStartRef.current.y;
    setDraftCrop({
      x: Math.min(sx, pt.x),
      y: Math.min(sy, pt.y),
      w: Math.abs(pt.x - sx),
      h: Math.abs(pt.y - sy),
    });
  };

  const onCropPointerUp = () => {
    dragStartRef.current = null;
  };

  const applyDraftCrop = () => {
    if (!draftCrop || draftCrop.w < 0.03 || draftCrop.h < 0.03) {
      onToast("info", t("img_crop_drag_hint"));
      return;
    }
    setEdits((prev) => ({ ...prev, crop: draftCrop }));
    setCropMode(false);
    setDraftCrop(null);
    setFitMode(true);
  };

  const dims = getWorkingDimensions(cropMode ? { ...edits, crop: null } : edits);
  const displayW = Math.max(40, Math.round(dims.w * zoom));
  const displayH = Math.max(40, Math.round(dims.h * zoom));

  if (loading) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[var(--editor-canvas-bg)] text-[var(--text-secondary)]">
        <Loader2 className="h-8 w-8 animate-spin text-[var(--accent)]" />
        <p className="text-sm font-medium">{t("img_loading")}</p>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[var(--editor-canvas-bg)] p-6">
        <div className="glass-elevated flex max-w-md flex-col items-center gap-3 rounded-2xl p-6 text-center">
          <AlertTriangle className="h-10 w-10 text-[var(--danger)]" />
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {t("img_open_error_title")}
          </h3>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">{errorMsg}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--editor-canvas-bg)]">
      {/* Glass Image Toolbar */}
      <div className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--glass-border)] bg-[var(--glass-surface)] px-3 py-2 backdrop-blur-xl">
        <div className="flex flex-wrap items-center gap-1">
          {/* Zoom */}
          <button
            type="button"
            onClick={() => {
              setFitMode(false);
              setZoom((z) => Math.max(0.1, Number((z - 0.15).toFixed(2))));
            }}
            data-tip={t("Zoom out")}
            data-tip-side="bottom"
            className="glass-icon-btn h-7 w-7"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="flex min-w-[50px] items-center justify-center gap-1 text-xs font-medium text-[var(--text-primary)] tabular-nums">
            <ZoomIn className="h-3 w-3 text-[var(--text-muted)]" />
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => {
              setFitMode(false);
              setZoom((z) => Math.min(4, Number((z + 0.15).toFixed(2))));
            }}
            data-tip={t("Zoom in")}
            data-tip-side="bottom"
            className="glass-icon-btn h-7 w-7"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setFitMode(true);
              computeFitZoom();
            }}
            data-tip={t("img_fit_window")}
            data-tip-side="bottom"
            className={`glass-btn h-7 px-2 text-[11px] ${fitMode ? "glass-btn-active" : "glass-btn-ghost"}`}
          >
            <Maximize2 className="h-3 w-3" />
            <span className="hidden sm:inline">{t("Fit")}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setFitMode(false);
              setZoom(1);
            }}
            data-tip={t("img_actual_size")}
            data-tip-side="bottom"
            className="glass-btn glass-btn-ghost h-7 px-2 text-[11px] tabular-nums"
          >
            100%
          </button>

          <span className="mx-1 h-4 w-px bg-[var(--glass-border-strong)]" />

          {/* Transforms */}
          <button
            type="button"
            onClick={() =>
              setEdits((p) => ({
                ...p,
                rotation: (((p.rotation + 270) % 360) as 0 | 90 | 180 | 270),
                crop: null,
              }))
            }
            data-tip={t("img_rotate_left")}
            data-tip-side="bottom"
            className="glass-icon-btn h-7 w-7"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              setEdits((p) => ({
                ...p,
                rotation: (((p.rotation + 90) % 360) as 0 | 90 | 180 | 270),
                crop: null,
              }))
            }
            data-tip={t("img_rotate_right")}
            data-tip-side="bottom"
            className="glass-icon-btn h-7 w-7"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setEdits((p) => ({ ...p, flipH: !p.flipH }))}
            data-tip={t("img_flip_h")}
            data-tip-side="bottom"
            className={`glass-icon-btn h-7 w-7 ${edits.flipH ? "glass-btn-active" : ""}`}
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setEdits((p) => ({ ...p, flipV: !p.flipV }))}
            data-tip={t("img_flip_v")}
            data-tip-side="bottom"
            className={`glass-icon-btn h-7 w-7 ${edits.flipV ? "glass-btn-active" : ""}`}
          >
            <FlipVertical2 className="h-3.5 w-3.5" />
          </button>

          {/* Crop */}
          <button
            type="button"
            onClick={() => {
              if (cropMode) {
                setCropMode(false);
                setDraftCrop(null);
              } else {
                setDraftCrop(edits.crop ?? { x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
                setCropMode(true);
              }
            }}
            data-tip={t("img_crop_tooltip")}
            data-tip-side="bottom"
            className={`glass-btn h-7 px-2 text-[11px] ${cropMode ? "glass-btn-active" : "glass-btn-ghost"}`}
          >
            <Crop className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{t("rail_crop")}</span>
          </button>

          {/* Adjustments toggle */}
          <button
            type="button"
            onClick={() => setShowAdjust((v) => !v)}
            data-tip={t("img_adjust_tooltip")}
            data-tip-side="bottom"
            className={`glass-btn h-7 px-2 text-[11px] ${showAdjust ? "glass-btn-active" : "glass-btn-ghost"}`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{t("img_adjust")}</span>
          </button>

          {dirty && (
            <button
              type="button"
              onClick={() => {
                setEdits(DEFAULT_EDITS);
                setCropMode(false);
                setDraftCrop(null);
              }}
              data-tip={t("img_reset_tooltip")}
              data-tip-side="bottom"
              className="glass-btn glass-btn-ghost h-7 px-2 text-[11px] text-[var(--warning)]"
            >
              {t("img_reset")}
            </button>
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={ocrBusy}
            onClick={handleRunOcr}
            data-tip={t("img_scan_ocr_tooltip")}
            data-tip-side="bottom"
            className="glass-btn h-7 px-2.5 text-[11px]"
          >
            {ocrBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanText className="h-3.5 w-3.5 text-[var(--accent)]" />}
            <span>{t("img_scan_ocr")}</span>
          </button>
          <button
            type="button"
            disabled={exportingPdf}
            onClick={handleExportPdf}
            data-tip={t("img_to_pdf_tooltip")}
            data-tip-side="bottom"
            className="glass-btn h-7 px-2.5 text-[11px]"
          >
            {exportingPdf ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}
            <span>{t("img_to_pdf")}</span>
          </button>
          <button
            type="button"
            disabled={saving || !dirty}
            onClick={() => handleSave()}
            data-tip={t("img_save_tooltip")}
            data-tip-side="bottom"
            className="glass-btn glass-btn-primary h-7 px-2.5 text-[11px]"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>{t("Save")}</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveAs}
            data-tip={t("img_save_copy_tooltip")}
            data-tip-side="bottom"
            className="glass-icon-btn h-7 w-7"
          >
            <SaveAll className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Collapsible Crop confirmation strip */}
      {cropMode && (
        <div className="animate-dropdown-in z-20 flex shrink-0 items-center justify-between gap-3 border-b border-[var(--glass-border)] bg-[var(--accent-soft)] px-4 py-1.5 text-xs">
          <span className="text-[var(--text-primary)]">
            {t("img_crop_strip_hint")}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={applyDraftCrop}
              className="glass-btn glass-btn-primary h-7 px-2.5 text-[11px]"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{t("img_apply_crop")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCropMode(false);
                setDraftCrop(null);
              }}
              className="glass-btn h-7 px-2.5 text-[11px]"
            >
              <X className="h-3.5 w-3.5" />
              <span>{t("Cancel")}</span>
            </button>
          </div>
        </div>
      )}

      {/* Collapsible Glass Adjustments Bar */}
      {showAdjust && (
        <div className="animate-dropdown-in z-20 flex shrink-0 flex-wrap items-center gap-4 border-b border-[var(--glass-border)] bg-[var(--glass-elevated)] px-4 py-2.5 text-xs">
          <label className="flex items-center gap-2">
            <span className="w-12 text-[var(--text-secondary)]">{t("img_brightness")}</span>
            <input
              type="range"
              min={50}
              max={180}
              value={edits.brightness}
              onChange={(e) =>
                setEdits((p) => ({ ...p, brightness: Number(e.target.value) }))
              }
              className="glass-range w-24"
            />
            <span className="w-9 text-right font-mono text-[11px] tabular-nums">
              {edits.brightness}%
            </span>
          </label>
          <label className="flex items-center gap-2">
            <span className="w-16 text-[var(--text-secondary)]">{t("img_contrast")}</span>
            <input
              type="range"
              min={50}
              max={200}
              value={edits.contrast}
              onChange={(e) =>
                setEdits((p) => ({ ...p, contrast: Number(e.target.value) }))
              }
              className="glass-range w-24"
            />
            <span className="w-9 text-right font-mono text-[11px] tabular-nums">
              {edits.contrast}%
            </span>
          </label>
          <button
            type="button"
            onClick={() => setEdits((p) => ({ ...p, grayscale: !p.grayscale }))}
            className={`glass-btn h-7 px-2.5 text-[11px] ${edits.grayscale ? "glass-btn-active" : ""}`}
          >
            {t("img_grayscale")}
          </button>
          <button
            type="button"
            onClick={() =>
              setEdits((p) => ({
                ...p,
                brightness: 112,
                contrast: 155,
                grayscale: true,
              }))
            }
            className="glass-btn h-7 px-2.5 text-[11px]"
          >
            <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
            <span>{t("img_doc_mode")}</span>
          </button>
        </div>
      )}

      {/* Main viewport + optional OCR result panel */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          ref={viewportRef}
          className="glass-scrollbar relative flex flex-1 items-center justify-center overflow-auto p-6"
        >
          <div
            className={`relative shrink-0 overflow-hidden rounded-lg shadow-[0_18px_50px_rgba(0,0,0,0.38)] ring-1 ring-[var(--glass-border-strong)] ${
              cropMode ? "cursor-crosshair select-none" : ""
            }`}
            style={{
              width: `${displayW}px`,
              height: `${displayH}px`,
              background:
                "repeating-conic-gradient(rgba(148,163,184,0.14) 0% 25%, transparent 0% 50%) 50% / 18px 18px",
            }}
            onPointerDown={onCropPointerDown}
            onPointerMove={onCropPointerMove}
            onPointerUp={onCropPointerUp}
          >
            <canvas
              ref={canvasRef}
              className="block h-full w-full"
              style={{ width: "100%", height: "100%" }}
            />
            {cropMode && draftCrop && draftCrop.w > 0.005 && draftCrop.h > 0.005 && (
              <>
                <div
                  className="pointer-events-none absolute border-2 border-[var(--accent)] bg-blue-500/10"
                  style={{
                    left: `${draftCrop.x * 100}%`,
                    top: `${draftCrop.y * 100}%`,
                    width: `${draftCrop.w * 100}%`,
                    height: `${draftCrop.h * 100}%`,
                    boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.48)",
                  }}
                />
              </>
            )}
          </div>

          {imgMeta && (
            <div className="glass-pill pointer-events-none absolute bottom-3 right-3 text-[11px] tabular-nums">
              {dims.w} × {dims.h} px · {imgMeta.format.toUpperCase()} · {formatBytes(imgMeta.fileSize)}
            </div>
          )}
        </div>

        {/* Collapsible OCR Output Panel */}
        {ocrPanelOpen && (
          <aside className="glass-panel animate-drawer-in flex w-[300px] shrink-0 flex-col border-y-0 border-r-0 p-3">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <ScanText className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>{t("img_ocr_text_title")}</span>
              </div>
              <button
                type="button"
                onClick={() => setOcrPanelOpen(false)}
                className="glass-icon-btn h-6 w-6 text-[var(--text-muted)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {ocrBusy ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
                <span>{t("img_ocr_scanning")}</span>
              </div>
            ) : ocrResult ? (
              <div className="flex min-h-0 flex-1 flex-col gap-2.5">
                <div className="text-[10.5px] text-[var(--text-muted)]">
                  {t("img_ocr_profile_label")}: <span className="font-semibold">{ocrResult.profile || ocrResult.backend}</span> ·{" "}
                  <span className="uppercase">{ocrResult.backend}</span> ·{" "}
                  {(ocrResult.duration_ms / 1000).toFixed(1)}s
                </div>
                <textarea
                  readOnly
                  value={ocrResult.text || t("img_ocr_no_text")}
                  className="glass-textarea glass-scrollbar flex-1 resize-none font-mono text-[11.5px] leading-relaxed"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(ocrResult.text).catch(() => {});
                      onToast("info", t("toast_copied"));
                    }}
                    className="glass-btn h-8 text-[11px]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{t("common_copy")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const dest = await saveDialog({
                        defaultPath: replaceExtension(path, "txt"),
                        filters: [{ name: "TXT", extensions: ["txt"] }],
                      });
                      if (!dest) return;
                      await saveTextFile(dest, ocrResult.text);
                      onToast("success", t("toast_txt_saved", getBaseName(dest)));
                    }}
                    className="glass-btn h-8 text-[11px]"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>{t("common_save_txt")}</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleSaveSearchablePdf}
                  className="glass-btn glass-btn-primary h-8 w-full text-[11px]"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  <span>{t("common_save_searchable_pdf")}</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center text-xs text-[var(--text-muted)]">
                <p>{t("img_ocr_empty_hint")}</p>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
