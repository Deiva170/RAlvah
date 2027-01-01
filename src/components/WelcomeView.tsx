import { useState } from "react";
import {
  Clock,
  FileCheck2,
  FileEdit,
  FileInput,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  FolderSearch,
  GitCompare,
  Image as ImageIcon,
  Layers,
  Minimize2,
  Presentation,
  ScanText,
  Trash2,
  Upload,
  WifiOff,
  X,
} from "lucide-react";
import { t } from "../i18n";
import { getBaseName, getFileExtension, type ToolId } from "../lib/types";
import AiChatPanel, { type AiChatSession } from "./AiChatPanel";

interface WelcomeViewProps {
  theme: "dark" | "light";
  recentFiles: string[];
  isDragOver: boolean;
  aiEnabled: boolean;
  aiOffline?: boolean;
  aiHomeOpen: boolean;
  aiProviderLabel: string;
  aiModelName: string;
  aiSessions: AiChatSession[];
  aiActiveSession: AiChatSession | null;
  aiSending: boolean;
  onToggleAiHome: () => void;
  onOpenAiTutorial: () => void;
  onAiSend: (text: string) => void;
  onAiNewSession: () => void;
  onAiSelectSession: (id: string) => void;
  onAiDeleteSession: (id: string) => void;
  onOpenFiles: () => void;
  onProcessFolder: () => void;
  onOpenRecent: (path: string) => void;
  onRemoveRecent: (path: string) => void;
  onClearRecent: () => void;
  onQuickAction: (tool: ToolId) => void;
}

interface QuickActionDef {
  id: ToolId;
  labelKey: string;
  fallbackLabel: string;
  descKey: string;
  fallbackDesc: string;
  icon: typeof FileEdit;
  color: string;
  bg: string;
}

const QUICK_ACTIONS: QuickActionDef[] = [
  {
    id: "edit",
    labelKey: "Edit Document",
    fallbackLabel: "Editar documento",
    descKey: "edit_doc_desc",
    fallbackDesc: "Word, Excel, PowerPoint, TXT, MD y HTML",
    icon: FileEdit,
    color: "#60a5fa",
    bg: "rgba(96, 165, 250, 0.16)",
  },
  {
    id: "ocr",
    labelKey: "tool_ocr_title",
    fallbackLabel: "Escáner OCR",
    descKey: "tool_ocr_desc",
    fallbackDesc: "Extrae texto con IA (Flash o Preciso)",
    icon: ScanText,
    color: "#a78bfa",
    bg: "rgba(167, 139, 250, 0.16)",
  },
  {
    id: "organize",
    labelKey: "tool_rotate_title",
    fallbackLabel: "Organizar páginas",
    descKey: "tool_rotate_desc",
    fallbackDesc: "Reordena, rota o elimina páginas",
    icon: Layers,
    color: "#38bdf8",
    bg: "rgba(56, 189, 248, 0.16)",
  },
  {
    id: "merge",
    labelKey: "tool_merge_title",
    fallbackLabel: "Fusionar PDF",
    descKey: "tool_merge_desc",
    fallbackDesc: "Combina varios PDFs en uno solo",
    icon: FileCheck2,
    color: "#34d399",
    bg: "rgba(52, 211, 153, 0.16)",
  },
  {
    id: "compress",
    labelKey: "tool_compress_title",
    fallbackLabel: "Comprimir PDF",
    descKey: "tool_compress_desc",
    fallbackDesc: "Reduce el peso conservando nitidez",
    icon: Minimize2,
    color: "#fbbf24",
    bg: "rgba(251, 191, 36, 0.16)",
  },
  {
    id: "convert",
    labelKey: "tool_pdf_word_title",
    fallbackLabel: "PDF → Word",
    descKey: "tool_pdf_word_desc",
    fallbackDesc: "Convierte PDF a .docx editable",
    icon: FileText,
    color: "#818cf8",
    bg: "rgba(129, 140, 248, 0.16)",
  },
  {
    id: "convert",
    labelKey: "tool_office_pdf_title",
    fallbackLabel: "Office → PDF",
    descKey: "tool_office_pdf_desc",
    fallbackDesc: "Convierte Word, Excel y PowerPoint",
    icon: FileInput,
    color: "#f472b6",
    bg: "rgba(244, 114, 182, 0.16)",
  },
  {
    id: "compare",
    labelKey: "Compare",
    fallbackLabel: "Comparar PDF",
    descKey: "compare_desc",
    fallbackDesc: "Detecta diferencias entre dos PDFs",
    icon: GitCompare,
    color: "#fb7185",
    bg: "rgba(251, 113, 133, 0.16)",
  },
];

