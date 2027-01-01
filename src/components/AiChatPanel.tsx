import { Fragment, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  FileText,
  HelpCircle,
  History,
  Loader2,
  Plus,
  SendHorizontal,
  Sparkles,
  Trash2,
  WifiOff,
  X,
  XCircle,
} from "lucide-react";
import type { AiToolEvent } from "../lib/api";
import { t } from "../i18n";

export interface UiAiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolEvents?: AiToolEvent[];
  error?: boolean;
}

export interface AiChatSession {
  id: string;
  title: string;
  updatedAt: number;
  messages: UiAiMessage[];
}

interface AiChatPanelProps {
  mode: "full" | "drawer";
  theme: "dark" | "light";
  providerLabel: string;
  modelName: string;
  activeDocName?: string | null;
  aiOffline?: boolean;
  sessions: AiChatSession[];
  activeSession: AiChatSession | null;
  sending: boolean;
  onSend: (text: string) => void;
  onNewSession: () => void;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onOpenTutorial: () => void;
  onCloseDrawer?: () => void;
}

const FULL_CHIP_KEYS = [
  "ai_chip_full_1",
  "ai_chip_full_2",
  "ai_chip_full_3",
];

const DRAWER_CHIP_KEYS = [
  "ai_chip_drawer_1",
  "ai_chip_drawer_2",
  "ai_chip_drawer_3",
];

function renderInlineMarkdown(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-[var(--text-primary)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={i}
          className="rounded bg-[var(--glass-hover)] px-1 py-0.5 font-mono text-[0.9em] text-[var(--accent)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function renderMessageBody(content: string) {
  const lines = content.split("\n");
  return (
    <div className="space-y-1.5 break-words text-[13px] leading-relaxed">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
          return (
            <div key={i} className="flex gap-2 pl-1">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]/80" />
              <span className="min-w-0 flex-1">{renderInlineMarkdown(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineMarkdown(line)}</p>;
      })}
    </div>
  );
}

