import { useState, type ReactNode } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  BookOpen,
  Copy,
  Grid2x2,
  Loader2,
  Palette,
  Printer,
  Scissors,
} from "lucide-react";
import { t } from "../i18n";
import {
  addPrintMarks,
  bookletPdf,
  convertPdfColor,
  nupPdf,
  prepareManualDuplex,
  tilePdfForPoster,
  type ManualDuplexOutput,
  type PdfColorMode,
  type PdfPageSizePreset,
} from "../lib/api";
import { getBaseName, getDirName } from "../lib/types";

type PrintSubTab = "nup" | "booklet" | "duplex" | "poster" | "marks" | "color";

interface PrintToolsPanelProps {
  activePdfPath: string;
  busy: boolean;
  runAction: (fn: () => Promise<void>) => Promise<void>;
  pickSavePdf: (suffix: string) => Promise<string | null>;
  onOpenDocument: (path: string) => void;
  onToast: (type: "success" | "error" | "info", message: string) => void;
  requirePdfNotice: () => ReactNode;
}

export default function PrintToolsPanel({
  activePdfPath,
  busy,
  runAction,
  pickSavePdf,
  onOpenDocument,
  onToast,
  requirePdfNotice,
}: PrintToolsPanelProps) {
  const [subTab, setSubTab] = useState<PrintSubTab>("nup");

  // N-up
  const [nupPreset, setNupPreset] = useState<"2up" | "4up" | "6up" | "9up" | "16up">("2up");
  const [nupSize, setNupSize] = useState<PdfPageSizePreset>("A4");
  const [nupMargin, setNupMargin] = useState(18);
  const [nupGutter, setNupGutter] = useState(10);
  const [nupBorder, setNupBorder] = useState(false);
  const [nupColumnMajor, setNupColumnMajor] = useState(false);

  // Booklet
  const [bkSize, setBkSize] = useState<PdfPageSizePreset>("A4");
  const [bkMargin, setBkMargin] = useState(12);
  const [bkGutter, setBkGutter] = useState(12);
  const [bkRtl, setBkRtl] = useState(false);
  const [bkShortEdge, setBkShortEdge] = useState(true);
  const [bkFoldLine, setBkFoldLine] = useState(true);

  // Duplex
  const [dupReverse, setDupReverse] = useState(true);
  const [dupPad, setDupPad] = useState(true);
  const [dupResult, setDupResult] = useState<ManualDuplexOutput | null>(null);

  // Poster
  const [posCols, setPosCols] = useState(2);
  const [posRows, setPosRows] = useState(2);
  const [posSize, setPosSize] = useState<PdfPageSizePreset>("A4");
  const [posLandscape, setPosLandscape] = useState(false);
  const [posOverlap, setPosOverlap] = useState(14);
  const [posMargin, setPosMargin] = useState(18);
  const [posCutMarks, setPosCutMarks] = useState(true);

  // Print marks
  const [mkBleed, setMkBleed] = useState(8.5);
  const [mkMargin, setMkMargin] = useState(36);
  const [mkCrop, setMkCrop] = useState(true);
  const [mkReg, setMkReg] = useState(true);
  const [mkLabel, setMkLabel] = useState(true);

  // Color conversion
  const [colorMode, setColorMode] = useState<PdfColorMode>("grayscale");
  const [bwThreshold, setBwThreshold] = useState(160);
  const [tonerLightness, setTonerLightness] = useState(0.35);

  const tabs: { id: PrintSubTab; labelKey: string }[] = [
    { id: "nup", labelKey: "pr_tab_nup" },
    { id: "booklet", labelKey: "pr_tab_booklet" },
    { id: "duplex", labelKey: "pr_tab_duplex" },
    { id: "poster", labelKey: "pr_tab_poster" },
    { id: "marks", labelKey: "pr_tab_marks" },
    { id: "color", labelKey: "pr_tab_color" },
  ];

  const sheetSizeSelect = (
    value: PdfPageSizePreset,
    onChange: (next: PdfPageSizePreset) => void
  ) => (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as PdfPageSizePreset)}
      className="glass-select h-8 py-0 text-xs"
    >
      <option value="A4">A4</option>
      <option value="A3">A3</option>
      <option value="A5">A5</option>
      <option value="Letter">Letter</option>
      <option value="Legal">Legal</option>
    </select>
  );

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

      {subTab === "nup" && (
        <div className="flex flex-col gap-2.5">
          <div className="grid grid-cols-5 gap-1">
            {(["2up", "4up", "6up", "9up", "16up"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setNupPreset(p)}
                className={`glass-btn h-7 px-1 text-[11px] ${
                  nupPreset === p ? "glass-btn-active" : ""
                }`}
              >
                {p.replace("up", "")}
              </button>
            ))}
          </div>
          <div className="space-y-1">
            <label className="text-[11px] text-[var(--text-muted)]">{t("pt_page_size")}</label>
            {sheetSizeSelect(nupSize, setNupSize)}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("pr_margin_pt")}</label>
              <input
                type="number"
                min={0}
                value={nupMargin}
                onChange={(e) => setNupMargin(Number(e.target.value) || 0)}
                className="glass-input"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("pr_gutter_pt")}</label>
              <input
                type="number"
                min={0}
                value={nupGutter}
                onChange={(e) => setNupGutter(Number(e.target.value) || 0)}
                className="glass-input"
              />
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={nupBorder}
              onChange={(e) => setNupBorder(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t("pr_draw_border")}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={nupColumnMajor}
              onChange={(e) => setNupColumnMajor(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t("pr_column_major")}</span>
          </label>
          <button
            type="button"
            disabled={busy || !activePdfPath}
            onClick={() =>
              runAction(async () => {
                const out = await pickSavePdf(`_${nupPreset}`);
                if (!out) return;
                const res = await nupPdf(
                  activePdfPath,
                  out,
                  nupPreset,
                  nupSize,
                  undefined,
                  nupMargin,
                  nupGutter,
                  nupBorder,
                  nupColumnMajor
                );
                onToast("success", t("pt_done_saved", getBaseName(res)));
                onOpenDocument(res);
              })
            }
            className="glass-btn glass-btn-primary w-full"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Grid2x2 className="h-4 w-4" />}
            <span>{t("pr_apply_nup")}</span>
          </button>
        </div>
      )}

      {subTab === "booklet" && (
        <div className="flex flex-col gap-2.5">
          <div className="space-y-1">
            <label className="text-[11px] text-[var(--text-muted)]">{t("pt_page_size")}</label>
            {sheetSizeSelect(bkSize, setBkSize)}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("pr_margin_pt")}</label>
              <input
                type="number"
                min={0}
                value={bkMargin}
                onChange={(e) => setBkMargin(Number(e.target.value) || 0)}
                className="glass-input"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("pr_gutter_pt")}</label>
              <input
                type="number"
                min={0}
                value={bkGutter}
                onChange={(e) => setBkGutter(Number(e.target.value) || 0)}
                className="glass-input"
              />
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={bkShortEdge}
              onChange={(e) => setBkShortEdge(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t("pr_short_edge")}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={bkFoldLine}
              onChange={(e) => setBkFoldLine(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t("pr_fold_line")}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={bkRtl}
              onChange={(e) => setBkRtl(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t("pr_rtl_binding")}</span>
          </label>
          <button
            type="button"
            disabled={busy || !activePdfPath}
            onClick={() =>
              runAction(async () => {
                const out = await pickSavePdf("_booklet");
                if (!out) return;
                const res = await bookletPdf(
                  activePdfPath,
                  out,
                  bkSize,
                  bkMargin,
                  bkGutter,
                  bkRtl,
                  bkShortEdge,
                  bkFoldLine
                );
                onToast("success", t("pt_done_saved", getBaseName(res)));
                onOpenDocument(res);
              })
            }
            className="glass-btn glass-btn-primary w-full"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <BookOpen className="h-4 w-4" />}
            <span>{t("pr_apply_booklet")}</span>
          </button>
        </div>
      )}

      {subTab === "duplex" && (
        <div className="flex flex-col gap-2.5">
          <p className="text-[11px] leading-snug text-[var(--text-muted)]">{t("pr_duplex_desc")}</p>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={dupReverse}
              onChange={(e) => setDupReverse(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t("pr_duplex_reverse_even")}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={dupPad}
              onChange={(e) => setDupPad(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t("pr_duplex_pad_blank")}</span>
          </label>
          <button
            type="button"
            disabled={busy || !activePdfPath}
            onClick={() =>
              runAction(async () => {
                const dir = await openDialog({
                  directory: true,
                  defaultPath: getDirName(activePdfPath),
                });
                if (typeof dir !== "string") return;
                const res = await prepareManualDuplex(activePdfPath, dir, dupReverse, dupPad);
                setDupResult(res);
                onToast("success", t("pr_duplex_done", res.odd_pages, res.even_pages));
              })
            }
            className="glass-btn glass-btn-primary w-full"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4" />}
            <span>{t("pr_apply_duplex")}</span>
          </button>

          {dupResult && (
            <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-2.5">
              <button
                type="button"
                onClick={() => onOpenDocument(dupResult.odd_path)}
                className="glass-btn h-7 justify-between text-[11px]"
              >
                <span className="truncate">{getBaseName(dupResult.odd_path)}</span>
                <span className="shrink-0 text-[var(--text-muted)]">{dupResult.odd_pages} p.</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenDocument(dupResult.even_path)}
                className="glass-btn h-7 justify-between text-[11px]"
              >
                <span className="truncate">{getBaseName(dupResult.even_path)}</span>
                <span className="shrink-0 text-[var(--text-muted)]">{dupResult.even_pages} p.</span>
              </button>
            </div>
          )}
        </div>
      )}

      {subTab === "poster" && (
        <div className="flex flex-col gap-2.5">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("pr_cols")}</label>
              <input
                type="number"
                min={1}
                max={8}
                value={posCols}
                onChange={(e) => setPosCols(Math.max(1, Number(e.target.value) || 2))}
                className="glass-input"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("pr_rows")}</label>
              <input
                type="number"
                min={1}
                max={8}
                value={posRows}
                onChange={(e) => setPosRows(Math.max(1, Number(e.target.value) || 2))}
                className="glass-input"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-[11px] text-[var(--text-muted)]">{t("pt_page_size")}</label>
            {sheetSizeSelect(posSize, setPosSize)}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("pr_overlap_pt")}</label>
              <input
                type="number"
                min={0}
                value={posOverlap}
                onChange={(e) => setPosOverlap(Number(e.target.value) || 0)}
                className="glass-input"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("pr_margin_pt")}</label>
              <input
                type="number"
                min={0}
                value={posMargin}
                onChange={(e) => setPosMargin(Number(e.target.value) || 0)}
                className="glass-input"
              />
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={posLandscape}
              onChange={(e) => setPosLandscape(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t("pr_landscape")}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={posCutMarks}
              onChange={(e) => setPosCutMarks(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t("pr_cut_marks")}</span>
          </label>
          <button
            type="button"
            disabled={busy || !activePdfPath}
            onClick={() =>
              runAction(async () => {
                const out = await pickSavePdf("_poster");
                if (!out) return;
                const res = await tilePdfForPoster(
                  activePdfPath,
                  out,
                  posCols,
                  posRows,
                  posSize,
                  posLandscape,
                  posOverlap,
                  posMargin,
                  posCutMarks
                );
                onToast("success", t("pt_done_saved", getBaseName(res)));
                onOpenDocument(res);
              })
            }
            className="glass-btn glass-btn-primary w-full"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Scissors className="h-4 w-4" />}
            <span>{t("pr_apply_poster")}</span>
          </button>
        </div>
      )}

      {subTab === "marks" && (
        <div className="flex flex-col gap-2.5">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("pr_bleed_pt")}</label>
              <input
                type="number"
                min={0}
                step={0.5}
                value={mkBleed}
                onChange={(e) => setMkBleed(Number(e.target.value) || 0)}
                className="glass-input"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--text-muted)]">{t("pr_margin_pt")}</label>
              <input
                type="number"
                min={8}
                value={mkMargin}
                onChange={(e) => setMkMargin(Number(e.target.value) || 36)}
                className="glass-input"
              />
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={mkCrop}
              onChange={(e) => setMkCrop(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t("pr_crop_marks")}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={mkReg}
              onChange={(e) => setMkReg(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t("pr_reg_marks")}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={mkLabel}
              onChange={(e) => setMkLabel(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t("pr_page_label")}</span>
          </label>
          <button
            type="button"
            disabled={busy || !activePdfPath}
            onClick={() =>
              runAction(async () => {
                const out = await pickSavePdf("_print_marks");
                if (!out) return;
                const res = await addPrintMarks(
                  activePdfPath,
                  out,
                  mkBleed,
                  mkMargin,
                  mkCrop,
                  mkReg,
                  mkLabel
                );
                onToast("success", t("pt_done_saved", getBaseName(res)));
                onOpenDocument(res);
              })
            }
            className="glass-btn glass-btn-primary w-full"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
            <span>{t("pr_apply_marks")}</span>
          </button>
        </div>
      )}

      {subTab === "color" && (
        <div className="flex flex-col gap-2.5">
          <div className="grid grid-cols-2 gap-1.5">
            {([
              { id: "grayscale", labelKey: "pr_color_gray" },
              { id: "bw", labelKey: "pr_color_bw" },
              { id: "invert", labelKey: "pr_color_invert" },
              { id: "toner_save", labelKey: "pr_color_toner" },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setColorMode(opt.id)}
                className={`glass-btn text-[11px] ${
                  colorMode === opt.id ? "glass-btn-active" : ""
                }`}
              >
                {t(opt.labelKey)}
              </button>
            ))}
          </div>

          {colorMode === "bw" && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                <span>{t("pr_bw_threshold")}</span>
                <span>{bwThreshold}</span>
              </div>
              <input
                type="range"
                min={60}
                max={230}
                value={bwThreshold}
                onChange={(e) => setBwThreshold(Number(e.target.value))}
                className="glass-range"
              />
            </div>
          )}

          {colorMode === "toner_save" && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                <span>{t("pr_toner_lightness")}</span>
                <span>{Math.round(tonerLightness * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={0.8}
                step={0.05}
                value={tonerLightness}
                onChange={(e) => setTonerLightness(Number(e.target.value))}
                className="glass-range"
              />
            </div>
          )}

          <button
            type="button"
            disabled={busy || !activePdfPath}
            onClick={() =>
              runAction(async () => {
                const out = await pickSavePdf(`_${colorMode}`);
                if (!out) return;
                const res = await convertPdfColor(
                  activePdfPath,
                  out,
                  colorMode,
                  colorMode === "bw" ? bwThreshold : undefined,
                  colorMode === "toner_save" ? tonerLightness : undefined
                );
                onToast("success", t("pt_done_saved", getBaseName(res)));
                onOpenDocument(res);
              })
            }
            className="glass-btn glass-btn-primary w-full"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Palette className="h-4 w-4" />}
            <span>{t("pr_apply_color")}</span>
          </button>
        </div>
      )}
    </div>
  );
}
