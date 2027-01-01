import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Columns2,
  FilePlus2,
  FileText,
  FolderOpen,
  Home,
  Image as ImageIcon,
  Layers,
  WifiOff,
  X,
} from "lucide-react";
import {
  SettingsGearIcon,
  ThemeMoonIcon,
  ThemeSunIcon,
  WinCloseIcon,
  WinMaximizeIcon,
  WinMinimizeIcon,
  WinRestoreIcon,
} from "./icons/EditorIcons";
import { t } from "../i18n";
import type { WorkspaceTab } from "../lib/types";

interface TopBarProps {
  theme: "dark" | "light";
  isHome: boolean;
  showOpenButton: boolean;
  tabs: WorkspaceTab[];
  activeTabId: string | null;
  primaryTabId: string | null;
  secondaryTabId: string | null;
  maxTabs: number;
  aiOffline?: boolean;
  onGoHome: () => void;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onOpenReplace: () => void;
  onOpenInNewTab: () => void;
  onToggleSplitView: () => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
}

export default function TopBar({
  theme,
  isHome,
  showOpenButton,
  tabs,
  activeTabId,
  primaryTabId,
  secondaryTabId,
  maxTabs,
  aiOffline = false,
  onGoHome,
  onSelectTab,
  onCloseTab,
  onOpenReplace,
  onOpenInNewTab,
  onToggleSplitView,
  onToggleTheme,
  onOpenSettings,
}: TopBarProps) {
  const [isMaximized, setIsMaximized] = useState(false);
  const [openMenuOpen, setOpenMenuOpen] = useState(false);
  const openMenuRef = useRef<HTMLDivElement | null>(null);
  const logoSrc = theme === "dark" ? "/assets/logo_dark.png" : "/assets/logo_light.png";
  const inWorkspace = !isHome && tabs.length > 0;
  const splitActive = secondaryTabId !== null;
  const canAddTab = tabs.length < maxTabs;

  useEffect(() => {
    let disposed = false;
    let unlistenResize: (() => void) | undefined;

    const syncMaximized = async () => {
      try {
        const maximized = await getCurrentWindow().isMaximized();
        if (!disposed) setIsMaximized(maximized);
      } catch {
        // Browser preview fallback
      }
    };

    syncMaximized();
    const handleWindowResize = () => syncMaximized();
    window.addEventListener("resize", handleWindowResize);

    try {
      getCurrentWindow()
        .onResized(() => syncMaximized())
        .then((fn) => {
          if (disposed) fn();
          else unlistenResize = fn;
        })
        .catch(() => {});
    } catch {
      // Browser preview fallback
    }

    return () => {
      disposed = true;
      window.removeEventListener("resize", handleWindowResize);
      unlistenResize?.();
    };
  }, []);

  // Close "+ Abrir" dropdown on outside click or Escape
  useEffect(() => {
    if (!openMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (openMenuRef.current && !openMenuRef.current.contains(e.target as Node)) {
        setOpenMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenuOpen]);

  // Collapse dropdown when returning home
  useEffect(() => {
    if (!inWorkspace) setOpenMenuOpen(false);
  }, [inWorkspace]);

  const handleMinimize = () => {
    try {
      getCurrentWindow().minimize().catch(() => {});
    } catch {
      // Browser preview fallback
    }
  };

  const handleToggleMaximize = () => {
    try {
      getCurrentWindow()
        .toggleMaximize()
        .then(() => getCurrentWindow().isMaximized())
        .then((maximized) => setIsMaximized(maximized))
        .catch(() => {});
    } catch {
      // Browser preview fallback
    }
  };

  const handleClose = () => {
    try {
      getCurrentWindow().close().catch(() => {});
    } catch {
      // Browser preview fallback
    }
  };

  return (
    <header
      data-tauri-drag-region
      className="glass-panel relative z-30 flex h-[50px] shrink-0 items-center justify-between border-x-0 border-t-0 pl-3 pr-0 select-none"
      style={{ borderRadius: 0 }}
    >
      {/* Left: Brand mark + Home button + multi-tab strip + split toggle */}
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
        <div
          data-tauri-drag-region
          className="flex shrink-0 items-center gap-2 px-1.5 py-1"
        >
          <img
            src={logoSrc}
            alt="RAlvah"
            className="h-7 w-7 object-contain"
            draggable={false}
          />
          <span className="text-[14.5px] font-semibold tracking-tight text-[var(--text-primary)]">
            RAlvah
          </span>
        </div>

        {inWorkspace && (
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
            <span className="h-4 w-px shrink-0 bg-[var(--glass-border-strong)]" />
            <button
              type="button"
              onClick={onGoHome}
              data-tip={t("tab_home")}
              data-tip-side="bottom"
              aria-label={t("tab_home")}
              className="glass-icon-btn inline-flex h-7 w-7 shrink-0 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <Home className="h-3.5 w-3.5" />
            </button>

            {/* Open tabs (max 4) */}
            <div className="glass-scrollbar flex min-w-0 shrink items-center gap-1 overflow-x-auto py-1">
              {tabs.map((tab) => {
                const isActive = tab.id === activeTabId;
                const paneNum = splitActive
                  ? tab.id === primaryTabId
                    ? 1
                    : tab.id === secondaryTabId
                    ? 2
                    : null
                  : null;
                const TabIcon = tab.doc.kind === "image" ? ImageIcon : FileText;

                return (
                  <div
                    key={tab.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectTab(tab.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectTab(tab.id);
                      }
                    }}
                    title={tab.doc.path}
                    className={`animate-tab-in group flex h-7.5 w-fit min-w-0 max-w-[215px] shrink cursor-pointer items-center gap-1.5 rounded-lg border px-2 transition-all duration-300 ${
                      isActive
                        ? "border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[var(--text-primary)] shadow-[0_2px_10px_rgba(91,140,255,0.18)]"
                        : paneNum !== null
                        ? "border-[var(--glass-border-strong)] bg-[var(--glass-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        : "border-[var(--glass-border)] bg-[var(--glass-surface)] text-[var(--text-muted)] hover:border-[var(--glass-border-strong)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {paneNum !== null && (
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded text-[9.5px] font-bold leading-none ${
                          isActive
                            ? "bg-[var(--accent)] text-white"
                            : "bg-[var(--glass-hover)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {paneNum}
                      </span>
                    )}
                    <TabIcon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isActive ? "text-[var(--accent)]" : "opacity-75"
                      }`}
                    />
                    <span className="truncate text-[11.5px] font-medium">
                      {tab.doc.name}
                    </span>
                    {tab.dirty && (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--warning)]"
                        title={t("topbar_unsaved")}
                      />
                    )}
                    <span className="hidden shrink-0 rounded bg-black/15 px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[var(--text-muted)] xl:inline">
                      {tab.doc.ext || tab.doc.kind}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseTab(tab.id);
                      }}
                      data-tip={t("topbar_close_tab")}
                      data-tip-side="bottom"
                      aria-label={t("topbar_close_tab")}
                      className="ml-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--text-muted)] opacity-60 transition-all hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] hover:opacity-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Drag spacer fills remaining width cleanly */}
        <div
          data-tauri-drag-region
          onDoubleClick={handleToggleMaximize}
          className="h-full min-w-4 flex-1"
        />
      </div>

      {/* Right: Optional Split toggle + Abrir (+ dropdown when in workspace) + Theme + Settings + Window Controls */}
      <div className="flex h-full shrink-0 items-center">
        <div className="flex items-center gap-1.5 pr-2">
          {inWorkspace && (
            <button
              type="button"
              onClick={onToggleSplitView}
              data-tip={
                splitActive
                  ? t("topbar_exit_split")
                  : t("topbar_split_tooltip")
              }
              data-tip-side="bottom"
              aria-label={t("topbar_split_label")}
              className={`glass-icon-btn h-7.5 w-7.5 shrink-0 ${
                splitActive
                  ? "glass-btn-active"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Columns2 className="h-4 w-4" />
            </button>
          )}
          {showOpenButton && (
            <div ref={openMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  if (inWorkspace) {
                    setOpenMenuOpen((v) => !v);
                  } else {
                    onOpenReplace();
                  }
                }}
                className="glass-btn glass-btn-primary h-7.5 px-3 text-xs"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>{t("topbar_open_btn")}</span>
              </button>

              {inWorkspace && openMenuOpen && (
                <div className="glass-elevated animate-dropdown-in absolute end-0 top-[calc(100%+8px)] z-50 w-[280px] rounded-2xl p-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuOpen(false);
                      onOpenReplace();
                    }}
                    className="flex w-full cursor-pointer items-start gap-2.5 rounded-xl px-3 py-2.5 text-start transition-colors hover:bg-[var(--glass-hover)]"
                  >
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                      <FilePlus2 className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--text-primary)]">
                        {t("topbar_open_replace_title")}
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">
                        {t("topbar_open_replace_desc")}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={!canAddTab}
                    onClick={() => {
                      if (!canAddTab) return;
                      setOpenMenuOpen(false);
                      onOpenInNewTab();
                    }}
                    className="mt-0.5 flex w-full cursor-pointer items-start gap-2.5 rounded-xl px-3 py-2.5 text-start transition-colors hover:bg-[var(--glass-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                      <Layers className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          {t("topbar_open_tab_title")}
                        </span>
                        <span className="shrink-0 rounded bg-[var(--glass-hover)] px-1.5 py-0.5 text-[9.5px] font-semibold tabular-nums text-[var(--text-muted)]">
                          {tabs.length}/{maxTabs}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">
                        {canAddTab
                          ? t("topbar_open_tab_desc")
                          : t("topbar_open_tab_max", maxTabs)}
                      </div>
                    </div>
                  </button>
                </div>
              )}
            </div>
          )}

          {aiOffline && (
            <div
              data-tip={t("offline_ai_tooltip")}
              data-tip-side="bottom"
              aria-label={t("offline_tooltip_short")}
              className="inline-flex h-7 max-w-[165px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-amber-500/45 bg-amber-500/15 px-2.5 text-[11px] font-semibold text-amber-400 backdrop-blur-md"
            >
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden truncate sm:inline">{t("offline_pill")}</span>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            data-tip={t("header_theme")}
            data-tip-side="bottom"
            aria-label={t("header_theme")}
            className="glass-icon-btn h-8 w-8"
          >
            {theme === "dark" ? (
              <ThemeSunIcon className="h-[18px] w-[18px]" />
            ) : (
              <ThemeMoonIcon className="h-[18px] w-[18px]" />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            data-tip={t("Settings")}
            data-tip-side="bottom"
            aria-label={t("Settings")}
            className="glass-icon-btn h-8 w-8 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <SettingsGearIcon className="h-[18px] w-[18px]" />
          </button>
        </div>

        <span className="h-5 w-px shrink-0 bg-[var(--glass-border-strong)]" />

        {/* Native-feeling frameless glass window controls (always LTR) */}
        <div dir="ltr" className="flex h-full items-stretch">
          <button
            type="button"
            onClick={handleMinimize}
            data-tip={t("win_minimize")}
            data-tip-side="bottom"
            aria-label={t("win_minimize")}
            className="inline-flex h-full w-11 shrink-0 items-center justify-center text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)] active:bg-[var(--glass-active)]"
          >
            <WinMinimizeIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleToggleMaximize}
            data-tip={isMaximized ? t("win_restore") : t("win_maximize")}
            data-tip-side="bottom"
            aria-label={isMaximized ? t("win_restore") : t("win_maximize")}
            className="inline-flex h-full w-11 shrink-0 items-center justify-center text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)] active:bg-[var(--glass-active)]"
          >
            {isMaximized ? (
              <WinRestoreIcon className="h-3.5 w-3.5" />
            ) : (
              <WinMaximizeIcon className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={handleClose}
            data-tip={t("win_close")}
            data-tip-side="bottom"
            aria-label={t("win_close")}
            className="inline-flex h-full w-11 shrink-0 items-center justify-center text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[#e81123]/85 hover:text-white active:bg-[#e81123]"
          >
            <WinCloseIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
