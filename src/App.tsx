import { useCallback, useEffect, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import TopBar from "./components/TopBar";
import WelcomeView from "./components/WelcomeView";
import PdfContinuousViewer from "./components/PdfContinuousViewer";
import DirectSheetEditor, { type DirectSheetEditorHandle } from "./components/DirectSheetEditor";
import RightToolRail from "./components/RightToolRail";
import ToolInspectorPanel from "./components/ToolInspectorPanel";
import ConvertBeforeEditModal from "./components/ConvertBeforeEditModal";
import SettingsModal from "./components/SettingsModal";
import AiTutorialModal from "./components/AiTutorialModal";
import AiChatPanel, { type AiChatSession, type UiAiMessage } from "./components/AiChatPanel";
import ToastContainer from "./components/ToastContainer";
import GlassTooltipLayer from "./components/GlassTooltipLayer";
import { setLanguage } from "./i18n";
import {
  DEFAULT_SETTINGS,
  aiChatTurn,
  getHardwareInfo,
  getStartupFiles,
  loadSettings,
  saveSettings,
  type AiDocContext,
  type AppSettings,
  type HardwareInfo,
} from "./lib/api";
import {
  ALL_SUPPORTED_EXTENSIONS,
  formatErrorMessage,
  isImageFile,
  isPdfFile,
  toOpenDocument,
  type OpenDocument,
  type ToastItem,
  type ToolId,
} from "./lib/types";

type AppView = "home" | "workspace";

const AI_SESSIONS_STORAGE_KEY = "ralvah_ai_sessions_v1";

function loadAiSessions(): AiChatSession[] {
  try {
    const raw = localStorage.getItem(AI_SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function makeAiProviderLabel(provider: AppSettings["ai_provider"]): string {
  switch (provider) {
    case "gemini":
      return "Gemini";
    case "openai":
      return "OpenAI";
    case "anthropic":
      return "Claude";
    default:
      return "IA Local";
  }
}

function makeSessionId(): string {
  return `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [hardwareInfo, setHardwareInfo] = useState<HardwareInfo | null>(null);

  const [view, setView] = useState<AppView>("home");
  const [activeDoc, setActiveDoc] = useState<OpenDocument | null>(null);
  const [activeTool, setActiveTool] = useState<ToolId | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);
  const [pdfPageCount, setPdfPageCount] = useState(0);

  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  // BYOK AI Assistant state (strictly gated by explicit green ¿Confirmar?)
  const [aiHomeOpen, setAiHomeOpen] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiTutorialOpen, setAiTutorialOpen] = useState(false);
  const [aiSessions, setAiSessions] = useState<AiChatSession[]>(() => loadAiSessions());
  const [activeAiSessionId, setActiveAiSessionId] = useState<string | null>(
    () => loadAiSessions()[0]?.id ?? null
  );
  const [aiSending, setAiSending] = useState(false);

  const editorRef = useRef<DirectSheetEditorHandle | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(1);

  const aiActive = Boolean(settings.ai_enabled && settings.ai_api_key.trim().length > 0);
  const aiProviderLabel = makeAiProviderLabel(settings.ai_provider);
  const aiActiveSession =
    aiSessions.find((s) => s.id === activeAiSessionId) ?? aiSessions[0] ?? null;

  useEffect(() => {
    try {
      localStorage.setItem(AI_SESSIONS_STORAGE_KEY, JSON.stringify(aiSessions.slice(0, 30)));
    } catch {
      // Ignore storage quota errors
    }
  }, [aiSessions]);

  // Immediately close all AI panels if key is cleared / disabled
  useEffect(() => {
    if (!aiActive) {
      setAiHomeOpen(false);
      setAiDrawerOpen(false);
    }
  }, [aiActive]);

  const pushToast = useCallback(
    (type: "success" | "error" | "info", message: string) => {
      const id = toastIdRef.current++;
      setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4200);
    },
    []
  );

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // Apply glass theme attribute cleanly to document root
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", settings.theme);
  }, [settings.theme]);

  // Persist helper
  const persistSettings = useCallback(async (next: AppSettings) => {
    setSettings(next);
    setLanguage(next.language);
    document.documentElement.setAttribute("data-theme", next.theme);
    try {
      await saveSettings(next);
    } catch {
      // Allow UI to function smoothly even if backend settings command isn't ready
    }
  }, []);

  const addRecentFile = useCallback((path: string) => {
    setSettings((prev) => {
      const nextRecent = [path, ...prev.recent_files.filter((p) => p !== path)].slice(0, 12);
      const next = { ...prev, recent_files: nextRecent };
      saveSettings(next).catch(() => {});
      return next;
    });
  }, []);

  const removeRecentFile = useCallback((path: string) => {
    setSettings((prev) => {
      const next = {
        ...prev,
        recent_files: prev.recent_files.filter((p) => p !== path),
      };
      saveSettings(next).catch(() => {});
      return next;
    });
  }, []);

  const clearRecentFiles = useCallback(() => {
    setSettings((prev) => {
      const next = { ...prev, recent_files: [] };
      saveSettings(next).catch(() => {});
      return next;
    });
  }, []);

  // Structural Bug #4 Fix: ALWAYS clear doc, tool, and inspector state when returning Home
  const goHome = useCallback(() => {
    setActiveDoc(null);
    setActiveTool(null);
    setInspectorOpen(false);
    setConvertModalOpen(false);
    setEditorDirty(false);
    setPdfPageCount(0);
    setAiDrawerOpen(false);
    setView("home");
  }, []);

  // Open any supported document into the right viewer/editor
  const openDocumentPath = useCallback(
    (path: string) => {
      if (!path) return;
      const doc = toOpenDocument(path);
      setActiveDoc(doc);
      setEditorDirty(false);
      setPdfPageCount(0);
      setAiHomeOpen(false);
      setView("workspace");
      addRecentFile(path);

      if (isPdfFile(path)) {
        // Keep workspace clean for reading; user can click any rail icon to open inspector
        setActiveTool(null);
        setInspectorOpen(false);
      } else if (isImageFile(path)) {
        setActiveTool("ocr");
        setInspectorOpen(true);
      } else {
        // Non-PDF editable doc opens directly in DirectSheetEditor!
        setActiveTool(null);
        setInspectorOpen(false);
      }
    },
    [addRecentFile]
  );

  // Initial load: settings, hardware info, and CLI startup files
  useEffect(() => {
    let mounted = true;
    loadSettings()
      .then((loaded) => {
        if (!mounted) return;
        const merged: AppSettings = {
          ...DEFAULT_SETTINGS,
          ...loaded,
          theme: loaded.theme === "light" ? "light" : "dark",
        };
        setSettings(merged);
        setLanguage(merged.language);
      })
      .catch(() => {
        setLanguage(DEFAULT_SETTINGS.language);
      });

    getHardwareInfo()
      .then((hw) => {
        if (mounted) setHardwareInfo(hw);
      })
      .catch(() => {});

    getStartupFiles()
      .then((files) => {
        if (mounted && files && files.length > 0) {
          openDocumentPath(files[0]);
        }
      })
      .catch(() => {});

    return () => {
      mounted = false;
    };
  }, [openDocumentPath]);

  // Native Tauri drag & drop support
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    try {
      const appWin = getCurrentWebviewWindow();
      appWin
        .onDragDropEvent((event) => {
          const payload = event.payload;
          if (payload.type === "enter" || payload.type === "over") {
            setIsDragOver(true);
          } else if (payload.type === "leave") {
            setIsDragOver(false);
          } else if (payload.type === "drop") {
            setIsDragOver(false);
            if (payload.paths && payload.paths.length > 0) {
              openDocumentPath(payload.paths[0]);
              if (payload.paths.length > 1) {
                pushToast(
                  "info",
                  `Se abrió ${payload.paths[0]}. Arrastra más en Fusionar PDF para combinarlos.`
                );
              }
            }
          }
        })
        .then((fn) => {
          unlisten = fn;
        })
        .catch(() => {});
    } catch {
      // Browser preview fallback
    }
    return () => {
      unlisten?.();
    };
  }, [openDocumentPath, pushToast]);

  const handleOpenFilesDialog = useCallback(async () => {
    try {
      const picked = await openDialog({
        multiple: true,
        filters: [
          {
            name: "Documentos soportados",
            extensions: [...ALL_SUPPORTED_EXTENSIONS],
          },
          { name: "PDF", extensions: ["pdf"] },
          { name: "Office", extensions: ["docx", "doc", "odt", "xlsx", "xls", "csv", "pptx", "ppt"] },
          { name: "Texto y web", extensions: ["txt", "md", "html", "htm", "rtf"] },
          { name: "Imágenes", extensions: ["png", "jpg", "jpeg", "webp", "bmp", "tif", "tiff"] },
        ],
      });
      if (!picked) return;
      const list = Array.isArray(picked) ? picked : [picked];
      if (list.length > 0) {
        openDocumentPath(list[0]);
      }
    } catch (err) {
      pushToast("error", formatErrorMessage(err));
    }
  }, [openDocumentPath, pushToast]);

  const handleToggleTheme = useCallback(() => {
    const nextTheme: "dark" | "light" = settings.theme === "dark" ? "light" : "dark";
    persistSettings({ ...settings, theme: nextTheme });
  }, [persistSettings, settings]);

  const handleSelectTool = useCallback(
    (tool: ToolId) => {
      // Clicking Edit on a PDF opens ConvertBeforeEditModal
      if (tool === "edit") {
        if (activeDoc?.kind === "pdf") {
          setConvertModalOpen(true);
          return;
        }
        if (activeDoc && activeDoc.kind !== "image") {
          pushToast("info", "El editor directo ya está activo en la hoja central.");
          setInspectorOpen(false);
          setActiveTool(null);
          return;
        }
      }

      if (inspectorOpen && activeTool === tool) {
        setInspectorOpen(false);
        setActiveTool(null);
      } else {
        setActiveTool(tool);
        setInspectorOpen(true);
      }
    },
    [activeDoc, activeTool, inspectorOpen, pushToast]
  );

  const handleQuickAction = useCallback(
    (tool: ToolId) => {
      if (tool === "edit") {
        handleOpenFilesDialog();
        return;
      }
      setActiveTool(tool);
      setInspectorOpen(true);
    },
    [handleOpenFilesDialog]
  );

  const handleAiNewSession = useCallback(() => {
    const fresh: AiChatSession = {
      id: makeSessionId(),
      title: "Nueva conversación",
      updatedAt: Date.now(),
      messages: [],
    };
    setAiSessions((prev) => [fresh, ...prev].slice(0, 30));
    setActiveAiSessionId(fresh.id);
  }, []);

  const handleAiDeleteSession = useCallback(
    (id: string) => {
      setAiSessions((prev) => {
        const filtered = prev.filter((s) => s.id !== id);
        if (activeAiSessionId === id) {
          setActiveAiSessionId(filtered[0]?.id ?? null);
        }
        return filtered;
      });
    },
    [activeAiSessionId]
  );

  const handleSendAiMessage = useCallback(
    async (text: string) => {
      if (!aiActive || aiSending) return;
      const trimmed = text.trim();
      if (!trimmed) return;

      let sessionId = aiActiveSession?.id ?? makeSessionId();
      const userMsg: UiAiMessage = {
        id: `m_${Date.now()}_u`,
        role: "user",
        content: trimmed,
      };
      const priorMsgs = aiActiveSession?.messages ?? [];
      const historyForApi = [...priorMsgs, userMsg].map((m) => ({
        role: m.role,
        content: m.content,
      }));

      setAiSessions((prev) => {
        const exists = prev.some((s) => s.id === sessionId);
        if (!exists) {
          const created: AiChatSession = {
            id: sessionId,
            title: trimmed.slice(0, 42),
            updatedAt: Date.now(),
            messages: [userMsg],
          };
          return [created, ...prev].slice(0, 30);
        }
        return prev.map((s) =>
          s.id === sessionId
            ? {
                ...s,
                title: s.messages.length === 0 ? trimmed.slice(0, 42) : s.title,
                updatedAt: Date.now(),
                messages: [...s.messages, userMsg],
              }
            : s
        );
      });
      setActiveAiSessionId(sessionId);
      setAiSending(true);

      let docContext: AiDocContext | null = null;
      if (activeDoc) {
        if (activeDoc.kind === "pdf" || activeDoc.kind === "image") {
          docContext = {
            path: activeDoc.path,
            name: activeDoc.name,
            kind: activeDoc.kind,
            page_count: pdfPageCount,
          };
        } else {
          const snap = editorRef.current?.getSnapshot();
          if (snap?.kind === "rich_text") {
            docContext = {
              path: activeDoc.path,
              name: activeDoc.name,
              kind: "rich_text",
              page_count: 0,
              html: snap.html,
              plain_text: snap.plain_text,
            };
          } else if (snap?.kind === "spreadsheet") {
            docContext = {
              path: activeDoc.path,
              name: activeDoc.name,
              kind: "spreadsheet",
              page_count: 0,
              sheets: snap.sheets,
            };
          } else if (snap?.kind === "presentation") {
            docContext = {
              path: activeDoc.path,
              name: activeDoc.name,
              kind: "presentation",
              page_count: snap.slides.length,
              slides: snap.slides,
            };
          }
        }
      }

      try {
        const res = await aiChatTurn({
          messages: historyForApi,
          doc_context: docContext,
        });

        const assistantMsg: UiAiMessage = {
          id: `m_${Date.now()}_a`,
          role: "assistant",
          content: res.reply,
          toolEvents: res.tool_events,
        };
        setAiSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId
              ? { ...s, updatedAt: Date.now(), messages: [...s.messages, assistantMsg] }
              : s
          )
        );

        if (res.updated_html != null) {
          editorRef.current?.applyRichTextHtml(res.updated_html);
        }
        if (res.updated_sheets) {
          editorRef.current?.applySheets(res.updated_sheets);
        }
        if (res.updated_slides) {
          editorRef.current?.applySlides(res.updated_slides);
        }
        if (res.did_save_doc) {
          editorRef.current?.markSaved();
          pushToast("success", "IA guardó el documento.");
        }
        if (res.open_file_path) {
          openDocumentPath(res.open_file_path);
        }
      } catch (err) {
        const errMsg = formatErrorMessage(err);
        const assistantMsg: UiAiMessage = {
          id: `m_${Date.now()}_e`,
          role: "assistant",
          content: errMsg,
          error: true,
        };
        setAiSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId
              ? { ...s, updatedAt: Date.now(), messages: [...s.messages, assistantMsg] }
              : s
          )
        );
        pushToast("error", errMsg);
      } finally {
        setAiSending(false);
      }
    },
    [activeDoc, aiActive, aiActiveSession, aiSending, openDocumentPath, pdfPageCount, pushToast]
  );

  const handleAiActivationChange = useCallback(
    async (next: AppSettings, activated: boolean) => {
      await persistSettings(next);
      if (activated) {
        pushToast("success", "Asistente de IA activado. Haz clic en el ciervo para usarlo.");
        if (!next.ai_tutorial_seen) {
          setAiTutorialOpen(true);
        }
      } else {
        setAiHomeOpen(false);
        setAiDrawerOpen(false);
        pushToast("info", "API Key eliminada. Asistente de IA desactivado.");
      }
    },
    [persistSettings, pushToast]
  );

  const handleDismissAiTutorial = useCallback(() => {
    setAiTutorialOpen(false);
    if (!settings.ai_tutorial_seen) {
      persistSettings({ ...settings, ai_tutorial_seen: true });
    }
  }, [persistSettings, settings]);

  // Structural Bug #4 rule: hide right tool rail & inspector on Home unless user explicitly opened a standalone tool
  const showToolRail = view === "workspace" || activeTool !== null;
  const showInspector = inspectorOpen && activeTool !== null;

  return (
    <div
      className="glass-shell flex h-full w-full flex-col overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
      }}
    >
      <TopBar
        theme={settings.theme}
        isHome={view === "home"}
        activeDoc={activeDoc}
        dirty={editorDirty}
        onGoHome={goHome}
        onOpenFiles={handleOpenFilesDialog}
        onToggleTheme={handleToggleTheme}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Left AI Mini-Chat Drawer when a document is open and AI is active */}
        {view === "workspace" && activeDoc && aiActive && aiDrawerOpen && (
          <AiChatPanel
            mode="drawer"
            theme={settings.theme}
            providerLabel={aiProviderLabel}
            modelName={settings.ai_model || "AI"}
            activeDocName={activeDoc.name}
            sessions={aiSessions}
            activeSession={aiActiveSession}
            sending={aiSending}
            onSend={handleSendAiMessage}
            onNewSession={handleAiNewSession}
            onSelectSession={setActiveAiSessionId}
            onDeleteSession={handleAiDeleteSession}
            onOpenTutorial={() => setAiTutorialOpen(true)}
            onCloseDrawer={() => setAiDrawerOpen(false)}
          />
        )}

        {/* Center canvas */}
        <section className="relative min-w-0 flex-1 overflow-hidden">
          {view === "home" || !activeDoc ? (
            <WelcomeView
              theme={settings.theme}
              recentFiles={settings.recent_files}
              isDragOver={isDragOver}
              aiEnabled={aiActive}
              aiHomeOpen={aiHomeOpen}
              aiProviderLabel={aiProviderLabel}
              aiModelName={settings.ai_model || "AI"}
              aiSessions={aiSessions}
              aiActiveSession={aiActiveSession}
              aiSending={aiSending}
              onToggleAiHome={() => setAiHomeOpen((v) => !v)}
              onOpenAiTutorial={() => setAiTutorialOpen(true)}
              onAiSend={handleSendAiMessage}
              onAiNewSession={handleAiNewSession}
              onAiSelectSession={setActiveAiSessionId}
              onAiDeleteSession={handleAiDeleteSession}
              onOpenFiles={handleOpenFilesDialog}
              onProcessFolder={() => {
                setActiveTool("batch_ocr");
                setInspectorOpen(true);
              }}
              onOpenRecent={openDocumentPath}
              onRemoveRecent={removeRecentFile}
              onClearRecent={clearRecentFiles}
              onQuickAction={handleQuickAction}
            />
          ) : activeDoc.kind === "pdf" ? (
            <PdfContinuousViewer
              path={activeDoc.path}
              bookView={settings.book_view}
              inspectorOpen={showInspector}
              onBookViewChange={(enabled) =>
                persistSettings({ ...settings, book_view: enabled })
              }
              onRequestEdit={() => setConvertModalOpen(true)}
              onRequestUnlock={() => {
                setActiveTool("security");
                setInspectorOpen(true);
              }}
              onToggleInspector={() => {
                if (showInspector) {
                  setInspectorOpen(false);
                } else {
                  setActiveTool(activeTool || "ocr");
                  setInspectorOpen(true);
                }
              }}
              onPageCountChange={setPdfPageCount}
            />
          ) : activeDoc.kind === "image" ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[var(--canvas-backdrop)] p-8 text-center">
              <div className="glass-elevated max-w-md rounded-2xl p-6">
                <h3 className="text-base font-semibold text-[var(--text-primary)]">
                  {activeDoc.name}
                </h3>
                <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
                  Imagen cargada. Usa el panel de OCR o Imágenes → PDF a la derecha.
                </p>
              </div>
            </div>
          ) : (
            <DirectSheetEditor
              ref={editorRef}
              path={activeDoc.path}
              onDirtyChange={setEditorDirty}
              onDocumentSaved={(savedPath) => {
                if (savedPath && savedPath !== activeDoc.path) {
                  openDocumentPath(savedPath);
                }
              }}
              onExportedPdf={(pdfPath) => openDocumentPath(pdfPath)}
              onToast={pushToast}
            />
          )}

          {/* Bottom-left Stag AI Launcher when document is open & drawer is closed */}
          {view === "workspace" && activeDoc && aiActive && !aiDrawerOpen && (
            <button
              type="button"
              onClick={() => setAiDrawerOpen(true)}
              data-tip="Abrir mini-chat IA"
              data-tip-side="right"
              aria-label="Abrir mini-chat IA"
              className="ai-stag-btn glass-elevated absolute bottom-4 left-4 z-30 flex h-12 w-12 cursor-pointer items-center justify-center rounded-2xl border border-emerald-500/45 shadow-[var(--shadow-glass)] transition-all duration-200 hover:scale-105 hover:border-emerald-400"
            >
              <img
                src={settings.theme === "dark" ? "/assets/logo_dark.png" : "/assets/logo_light.png"}
                alt="RAlvah IA"
                className="h-8 w-8 object-contain"
                draggable={false}
              />
              <span
                className="absolute -right-1 -top-1 rounded-full px-1 py-0.5 text-[8.5px] font-bold leading-none text-white shadow-sm"
                style={{ background: "#10b981" }}
              >
                IA
              </span>
            </button>
          )}
        </section>

        {/* Collapsible Tool Inspector Drawer */}
        {showInspector && activeTool && (
          <ToolInspectorPanel
            tool={activeTool}
            activeDoc={activeDoc}
            pdfPageCount={pdfPageCount}
            settings={settings}
            hardwareInfo={hardwareInfo}
            onClose={() => {
              setInspectorOpen(false);
              if (view === "home") {
                setActiveTool(null);
              }
            }}
            onOpenDocument={openDocumentPath}
            onOpenConvertModal={() => setConvertModalOpen(true)}
            onToast={pushToast}
          />
        )}

        {/* Right Glass Tool Rail (hidden cleanly on Home when no tool selected) */}
        {showToolRail && (
          <RightToolRail
            activeTool={activeTool}
            inspectorOpen={showInspector}
            onSelectTool={handleSelectTool}
          />
        )}
      </main>

      {/* Convert PDF before Edit modal */}
      {activeDoc?.kind === "pdf" && (
        <ConvertBeforeEditModal
          open={convertModalOpen}
          pdfPath={activeDoc.path}
          onClose={() => setConvertModalOpen(false)}
          onConverted={(convertedPath) => {
            setConvertModalOpen(false);
            pushToast("success", "Documento convertido. Abriendo editor…");
            openDocumentPath(convertedPath);
          }}
          onError={(msg) => pushToast("error", msg)}
        />
      )}

      {/* Settings modal */}
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        hardwareInfo={hardwareInfo}
        onClose={() => setSettingsOpen(false)}
        onSave={async (next) => {
          await persistSettings(next);
          pushToast("success", "Preferencias guardadas.");
        }}
        onAiActivationChange={handleAiActivationChange}
        onOpenAiTutorial={() => setAiTutorialOpen(true)}
        onHardwareUpdate={setHardwareInfo}
      />

      <AiTutorialModal
        open={aiTutorialOpen}
        theme={settings.theme}
        onClose={handleDismissAiTutorial}
      />

      <ToastContainer
        toasts={toasts}
        rightOffset={showToolRail}
        onDismiss={dismissToast}
      />

      <GlassTooltipLayer />
    </div>
  );
}
