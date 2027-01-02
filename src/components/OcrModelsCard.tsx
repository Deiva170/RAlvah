import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Check,
  Download,
  Loader2,
  Package,
  Trash2,
  AlertTriangle,
} from "lucide-react";
import { t } from "../i18n";
import {
  deleteOcrPack,
  downloadOcrPack,
  getOcrModelsStatus,
  type OcrDownloadProgress,
  type OcrModelsStatus,
} from "../lib/api";
import { formatBytes, formatErrorMessage } from "../lib/types";

interface OcrModelsCardProps {
  onStatusChange?: (status: OcrModelsStatus) => void;
}

const PACK_I18N: Record<string, { titleKey: string; descKey: string }> = {
  v6_small: {
    titleKey: "ocr_pack_v6_small_title",
    descKey: "ocr_pack_v6_small_desc",
  },
  layout_tables: {
    titleKey: "ocr_pack_layout_tables_title",
    descKey: "ocr_pack_layout_tables_desc",
  },
  v5_korean: {
    titleKey: "ocr_pack_v5_korean_title",
    descKey: "ocr_pack_v5_korean_desc",
  },
  v5_arabic: {
    titleKey: "ocr_pack_v5_arabic_title",
    descKey: "ocr_pack_v5_arabic_desc",
  },
  v5_devanagari: {
    titleKey: "ocr_pack_v5_devanagari_title",
    descKey: "ocr_pack_v5_devanagari_desc",
  },
};

export default function OcrModelsCard({ onStatusChange }: OcrModelsCardProps) {
  const [status, setStatus] = useState<OcrModelsStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyPack, setBusyPack] = useState<string | null>(null);
  const [progress, setProgress] = useState<OcrDownloadProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const next = await getOcrModelsStatus();
      setStatus(next);
      onStatusChange?.(next);
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [onStatusChange]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    listen<OcrDownloadProgress>("ocr-model-download-progress", (event) => {
      if (!active) return;
      setProgress(event.payload);
    })
      .then((fn) => {
        if (!active) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const handleDownload = async (packId: string) => {
    setBusyPack(packId);
    setErrorMsg(null);
    setProgress(null);
    try {
      const next = await downloadOcrPack(packId);
      setStatus(next);
      onStatusChange?.(next);
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setBusyPack(null);
      setProgress(null);
    }
  };

  const handleDelete = async (packId: string) => {
    setBusyPack(packId);
    setErrorMsg(null);
    try {
      const next = await deleteOcrPack(packId);
      setStatus(next);
      onStatusChange?.(next);
    } catch (err) {
      setErrorMsg(formatErrorMessage(err));
    } finally {
      setBusyPack(null);
    }
  };

  return (
    <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
          <Package className="h-4 w-4 text-[var(--accent)]" />
          <span>{t("ocr_models_title")}</span>
        </div>
        {status && (
          <div className="flex flex-wrap items-center gap-1.5">
            {status.has_v5_base && (
              <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                PP-OCRv5
              </span>
            )}
            {status.has_v6 && (
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                PP-OCRv6
              </span>
            )}
            {status.has_neural_layout && (
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                {status.has_table_structure ? t("ocr_models_badge_layout_tables") : t("ocr_models_badge_layout")}
              </span>
            )}
          </div>
        )}
      </div>

      {status && !status.writable && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span className="min-w-0 break-words">{t("ocr_models_readonly_warn")}</span>
        </div>
      )}

      {errorMsg && (
        <div className="mb-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-[11px] text-red-300 break-words">
          {errorMsg}
        </div>
      )}

      {loading && !status ? (
        <div className="flex items-center gap-2 py-3 text-xs text-[var(--text-muted)]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>{t("ocr_models_loading")}</span>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {status?.packs.map((pack) => {
            const meta = PACK_I18N[pack.id] || {
              titleKey: pack.id,
              descKey: "",
            };
            const isBusy = busyPack === pack.id;
            const packProgress =
              progress && progress.pack_id === pack.id ? progress : null;
            const pct = packProgress?.percent ?? null;

            return (
              <div
                key={pack.id}
                className="flex flex-col gap-2 rounded-lg border border-[var(--glass-border)] bg-[var(--glass-hover)] px-3 py-2.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-medium text-[var(--text-primary)]">
                        {t(meta.titleKey)}
                      </span>
                      <span className="rounded bg-black/20 px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                        ~{pack.approx_mb} MB
                      </span>
                      {pack.installed && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                          <Check className="h-2.5 w-2.5" />
                          {t("ocr_models_installed")}
                        </span>
                      )}
                    </div>
                    {meta.descKey && (
                      <p className="mt-0.5 text-[10.5px] leading-snug text-[var(--text-muted)]">
                        {t(meta.descKey)}
                      </p>
                    )}
                    {pack.installed && pack.installed_bytes > 0 && (
                      <p className="mt-0.5 text-[10px] text-[var(--text-secondary)]">
                        {formatBytes(pack.installed_bytes)}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {pack.installed ? (
                      <button
                        type="button"
                        disabled={busyPack !== null || !status.writable}
                        onClick={() => handleDelete(pack.id)}
                        className="glass-btn h-7 px-2.5 text-[11px] text-[var(--danger)] hover:border-red-500/40"
                        title={t("ocr_models_delete")}
                      >
                        {isBusy ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Trash2 className="h-3 w-3" />
                        )}
                        <span>{t("ocr_models_delete")}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyPack !== null || !status.writable}
                        onClick={() => handleDownload(pack.id)}
                        className="glass-btn glass-btn-primary h-7 px-2.5 text-[11px]"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Download className="h-3 w-3" />
                        )}
                        <span>{t("ocr_models_download")}</span>
                      </button>
                    )}
                  </div>
                </div>

                {isBusy && packProgress && (
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--text-secondary)]">
                      <span className="truncate">
                        {t(
                          "ocr_models_downloading_file",
                          packProgress.file_index,
                          packProgress.files_total,
                          packProgress.file_name
                        )}
                      </span>
                      <span className="shrink-0 font-mono">
                        {pct !== null ? `${pct}%` : formatBytes(packProgress.bytes_downloaded)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/25">
                      <div
                        className="h-full rounded-full bg-[var(--accent)] transition-all duration-150"
                        style={{ width: `${pct !== null ? pct : 35}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <p className="mt-3 text-[10.5px] leading-snug text-[var(--text-muted)]">
        {t("ocr_models_apache_note")}
      </p>
    </div>
  );
}
