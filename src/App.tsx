import { useCallback, useEffect, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { WifiOff } from "lucide-react";
import TopBar from "./components/TopBar";
import WelcomeView from "./components/WelcomeView";
import PdfContinuousViewer from "./components/PdfContinuousViewer";
import DirectSheetEditor, { type DirectSheetEditorHandle } from "./components/DirectSheetEditor";
import ImageWorkspaceViewer from "./components/ImageWorkspaceViewer";
import RightToolRail from "./components/RightToolRail";
import ToolInspectorPanel from "./components/ToolInspectorPanel";
import ConvertBeforeEditModal from "./components/ConvertBeforeEditModal";
import SettingsModal from "./components/SettingsModal";
import AiTutorialModal from "./components/AiTutorialModal";
import AiChatPanel, { type AiChatSession, type UiAiMessage } from "./components/AiChatPanel";
import ToastContainer from "./components/ToastContainer";
import GlassTooltipLayer from "./components/GlassTooltipLayer";
import { setLanguage, t, useLanguage } from "./i18n";
import {
  DEFAULT_SETTINGS,
  aiChatTurn,
  checkInternetConnectivity,
  getHardwareInfo,
  getStartupFiles,
  loadAiSessions,
  loadSettings,
  saveAiSessions,
  saveSettings,
  type AiDocContext,
  type AppSettings,
  type HardwareInfo,
} from "./lib/api";
import {
  ALL_SUPPORTED_EXTENSIONS,
  formatErrorMessage,
  toOpenDocument,
  type ToastItem,
  type ToolId,
  type WorkspaceTab,
} from "./lib/types";

type AppView = "home" | "workspace";
type OpenDocMode = "replace" | "new-tab" | "split";

const MAX_TABS = 4;
const LEGACY_AI_SESSIONS_STORAGE_KEY = "ralvah_ai_sessions_v1";

function loadLegacyAiSessions(): AiChatSession[] {
  try {
    const raw = localStorage.getItem(LEGACY_AI_SESSIONS_STORAGE_KEY);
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
      return t("ai_provider_local");
  }
}

function makeSessionId(): string {
  return `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function makeTabId(): string {
  return `tab_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export default function App() {
  // Subscribe globally so language changes re-render the entire UI immediately
  useLanguage();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [hardwareInfo, setHardwareInfo] = useState<HardwareInfo | null>(null);

  const [view, setView] = useState<AppView>("home");
  const [tabs, setTabs] = useState<WorkspaceTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [primaryTabId, setPrimaryTabId] = useState<string | null>(null);
  const [secondaryTabId, setSecondaryTabId] = useState<string | null>(null);
  const [splitRatio, setSplitRatio] = useState(0.5);

  const [activeTool, setActiveTool] = useState<ToolId | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  // BYOK AI Assistant state (strictly gated by explicit green ¿Confirmar?)
  const [aiHomeOpen, setAiHomeOpen] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiTutorialOpen, setAiTutorialOpen] = useState(false);
  const [aiSessions, setAiSessions] = useState<AiChatSession[]>([]);
  const [aiSessionsLoaded, setAiSessionsLoaded] = useState(false);
  const [activeAiSessionId, setActiveAiSessionId] = useState<string | null>(null);
  const [aiSending, setAiSending] = useState(false);

  const editorRefsMap = useRef<Map<string, DirectSheetEditorHandle | null>>(new Map());
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(1);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  const activeDoc = activeTab?.doc ?? null;
  const pdfPageCount = activeTab?.pdfPageCount ?? 0;

  const aiActive = Boolean(settings.ai_enabled && settings.ai_api_key.trim().length > 0);
  const aiUsesLocalEndpoint = (() => {
    if (settings.ai_provider !== "custom") return false;
    const raw = (settings.ai_base_url || "").trim().toLowerCase();
    return (
      raw.includes("://localhost") ||
      raw.includes("://127.0.0.1") ||
      raw.includes("://0.0.0.0") ||
      raw.includes("://[::1]")
    );
  })();
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const aiOffline = aiActive && !aiUsesLocalEndpoint && !isOnline;
  const aiProviderLabel = makeAiProviderLabel(settings.ai_provider);
  const aiActiveSession =
    aiSessions.find((s) => s.id === activeAiSessionId) ?? aiSessions[0] ?? null;

  useEffect(() => {
    if (!aiActive || aiUsesLocalEndpoint) {
      setIsOnline(true);
      return;
    }
    let cancelled = false;
    const probe = async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        if (!cancelled) setIsOnline(false);
        return;
      }
      const reachable = await checkInternetConnectivity();
      if (!cancelled) setIsOnline(reachable);
    };
    const onOnline = () => {
      void probe();
    };
    const onOffline = () => {
      if (!cancelled) setIsOnline(false);
    };
    const onFocus = () => {
      void probe();
    };

    void probe();
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void probe();
      }
    }, 25000);

    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("focus", onFocus);
      window.clearInterval(timer);
    };
  }, [aiActive, aiUsesLocalEndpoint]);

  // Load AI chat sessions from native Rust storage (one-time migration from legacy localStorage)
  useEffect(() => {
    let mounted = true;
    loadAiSessions()
      .then((stored) => {
        if (!mounted) return;
        if (stored && stored.length > 0) {
          setAiSessions(stored);
          setActiveAiSessionId(stored[0].id);
        } else {
          const legacy = loadLegacyAiSessions();
          if (legacy.length > 0) {
            setAiSessions(legacy);
            setActiveAiSessionId(legacy[0].id);
            saveAiSessions(legacy.slice(0, 30))
              .then(() => {
                try {
                  localStorage.removeItem(LEGACY_AI_SESSIONS_STORAGE_KEY);
                } catch {
                  // ignore
                }
              })
              .catch(() => {});
          }
        }
        setAiSessionsLoaded(true);
      })
      .catch(() => {
        if (!mounted) return;
        const legacy = loadLegacyAiSessions();
        if (legacy.length > 0) {
          setAiSessions(legacy);
          setActiveAiSessionId(legacy[0].id);
        }
        setAiSessionsLoaded(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!aiSessionsLoaded) return;
    saveAiSessions(aiSessions.slice(0, 30)).catch(() => {});
  }, [aiSessions, aiSessionsLoaded]);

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

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", settings.theme);
  }, [settings.theme]);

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

  // Return Home cleanly (keeps workspace reset)
  const goHome = useCallback(() => {
    editorRefsMap.current.clear();
    setTabs([]);
    setActiveTabId(null);
    setPrimaryTabId(null);
    setSecondaryTabId(null);
    setActiveTool(null);
    setInspectorOpen(false);
    setConvertModalOpen(false);
    setAiDrawerOpen(false);
    setView("home");
  }, []);

  const updateTabDirty = useCallback((tabId: string, dirty: boolean) => {
    setTabs((prev) =>
      prev.map((tab) => (tab.id === tabId && tab.dirty !== dirty ? { ...tab, dirty } : tab))
    );
  }, []);

  const updateTabPageCount = useCallback((tabId: string, count: number) => {
    setTabs((prev) =>
      prev.map((tab) =>
        tab.id === tabId && tab.pdfPageCount !== count ? { ...tab, pdfPageCount: count } : tab
      )
    );
  }, []);

  // Keep latest tab ids in refs so callbacks stay crisp and avoid stale closures
  const tabsRef = useRef(tabs);
  const activeTabIdRef = useRef(activeTabId);
  const primaryTabIdRef = useRef(primaryTabId);
  const secondaryTabIdRef = useRef(secondaryTabId);
  tabsRef.current = tabs;
  activeTabIdRef.current = activeTabId;
  primaryTabIdRef.current = primaryTabId;
  secondaryTabIdRef.current = secondaryTabId;

  const openDocumentPath = useCallback(
    (path: string, mode: OpenDocMode = "replace") => {
      if (!path) return;
      const currentTabs = tabsRef.current;
      const existing = currentTabs.find((t) => t.doc.path === path);

      if (existing) {
        setAiHomeOpen(false);
        setView("workspace");
        addRecentFile(path);

        if (mode === "split") {
          const left = primaryTabIdRef.current ?? currentTabs[0]?.id ?? existing.id;
          if (left !== existing.id) {
            setPrimaryTabId(left);
            setSecondaryTabId(existing.id);
          }
          setActiveTabId(existing.id);
        } else if (secondaryTabIdRef.current) {
          if (existing.id === primaryTabIdRef.current || existing.id === secondaryTabIdRef.current) {
            setActiveTabId(existing.id);
          } else {
            if (activeTabIdRef.current === secondaryTabIdRef.current) {
              setSecondaryTabId(existing.id);
            } else {
              setPrimaryTabId(existing.id);
            }
            setActiveTabId(existing.id);
          }
        } else {
          setPrimaryTabId(existing.id);
          setActiveTabId(existing.id);
        }
        return;
      }

      const doc = toOpenDocument(path);
      addRecentFile(path);
      setAiHomeOpen(false);
      setView("workspace");

      if (mode === "new-tab" || mode === "split") {
        if (currentTabs.length >= MAX_TABS) {
          pushToast("info", t("toast_max_tabs_open", MAX_TABS));
          return;
        }
        const newTab: WorkspaceTab = {
          id: makeTabId(),
          doc,
          dirty: false,
          pdfPageCount: 0,
        };
        const prevPrimary = primaryTabIdRef.current ?? currentTabs[0]?.id ?? null;
        setTabs((prev) => [...prev, newTab]);
        setActiveTabId(newTab.id);

        if (prevPrimary === null) {
          setPrimaryTabId(newTab.id);
          setSecondaryTabId(null);
        } else if (mode === "split") {
          setPrimaryTabId(prevPrimary);
          setSecondaryTabId(newTab.id);
        } else if (secondaryTabIdRef.current) {
          // Already in split view: keep left pane intact, show new tab in right pane
          setSecondaryTabId(newTab.id);
        } else {
          setPrimaryTabId(newTab.id);
        }

        setActiveTool(null);
        setInspectorOpen(false);
        return;
      }

      // Replace mode
      if (currentTabs.length === 0) {
        const firstTab: WorkspaceTab = {
          id: makeTabId(),
          doc,
          dirty: false,
          pdfPageCount: 0,
        };
        setTabs([firstTab]);
        setPrimaryTabId(firstTab.id);
        setSecondaryTabId(null);
        setActiveTabId(firstTab.id);
      } else {
        const targetId = activeTabIdRef.current ?? currentTabs[0].id;
        editorRefsMap.current.delete(targetId);
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === targetId
              ? { ...tab, doc, dirty: false, pdfPageCount: 0 }
              : tab
          )
        );
        setActiveTabId(targetId);
      }

      setActiveTool(null);
      setInspectorOpen(false);
    },
    [addRecentFile, pushToast]
  );

  const selectTab = useCallback((id: string) => {
    const sec = secondaryTabIdRef.current;
    const pri = primaryTabIdRef.current;
    if (sec) {
      if (id === pri || id === sec) {
        setActiveTabId(id);
        return;
      }
      // 3rd or 4th tab clicked while in Split View: load it into whichever pane is currently focused
      if (activeTabIdRef.current === sec) {
        setSecondaryTabId(id);
      } else {
        setPrimaryTabId(id);
      }
      setActiveTabId(id);
      return;
    }
    setPrimaryTabId(id);
    setActiveTabId(id);
  }, []);

  const closeTab = useCallback(
    (id: string) => {
      editorRefsMap.current.delete(id);
      const remaining = tabsRef.current.filter((t) => t.id !== id);
      if (remaining.length === 0) {
        goHome();
        return;
      }
      setTabs(remaining);
      const pri = primaryTabIdRef.current;
      const sec = secondaryTabIdRef.current;
      const act = activeTabIdRef.current;

      let nextPri = pri === id ? null : pri;
      let nextSec = sec === id ? null : sec;

      if (!nextPri) {
        if (nextSec) {
          nextPri = nextSec;
          nextSec = null;
        } else {
          nextPri = remaining[0].id;
        }
      }
      if (nextSec && nextSec === nextPri) {
        nextSec = null;
      }

      setPrimaryTabId(nextPri);
      setSecondaryTabId(nextSec);

      if (act === id) {
        setActiveTabId(nextSec ?? nextPri ?? remaining[0].id);
      }
    },
    [goHome]
  );

  const pickSupportedFiles = useCallback(async (): Promise<string[]> => {
    const picked = await openDialog({
      multiple: true,
      filters: [
        {
          name: t("dialog_filter_supported"),
          extensions: [...ALL_SUPPORTED_EXTENSIONS],
        },
        { name: "PDF", extensions: ["pdf"] },
        {
          name: "Office",
          extensions: ["docx", "doc", "odt", "xlsx", "xls", "csv", "pptx", "ppt"],
        },
        { name: t("dialog_filter_text_web"), extensions: ["txt", "md", "html", "htm", "rtf"] },
        {
          name: t("dialog_filter_images"),
          extensions: ["png", "jpg", "jpeg", "webp", "bmp", "tif", "tiff", "gif"],
        },
      ],
    });
    if (!picked) return [];
    return Array.isArray(picked) ? picked : [picked];
  }, []);

  const handleOpenFilesWithMode = useCallback(
    async (mode: OpenDocMode) => {
      try {
        const list = await pickSupportedFiles();
        if (list.length === 0) return;
        if (mode === "new-tab" && list.length > 1) {
          const room = MAX_TABS - tabsRef.current.length;
          if (room <= 0) {
            pushToast("info", t("toast_max_tabs", MAX_TABS));
            return;
          }
          list.slice(0, room).forEach((p) => openDocumentPath(p, "new-tab"));
        } else {
          openDocumentPath(list[0], mode);
        }
      } catch (err) {
        pushToast("error", formatErrorMessage(err));
      }
    },
    [openDocumentPath, pickSupportedFiles, pushToast]
  );

  const handleToggleSplitView = useCallback(async () => {
    const currentTabs = tabsRef.current;
    if (secondaryTabIdRef.current !== null) {
      const keep = activeTabIdRef.current ?? primaryTabIdRef.current ?? currentTabs[0]?.id ?? null;
      setPrimaryTabId(keep);
      setSecondaryTabId(null);
      return;
    }

    if (currentTabs.length >= 2) {
      const pri = primaryTabIdRef.current ?? currentTabs[0].id;
      const other = currentTabs.find((t) => t.id !== pri);
      if (other) {
        setPrimaryTabId(pri);
        setSecondaryTabId(other.id);
        return;
      }
    }

    // Only 1 tab open: let user pick a 2nd document straight into the split pane!
    await handleOpenFilesWithMode("split");
  }, [handleOpenFilesWithMode]);

  // Draggable splitter between pane 1 and pane 2
  const handleStartSplitDrag = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = splitContainerRef.current;
    if (!container) return;

    const onMove = (ev: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = (ev.clientX - rect.left) / rect.width;
      setSplitRatio(Math.min(0.72, Math.max(0.28, ratio)));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, []);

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
          openDocumentPath(files[0], "replace");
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
              const mode: OpenDocMode = tabsRef.current.length > 0 ? "new-tab" : "replace";
              openDocumentPath(payload.paths[0], mode);
              if (payload.paths.length > 1) {
                pushToast("info", t("toast_opened_multi_hint", payload.paths[0]));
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

  const handleToggleTheme = useCallback(() => {
    const nextTheme: "dark" | "light" = settings.theme === "dark" ? "light" : "dark";
    persistSettings({ ...settings, theme: nextTheme });
  }, [persistSettings, settings]);

  const handleSelectTool = useCallback(
    (tool: ToolId) => {
      if (tool === "edit") {
        if (activeDoc?.kind === "pdf") {
          setConvertModalOpen(true);
          return;
        }
        if (activeDoc && activeDoc.kind !== "image") {
          pushToast("info", t("toast_editor_already_active"));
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
        handleOpenFilesWithMode("replace");
        return;
      }
      setActiveTool(tool);
      setInspectorOpen(true);
    },
    [handleOpenFilesWithMode]
  );

  const handleAiNewSession = useCallback(() => {
    const fresh: AiChatSession = {
      id: makeSessionId(),
      title: t("ai_new_conversation"),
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

      const sessionId = aiActiveSession?.id ?? makeSessionId();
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

      const currentEditorRef = activeTabId
        ? editorRefsMap.current.get(activeTabId) ?? null
        : null;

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
          const snap = currentEditorRef?.getSnapshot();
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
        setIsOnline(true);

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
          currentEditorRef?.applyRichTextHtml(res.updated_html);
        }
        if (res.updated_sheets) {
          currentEditorRef?.applySheets(res.updated_sheets);
        }
        if (res.updated_slides) {
          currentEditorRef?.applySlides(res.updated_slides);
        }
        if (res.did_save_doc) {
          currentEditorRef?.markSaved();
          pushToast("success", t("toast_ai_saved"));
        }
        if (res.open_file_path) {
          openDocumentPath(res.open_file_path, "new-tab");
        }
      } catch (err) {
        const errMsg = formatErrorMessage(err);
        if (!aiUsesLocalEndpoint) {
          const low = errMsg.toLowerCase();
          if (
            low.includes("network") ||
            low.includes("connect") ||
            low.includes("dns") ||
            low.includes("timed out") ||
            low.includes("timeout") ||
            low.includes("failed to send") ||
            low.includes("unreachable")
          ) {
            setIsOnline(false);
            void checkInternetConnectivity().then((ok) => setIsOnline(ok));
          }
        }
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
    [activeDoc, activeTabId, aiActive, aiActiveSession, aiSending, aiUsesLocalEndpoint, openDocumentPath, pdfPageCount, pushToast]
  );

  const handleAiActivationChange = useCallback(
    async (next: AppSettings, activated: boolean) => {
      await persistSettings(next);
      if (activated) {
        pushToast("success", t("toast_ai_activated"));
        if (!next.ai_tutorial_seen) {
          setAiTutorialOpen(true);
        }
      } else {
        setAiHomeOpen(false);
        setAiDrawerOpen(false);
        pushToast("info", t("toast_ai_deactivated"));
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

  const showToolRail = view === "workspace" || activeTool !== null;
  const showInspector = inspectorOpen && activeTool !== null;
  const showOpenButton = view === "workspace" || (aiActive && aiHomeOpen);
  const splitActive = view === "workspace" && secondaryTabId !== null && primaryTabId !== null;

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
        showOpenButton={showOpenButton}
        aiOffline={aiOffline}
        tabs={tabs}
        activeTabId={activeTabId}
        primaryTabId={primaryTabId}
        secondaryTabId={secondaryTabId}
        maxTabs={MAX_TABS}
        onGoHome={goHome}
        onSelectTab={selectTab}
        onCloseTab={closeTab}
        onOpenReplace={() => handleOpenFilesWithMode("replace")}
        onOpenInNewTab={() => handleOpenFilesWithMode("new-tab")}
        onToggleSplitView={handleToggleSplitView}
        onToggleTheme={handleToggleTheme}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Left AI Mini-Chat Drawer when a document is open and AI is active */}
        {view === "workspace" && activeDoc && aiActive && aiDrawerOpen && (
          <AiChatPanel
            mode="drawer"
            theme={settings.theme}
            aiOffline={aiOffline}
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
          {view === "home" || tabs.length === 0 ? (
            <WelcomeView
              theme={settings.theme}
              recentFiles={settings.recent_files}
              isDragOver={isDragOver}
              aiEnabled={aiActive}
              aiOffline={aiOffline}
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
              onOpenFiles={() => handleOpenFilesWithMode("replace")}
              onProcessFolder={() => {
                setActiveTool("batch_ocr");
                setInspectorOpen(true);
              }}
              onOpenRecent={(p) => openDocumentPath(p, "replace")}
              onRemoveRecent={removeRecentFile}
              onClearRecent={clearRecentFiles}
              onQuickAction={handleQuickAction}
            />
          ) : (
            <div
              ref={splitContainerRef}
              className="relative flex h-full w-full overflow-hidden"
            >
              {tabs.map((tab) => {
                const isPrimary = tab.id === primaryTabId;
                const isSecondary = splitActive && tab.id === secondaryTabId;
                const isVisible = isPrimary || isSecondary;
                const isFocused = tab.id === activeTabId;

                const paneStyle: React.CSSProperties = !isVisible
                  ? { display: "none" }
                  : splitActive
                  ? {
                      width: isPrimary
                        ? `calc(${(splitRatio * 100).toFixed(2)}% - 3px)`
                        : `calc(${((1 - splitRatio) * 100).toFixed(2)}% - 3px)`,
                      order: isPrimary ? 0 : 2,
                    }
                  : { width: "100%", order: 0 };

                return (
                  <div
                    key={tab.id}
                    style={paneStyle}
                    onMouseDown={() => {
                      if (tab.id !== activeTabId) {
                        setActiveTabId(tab.id);
                      }
                    }}
                    className={`relative h-full min-w-0 shrink-0 overflow-hidden ${
                      isSecondary ? "animate-split-in" : isVisible ? "animate-view-in" : ""
                    } ${
                      splitActive
                        ? isFocused
                          ? "ring-2 ring-inset ring-[var(--accent)]/60"
                          : "opacity-95 ring-1 ring-inset ring-[var(--glass-border)]"
                        : ""
                    }`}
                  >
                    {tab.doc.kind === "pdf" ? (
                      <PdfContinuousViewer
                        path={tab.doc.path}
                        bookView={settings.book_view}
                        inspectorOpen={showInspector}
                        onBookViewChange={(enabled) =>
                          persistSettings({ ...settings, book_view: enabled })
                        }
                        onRequestEdit={() => {
                          setActiveTabId(tab.id);
                          setConvertModalOpen(true);
                        }}
                        onRequestUnlock={() => {
                          setActiveTabId(tab.id);
                          setActiveTool("security");
                          setInspectorOpen(true);
                        }}
                        onToggleInspector={() => {
                          setActiveTabId(tab.id);
                          if (showInspector) {
                            setInspectorOpen(false);
                          } else {
                            setActiveTool(activeTool || "ocr");
                            setInspectorOpen(true);
                          }
                        }}
                        onPageCountChange={(cnt) => updateTabPageCount(tab.id, cnt)}
                      />
                    ) : tab.doc.kind === "image" ? (
                      <ImageWorkspaceViewer
                        path={tab.doc.path}
                        ocrMode={settings.ocr_mode}
                        ocrLang={settings.ocr_lang || "latin"}
                        ocrModelVersion={settings.ocr_model_version || "auto"}
                        ocrLayoutMode={settings.ocr_layout_mode || "auto"}
                        gpuMode={settings.gpu_mode}
                        isActivePane={isFocused}
                        onDirtyChange={(d) => updateTabDirty(tab.id, d)}
                        onSavedPath={(savedPath) => {
                          if (savedPath && savedPath !== tab.doc.path) {
                            openDocumentPath(savedPath, "new-tab");
                          }
                        }}
                        onOpenNewTab={(pdfPath) => openDocumentPath(pdfPath, "new-tab")}
                        onToast={pushToast}
                      />
                    ) : (
                      <DirectSheetEditor
                        ref={(inst) => {
                          if (inst) editorRefsMap.current.set(tab.id, inst);
                          else editorRefsMap.current.delete(tab.id);
                        }}
                        path={tab.doc.path}
                        isFocusedPane={isFocused}
                        onDirtyChange={(d) => updateTabDirty(tab.id, d)}
                        onDocumentSaved={(savedPath) => {
                          if (savedPath && savedPath !== tab.doc.path) {
                            openDocumentPath(savedPath, "new-tab");
                          }
                        }}
                        onExportedPdf={(pdfPath) => openDocumentPath(pdfPath, "new-tab")}
                        onToast={pushToast}
                      />
                    )}
                  </div>
                );
              })}

              {/* Draggable Glass Splitter for Split View */}
              {splitActive && (
                <div
                  role="separator"
                  aria-orientation="vertical"
                  onMouseDown={handleStartSplitDrag}
                  title={t("split_resize_tooltip")}
                  style={{ order: 1 }}
                  className="group relative z-20 flex w-[6px] shrink-0 cursor-col-resize items-center justify-center bg-[var(--glass-border)] transition-colors hover:bg-[var(--accent)]/60"
                >
                  <div className="h-10 w-[2px] rounded-full bg-[var(--glass-border-strong)] transition-colors group-hover:bg-white" />
                </div>
              )}
            </div>
          )}

          {/* Bottom-left Stag AI Launcher when document is open & drawer is closed */}
          {view === "workspace" && activeDoc && aiActive && !aiDrawerOpen && (
            <button
              type="button"
              onClick={() => setAiDrawerOpen(true)}
              data-tip={
                aiOffline
                  ? t("offline_ai_assistant_tooltip")
                  : t("ai_open_drawer_tooltip")
              }
              data-tip-side="right"
              aria-label={
                aiOffline
                  ? t("offline_ai_assistant_tooltip")
                  : t("ai_open_drawer_tooltip")
              }
              className={`ai-stag-btn glass-elevated absolute bottom-4 left-4 z-30 flex h-12 w-12 cursor-pointer items-center justify-center rounded-2xl border shadow-[var(--shadow-glass)] ${
                aiOffline ? "border-amber-500/55" : "border-emerald-500/45"
              }`}
            >
              <img
                src={settings.theme === "dark" ? "/assets/logo_dark.png" : "/assets/logo_light.png"}
                alt="RAlvah IA"
                className="h-8 w-8 object-contain"
                draggable={false}
              />
              {aiOffline ? (
                <span
                  className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-amber-500 text-white shadow-sm ring-2 ring-[var(--glass-elevated)]"
                  title={t("offline_tooltip_short")}
                >
                  <WifiOff className="h-3 w-3" />
                </span>
              ) : (
                <span
                  className="absolute -right-1 -top-1 rounded-full px-1 py-0.5 text-[8.5px] font-bold leading-none text-white shadow-sm"
                  style={{ background: "#10b981" }}
                >
                  {t("ai_badge_short")}
                </span>
              )}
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
            onOpenDocument={(p) => openDocumentPath(p, tabsRef.current.length > 0 ? "new-tab" : "replace")}
            onOpenConvertModal={() => setConvertModalOpen(true)}
            onToast={pushToast}
          />
        )}

        {/* Right Glass Tool Rail */}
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
            pushToast("success", t("toast_doc_converted"));
            openDocumentPath(convertedPath, "new-tab");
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
          pushToast("success", t("toast_settings_saved"));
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
