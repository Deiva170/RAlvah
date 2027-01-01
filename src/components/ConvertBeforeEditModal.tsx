import { useState } from "react";
import {
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileType2,
  Loader2,
  Presentation,
  Sparkles,
  X,
} from "lucide-react";
import { convertPdfForEdit, type EditableTargetFormat } from "../lib/api";
import { formatErrorMessage, getBaseName } from "../lib/types";
import { t } from "../i18n";

interface ConvertBeforeEditModalProps {
  open: boolean;
  pdfPath: string;
  onClose: () => void;
  onConverted: (convertedPath: string) => void;
  onError: (msg: string) => void;
}

interface FormatOption {
  format: EditableTargetFormat;
  labelKey: string;
  ext: string;
  descKey: string;
  icon: typeof FileText;
  color: string;
  bg: string;
}

const FORMAT_OPTIONS: FormatOption[] = [
  {
    format: "docx",
    labelKey: "fmt_word",
    ext: ".docx",
    descKey: "fmt_word_desc",
    icon: FileText,
    color: "#60a5fa",
    bg: "rgba(96, 165, 250, 0.16)",
  },
  {
    format: "txt",
    labelKey: "fmt_txt",
    ext: ".txt",
    descKey: "fmt_txt_desc",
    icon: FileType2,
    color: "#94a3b8",
    bg: "rgba(148, 163, 184, 0.16)",
  },
  {
    format: "md",
    labelKey: "fmt_md",
    ext: ".md",
    descKey: "fmt_md_desc",
    icon: FileCode2,
    color: "#a78bfa",
    bg: "rgba(167, 139, 250, 0.16)",
  },
  {
    format: "xlsx",
    labelKey: "fmt_excel",
    ext: ".xlsx",
    descKey: "fmt_excel_desc",
    icon: FileSpreadsheet,
    color: "#34d399",
    bg: "rgba(52, 211, 153, 0.16)",
  },
  {
    format: "pptx",
    labelKey: "fmt_ppt",
    ext: ".pptx",
    descKey: "fmt_ppt_desc",
    icon: Presentation,
    color: "#fb923c",
    bg: "rgba(251, 146, 60, 0.16)",
  },
  {
    format: "html",
    labelKey: "fmt_html",
    ext: ".html",
    descKey: "fmt_html_desc",
    icon: FileCode2,
    color: "#38bdf8",
    bg: "rgba(56, 189, 248, 0.16)",
  },
  {
    format: "odt",
    labelKey: "fmt_odt",
    ext: ".odt",
    descKey: "fmt_odt_desc",
    icon: FileText,
    color: "#818cf8",
    bg: "rgba(129, 140, 248, 0.16)",
  },
];

export default function ConvertBeforeEditModal({
  open,
  pdfPath,
  onClose,
  onConverted,
  onError,
}: ConvertBeforeEditModalProps) {
  const [selected, setSelected] = useState<EditableTargetFormat>("docx");
  const [converting, setConverting] = useState(false);

  if (!open) return null;

  const handleConvert = async () => {
    setConverting(true);
    try {
      const convertedPath = await convertPdfForEdit(pdfPath, selected);
      onConverted(convertedPath);
    } catch (err) {
      onError(formatErrorMessage(err));
    } finally {
      setConverting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{
        background: "var(--modal-scrim)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
      }}
      onClick={() => {
        if (!converting) onClose();
      }}
    >
      <div
        className="glass-elevated animate-modal-in w-full max-w-xl overflow-hidden rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[var(--glass-border)] px-6 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                {t("convert_before_edit_title")}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {t("convert_modal_desc", getBaseName(pdfPath))}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={converting}
            onClick={onClose}
            className="glass-icon-btn h-8 w-8 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Format grid */}
        <div className="p-6">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {FORMAT_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const isSelected = selected === opt.format;
              return (
                <button
                  key={opt.format}
                  type="button"
                  disabled={converting}
                  onClick={() => setSelected(opt.format)}
                  className={`flex items-start gap-3 rounded-xl border p-3 text-start transition-all ${
                    isSelected
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] shadow-[0_0_0_1px_var(--accent)]"
                      : "border-[var(--glass-border)] bg-[var(--glass-surface)] hover:border-[var(--glass-border-strong)] hover:bg-[var(--glass-elevated)]"
                  }`}
                >
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                    style={{ background: opt.bg, color: opt.color }}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        {t(opt.labelKey)}
                      </span>
                      <span className="rounded bg-[var(--glass-hover)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                        {opt.ext}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                      {t(opt.descKey)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {converting && (
            <div className="mt-4 flex items-center gap-3 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-4 py-3 text-xs text-[var(--text-primary)]">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]" />
              <div>
                <div className="font-medium">
                  {t("convert_modal_converting", selected)}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {t("convert_modal_auto_open")}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-[var(--glass-border)] px-6 py-3.5">
          <button
            type="button"
            disabled={converting}
            onClick={onClose}
            className="glass-btn"
          >
            {t("Cancel")}
          </button>
          <button
            type="button"
            disabled={converting}
            onClick={handleConvert}
            className="glass-btn glass-btn-primary"
          >
            {converting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>{t("convert_modal_converting_short")}</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t("convert_modal_action")}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