function safeT(key: string, fallback: string): string {
  const val = t(key);
  return val === key ? fallback : val;
}

function getParentFolder(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  if (idx <= 0) return "";
  return normalized.slice(0, idx);
}

function getFileBadgeMeta(ext: string) {
  if (ext === "pdf") {
    return { icon: FileText, color: "#f87171", bg: "rgba(248, 113, 113, 0.16)" };
  }
  if (ext === "docx" || ext === "doc" || ext === "odt" || ext === "rtf") {
    return { icon: FileText, color: "#60a5fa", bg: "rgba(96, 165, 250, 0.16)" };
  }
  if (ext === "xlsx" || ext === "xls" || ext === "csv" || ext === "ods") {
    return { icon: FileSpreadsheet, color: "#34d399", bg: "rgba(52, 211, 153, 0.16)" };
  }
  if (ext === "pptx" || ext === "ppt" || ext === "odp") {
    return { icon: Presentation, color: "#fbbf24", bg: "rgba(251, 191, 36, 0.16)" };
  }
  if (["png", "jpg", "jpeg", "webp", "bmp", "tif", "tiff"].includes(ext)) {
    return { icon: ImageIcon, color: "#22d3ee", bg: "rgba(34, 211, 238, 0.16)" };
  }
  return { icon: FileText, color: "#a78bfa", bg: "rgba(167, 139, 250, 0.16)" };
}

