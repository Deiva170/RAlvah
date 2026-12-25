import { Clock, FileEdit, Sparkles, X } from "lucide-react";

interface AiTutorialModalProps {
  open: boolean;
  theme: "dark" | "light";
  onClose: () => void;
}

export default function AiTutorialModal({
  open,
  theme,
  onClose,
}: AiTutorialModalProps) {
  if (!open) return null;
  const logoSrc = theme === "dark" ? "/assets/logo_dark.png" : "/assets/logo_light.png";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{
        background: "var(--modal-scrim)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
      }}
      onClick={onClose}
    >
      <div
        className="glass-elevated animate-modal-in flex w-full max-w-lg flex-col overflow-hidden rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--glass-border)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <Sparkles className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Asistente de IA activado
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Guía rápida para usar el botón del ciervo en RAlvah
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass-icon-btn h-8 w-8 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 px-6 py-5">
          <div className="flex items-start gap-3.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-emerald-500/40 bg-[var(--glass-elevated)] shadow-sm">
              <img src={logoSrc} alt="RAlvah" className="h-8 w-8 object-contain" draggable={false} />
            </div>
            <div>
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                1. En Inicio → Haz clic en el logo del ciervo
              </h3>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                El inicio se transformará en un chat limpio estilo búsqueda. El ciervo se moverá a la{" "}
                <strong>esquina superior derecha</strong>; púlsalo de nuevo para volver. El icono de{" "}
                <Clock className="inline h-3 w-3 align-text-bottom text-[var(--accent)]" />{" "}
                <strong>Historial</strong> se queda siempre arriba a la izquierda.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[var(--glass-border-strong)] bg-[var(--glass-elevated)] text-[var(--accent)]">
              <Clock className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                2. Con documento abierto → Esquina inferior izquierda
              </h3>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                Cuando abres un PDF, Word, Excel o PowerPoint, el botón del ciervo se ubica{" "}
                <strong>abajo a la izquierda</strong> para abrir un mini-chat lateral con todo tu historial de conversaciones.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[var(--glass-border-strong)] bg-[var(--glass-elevated)] text-blue-400">
              <FileEdit className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                3. Edición directa y herramientas PDF
              </h3>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                Puedes pedirle añadir o quitar palabras y letras, insertar recuadros, tablas o imágenes,
                convertir un PDF a editable, o ejecutar OCR, fusión, rotación y compresión.
                Si borras tu API Key en Configuración, todo se desactiva al instante.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-[var(--glass-border)] px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="glass-btn px-5 text-xs font-semibold text-white"
            style={{ background: "#10b981", borderColor: "#059669" }}
          >
            ¡Entendido!
          </button>
        </div>
      </div>
    </div>
  );
}