export default function AiChatPanel({
  mode,
  theme,
  providerLabel,
  modelName,
  activeDocName,
  aiOffline = false,
  sessions,
  activeSession,
  sending,
  onSend,
  onNewSession,
  onSelectSession,
  onDeleteSession,
  onOpenTutorial,
  onCloseDrawer,
}: AiChatPanelProps) {
  const [input, setInput] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const logoSrc = theme === "dark" ? "/assets/logo_dark.png" : "/assets/logo_light.png";

  const messages = activeSession?.messages ?? [];
  const chips = (mode === "full" ? FULL_CHIP_KEYS : DRAWER_CHIP_KEYS).map((k) => t(k));

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, sending]);

  const submit = () => {
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    onSend(trimmed);
    setInput("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  const handleTextareaChange = (val: string) => {
    setInput(val);
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 140)}px`;
    }
  };

  if (mode === "drawer") {
    return (
      <aside
        className="glass-panel animate-drawer-left-in relative z-20 flex h-full w-[356px] shrink-0 flex-col border-y-0 border-l-0"
        style={{ borderRadius: 0 }}
      >
        {/* Header */}
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--glass-border)] px-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <img src={logoSrc} alt="RAlvah IA" className="h-6 w-6 shrink-0 object-contain" draggable={false} />
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-[var(--text-primary)]">
                  RAlvah {t("ai_badge_short")}
                </span>
                <span className="max-w-[84px] truncate rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-400">
                  {providerLabel}
                </span>
                {aiOffline && (
                  <span
                    data-tip={t("offline_ai_tooltip")}
                    data-tip-side="bottom"
                    aria-label={t("offline_tooltip_short")}
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-amber-500/45 bg-amber-500/15 text-amber-400"
                  >
                    <WifiOff className="h-3 w-3" />
                  </span>
                )}
              </div>
              {activeDocName && (
                <div className="flex items-center gap-1 truncate text-[10px] text-[var(--text-muted)]">
                  <FileText className="h-2.5 w-2.5 shrink-0" />
                  <span className="truncate">{activeDocName}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => setHistoryOpen((v) => !v)}
              data-tip={t("ai_history_tooltip")}
              data-tip-side="bottom"
              className={`glass-icon-btn h-7 w-7 ${historyOpen ? "text-[var(--accent)]" : "text-[var(--text-muted)]"}`}
            >
              <History className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onNewSession}
              data-tip={t("ai_new_chat")}
              data-tip-side="bottom"
              className="glass-icon-btn h-7 w-7 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onOpenTutorial}
              data-tip={t("ai_guide_tooltip")}
              data-tip-side="bottom"
              className="glass-icon-btn h-7 w-7 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
            {onCloseDrawer && (
              <button
                type="button"
                onClick={onCloseDrawer}
                data-tip={t("ai_hide_drawer")}
                data-tip-side="bottom"
                className="glass-icon-btn h-7 w-7 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* History list overlay */}
        {historyOpen && (
          <div className="glass-scrollbar max-h-56 shrink-0 space-y-1 overflow-y-auto border-b border-[var(--glass-border)] bg-[var(--glass-surface)] p-2">
            <div className="px-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t("ai_conversations_count", sessions.length)}
            </div>
            {sessions.length === 0 ? (
              <p className="px-2 py-3 text-center text-[11px] text-[var(--text-muted)]">
                {t("ai_no_saved_chats")}
              </p>
            ) : (
              sessions.map((s) => (
                <div
                  key={s.id}
                  onClick={() => {
                    onSelectSession(s.id);
                    setHistoryOpen(false);
                  }}
                  className={`group flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                    activeSession?.id === s.id
                      ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--glass-hover)]"
                  }`}
                >
                  <span className="truncate">{s.title}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteSession(s.id);
                    }}
                    className="ml-1 opacity-0 transition-opacity hover:text-[var(--danger)] group-hover:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {/* Messages */}
        <div className="glass-scrollbar flex-1 space-y-3 overflow-y-auto p-3">
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-3 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {t("ai_drawer_empty_title")}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {t("ai_drawer_empty_desc")}
                </p>
              </div>
              <div className="flex w-full flex-col gap-1.5 pt-1">
                {chips.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => onSend(c)}
                    className="rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] px-3 py-2 text-start text-[11.5px] text-[var(--text-secondary)] transition-all hover:border-[var(--accent)] hover:text-[var(--text-primary)]"
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className={`animate-glass-in flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
                <div
                  className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 ${
                    m.role === "user"
                      ? "bg-[var(--accent)] text-white"
                      : m.error
                      ? "border border-red-500/40 bg-red-500/10 text-[var(--text-primary)]"
                      : "border border-[var(--glass-border)] bg-[var(--glass-surface)] text-[var(--text-secondary)]"
                  }`}
                >
                  {m.role === "user" ? (
                    <p className="whitespace-pre-wrap text-[12.5px] leading-relaxed">{m.content}</p>
                  ) : (
                    renderMessageBody(m.content)
                  )}
                </div>
                {m.toolEvents && m.toolEvents.length > 0 && (
                  <div className="mt-1.5 flex max-w-[95%] flex-wrap gap-1">
                    {m.toolEvents.map((ev, idx) => (
                      <span
                        key={idx}
                        title={ev.summary}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          ev.ok
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "bg-red-500/15 text-red-400"
                        }`}
                      >
                        {ev.ok ? <CheckCircle2 className="h-2.5 w-2.5" /> : <XCircle className="h-2.5 w-2.5" />}
                        {ev.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
          {sending && (
            <div className="flex items-center gap-2 px-1 text-xs text-[var(--text-muted)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
              <span>{t("ai_processing_with", modelName)}</span>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <div className="shrink-0 border-t border-[var(--glass-border)] p-2.5">
          {aiOffline && (
            <div className="mb-2 flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[10.5px] leading-snug text-amber-300">
              <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span className="min-w-0 break-words">{t("offline_ai_banner")}</span>
            </div>
          )}
          <div className="flex items-end gap-2 rounded-2xl border border-[var(--glass-border-strong)] bg-[var(--glass-elevated)] px-3 py-2 focus-within:border-[var(--accent)]">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => handleTextareaChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder={t("ai_input_placeholder")}
              className="max-h-32 flex-1 resize-none bg-transparent text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
            />
            <button
              type="button"
              disabled={!input.trim() || sending}
              onClick={submit}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-white transition-opacity disabled:opacity-40"
            >
              <SendHorizontal className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>
    );
  }

  // Full Chrome AI Search inspired Home Chat mode
  return (
    <div className="animate-ai-chat-in relative flex h-full w-full flex-col items-center overflow-hidden">
      {/* Subtle top-left-to-center ambient glow */}
      <div
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          background:
            "radial-gradient(640px 320px at 50% 18%, rgba(59, 130, 246, 0.14), transparent 70%), radial-gradient(500px 260px at 78% 12%, rgba(16, 185, 129, 0.12), transparent 68%)",
        }}
      />

      {/* Top compact session pill bar (keeps top-left Clock & top-right Stag completely clear!) */}
      <div className="relative z-10 flex min-h-14 w-full max-w-[820px] shrink-0 flex-wrap items-center justify-center gap-2 px-16 py-2">
        <span className="glass-pill inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11px] font-medium text-[var(--text-secondary)]">
          <Sparkles className="h-3 w-3 shrink-0 text-emerald-400" />
          <span>{providerLabel}</span>
          <span className="text-[var(--text-muted)]">·</span>
          <span className="max-w-[160px] truncate font-mono text-[10.5px] text-[var(--text-primary)]">{modelName}</span>
        </span>
        {aiOffline && (
          <span
            data-tip={t("offline_ai_tooltip")}
            data-tip-side="bottom"
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-amber-500/45 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-400 backdrop-blur-md"
          >
            <WifiOff className="h-3 w-3 shrink-0" />
            <span>{t("offline_pill")}</span>
          </span>
        )}
        <button
          type="button"
          onClick={() => setHistoryOpen((v) => !v)}
          data-tip={t("ai_history_tooltip")}
          data-tip-side="bottom"
          className="glass-pill inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap text-[11px] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
        >
          <History className="h-3 w-3 shrink-0" />
          <span>{t("ai_chats_count", sessions.length)}</span>
        </button>
        <button
          type="button"
          onClick={onNewSession}
          data-tip={t("ai_new_chat")}
          data-tip-side="bottom"
          className="glass-pill inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap text-[11px] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
        >
          <Plus className="h-3 w-3 shrink-0" />
          <span>{t("ai_new_btn")}</span>
        </button>
        <button
          type="button"
          onClick={onOpenTutorial}
          data-tip={t("ai_guide_tooltip")}
          data-tip-side="bottom"
          className="glass-pill inline-flex shrink-0 cursor-pointer items-center text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Optional dropdown sessions popover */}
      {historyOpen && (
        <div className="glass-elevated animate-dropdown-in absolute top-14 z-30 w-full max-w-[360px] rounded-2xl p-2" style={{ transformOrigin: "top center" }}>
          <div className="glass-scrollbar max-h-64 space-y-1 overflow-y-auto">
            {sessions.length === 0 ? (
              <p className="py-4 text-center text-xs text-[var(--text-muted)]">
                {t("ai_no_saved_chats")}
              </p>
            ) : (
              sessions.map((s) => (
                <div
                  key={s.id}
                  onClick={() => {
                    onSelectSession(s.id);
                    setHistoryOpen(false);
                  }}
                  className={`group flex cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-xs transition-colors ${
                    activeSession?.id === s.id
                      ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--glass-hover)]"
                  }`}
                >
                  <span className="truncate">{s.title}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteSession(s.id);
                    }}
                    className="ml-2 opacity-0 transition-opacity hover:text-[var(--danger)] group-hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Main Centered Scrollable Feed */}
      <div className="glass-scrollbar relative z-10 flex w-full flex-1 flex-col items-center overflow-y-auto px-6 pb-4">
        {messages.length === 0 ? (
          <div className="my-auto flex w-full max-w-[680px] flex-col items-center gap-5 py-10 text-center">
            <h1 className="text-3xl font-semibold tracking-tight text-[var(--text-primary)]">
              {t("ai_full_empty_title")}
            </h1>
            <p className="max-w-md text-sm text-[var(--text-secondary)]">
              {t("ai_full_empty_desc")}
            </p>
            <div className="flex flex-wrap justify-center gap-2.5 pt-2">
              {chips.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onSend(c)}
                  className="glass-card rounded-full px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="w-full max-w-[780px] space-y-5 py-4">
            {messages.map((m) => (
              <div key={m.id} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
                <div
                  className={`max-w-[84%] rounded-2xl px-4 py-3 ${
                    m.role === "user"
                      ? "bg-[var(--accent)] text-white shadow-sm"
                      : m.error
                      ? "border border-red-500/40 bg-red-500/10 text-[var(--text-primary)]"
                      : "glass-panel text-[var(--text-secondary)]"
                  }`}
                >
                  {m.role === "user" ? (
                    <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed">{m.content}</p>
                  ) : (
                    renderMessageBody(m.content)
                  )}
                </div>
                {m.toolEvents && m.toolEvents.length > 0 && (
                  <div className="mt-1.5 flex max-w-[84%] flex-wrap gap-1.5">
                    {m.toolEvents.map((ev, idx) => (
                      <span
                        key={idx}
                        title={ev.summary}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium ${
                          ev.ok
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "bg-red-500/15 text-red-400"
                        }`}
                      >
                        {ev.ok ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                        {ev.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {sending && (
              <div className="flex items-center gap-2.5 px-2 text-sm text-[var(--text-muted)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                <span>{t("ai_thinking_with", modelName)}</span>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Floating Chrome-style Pill Input Bar */}
      <div className="relative z-10 w-full max-w-[780px] shrink-0 px-6 pb-6 pt-2">
        {aiOffline && (
          <div className="mb-2.5 flex items-center justify-center gap-2 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-2 text-xs text-amber-300 backdrop-blur-md">
            <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="min-w-0 break-words leading-snug">{t("offline_ai_banner")}</span>
          </div>
        )}
        <div
          className="glass-elevated flex items-end gap-3 rounded-[28px] px-5 py-3 shadow-[0_14px_38px_rgba(0,0,0,0.28)] focus-within:border-[var(--accent)]"
        >
          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => handleTextareaChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={t("ai_input_placeholder")}
            className="max-h-36 flex-1 resize-none bg-transparent py-1 text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
          />
          <button
            type="button"
            disabled={!input.trim() || sending}
            onClick={submit}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-sm transition-all hover:brightness-110 disabled:opacity-40"
          >
            <SendHorizontal className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
