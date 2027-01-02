import { useState, type ReactNode } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  ArrowLeftRight,
  BookCopy,
  FileMinus,
  FilePlus2,
  FolderOpen,
  Loader2,
  Maximize2,
} from "lucide-react";
import { t } from "../i18n";
import {
  insertBlankPages,
  interleavePdfs,
  removeBlankPages,
  resizePdf,
  reversePdf,
  type PdfPageSizePreset,
  type PdfResizeMode,
} from "../lib/api";
import { getBaseName } from "../lib/types";

type PageSubTab = "resize" | "interleave" | "reverse" | "insert_blank" | "remove_blank";

interface PageToolsPanelProps {
  activePdfPath: string;
  busy: boolean;
  runAction: (fn: () => Promise<void>) => Promise<void>;
  pickSavePdf: (suffix: string) => Promise<string | null>;
  onOpenDocument: (path: string) => void;
  onToast: (type: "success" | "error" | "info", message: string) => void;
  requirePdfNotice: () => ReactNode;
}

export default function PageToolsPanel({
  activePdfPath,
  busy,
  runAction,
  pickSavePdf,
  onOpenDocument,
  onToast,
  requirePdfNotice,
}: PageToolsPanelProps) {
  const [subTab, setSubTab] = useState<PageSubTab>("resize");

  // Resize
  const [size, setSize] = useState<PdfPageSizePreset>("A4");
  const [customW, setCustomW] = useState(595.28);
  const [customH, setCustomH] = useState(841.89);
  const [mode, setMode] = useState<PdfResizeMode>("fit");
  const [autoOrient, setAutoOrient] = useState(true);

  // Interleave
  const [secondPdf, setSecondPdf] = useState("");
  const [reverseSecond, setReverseSecond] = useState(false);

  // Insert blank
  const [afterPagesText, setAfterPagesText] = useState("1");
  const [blankSize, setBlankSize] = useState<string>("match");

  // Remove blank
  const [minTextChars, setMinTextChars] = useState(1);
  const [useVisualCheck, setUseVisualCheck] = useState(false);
  const [visualWhiteRatio, setVisualWhiteRatio] = useState(0.995);

  const tabs: { id: PageSubTab; labelKey: string }[] = [
    { id: "resize", labelKey: "pt_tab_resize" },
    { id: "interleave", labelKey: "pt_tab_interleave" },
    { id: "reverse", labelKey: "pt_tab_reverse" },
    { id: "insert_blank", labelKey: "pt_tab_insert_blank" },
    { id: "remove_blank", labelKey: "pt_tab_remove_blank" },
  ];

  const parseAfterPages = (raw: string): number[] =>
    raw
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => Number.parseInt(s, 10))
      .filter((n) => Number.isFinite(n) && n >= 0);

  return (
    <div className="flex flex-col gap-3">
      {!activePdfPath && requirePdfNotice()}

      <div className="flex flex-wrap gap-1.5">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`glass-btn h-7 px-2.5 text-[11px] ${
              subTab === tab.id ? "glass-btn-active" : ""
            }`}
          >
            {t(tab.labelKey)}
          </button>
        ))}
      </div>

      {subTab === "resize" && (
        <div className="flex flex-col gap-2.5">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("pt_page_size")}</label>
              <select
                value={size}
                onChange={(e) => setSize(e.target.value as PdfPageSizePreset)}
                className="glass-select h-8 py-0 text-xs"
              >
                <option value="A4">A4</option>
                <option value="A3">A3</option>
                <option value="A5">A5</option>
                <option value="Letter">Letter</option>
                <option value="Legal">Legal</option>
                <option value="custom">{t("pt_size_custom")}</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("pt_resize_mode")}</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as PdfResizeMode)}
                className="glass-select h-8 py-0 text-xs"
              >
                <option value="fit">{t("pt_mode_fit")}</option>
                <option value="fill">{t("pt_mode_fill")}</option>
                <option value="stretch">{t("pt_mode_stretch")}</option>
              </select>
            </div>
          </div>

          {size === "custom" && (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[11px] text-[var(--text-muted)]">{t("pt_width_pt")}</label>
                <input
                  type="number"
                  min={36}
                  value={customW}
                  onChange={(e) => setCustomW(Number(e.target.value) || 595)}
                  className="glass-input"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-[var(--text-muted)]">{t("pt_height_pt")}</label>
                <input
                  type="number"
                  min={36}
                  value={customH}
                  onChange={(e) => setCustomH(Number(e.target.value) || 842)}
                  className="glass-input"
                />
              </div>
            </div>
          )}

          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={autoOrient}
              onChange={(e) => setAutoOrient(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t("pt_auto_orient")}</span>
          </label>

          <button
            type="button"
            disabled={busy || !activePdfPath}
            onClick={() =>
              runAction(async () => {
                const out = await pickSavePdf("_resized");
                if (!out) return;
                const res = await resizePdf(
                  activePdfPath,
                  out,
                  size,
                  mode,
                  autoOrient,
                  size === "custom" ? customW : undefined,
                  size === "custom" ? customH : undefined
                );
                onToast("success", t("pt_done_saved", getBaseName(res)));
                onOpenDocument(res);
              })
            }
            className="glass-btn glass-btn-primary w-full"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Maximize2 className="h-4 w-4" />}
            <span>{t("pt_apply_resize")}</span>
          </button>
        </div>
      )}

      {subTab === "interleave" && (
        <div className="flex flex-col gap-2.5">
          <p className="text-[11px] leading-snug text-[var(--text-muted)]">
            {t("pt_interleave_desc")}
          </p>
          <div className="flex gap-1.5">
            <input
              type="text"
              readOnly
              value={secondPdf ? getBaseName(secondPdf) : ""}
              placeholder={t("pt_pick_second_pdf")}
              className="glass-input flex-1 text-xs"
            />
            <button
              type="button"
              onClick={async () => {
                const picked = await openDialog({
                  multiple: false,
                  filters: [{ name: "PDF", extensions: ["pdf"] }],
                });
                if (typeof picked === "string") setSecondPdf(picked);
              }}
              className="glass-icon-btn h-9 w-9 border border-[var(--glass-border)] bg-[var(--glass-surface)] text-[var(--text-primary)]"
            >
              <FolderOpen className="h-3.5 w-3.5" />
            </button>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={reverseSecond}
              onChange={(e) => setReverseSecond(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t("pt_reverse_second")}</span>
          </label>
          <button
            type="button"
            disabled={busy || !activePdfPath || !secondPdf}
            onClick={() =>
              runAction(async () => {
                const out = await pickSavePdf("_interleaved");
                if (!out) return;
                const res = await interleavePdfs(activePdfPath, secondPdf, out, reverseSecond);
                onToast("success", t("pt_done_saved", getBaseName(res)));
                onOpenDocument(res);
              })
            }
            className="glass-btn glass-btn-primary w-full"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowLeftRight className="h-4 w-4" />
            )}
            <span>{t("pt_apply_interleave")}</span>
          </button>
        </div>
      )}

      {subTab === "reverse" && (
        <div className="flex flex-col gap-2.5">
          <p className="text-[11px] leading-snug text-[var(--text-muted)]">
            {t("pt_reverse_desc")}
          </p>
          <button
            type="button"
            disabled={busy || !activePdfPath}
            onClick={() =>
              runAction(async () => {
                const out = await pickSavePdf("_reversed");
                if (!out) return;
                const res = await reversePdf(activePdfPath, out);
                onToast("success", t("pt_done_saved", getBaseName(res)));
                onOpenDocument(res);
              })
            }
            className="glass-btn glass-btn-primary w-full"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <BookCopy className="h-4 w-4" />}
            <span>{t("pt_apply_reverse")}</span>
          </button>
        </div>
      )}

      {subTab === "insert_blank" && (
        <div className="flex flex-col gap-2.5">
          <div className="space-y-1">
            <label className="text-[11px] text-[var(--text-muted)]">{t("pt_after_pages_label")}</label>
            <input
              type="text"
              value={afterPagesText}
              onChange={(e) => setAfterPagesText(e.target.value)}
              placeholder="0, 1, 3"
              className="glass-input"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] text-[var(--text-muted)]">{t("pt_page_size")}</label>
            <select
              value={blankSize}
              onChange={(e) => setBlankSize(e.target.value)}
              className="glass-select h-8 py-0 text-xs"
            >
              <option value="match">{t("pt_size_match")}</option>
              <option value="A4">A4</option>
              <option value="A3">A3</option>
              <option value="A5">A5</option>
              <option value="Letter">Letter</option>
              <option value="Legal">Legal</option>
            </select>
          </div>
          <button
            type="button"
            disabled={busy || !activePdfPath || parseAfterPages(afterPagesText).length === 0}
            onClick={() =>
              runAction(async () => {
                const pages = parseAfterPages(afterPagesText);
                const out = await pickSavePdf("_blank_added");
                if (!out) return;
                const res = await insertBlankPages(
                  activePdfPath,
                  out,
                  pages,
                  blankSize === "match" ? undefined : blankSize
                );
                onToast("success", t("pt_done_saved", getBaseName(res)));
                onOpenDocument(res);
              })
            }
            className="glass-btn glass-btn-primary w-full"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FilePlus2 className="h-4 w-4" />}
            <span>{t("pt_apply_insert_blank")}</span>
          </button>
        </div>
      )}

      {subTab === "remove_blank" && (
        <div className="flex flex-col gap-2.5">
          <div className="space-y-1">
            <label className="text-[11px] text-[var(--text-muted)]">{t("pt_min_text_chars")}</label>
            <input
              type="number"
              min={0}
              max={100}
              value={minTextChars}
              onChange={(e) => setMinTextChars(Math.max(0, Number(e.target.value) || 0))}
              className="glass-input"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={useVisualCheck}
              onChange={(e) => setUseVisualCheck(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t("pt_visual_blank_check")}</span>
          </label>
          {useVisualCheck && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                <span>{t("pt_white_ratio")}</span>
                <span>{(visualWhiteRatio * 100).toFixed(1)}%</span>
              </div>
              <input
                type="range"
                min={0.95}
                max={1.0}
                step={0.001}
                value={visualWhiteRatio}
                onChange={(e) => setVisualWhiteRatio(Number(e.target.value))}
                className="glass-range"
              />
            </div>
          )}
          <button
            type="button"
            disabled={busy || !activePdfPath}
            onClick={() =>
              runAction(async () => {
                const out = await pickSavePdf("_no_blanks");
                if (!out) return;
                const res = await removeBlankPages(
                  activePdfPath,
                  out,
                  minTextChars,
                  useVisualCheck ? visualWhiteRatio : undefined
                );
                onToast("success", t("pt_done_saved", getBaseName(res)));
                onOpenDocument(res);
              })
            }
            className="glass-btn glass-btn-primary w-full"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileMinus className="h-4 w-4" />}
            <span>{t("pt_apply_remove_blank")}</span>
          </button>
        </div>
      )}
    </div>
  );
}