export default function WelcomeView({
  theme,
  recentFiles,
  isDragOver,
  aiEnabled,
  aiOffline = false,
  aiHomeOpen,
  aiProviderLabel,
  aiModelName,
  aiSessions,
  aiActiveSession,
  aiSending,
  onToggleAiHome,
  onOpenAiTutorial,
  onAiSend,
  onAiNewSession,
  onAiSelectSession,
  onAiDeleteSession,
  onOpenFiles,
  onProcessFolder,
  onOpenRecent,
  onRemoveRecent,
  onClearRecent,
  onQuickAction,
}: WelcomeViewProps) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const logoSrc = theme === "dark" ? "/assets/logo_dark.png" : "/assets/logo_light.png";
  const showAiChat = aiEnabled && aiHomeOpen;

  return (
    <div className="relative flex h-full w-full overflow-hidden">
      {/* Floating Clock toggle button ALWAYS fixed top-left when History sidebar is hidden */}
      {!historyOpen && (
        <button
          type="button"
          onClick={() => setHistoryOpen(true)}
          data-tip="Mostrar historial"
          data-tip-side="right"
          aria-label="Mostrar historial"
          className="glass-panel glass-icon-btn absolute left-3.5 top-3.5 z-30 h-9 w-9 rounded-xl text-[var(--accent)] hover:border-[var(--glass-border-strong)]"
        >
          <Clock className="h-4 w-4" />
        </button>
      )}

      {/* Smoothly docked Stag button in TOP-RIGHT when full-canvas AI Chat is open */}
      {aiEnabled && (
        <button
          type="button"
          onClick={onToggleAiHome}
          data-tip={aiOffline ? "Volver al inicio — Sin internet" : "Volver al inicio"}
          data-tip-side="left"
          aria-label="Volver al inicio"
          className={`ai-stag-btn glass-panel absolute right-4 top-3.5 z-30 flex h-10 w-10 items-center justify-center rounded-2xl border shadow-[var(--shadow-glass)] transition-all duration-[600ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${
            aiOffline ? "border-amber-500/55" : "border-emerald-500/40"
          } ${
            showAiChat
              ? "translate-y-0 scale-100 rotate-0 opacity-100"
              : "pointer-events-none -translate-y-3.5 scale-75 -rotate-12 opacity-0"
          }`}
        >
          <img
            src={logoSrc}
            alt="Volver al inicio"
            className="h-7 w-7 object-contain"
            draggable={false}
          />
          {aiOffline && (
            <span
              className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-amber-500 text-white shadow-sm"
              title="Sin conexión a internet"
            >
              <WifiOff className="h-2.5 w-2.5" />
            </span>
          )}
        </button>
      )}

      {/* Left Glass Recent Documents History Sidebar */}
      {historyOpen && (
        <aside
          className="glass-panel animate-drawer-left-in flex h-full w-[264px] shrink-0 flex-col border-y-0 border-l-0"
          style={{ borderRadius: 0 }}
        >
          <div className="flex h-12 shrink-0 select-none items-center justify-between border-b border-[var(--glass-border)] px-3.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                Historial
              </span>
              <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)] tabular-nums">
                {recentFiles.length}
              </span>
            </div>
            <div className="flex items-center gap-1">
              {recentFiles.length > 0 && (
                <button
                  type="button"
                  onClick={onClearRecent}
                  data-tip="Limpiar historial"
                  data-tip-side="right"
                  aria-label="Limpiar historial"
                  className="glass-icon-btn h-7 w-7 text-[var(--text-muted)] hover:text-[var(--danger)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                data-tip="Ocultar historial"
                data-tip-side="right"
                aria-label="Ocultar historial"
                className="glass-icon-btn h-7 w-7 text-[var(--accent)] hover:bg-[var(--glass-hover)]"
              >
                <Clock className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="glass-scrollbar flex-1 space-y-1.5 overflow-y-auto p-2.5">
          {recentFiles.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] text-[var(--text-muted)]">
                <Clock className="h-4 w-4" />
              </div>
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                Aún no has abierto documentos
              </p>
              <p className="text-[11px] leading-snug text-[var(--text-muted)]">
                Aquí aparecerán tus archivos recientes para reabrirlos al instante.
              </p>
            </div>
          ) : (
            recentFiles.map((filePath) => {
              const ext = getFileExtension(filePath);
              const meta = getFileBadgeMeta(ext);
              const Icon = meta.icon;
              const parentDir = getParentFolder(filePath);

              return (
                <div
                  key={filePath}
                  role="button"
                  tabIndex={0}
                  onClick={() => onOpenRecent(filePath)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onOpenRecent(filePath);
                    }
                  }}
                  data-tip={filePath}
                  data-tip-side="right"
                  className="group relative flex cursor-pointer items-center gap-2.5 rounded-xl border border-transparent bg-[var(--glass-surface)]/50 p-2.5 transition-all duration-150 hover:border-[var(--glass-border-strong)] hover:bg-[var(--glass-elevated)]"
                >
                  <div
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                    style={{ background: meta.bg, color: meta.color }}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1 pr-5">
                    <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                      {getBaseName(filePath)}
                    </div>
                    <div className="mt-0.5 truncate text-[10px] text-[var(--text-muted)]">
                      {parentDir || ext.toUpperCase()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveRecent(filePath);
                    }}
                    data-tip="Quitar del historial"
                    data-tip-side="right"
                    aria-label="Quitar del historial"
                    className="glass-icon-btn absolute right-1.5 top-1/2 h-6 w-6 -translate-y-1/2 text-[var(--text-muted)] opacity-0 transition-opacity hover:text-[var(--danger)] group-hover:opacity-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
          </div>
        </aside>
      )}

      {/* Center/Right Main Canvas: smoothly switches between Hero and Chrome-style AI Chat */}
      <div className="relative h-full min-w-0 flex-1 overflow-hidden">
        {/* Normal Home Hero */}
        <div
          className={`glass-scrollbar absolute inset-0 flex flex-col items-center overflow-y-auto px-6 py-8 transition-all duration-[600ms] ease-[cubic-bezier(0.16,1,0.3,1)] md:py-10 ${
            showAiChat
              ? "pointer-events-none translate-y-5 scale-[0.95] opacity-0"
              : "translate-y-0 scale-100 opacity-100"
          }`}
        >
          <div className="animate-glass-in flex w-full max-w-[860px] flex-col items-center gap-7">
            {/* Hero */}
            <div className="flex flex-col items-center gap-3 text-center">
              {aiEnabled ? (
                <button
                  type="button"
                  onClick={onToggleAiHome}
                  data-tip={
                    aiOffline
                      ? "Asistente IA — Sin conexión a internet"
                      : "Abrir Asistente IA"
                  }
                  data-tip-side="right"
                  aria-label={
                    aiOffline
                      ? "Asistente IA — Sin conexión a internet"
                      : "Abrir Asistente IA"
                  }
                  className={`ai-stag-btn relative flex h-20 w-20 cursor-pointer items-center justify-center rounded-3xl border bg-[var(--glass-elevated)] shadow-[var(--shadow-glass)] transition-all duration-300 hover:scale-105 ${
                    aiOffline
                      ? "border-amber-500/55 hover:border-amber-400"
                      : "border-emerald-500/45 hover:border-emerald-400"
                  }`}
                >
                  <img
                    src={logoSrc}
                    alt="RAlvah IA"
                    className="h-16 w-16 object-contain"
                    draggable={false}
                  />
                  {aiOffline ? (
                    <span
                      className="absolute -bottom-1.5 -right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-amber-500 text-white shadow-sm ring-2 ring-[var(--glass-elevated)]"
                      title="Sin conexión a internet"
                    >
                      <WifiOff className="h-3.5 w-3.5" />
                    </span>
                  ) : (
                    <span
                      className="absolute -bottom-1.5 -right-1.5 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold tracking-wide text-white shadow-sm"
                      style={{ background: "#10b981" }}
                    >
                      IA
                    </span>
                  )}
                </button>
              ) : (
                <div className="relative flex h-20 w-20 items-center justify-center rounded-3xl border border-[var(--glass-border-strong)] bg-[var(--glass-elevated)] shadow-[var(--shadow-glass)]">
                  <img
                    src={logoSrc}
                    alt="RAlvah"
                    className="h-16 w-16 object-contain"
                    draggable={false}
                  />
                </div>
              )}
              <div className="flex items-center gap-2.5">
                <h1 className="text-3xl font-bold tracking-tight text-[var(--text-primary)]">
                  RAlvah
                </h1>
                <span className="glass-pill text-[11px] font-semibold text-[var(--accent)]">
                  v3.3.0
                </span>
              </div>
            <p className="max-w-lg text-sm text-[var(--text-secondary)]">
              {safeT(
                "header_subtitle",
                "Centro de procesamiento y edición de PDF y documentos offline"
              )}
            </p>

            <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onOpenFiles}
                className="glass-btn glass-btn-primary px-5 py-2.5 text-sm font-medium"
              >
                <FolderOpen className="h-4 w-4" />
                <span>+ Abrir archivos</span>
              </button>
              <button
                type="button"
                onClick={onProcessFolder}
                className="glass-btn px-5 py-2.5 text-sm font-medium"
              >
                <FolderSearch className="h-4 w-4" />
                <span>Procesar carpeta</span>
              </button>
            </div>
          </div>

          {/* Drag & Drop Glass Zone */}
          <button
            type="button"
            onClick={onOpenFiles}
            className={`group flex w-full cursor-pointer flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed px-6 py-7 transition-all duration-200 ${
              isDragOver
                ? "scale-[1.01] border-[var(--accent)] bg-[var(--accent-soft)] shadow-[0_0_0_4px_var(--accent-soft)]"
                : "border-[var(--glass-border-strong)] bg-[var(--glass-surface)] hover:border-[var(--accent)] hover:bg-[var(--glass-elevated)]"
            }`}
            style={{
              backdropFilter: "blur(20px) saturate(160%)",
              WebkitBackdropFilter: "blur(20px) saturate(160%)",
            }}
          >
            <div
              className={`flex h-11 w-11 items-center justify-center rounded-xl transition-transform duration-200 group-hover:-translate-y-0.5 ${
                isDragOver
                  ? "bg-[var(--accent)] text-white"
                  : "bg-[var(--accent-soft)] text-[var(--accent)]"
              }`}
            >
              <Upload className="h-5 w-5" />
            </div>
            <div className="text-sm font-medium text-[var(--text-primary)]">
              {isDragOver
                ? "Suelta tus archivos para abrirlos en RAlvah"
                : "Arrastra y suelta tus archivos aquí o haz clic para explorar"}
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              PDF · Word (.docx, .odt) · Excel (.xlsx, .csv) · PowerPoint (.pptx) · TXT · Markdown · HTML · Imágenes
            </div>
          </button>

          {/* Quick Actions Grid */}
          <div className="w-full">
            <div className="mb-3 flex items-center justify-between px-1">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Acciones rápidas
              </h2>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {QUICK_ACTIONS.map((action, idx) => {
                const Icon = action.icon;
                return (
                  <button
                    key={`${action.id}-${idx}`}
                    type="button"
                    onClick={() => onQuickAction(action.id)}
                    style={{ animationDelay: `${idx * 55}ms` }}
                    className="glass-card stagger-card flex flex-col items-start gap-2.5 p-4 text-left"
                  >
                    <div
                      className="flex h-9 w-9 items-center justify-center rounded-xl"
                      style={{ background: action.bg, color: action.color }}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                        {safeT(action.labelKey, action.fallbackLabel)}
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[var(--text-muted)]">
                        {safeT(action.descKey, action.fallbackDesc)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
          </div>
        </div>

        {/* Full-canvas Chrome AI Search Chat Overlay */}
        {showAiChat && (
          <div className="absolute inset-0 z-10">
            <AiChatPanel
              mode="full"
              theme={theme}
              aiOffline={aiOffline}
              providerLabel={aiProviderLabel}
              modelName={aiModelName}
              sessions={aiSessions}
              activeSession={aiActiveSession}
              sending={aiSending}
              onSend={onAiSend}
              onNewSession={onAiNewSession}
              onSelectSession={onAiSelectSession}
              onDeleteSession={onAiDeleteSession}
              onOpenTutorial={onOpenAiTutorial}
            />
          </div>
        )}
      </div>
    </div>
  );
}
