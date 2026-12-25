import { useEffect, useState } from "react";
import {
  BookOpen,
  Cpu,
  Globe,
  HardDrive,
  Moon,
  ScanText,
  Settings,
  Sun,
  X,
  Zap,
} from "lucide-react";
import { getAvailableLanguages, t } from "../i18n";
import { getHardwareInfo, type AppSettings, type HardwareInfo } from "../lib/api";

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  hardwareInfo: HardwareInfo | null;
  onClose: () => void;
  onSave: (next: AppSettings) => Promise<void> | void;
  onHardwareUpdate?: (info: HardwareInfo) => void;
}

export default function SettingsModal({
  open,
  settings,
  hardwareInfo,
  onClose,
  onSave,
  onHardwareUpdate,
}: SettingsModalProps) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [hw, setHw] = useState<HardwareInfo | null>(hardwareInfo);
  const [saving, setSaving] = useState(false);

  const languages = getAvailableLanguages();

  useEffect(() => {
    if (!open) return;
    setDraft(settings);
    getHardwareInfo()
      .then((info) => {
        setHw(info);
        onHardwareUpdate?.(info);
      })
      .catch(() => {});
  }, [open, settings]);

  if (!open) return null;

  const ramGb = hw?.ram_total_mb ? (hw.ram_total_mb / 1024).toFixed(1) : "—";
  const vramGb = hw?.gpu_vram_mb ? (hw.gpu_vram_mb / 1024).toFixed(1) : null;

  const handleSubmit = async () => {
    setSaving(true);
    try {
      await onSave(draft);
      onClose();
    } finally {
      setSaving(false);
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
      onClick={onClose}
    >
      <div
        className="glass-elevated animate-modal-in flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--glass-border)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
              <Settings className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                {t("Settings")}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                RAlvah v3.0.0 — Preferencias locales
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

        {/* Body */}
        <div className="glass-scrollbar flex flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
          {/* Theme */}
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Tema de cristal
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setDraft((d) => ({ ...d, theme: "dark" }))}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-all ${
                  draft.theme === "dark"
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] shadow-[0_0_0_1px_var(--accent)]"
                    : "border-[var(--glass-border)] bg-[var(--glass-surface)] hover:border-[var(--glass-border-strong)]"
                }`}
              >
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15"
                  style={{
                    background: "linear-gradient(135deg, rgba(12,15,22,0.92), rgba(45,62,102,0.8))",
                  }}
                >
                  <Moon className="h-4 w-4 text-blue-300" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Obsidian Glass
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Cristal oscuro
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setDraft((d) => ({ ...d, theme: "light" }))}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-all ${
                  draft.theme === "light"
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] shadow-[0_0_0_1px_var(--accent)]"
                    : "border-[var(--glass-border)] bg-[var(--glass-surface)] hover:border-[var(--glass-border-strong)]"
                }`}
              >
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200"
                  style={{
                    background: "linear-gradient(135deg, #f8fafc, #dbeafe)",
                  }}
                >
                  <Sun className="h-4 w-4 text-amber-500" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Frosted Paper
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Cristal claro
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Language */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <Globe className="h-3.5 w-3.5" />
              <span>{t("Language:")}</span>
            </label>
            <select
              value={draft.language}
              onChange={(e) => setDraft((d) => ({ ...d, language: e.target.value }))}
              className="glass-select"
            >
              {languages.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name} ({lang.code.toUpperCase()})
                </option>
              ))}
            </select>
          </div>

          {/* OCR Mode & Book View */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                <ScanText className="h-3.5 w-3.5" />
                <span>Modo OCR</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(["flash", "precise"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setDraft((d) => ({ ...d, ocr_mode: mode }))}
                    className={`glass-btn text-xs ${
                      draft.ocr_mode === mode ? "glass-btn-active" : ""
                    }`}
                  >
                    {mode === "flash" ? "Flash" : "Preciso"}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                <BookOpen className="h-3.5 w-3.5" />
                <span>Lectura PDF</span>
              </label>
              <button
                type="button"
                onClick={() => setDraft((d) => ({ ...d, book_view: !d.book_view }))}
                className={`glass-btn w-full justify-between text-xs ${
                  draft.book_view ? "glass-btn-active" : ""
                }`}
              >
                <span>Vista libro (2 págs.)</span>
                <span className="font-semibold">{draft.book_view ? "ON" : "OFF"}</span>
              </button>
            </div>
          </div>

          {/* GPU Mode */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <Zap className="h-3.5 w-3.5" />
              <span>Aceleración OCR (GPU / CPU)</span>
            </label>
            <div className="grid grid-cols-3 gap-2">
              {([
                { value: "auto", label: "Auto" },
                { value: "gpu", label: "GPU (DirectML)" },
                { value: "cpu", label: "Solo CPU" },
              ] as const).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, gpu_mode: opt.value }))}
                  className={`glass-btn text-xs ${
                    draft.gpu_mode === opt.value ? "glass-btn-active" : ""
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Live Hardware Info Card */}
          <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <HardDrive className="h-4 w-4 text-[var(--accent)]" />
                <span>Hardware detectado</span>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                  hw?.active_backend?.toLowerCase().includes("gpu") ||
                  hw?.active_backend?.toLowerCase().includes("dml") ||
                  hw?.active_backend?.toLowerCase().includes("cuda")
                    ? "bg-[var(--success-soft)] text-[var(--success)]"
                    : "bg-[var(--accent-soft)] text-[var(--accent)]"
                }`}
              >
                Backend: {hw?.active_backend || "cpu"}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
              <div className="rounded-lg bg-[var(--glass-hover)] px-3 py-2">
                <div className="flex items-center gap-1.5 text-[10px] uppercase text-[var(--text-muted)]">
                  <Cpu className="h-3 w-3" />
                  <span>Procesador</span>
                </div>
                <div className="mt-0.5 truncate font-medium text-[var(--text-primary)]">
                  {hw?.cpu_name || "Detectando…"}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {hw ? `${hw.cpu_cores} núcleos · ${ramGb} GB RAM` : "—"}
                </div>
              </div>

              <div className="rounded-lg bg-[var(--glass-hover)] px-3 py-2">
                <div className="flex items-center gap-1.5 text-[10px] uppercase text-[var(--text-muted)]">
                  <Zap className="h-3 w-3" />
                  <span>GPU / DirectML</span>
                </div>
                <div className="mt-0.5 truncate font-medium text-[var(--text-primary)]">
                  {hw?.gpu_name || "Sin GPU dedicada"}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {hw?.gpu_eligible
                    ? `Elegible GPU${vramGb ? ` · ${vramGb} GB VRAM` : ""}`
                    : "Modo CPU recomendado"}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-[var(--glass-border)] px-6 py-3.5">
          <button type="button" onClick={onClose} className="glass-btn">
            {t("Cancel")}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSubmit}
            className="glass-btn glass-btn-primary"
          >
            {saving ? "Guardando…" : t("Save")}
          </button>
        </div>
      </div>
    </div>
  );
}
