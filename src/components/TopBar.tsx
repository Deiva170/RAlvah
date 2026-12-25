import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { FileText, FolderOpen, Home } from "lucide-react";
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
import type { OpenDocument } from "../lib/types";

interface TopBarProps {
  theme: "dark" | "light";
  isHome: boolean;
  activeDoc: OpenDocument | null;
  dirty?: boolean;
  onGoHome: () => void;
  onOpenFiles: () => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
}

export default function TopBar({
  theme,
  isHome,
  activeDoc,
  dirty = false,
  onGoHome,
  onOpenFiles,
  onToggleTheme,
  onOpenSettings,
}: TopBarProps) {
  const [isMaximized, setIsMaximized] = useState(false);
  const logoSrc = theme === "dark" ? "/assets/logo_dark.png" : "/assets/logo_light.png";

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

    const handleWindowResize = () => {
      syncMaximized();
    };
    window.addEventListener("resize", handleWindowResize);

    try {
      getCurrentWindow()
        .onResized(() => {
          syncMaximized();
        })
        .then((fn) => {
          if (disposed) {
            fn();
          } else {
            unlistenResize = fn;
          }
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
      {/* Left: static RAlvah brand mark + dedicated Home house button when doc is open */}
      <div className="flex min-w-0 items-center gap-2.5">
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

        {!isHome && activeDoc && (
          <div className="flex min-w-0 items-center gap-2">
            <span className="h-4 w-px bg-[var(--glass-border-strong)]" />
            <button
              type="button"
              onClick={onGoHome}
              data-tip={t("tab_home")}
              data-tip-side="bottom"
              aria-label={t("tab_home")}
              className="glass-icon-btn inline-flex h-7 w-7 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <Home className="h-3.5 w-3.5" />
            </button>
            <div className="flex min-w-0 max-w-[340px] items-center gap-2 rounded-lg border border-[var(--glass-border)] bg-[var(--glass-surface)] px-2.5 py-1">
              <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <span
                className="truncate text-xs font-medium text-[var(--text-primary)]"
                title={activeDoc.path}
              >
                {activeDoc.name}
              </span>
              {dirty && (
                <span
                  className="h-2 w-2 shrink-0 rounded-full bg-[var(--warning)]"
                  title="Sin guardar"
                />
              )}
              <span className="shrink-0 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--accent)]">
                {activeDoc.ext || activeDoc.kind}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Expanding frameless drag spacer (double-click toggles maximize) */}
      <div
        data-tauri-drag-region
        onDoubleClick={handleToggleMaximize}
        className="h-full min-w-6 flex-1"
      />

      {/* Right: Primary actions + Window Controls */}
      <div className="flex h-full shrink-0 items-center">
        <div className="flex items-center gap-1.5 pr-2">
          <button
            type="button"
            onClick={onOpenFiles}
            className="glass-btn glass-btn-primary h-7.5 px-3 text-xs"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>+ Abrir</span>
          </button>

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

        {/* Native-feeling frameless glass window controls */}
        <div className="flex h-full items-stretch">
          <button
            type="button"
            onClick={handleMinimize}
            data-tip="Minimizar"
            data-tip-side="bottom"
            aria-label="Minimizar"
            className="inline-flex h-full w-11 shrink-0 items-center justify-center text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)] active:bg-[var(--glass-active)]"
          >
            <WinMinimizeIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleToggleMaximize}
            data-tip={isMaximized ? "Restaurar" : "Maximizar"}
            data-tip-side="bottom"
            aria-label={isMaximized ? "Restaurar" : "Maximizar"}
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
            data-tip="Cerrar"
            data-tip-side="bottom"
            aria-label="Cerrar"
            className="inline-flex h-full w-11 shrink-0 items-center justify-center text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[#e81123]/85 hover:text-white active:bg-[#e81123]"
          >
            <WinCloseIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
