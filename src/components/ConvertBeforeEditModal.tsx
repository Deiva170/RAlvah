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

interface ConvertBeforeEditModalProps {
  open: boolean;
  pdfPath: string;
  onClose: () => void;
  onConverted: (convertedPath: string) => void;
  onError: (msg: string) => void;
}

interface FormatOption {
  format: EditableTargetFormat;
  label: string;
  ext: string;
  desc: string;
  icon: typeof FileText;
  color: string;
  bg: string;
}

const FORMAT_OPTIONS: FormatOption[] = [
  {
    format: "docx",
    label: "Word",
    ext: ".docx",
    desc: "Documento con formato, títulos, listas y tablas",
    icon: FileText,
    color: "#60a5fa",
    bg: "rgba(96, 165, 250, 0.16)",
  },
  {
    format: "txt",
    label: "Texto plano",
    ext: ".txt",
    desc: "Texto limpio y ligero para edición rápida",
    icon: FileType2,
    color: "#94a3b8",
    bg: "rgba(148, 163, 184, 0.16)",
  },
  {
    format: "md",
    label: "Markdown",
    ext: ".md",
    desc: "Ideal para documentación técnica y notas",
    icon: FileCode2,
    color: "#a78bfa",
    bg: "rgba(167, 139, 250, 0.16)",
  },
  {
    format: "xlsx",
    label: "Excel",
    ext: ".xlsx",
    desc: "Extrae tablas en hojas de cálculo editables",
    icon: FileSpreadsheet,
    color: "#34d399",
    bg: "rgba(52, 211, 153, 0.16)",
  },
  {
    format: "pptx",
    label: "PowerPoint",
    ext: ".pptx",
    desc: "Convierte páginas en diapositivas 16:9",
    icon: Presentation,
    color: "#fb923c",
    bg: "rgba(251, 146, 60, 0.16)",
  },
  {
    format: "html",
    label: "HTML",
    ext: ".html",
    desc: "Formato web estructurado para edición visual",
    icon: FileCode2,
    color: "#38bdf8",
    bg: "rgba(56, 189, 248, 0.16)",
  },
  {
    format: "odt",
    label: "OpenDocument",
    ext: ".odt",
    desc: "Estándar abierto compatible con LibreOffice",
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
                Convertir PDF para editar
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Los archivos PDF tienen diseño fijo. Convierte{" "}
                <span className="font-medium text-[var(--text-primary)]">
                  {getBaseName(pdfPath)}
                </span>{" "}
                a un formato editable para modificarlo directamente en la hoja central.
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
                  className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-all ${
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
                        {opt.label}
                      </span>
                      <span className="rounded bg-[var(--glass-hover)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                        {opt.ext}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                      {opt.desc}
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
                  Convirtiendo a .{selected}…
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Se abrirá automáticamente en el editor al finalizar.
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
            Cancelar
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
                <span>Convirtiendo…</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                <span>Convertir y abrir editor</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
