import { Clock, FileEdit, Sparkles, X } from "lucide-react";
import { t } from "../i18n";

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
                {t("ai_tut_title")}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                {t("ai_tut_subtitle")}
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
                {t("ai_tut_step1_title")}
              </h3>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                {t("ai_tut_step1_desc")}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[var(--glass-border-strong)] bg-[var(--glass-elevated)] text-[var(--accent)]">
              <Clock className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                {t("ai_tut_step2_title")}
              </h3>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                {t("ai_tut_step2_desc")}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[var(--glass-border-strong)] bg-[var(--glass-elevated)] text-blue-400">
              <FileEdit className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                {t("ai_tut_step3_title")}
              </h3>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                {t("ai_tut_step3_desc")}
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
            {t("ai_tut_got_it")}
          </button>
        </div>
      </div>
    </div>
  );
}
