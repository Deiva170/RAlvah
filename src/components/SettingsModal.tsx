import { useEffect, useState } from "react";
import {
  BookOpen,
  Check,
  Cpu,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  HelpCircle,
  KeyRound,
  Moon,
  ScanText,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { getAvailableLanguages, t } from "../i18n";
import { getHardwareInfo, type AppSettings, type HardwareInfo } from "../lib/api";
import OcrModelsCard from "./OcrModelsCard";

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  hardwareInfo: HardwareInfo | null;
  onClose: () => void;
  onSave: (next: AppSettings) => Promise<void> | void;
  onAiActivationChange?: (next: AppSettings, activated: boolean) => Promise<void> | void;
  onOpenAiTutorial?: () => void;
  onHardwareUpdate?: (info: HardwareInfo) => void;
}

const PROVIDER_DEFAULTS: Record<AppSettings["ai_provider"], string> = {
  gemini: "gemini-3.5-flash-lite",
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-sonnet-latest",
  custom: "llama3.2",
};

export default function SettingsModal({
  open,
  settings,
  hardwareInfo,
  onClose,
  onSave,
  onAiActivationChange,
  onOpenAiTutorial,
  onHardwareUpdate,
}: SettingsModalProps) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [hw, setHw] = useState<HardwareInfo | null>(hardwareInfo);
  const [saving, setSaving] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [confirmPromptOpen, setConfirmPromptOpen] = useState(false);

  const languages = getAvailableLanguages();

  useEffect(() => {
    if (!open) return;
    setDraft(settings);
    setConfirmPromptOpen(false);
    setShowApiKey(false);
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
                {t("settings_subtitle")}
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
              {t("settings_theme_label")}
            </label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setDraft((d) => ({ ...d, theme: "dark" }))}
                className={`flex items-center gap-3 rounded-xl border p-3 text-start transition-all ${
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
                    {t("glass_theme_dark")}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {t("settings_theme_dark_desc")}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setDraft((d) => ({ ...d, theme: "light" }))}
                className={`flex items-center gap-3 rounded-xl border p-3 text-start transition-all ${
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
                    {t("glass_theme_light")}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {t("settings_theme_light_desc")}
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
                <span>{t("settings_ocr_mode")}</span>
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
                    {mode === "flash" ? t("Flash") : t("Precise")}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                <BookOpen className="h-3.5 w-3.5" />
                <span>{t("settings_pdf_reading")}</span>
              </label>
              <button
                type="button"
                onClick={() => setDraft((d) => ({ ...d, book_view: !d.book_view }))}
                className={`glass-btn w-full justify-between text-xs ${
                  draft.book_view ? "glass-btn-active" : ""
                }`}
              >
                <span>{t("book_view_toggle")}</span>
                <span className="font-semibold">{draft.book_view ? "ON" : "OFF"}</span>
              </button>
            </div>
          </div>

          {/* OCR Language Profile (PP-OCRv5 / v6) */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <ScanText className="h-3.5 w-3.5" />
              <span>{t("settings_ocr_profile")}</span>
            </label>
            <select
              value={draft.ocr_lang || "latin"}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  ocr_lang: e.target.value as AppSettings["ocr_lang"],
                }))
              }
              className="glass-select"
            >
              <option value="latin">{t("ocr_lang_latin")}</option>
              <option value="auto">{t("ocr_lang_auto")}</option>
              <option value="multi">{t("ocr_lang_multi")}</option>
              <option value="cyrillic">{t("ocr_lang_cyrillic")}</option>
              <option value="korean">{t("ocr_lang_korean")}</option>
              <option value="arabic">{t("ocr_lang_arabic")}</option>
              <option value="devanagari">{t("ocr_lang_devanagari")}</option>
            </select>
          </div>

          {/* OCR Engine Version & Layout Mode */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                <ScanText className="h-3.5 w-3.5" />
                <span>{t("settings_ocr_engine_version")}</span>
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  { value: "auto", label: t("settings_accel_auto") },
                  { value: "v5", label: "v5" },
                  { value: "v6", label: "v6" },
                ] as const).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      setDraft((d) => ({ ...d, ocr_model_version: opt.value }))
                    }
                    className={`glass-btn px-2 text-xs ${
                      (draft.ocr_model_version || "auto") === opt.value
                        ? "glass-btn-active"
                        : ""
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                <ScanText className="h-3.5 w-3.5" />
                <span>{t("settings_ocr_layout_mode")}</span>
              </label>
              <select
                value={draft.ocr_layout_mode || "auto"}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    ocr_layout_mode: e.target.value as AppSettings["ocr_layout_mode"],
                  }))
                }
                className="glass-select text-xs"
              >
                <option value="auto">{t("ocr_layout_auto")}</option>
                <option value="geometric">{t("ocr_layout_geometric")}</option>
                <option value="neural">{t("ocr_layout_neural")}</option>
              </select>
            </div>
          </div>

          {/* GPU Mode */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <Zap className="h-3.5 w-3.5" />
              <span>{t("settings_ocr_accel")}</span>
            </label>
            <div className="grid grid-cols-3 gap-2">
              {([
                { value: "auto", label: t("settings_accel_auto") },
                { value: "gpu", label: "GPU (DirectML)" },
                { value: "cpu", label: t("settings_accel_cpu") },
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

          {/* Optional OCR Model Packs */}
          <OcrModelsCard />

          {/* AI Assistant BYOK Card with explicit green Confirm button */}
          <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <Sparkles className="h-4 w-4 text-emerald-400" />
                <span>{t("settings_ai_title")}</span>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                  draft.ai_enabled && draft.ai_api_key.trim()
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-[var(--glass-hover)] text-[var(--text-muted)]"
                }`}
              >
                {draft.ai_enabled && draft.ai_api_key.trim()
                  ? t("settings_ai_active")
                  : t("settings_ai_inactive")}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t("settings_ai_provider")}
                </label>
                <select
                  value={draft.ai_provider}
                  onChange={(e) => {
                    const nextProv = e.target.value as AppSettings["ai_provider"];
                    setDraft((d) => {
                      const prevDefault = PROVIDER_DEFAULTS[d.ai_provider];
                      const nextModel =
                        !d.ai_model.trim() || d.ai_model === prevDefault
                          ? PROVIDER_DEFAULTS[nextProv]
                          : d.ai_model;
                      return { ...d, ai_provider: nextProv, ai_model: nextModel };
                    });
                  }}
                  className="glass-select text-xs"
                >
                  <option value="gemini">Google Gemini</option>
                  <option value="openai">OpenAI</option>
                  <option value="anthropic">Anthropic Claude</option>
                  <option value="custom">{t("settings_ai_provider_custom")}</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t("settings_ai_model")}
                </label>
                <input
                  type="text"
                  value={draft.ai_model}
                  onChange={(e) => setDraft((d) => ({ ...d, ai_model: e.target.value }))}
                  placeholder={PROVIDER_DEFAULTS[draft.ai_provider]}
                  className="glass-input text-xs"
                />
              </div>
            </div>

            {draft.ai_provider === "custom" && (
              <div className="mt-3 space-y-1">
                <label className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t("settings_ai_base_url")}
                </label>
                <input
                  type="text"
                  value={draft.ai_base_url}
                  onChange={(e) => setDraft((d) => ({ ...d, ai_base_url: e.target.value }))}
                  placeholder="http://localhost:11434/v1"
                  className="glass-input text-xs"
                />
              </div>
            )}

            <div className="mt-3 space-y-1.5">
              <label className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                <KeyRound className="h-3 w-3" />
                <span>API Key</span>
              </label>

              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    type={showApiKey ? "text" : "password"}
                    value={draft.ai_api_key}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val.trim() === "") {
                        const cleared: AppSettings = {
                          ...draft,
                          ai_api_key: "",
                          ai_enabled: false,
                        };
                        setDraft(cleared);
                        setConfirmPromptOpen(false);
                        if (draft.ai_enabled || settings.ai_enabled) {
                          onAiActivationChange?.(cleared, false);
                        }
                      } else if (draft.ai_enabled && val !== draft.ai_api_key) {
                        setDraft((d) => ({ ...d, ai_api_key: val, ai_enabled: false }));
                        setConfirmPromptOpen(false);
                      } else {
                        setDraft((d) => ({ ...d, ai_api_key: val }));
                      }
                    }}
                    placeholder={t("settings_ai_key_placeholder")}
                    className="glass-input pr-16 text-xs"
                    autoComplete="off"
                  />
                  <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => setShowApiKey((v) => !v)}
                      title={showApiKey ? t("settings_hide") : t("settings_show")}
                      className="glass-icon-btn h-6 w-6 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      {showApiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                    {draft.ai_api_key.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const cleared: AppSettings = {
                            ...draft,
                            ai_api_key: "",
                            ai_enabled: false,
                          };
                          setDraft(cleared);
                          setConfirmPromptOpen(false);
                          onAiActivationChange?.(cleared, false);
                        }}
                        title={t("settings_ai_clear_key")}
                        className="glass-icon-btn h-6 w-6 text-[var(--text-muted)] hover:text-[var(--danger)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {draft.ai_api_key.trim().length > 0 && !draft.ai_enabled && (
                  <button
                    type="button"
                    onClick={() => setConfirmPromptOpen(true)}
                    className="shrink-0 cursor-pointer rounded-xl px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:brightness-110 active:scale-[0.98]"
                    style={{ background: "#10b981" }}
                  >
                    {t("settings_ai_confirm_btn")}
                  </button>
                )}

                {draft.ai_enabled && draft.ai_api_key.trim().length > 0 && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-400">
                    <Check className="h-3.5 w-3.5" />
                    {t("settings_ai_active_short")}
                  </span>
                )}
              </div>

              {confirmPromptOpen && !draft.ai_enabled && (
                <div className="animate-glass-in mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5">
                  <span className="text-[11.5px] font-medium text-[var(--text-primary)]">
                    {t("settings_ai_confirm_prompt")}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmPromptOpen(false);
                      }}
                      className="glass-btn px-3 py-1 text-[11px]"
                    >
                      {t("settings_no")}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const activated: AppSettings = {
                          ...draft,
                          ai_enabled: true,
                          ai_api_key: draft.ai_api_key.trim(),
                        };
                        setDraft(activated);
                        setConfirmPromptOpen(false);
                        await onAiActivationChange?.(activated, true);
                      }}
                      className="cursor-pointer rounded-lg px-3 py-1 text-[11px] font-semibold text-white transition-all hover:brightness-110"
                      style={{ background: "#10b981" }}
                    >
                      {t("settings_ai_confirm_yes")}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <p className="text-[10.5px] text-[var(--text-muted)]">
                  {t("settings_ai_local_note")}
                </p>
                {onOpenAiTutorial && (
                  <button
                    type="button"
                    onClick={onOpenAiTutorial}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline"
                  >
                    <HelpCircle className="h-3 w-3" />
                    {t("settings_ai_view_guide")}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Live Hardware Info Card */}
          <div className="rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <HardDrive className="h-4 w-4 text-[var(--accent)]" />
                <span>{t("settings_hw_title")}</span>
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
                {t("settings_hw_backend", hw?.active_backend || "cpu")}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
              <div className="rounded-lg bg-[var(--glass-hover)] px-3 py-2">
                <div className="flex items-center gap-1.5 text-[10px] uppercase text-[var(--text-muted)]">
                  <Cpu className="h-3 w-3" />
                  <span>{t("settings_hw_cpu")}</span>
                </div>
                <div className="mt-0.5 truncate font-medium text-[var(--text-primary)]">
                  {hw?.cpu_name || t("settings_hw_detecting")}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {hw ? t("settings_hw_cores_ram", hw.cpu_cores, ramGb) : "—"}
                </div>
              </div>

              <div className="rounded-lg bg-[var(--glass-hover)] px-3 py-2">
                <div className="flex items-center gap-1.5 text-[10px] uppercase text-[var(--text-muted)]">
                  <Zap className="h-3 w-3" />
                  <span>GPU / DirectML</span>
                </div>
                <div className="mt-0.5 truncate font-medium text-[var(--text-primary)]">
                  {hw?.gpu_name || t("settings_hw_no_gpu")}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {hw?.gpu_eligible
                    ? vramGb
                      ? t("settings_hw_gpu_eligible_vram", vramGb)
                      : t("settings_hw_gpu_eligible")
                    : t("settings_hw_cpu_recommended")}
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
            {saving ? t("settings_saving") : t("Save")}
          </button>
        </div>
      </div>
    </div>
  );
}
