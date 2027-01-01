import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { open as openDialog, save } from "@tauri-apps/plugin-dialog";
import { readFile } from "@tauri-apps/plugin-fs";
import { EditorContent, useEditor } from "@tiptap/react";
import { Extension, Node, mergeAttributes } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import TextStyle from "@tiptap/extension-text-style";
import Color from "@tiptap/extension-color";
import FontFamily from "@tiptap/extension-font-family";
import Highlight from "@tiptap/extension-highlight";
import Image from "@tiptap/extension-image";
import HorizontalRule from "@tiptap/extension-horizontal-rule";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";
import {
  AlertTriangle,
  FileDown,
  Loader2,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
  Save,
  SaveAll,
  SeparatorHorizontal,
  Trash2,
  X,
} from "lucide-react";
import {
  AlignCenterIcon,
  AlignJustifyIcon,
  AlignLeftIcon,
  AlignRightIcon,
  BoldIcon,
  BulletListIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  HighlightColorIcon,
  ImageInsertIcon,
  ItalicIcon,
  OrderedListIcon,
  ParagraphIcon,
  RedoIcon,
  TableGridIcon,
  TextColorIcon,
  UnderlineIcon,
  UndoIcon,
} from "./icons/EditorIcons";
import {
  htmlToPdf,
  loadEditableDocument,
  officeToPdf,
  saveEditableDocument,
  type EditableDocument,
  type PageLayoutMeta,
  type SheetData,
  type SlideData,
} from "../lib/api";
import {
  colIndexToLetter,
  formatErrorMessage,
  getFileExtension,
  replaceExtension,
} from "../lib/types";
import { t } from "../i18n";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    fontSize: {
      setFontSize: (size: string) => ReturnType;
      unsetFontSize: () => ReturnType;
    };
  }
}

const FontSize = TextStyle.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      fontSize: {
        default: null,
        parseHTML: (element) => element.style.fontSize || null,
        renderHTML: (attributes) => {
          if (!attributes.fontSize) return {};
          return { style: `font-size: ${attributes.fontSize}` };
        },
      },
    };
  },
  addCommands() {
    return {
      ...this.parent?.(),
      setFontSize:
        (size: string) =>
        ({ chain }) =>
          chain().setMark("textStyle", { fontSize: size }).run(),
      unsetFontSize:
        () =>
        ({ chain }) =>
          chain()
            .setMark("textStyle", { fontSize: null })
            .removeEmptyTextStyle()
            .run(),
    };
  },
});

const StyledTable = Table.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      borderStyle: {
        default: "grid",
        parseHTML: (element) => element.getAttribute("data-border-style") || "grid",
        renderHTML: (attributes) => ({
          "data-border-style": attributes.borderStyle || "grid",
        }),
      },
      borderColor: {
        default: "#CBD5E1",
        parseHTML: (element) =>
          element.getAttribute("data-border-color") ||
          element.style.getPropertyValue("--tbl-border") ||
          "#CBD5E1",
        renderHTML: (attributes) => {
          const color = attributes.borderColor || "#CBD5E1";
          return {
            "data-border-color": color,
            style: `--tbl-border: ${color};`,
          };
        },
      },
    };
  },
});

const StyledTableCell = TableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      colspan: {
        default: 1,
        parseHTML: (element) => {
          const val = element.getAttribute("colspan");
          return val ? parseInt(val, 10) || 1 : 1;
        },
        renderHTML: (attributes) =>
          attributes.colspan && attributes.colspan > 1
            ? { colspan: attributes.colspan }
            : {},
      },
      rowspan: {
        default: 1,
        parseHTML: (element) => {
          const val = element.getAttribute("rowspan");
          return val ? parseInt(val, 10) || 1 : 1;
        },
        renderHTML: (attributes) =>
          attributes.rowspan && attributes.rowspan > 1
            ? { rowspan: attributes.rowspan }
            : {},
      },
      width: {
        default: null,
        parseHTML: (element) => element.style.width || element.getAttribute("width") || null,
        renderHTML: (attributes) => {
          if (!attributes.width) return {};
          return { style: `width: ${attributes.width}` };
        },
      },
      backgroundColor: {
        default: null,
        parseHTML: (element) =>
          element.style.backgroundColor ||
          element.getAttribute("data-background-color") ||
          null,
        renderHTML: (attributes) => {
          if (!attributes.backgroundColor) return {};
          return { style: `background-color: ${attributes.backgroundColor}` };
        },
      },
      textAlign: {
        default: null,
        parseHTML: (element) => element.style.textAlign || null,
        renderHTML: (attributes) => {
          if (!attributes.textAlign) return {};
          return { style: `text-align: ${attributes.textAlign}` };
        },
      },
      verticalAlign: {
        default: null,
        parseHTML: (element) => element.style.verticalAlign || null,
        renderHTML: (attributes) => {
          if (!attributes.verticalAlign) return {};
          return { style: `vertical-align: ${attributes.verticalAlign}` };
        },
      },
    };
  },
});

const StyledTableHeader = TableHeader.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      colspan: {
        default: 1,
        parseHTML: (element) => {
          const val = element.getAttribute("colspan");
          return val ? parseInt(val, 10) || 1 : 1;
        },
        renderHTML: (attributes) =>
          attributes.colspan && attributes.colspan > 1
            ? { colspan: attributes.colspan }
            : {},
      },
      rowspan: {
        default: 1,
        parseHTML: (element) => {
          const val = element.getAttribute("rowspan");
          return val ? parseInt(val, 10) || 1 : 1;
        },
        renderHTML: (attributes) =>
          attributes.rowspan && attributes.rowspan > 1
            ? { rowspan: attributes.rowspan }
            : {},
      },
      width: {
        default: null,
        parseHTML: (element) => element.style.width || element.getAttribute("width") || null,
        renderHTML: (attributes) => {
          if (!attributes.width) return {};
          return { style: `width: ${attributes.width}` };
        },
      },
      backgroundColor: {
        default: null,
        parseHTML: (element) =>
          element.style.backgroundColor ||
          element.getAttribute("data-background-color") ||
          null,
        renderHTML: (attributes) => {
          if (!attributes.backgroundColor) return {};
          return { style: `background-color: ${attributes.backgroundColor}` };
        },
      },
      textAlign: {
        default: null,
        parseHTML: (element) => element.style.textAlign || null,
        renderHTML: (attributes) => {
          if (!attributes.textAlign) return {};
          return { style: `text-align: ${attributes.textAlign}` };
        },
      },
    };
  },
});

const BlockStyleExtension = Extension.create({
  name: "blockStyle",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading"],
        attributes: {
          marginLeft: {
            default: null,
            parseHTML: (el) => el.style.marginLeft || null,
            renderHTML: (attrs) =>
              attrs.marginLeft ? { style: `margin-left: ${attrs.marginLeft}` } : {},
          },
          marginTop: {
            default: null,
            parseHTML: (el) => el.style.marginTop || null,
            renderHTML: (attrs) =>
              attrs.marginTop ? { style: `margin-top: ${attrs.marginTop}` } : {},
          },
          marginBottom: {
            default: null,
            parseHTML: (el) => el.style.marginBottom || null,
            renderHTML: (attrs) =>
              attrs.marginBottom ? { style: `margin-bottom: ${attrs.marginBottom}` } : {},
          },
          lineHeight: {
            default: null,
            parseHTML: (el) => el.style.lineHeight || null,
            renderHTML: (attrs) =>
              attrs.lineHeight ? { style: `line-height: ${attrs.lineHeight}` } : {},
          },
          backgroundColor: {
            default: null,
            parseHTML: (el) => el.style.backgroundColor || null,
            renderHTML: (attrs) =>
              attrs.backgroundColor
                ? { style: `background-color: ${attrs.backgroundColor}` }
                : {},
          },
        },
      },
    ];
  },
});

const StyledImage = Image.extend({
  draggable: true,
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (el) => el.getAttribute("width") || el.style.width || null,
        renderHTML: (attrs) =>
          attrs.width ? { style: `width: ${attrs.width}; max-width: 100%; height: auto;` } : {},
      },
      dataPdfWPt: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-pdf-w-pt") || null,
        renderHTML: (attrs) =>
          attrs.dataPdfWPt ? { "data-pdf-w-pt": attrs.dataPdfWPt } : {},
      },
      dataPdfHPt: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-pdf-h-pt") || null,
        renderHTML: (attrs) =>
          attrs.dataPdfHPt ? { "data-pdf-h-pt": attrs.dataPdfHPt } : {},
      },
    };
  },
});

const CalloutBox = Node.create({
  name: "calloutBox",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return {
      backgroundColor: {
        default: "#EFF6FF",
        parseHTML: (el) => el.style.backgroundColor || "#EFF6FF",
      },
      border: {
        default: "1pt solid #93C5FD",
        parseHTML: (el) => el.style.border || "none",
      },
      padding: {
        default: "8pt 12pt",
        parseHTML: (el) => el.style.padding || "8pt 12pt",
      },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-callout="true"]' }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const styles = [
      `background-color: ${node.attrs.backgroundColor || "transparent"}`,
      `border: ${node.attrs.border || "none"}`,
      `padding: ${node.attrs.padding || "8pt 12pt"}`,
      "border-radius: 4pt",
    ].join("; ");
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-callout": "true", style: styles }),
      0,
    ];
  },
});

const PageBreakRule = HorizontalRule.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      "data-page-break": {
        default: null,
        parseHTML: (element) => element.getAttribute("data-page-break"),
        renderHTML: (attributes) =>
          attributes["data-page-break"]
            ? { "data-page-break": attributes["data-page-break"] }
            : {},
      },
    };
  },
});

const FONT_FAMILIES = [
  { label: "Inter", value: "Inter, system-ui, sans-serif" },
  { label: "Arial", value: "Arial, Helvetica, sans-serif" },
  { label: "Calibri", value: "Calibri, Candara, sans-serif" },
  { label: "Georgia", value: "Georgia, serif" },
  { label: "Times New Roman", value: "'Times New Roman', Times, serif" },
  { label: "Courier New", value: "'Courier New', Courier, monospace" },
  { label: "Verdana", value: "Verdana, Geneva, sans-serif" },
];

const FONT_SIZES = [
  "9pt",
  "10pt",
  "11pt",
  "12pt",
  "14pt",
  "16pt",
  "18pt",
  "20pt",
  "24pt",
  "28pt",
  "36pt",
];

const DEFAULT_PAGE_META: PageLayoutMeta = {
  width_pt: 595.28,
  height_pt: 841.89,
  margin_top_pt: 56.7,
  margin_right_pt: 56.7,
  margin_bottom_pt: 56.7,
  margin_left_pt: 56.7,
};

const PAGE_PRESETS = [
  { id: "a4", labelKey: "page_a4", w: 595.28, h: 841.89 },
  { id: "letter", labelKey: "page_letter", w: 612, h: 792 },
  { id: "legal", labelKey: "page_legal", w: 612, h: 1008 },
  { id: "a3", labelKey: "page_a3", w: 841.89, h: 1190.55 },
] as const;

function detectPagePreset(meta: PageLayoutMeta): string {
  const shortSide = Math.min(meta.width_pt, meta.height_pt);
  const longSide = Math.max(meta.width_pt, meta.height_pt);
  for (const p of PAGE_PRESETS) {
    if (Math.abs(shortSide - p.w) <= 8 && Math.abs(longSide - p.h) <= 8) {
      return p.id;
    }
  }
  return "custom";
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(""));
}

function imageMimeFromPath(filePath: string): string {
  const ext = getFileExtension(filePath);
  switch (ext) {
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "bmp":
      return "image/bmp";
    default:
      return "image/png";
  }
}

export interface DirectSheetEditorHandle {
  getSnapshot: () => EditableDocument | null;
  applyRichTextHtml: (html: string) => void;
  applySheets: (sheets: SheetData[]) => void;
  applySlides: (slides: SlideData[]) => void;
  markSaved: () => void;
}

interface DirectSheetEditorProps {
  path: string;
  isFocusedPane?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onDocumentSaved?: (savedPath: string) => void;
  onExportedPdf?: (pdfPath: string) => void;
  onToast: (type: "success" | "error" | "info", message: string) => void;
}

const DirectSheetEditor = forwardRef<DirectSheetEditorHandle, DirectSheetEditorProps>(function DirectSheetEditor({
  path,
  isFocusedPane = true,
  onDirtyChange,
  onDocumentSaved,
  onExportedPdf,
  onToast,
}, ref) {
  const [doc, setDoc] = useState<EditableDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  // Rich-text toolbar live swatch state
  const [textColor, setTextColor] = useState("#111827");
  const [highlightColor, setHighlightColor] = useState("#fef08a");
  const [, setToolbarTick] = useState(0);

  // Spreadsheet state
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [activeCell, setActiveCell] = useState<{ row: number; col: number }>({
    row: 0,
    col: 0,
  });

  // Presentation state
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);

  // Keep latest doc and callbacks in refs to avoid reload loops when parent re-renders
  const docRef = useRef<EditableDocument | null>(null);
  const dirtyRef = useRef(false);
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);
  const paperRef = useRef<HTMLDivElement | null>(null);
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;

  const markDirty = useCallback((next: boolean) => {
    dirtyRef.current = next;
    setDirty(next);
    onDirtyChangeRef.current?.(next);
  }, []);

  // Full-fidelity TipTap editor instance for RichText mode
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        horizontalRule: false,
      }),
      PageBreakRule,
      Underline,
      FontSize,
      Color,
      FontFamily,
      Highlight.configure({
        multicolor: true,
      }),
      StyledImage.configure({
        allowBase64: true,
      }),
      BlockStyleExtension,
      CalloutBox,
      TextAlign.configure({
        types: ["heading", "paragraph"],
      }),
      StyledTable.configure({
        resizable: true,
      }),
      TableRow,
      StyledTableHeader,
      StyledTableCell,
    ],
    content: "<p></p>",
    onSelectionUpdate: () => {
      setToolbarTick((t) => t + 1);
    },
    onTransaction: () => {
      setToolbarTick((t) => t + 1);
    },
    onUpdate: ({ editor: ed }) => {
      const current = docRef.current;
      if (!current || current.kind !== "rich_text") return;
      const updated: EditableDocument = {
        ...current,
        html: ed.getHTML(),
        plain_text: ed.getText(),
      };
      docRef.current = updated;
      markDirty(true);
    },
  });

  // Load editable document whenever path changes
  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setErrorMsg(null);
      markDirty(false);
      setActiveSheetIdx(0);
      setActiveCell({ row: 0, col: 0 });
      setActiveSlideIdx(0);

      try {
        const loaded = await loadEditableDocument(path);
        if (cancelled) return;

        docRef.current = loaded;
        setDoc(loaded);

        if (loaded.kind === "rich_text" && editor) {
          editor.commands.setContent(loaded.html || "<p></p>", false);
        }
      } catch (err) {
        if (cancelled) return;
        setErrorMsg(formatErrorMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [editor, markDirty, path]);

  // Sync TipTap content if editor mounts right after doc loads
  useEffect(() => {
    if (editor && doc?.kind === "rich_text" && !dirtyRef.current) {
      if (editor.getHTML() !== doc.html) {
        editor.commands.setContent(doc.html || "<p></p>", false);
      }
    }
  }, [doc, editor]);

  const buildCurrentDoc = useCallback((): EditableDocument | null => {
    const current = docRef.current;
    if (!current) return null;
    if (current.kind === "rich_text" && editor) {
      return {
        ...current,
        html: editor.getHTML(),
        plain_text: editor.getText(),
      };
    }
    return current;
  }, [editor]);

  useImperativeHandle(
    ref,
    () => ({
      getSnapshot: () => buildCurrentDoc(),
      applyRichTextHtml: (html: string) => {
        const current = docRef.current;
        if (!current || current.kind !== "rich_text") return;
        if (editor) {
          editor.commands.setContent(html || "<p></p>", true);
          const updated: EditableDocument = {
            ...current,
            html: editor.getHTML(),
            plain_text: editor.getText(),
          };
          docRef.current = updated;
          setDoc(updated);
          markDirty(true);
        } else {
          const updated: EditableDocument = { ...current, html };
          docRef.current = updated;
          setDoc(updated);
          markDirty(true);
        }
      },
      applySheets: (sheets: SheetData[]) => {
        const current = docRef.current;
        if (!current || current.kind !== "spreadsheet") return;
        const updated: EditableDocument = { ...current, sheets };
        docRef.current = updated;
        setDoc(updated);
        markDirty(true);
      },
      applySlides: (slides: SlideData[]) => {
        const current = docRef.current;
        if (!current || current.kind !== "presentation") return;
        const updated: EditableDocument = { ...current, slides };
        docRef.current = updated;
        setDoc(updated);
        markDirty(true);
      },
      markSaved: () => markDirty(false),
    }),
    [buildCurrentDoc, editor, markDirty]
  );

  const handleSave = useCallback(
    async (targetPath?: string) => {
      const payload = buildCurrentDoc();
      if (!payload) return;
      const dest = targetPath || path;
      setSaving(true);
      try {
        const savedPath = await saveEditableDocument(dest, payload);
        docRef.current = payload;
        setDoc(payload);
        markDirty(false);
        onDocumentSaved?.(savedPath);
        onToast("success", t("saved_successfully"));
      } catch (err) {
        onToast("error", t("editor_save_error", formatErrorMessage(err)));
      } finally {
        setSaving(false);
      }
    },
    [buildCurrentDoc, markDirty, onDocumentSaved, onToast, path]
  );

  const handleSaveAs = useCallback(async () => {
    const ext = getFileExtension(path) || "docx";
    const picked = await save({
      defaultPath: path,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (picked) {
      await handleSave(picked);
    }
  }, [handleSave, path]);

  const handleExportPdf = useCallback(async () => {
    const payload = buildCurrentDoc();
    if (!payload) return;
    const defaultPdf = replaceExtension(path, "pdf");
    const picked = await save({
      defaultPath: defaultPdf,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (!picked) return;

    setExporting(true);
    try {
      if (dirtyRef.current) {
        await saveEditableDocument(path, payload);
        markDirty(false);
      }
      const ext = getFileExtension(path);
      const outPath =
        ext === "html" || ext === "htm"
          ? await htmlToPdf(path, picked)
          : await officeToPdf(path, picked);
      onToast("success", t("editor_pdf_exported", outPath));
      onExportedPdf?.(outPath);
    } catch (err) {
      onToast("error", t("editor_pdf_export_error", formatErrorMessage(err)));
    } finally {
      setExporting(false);
    }
  }, [buildCurrentDoc, markDirty, onExportedPdf, onToast, path]);

  const handleInsertImage = useCallback(async () => {
    if (!editor) return;
    try {
      const picked = await openDialog({
        multiple: false,
        filters: [
          {
            name: t("dialog_filter_images"),
            extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"],
          },
        ],
      });
      if (!picked || Array.isArray(picked)) return;
      const bytes = await readFile(picked);
      const mime = imageMimeFromPath(picked);
      const dataUrl = `data:${mime};base64,${bytesToBase64(bytes)}`;
      editor.chain().focus().setImage({ src: dataUrl }).run();
      onToast("info", t("editor_img_inserted"));
    } catch (err) {
      onToast("error", t("editor_img_insert_error", formatErrorMessage(err)));
    }
  }, [editor, onToast]);

  // Global Ctrl+S shortcut (scoped to focused pane in Split View)
  useEffect(() => {
    if (!isFocusedPane) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSave, isFocusedPane]);

  // Smooth edge auto-scroll when dragging images (or selections) near top/bottom of the paper viewport
  useEffect(() => {
    const EDGE_PX = 110;
    const MAX_SPEED_PX = 20;
    let rafId: number | null = null;
    let active = false;
    let pointerDrag = false;
    let lastClientY: number | null = null;

    const stop = () => {
      active = false;
      pointerDrag = false;
      lastClientY = null;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const tick = () => {
      if (!active || lastClientY === null) {
        rafId = null;
        return;
      }
      const el = sheetScrollRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        const y = lastClientY;
        let delta = 0;
        if (y > rect.bottom - EDGE_PX) {
          const strength = Math.min(1.5, Math.max(0, (y - (rect.bottom - EDGE_PX)) / EDGE_PX));
          delta = strength * MAX_SPEED_PX;
        } else if (y < rect.top + EDGE_PX) {
          const strength = Math.min(1.5, Math.max(0, (rect.top + EDGE_PX - y) / EDGE_PX));
          delta = -strength * MAX_SPEED_PX;
        }
        if (Math.abs(delta) > 0.25) {
          el.scrollTop += delta;
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    const ensureLoop = () => {
      if (rafId === null) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const onDragStart = (e: DragEvent) => {
      const target = e.target as HTMLElement | null;
      const el = sheetScrollRef.current;
      if (!el || (target && !el.contains(target))) return;
      active = true;
      lastClientY = e.clientY;
      ensureLoop();
    };

    const onDragOver = (e: DragEvent) => {
      if (!active && !e.dataTransfer?.types?.length) return;
      const el = sheetScrollRef.current;
      if (!el) return;
      // Passive observation only: do NOT call e.preventDefault() so ProseMirror keeps its drop cursor!
      if (!active) {
        active = true;
      }
      lastClientY = e.clientY;
      ensureLoop();
    };

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const el = sheetScrollRef.current;
      if (!el || !target) return;
      if (target.tagName === "IMG" && el.contains(target)) {
        pointerDrag = true;
        active = true;
        lastClientY = e.clientY;
        ensureLoop();
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!pointerDrag) return;
      lastClientY = e.clientY;
      ensureLoop();
    };

    window.addEventListener("dragstart", onDragStart, true);
    window.addEventListener("dragover", onDragOver, true);
    window.addEventListener("dragend", stop, true);
    window.addEventListener("drop", stop, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", stop, true);
    window.addEventListener("pointercancel", stop, true);
    window.addEventListener("blur", stop);

    return () => {
      stop();
      window.removeEventListener("dragstart", onDragStart, true);
      window.removeEventListener("dragover", onDragOver, true);
      window.removeEventListener("dragend", stop, true);
      window.removeEventListener("drop", stop, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", stop, true);
      window.removeEventListener("pointercancel", stop, true);
      window.removeEventListener("blur", stop);
    };
  }, []);

  // Rich-text page metrics (exact 96 DPI representation of original page format & margins)
  const effectiveMeta: PageLayoutMeta =
    doc?.kind === "rich_text" && doc.page_meta ? doc.page_meta : DEFAULT_PAGE_META;
  const pageW = Math.min(1800, Math.max(320, Math.round((effectiveMeta.width_pt * 96) / 72)));
  const pageH = Math.min(2400, Math.max(360, Math.round((effectiveMeta.height_pt * 96) / 72)));
  const padT = Math.min(192, Math.max(12, Math.round((effectiveMeta.margin_top_pt * 96) / 72)));
  const padR = Math.min(192, Math.max(12, Math.round((effectiveMeta.margin_right_pt * 96) / 72)));
  const padB = Math.min(192, Math.max(12, Math.round((effectiveMeta.margin_bottom_pt * 96) / 72)));
  const padL = Math.min(192, Math.max(12, Math.round((effectiveMeta.margin_left_pt * 96) / 72)));
  const contentH = Math.max(180, pageH - padT - padB);
  const isLandscape = effectiveMeta.width_pt > effectiveMeta.height_pt;
  const activePreset = detectPagePreset(effectiveMeta);

  const updatePageMeta = useCallback(
    (patch: Partial<PageLayoutMeta>) => {
      const current = docRef.current;
      if (!current || current.kind !== "rich_text") return;
      const base = current.page_meta ?? DEFAULT_PAGE_META;
      const nextMeta: PageLayoutMeta = { ...base, ...patch };
      const updated: EditableDocument = { ...current, page_meta: nextMeta };
      docRef.current = updated;
      setDoc(updated);
      markDirty(true);
    },
    [markDirty]
  );

  // Deterministic per-page height sync so short pages (e.g. 6-row table) always keep full original sheet height
  useEffect(() => {
    if (!doc || doc.kind !== "rich_text" || !editor) return;
    let rafId: number | null = null;
    let timerId: number | null = null;
    let syncing = false;

    const runSync = () => {
      if (syncing) return;
      const paperEl = paperRef.current;
      const pm = paperEl?.querySelector(".ProseMirror") as HTMLElement | null;
      if (!pm) return;
      syncing = true;
      try {
        const hrs = Array.from(
          pm.querySelectorAll('hr[data-page-break="true"]')
        ) as HTMLElement[];

        // Pass 1: zero out dynamic spacing so natural section heights measure accurately
        for (const hr of hrs) {
          hr.style.marginTop = "0px";
          hr.style.marginBottom = "0px";
        }
        pm.style.paddingBottom = "0px";

        const pmTop = pm.getBoundingClientRect().top;
        const hrMargins: Array<{ top: number; bottom: number }> = [];

        for (let i = 0; i < hrs.length; i++) {
          const hr = hrs[i];
          const firstEl = (
            i === 0 ? pm.firstElementChild : hrs[i - 1].nextElementSibling
          ) as HTMLElement | null;
          const prevEl = hr.previousElementSibling as HTMLElement | null;
          const isPrevHr = prevEl ? prevEl.matches('hr[data-page-break="true"]') : false;
          const isFirstHr = firstEl ? firstEl.matches('hr[data-page-break="true"]') : false;
          const sectionStart =
            firstEl && !isFirstHr
              ? firstEl.getBoundingClientRect().top
              : i === 0
              ? pmTop
              : hrs[i - 1].getBoundingClientRect().bottom;
          const naturalEnd =
            prevEl && !isPrevHr ? prevEl.getBoundingClientRect().bottom : sectionStart;
          const pureContentH = Math.max(0, naturalEnd - sectionStart);
          const pagesSpanned = Math.max(1, Math.ceil((pureContentH - 2) / contentH));
          const extraPush = Math.max(0, pagesSpanned * contentH - pureContentH);
          hrMargins.push({
            top: Math.round(extraPush + padB),
            bottom: Math.round(padT),
          });
        }

        const lastFirstEl = (
          hrs.length === 0
            ? pm.firstElementChild
            : hrs[hrs.length - 1].nextElementSibling
        ) as HTMLElement | null;
        const lastEl = pm.lastElementChild as HTMLElement | null;
        const lastStart =
          lastFirstEl && !lastFirstEl.matches('hr[data-page-break="true"]')
            ? lastFirstEl.getBoundingClientRect().top
            : hrs.length === 0
            ? pmTop
            : hrs[hrs.length - 1].getBoundingClientRect().bottom;
        const lastBottom =
          lastEl && !lastEl.matches('hr[data-page-break="true"]')
            ? lastEl.getBoundingClientRect().bottom
            : lastStart;
        const usedLast = Math.max(0, lastBottom - lastStart);
        const pagesSpannedLast = Math.max(1, Math.ceil((usedLast - 2) / contentH));
        const extraBottom = Math.max(0, pagesSpannedLast * contentH - usedLast);

        // Pass 2: apply all computed margins & bottom filler atomically
        for (let i = 0; i < hrs.length; i++) {
          hrs[i].style.marginTop = `${hrMargins[i].top}px`;
          hrs[i].style.marginBottom = `${hrMargins[i].bottom}px`;
        }
        pm.style.paddingBottom = `${Math.round(extraBottom)}px`;
      } finally {
        syncing = false;
      }
    };

    const scheduleSync = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(runSync);
    };

    scheduleSync();
    timerId = window.setTimeout(scheduleSync, 360);

    editor.on("update", scheduleSync);
    window.addEventListener("resize", scheduleSync);
    const paperEl = paperRef.current;
    const onTransitionEnd = (ev: TransitionEvent) => {
      if (ev.propertyName === "width" || ev.propertyName === "padding") {
        scheduleSync();
      }
    };
    paperEl?.addEventListener("transitionend", onTransitionEnd);

    const imgs = paperEl ? Array.from(paperEl.querySelectorAll("img")) : [];
    for (const img of imgs) {
      if (!img.complete) {
        img.addEventListener("load", scheduleSync, { once: true });
      }
    }

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (timerId !== null) window.clearTimeout(timerId);
      editor.off("update", scheduleSync);
      window.removeEventListener("resize", scheduleSync);
      paperEl?.removeEventListener("transitionend", onTransitionEnd);
      for (const img of imgs) {
        img.removeEventListener("load", scheduleSync);
      }
    };
  }, [contentH, doc, editor, padB, padT, pageH, pageW]);

  // Spreadsheet mutation helpers
  const activeSheet: SheetData | null = useMemo(() => {
    if (!doc || doc.kind !== "spreadsheet") return null;
    return doc.sheets[activeSheetIdx] || doc.sheets[0] || null;
  }, [activeSheetIdx, doc]);

  const updateSheetCell = (rowIdx: number, colIdx: number, value: string) => {
    if (!doc || doc.kind !== "spreadsheet") return;
    const sheets = doc.sheets.map((s, si) => {
      if (si !== activeSheetIdx) return s;
      const rows = s.rows.map((r, ri) => {
        if (ri !== rowIdx) return r;
        const nextRow = [...r];
        while (nextRow.length <= colIdx) nextRow.push("");
        nextRow[colIdx] = value;
        return nextRow;
      });
      return { ...s, rows };
    });
    const nextDoc: EditableDocument = { ...doc, sheets };
    docRef.current = nextDoc;
    setDoc(nextDoc);
    markDirty(true);
  };

  const addSheetRow = () => {
    if (!doc || doc.kind !== "spreadsheet" || !activeSheet) return;
    const cols = Math.max(1, activeSheet.rows[0]?.length || 5);
    const sheets = doc.sheets.map((s, si) =>
      si === activeSheetIdx ? { ...s, rows: [...s.rows, Array(cols).fill("")] } : s
    );
    const nextDoc: EditableDocument = { ...doc, sheets };
    docRef.current = nextDoc;
    setDoc(nextDoc);
    markDirty(true);
  };

  const addSheetCol = () => {
    if (!doc || doc.kind !== "spreadsheet") return;
    const sheets = doc.sheets.map((s, si) => {
      if (si !== activeSheetIdx) return s;
      const rows = s.rows.length > 0 ? s.rows.map((r) => [...r, ""]) : [[""]];
      return { ...s, rows };
    });
    const nextDoc: EditableDocument = { ...doc, sheets };
    docRef.current = nextDoc;
    setDoc(nextDoc);
    markDirty(true);
  };

  const deleteActiveSheetRow = () => {
    if (!doc || doc.kind !== "spreadsheet" || !activeSheet) return;
    if (activeSheet.rows.length <= 1) return;
    const sheets = doc.sheets.map((s, si) =>
      si === activeSheetIdx
        ? { ...s, rows: s.rows.filter((_, ri) => ri !== activeCell.row) }
        : s
    );
    const nextDoc: EditableDocument = { ...doc, sheets };
    docRef.current = nextDoc;
    setDoc(nextDoc);
    setActiveCell((c) => ({
      ...c,
      row: Math.max(0, Math.min(c.row, activeSheet.rows.length - 2)),
    }));
    markDirty(true);
  };

  // Presentation mutation helpers
  const activeSlide: SlideData | null = useMemo(() => {
    if (!doc || doc.kind !== "presentation") return null;
    return doc.slides[activeSlideIdx] || doc.slides[0] || null;
  }, [activeSlideIdx, doc]);

  const updateSlide = (field: "title" | "body", value: string) => {
    if (!doc || doc.kind !== "presentation") return;
    const slides = doc.slides.map((sl, idx) =>
      idx === activeSlideIdx ? { ...sl, [field]: value } : sl
    );
    const nextDoc: EditableDocument = { ...doc, slides };
    docRef.current = nextDoc;
    setDoc(nextDoc);
    markDirty(true);
  };

  const addSlide = () => {
    if (!doc || doc.kind !== "presentation") return;
    const nextIndex = doc.slides.length + 1;
    const slides = [
      ...doc.slides,
      { index: nextIndex, title: t("editor_slide_n", nextIndex), body: "" },
    ];
    const nextDoc: EditableDocument = { ...doc, slides };
    docRef.current = nextDoc;
    setDoc(nextDoc);
    setActiveSlideIdx(slides.length - 1);
    markDirty(true);
  };

  const deleteActiveSlide = () => {
    if (!doc || doc.kind !== "presentation" || doc.slides.length <= 1) return;
    const slides = doc.slides
      .filter((_, idx) => idx !== activeSlideIdx)
      .map((sl, idx) => ({ ...sl, index: idx + 1 }));
    const nextDoc: EditableDocument = { ...doc, slides };
    docRef.current = nextDoc;
    setDoc(nextDoc);
    setActiveSlideIdx((prev) => Math.max(0, Math.min(prev, slides.length - 1)));
    markDirty(true);
  };

  if (loading) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[var(--canvas-backdrop)] text-[var(--text-secondary)]">
        <Loader2 className="h-8 w-8 animate-spin text-[var(--accent)]" />
        <p className="text-sm font-medium">{t("editor_opening")}</p>
      </div>
    );
  }

  if (errorMsg || !doc) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[var(--canvas-backdrop)] p-6">
        <div className="glass-elevated flex max-w-md flex-col items-center gap-3 rounded-2xl p-6 text-center">
          <AlertTriangle className="h-10 w-10 text-[var(--danger)]" />
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {t("editor_load_error_title")}
          </h3>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            {errorMsg || t("editor_unknown_error")}
          </p>
        </div>
      </div>
    );
  }

  const fileActions = (
    <div className="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        disabled={saving}
        onClick={() => handleSave()}
        data-tip={t("editor_save_tooltip")}
        data-tip-side="bottom"
        aria-label={t("Save")}
        className="glass-btn glass-btn-primary h-7 px-2.5 text-[11px]"
      >
        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
        <span>{t("Save")}</span>
        {dirty && <span className="h-1.5 w-1.5 rounded-full bg-amber-300" />}
      </button>
      <button
        type="button"
        disabled={saving}
        onClick={handleSaveAs}
        data-tip={t("save_as")}
        data-tip-side="bottom"
        aria-label={t("save_as")}
        className="glass-btn h-7 px-2.5 text-[11px]"
      >
        <SaveAll className="h-3.5 w-3.5" />
        <span className="hidden lg:inline">{t("save_as")}</span>
      </button>
      <button
        type="button"
        disabled={exporting}
        onClick={handleExportPdf}
        data-tip={t("editor_export_pdf_tooltip")}
        data-tip-side="bottom"
        aria-label={t("editor_export_pdf_tooltip")}
        className="glass-btn h-7 px-2.5 text-[11px]"
      >
        {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}
        <span className="hidden lg:inline">{t("editor_export_pdf_short")}</span>
      </button>
    </div>
  );

  /* ===================== RICH TEXT (TipTap A4 Paper) ===================== */
  if (doc.kind === "rich_text") {
    const textStyleAttrs = editor?.getAttributes("textStyle") ?? {};
    const activeFontFamily = (textStyleAttrs.fontFamily as string) || "";
    const activeFontSize = (textStyleAttrs.fontSize as string) || "";
    const highlightActive = Boolean(editor?.isActive("highlight"));

    return (
      <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--canvas-backdrop)]">
        {/* Glass Contextual Formatting Toolbar */}
        <div className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--glass-border)] bg-[var(--glass-surface)] px-3.5 py-2 backdrop-blur-xl">
          <div className="flex flex-wrap items-center gap-1">
            {/* Font family & size */}
            <select
              value={activeFontFamily}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) {
                  editor?.chain().focus().unsetFontFamily().run();
                } else {
                  editor?.chain().focus().setFontFamily(val).run();
                }
              }}
              data-tip={t("editor_font_family")}
              data-tip-side="bottom"
              aria-label={t("editor_font_family")}
              className="glass-select h-7 w-[124px] py-0 pl-2 pr-5 text-[11px]"
            >
              <option value="">{t("editor_font_short")}</option>
              {FONT_FAMILIES.map((f) => (
                <option key={f.label} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>

            <select
              value={activeFontSize}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) {
                  editor?.chain().focus().unsetFontSize().run();
                } else {
                  editor?.chain().focus().setFontSize(val).run();
                }
              }}
              data-tip={t("editor_font_size")}
              data-tip-side="bottom"
              aria-label={t("editor_font_size")}
              className="glass-select h-7 w-[68px] py-0 pl-2 pr-4 text-[11px]"
            >
              <option value="">{t("editor_size_short")}</option>
              {FONT_SIZES.map((sz) => (
                <option key={sz} value={sz}>
                  {sz}
                </option>
              ))}
            </select>

            <span className="mx-1 h-4 w-px bg-[var(--glass-border-strong)]" />

            {/* Headings & Paragraph */}
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}
              data-tip={t("editor_h1")}
              data-tip-side="bottom"
              aria-label={t("editor_h1")}
              className={`glass-icon-btn h-7 w-7 ${
                editor?.isActive("heading", { level: 1 }) ? "glass-btn-active" : ""
              }`}
            >
              <Heading1Icon className="h-[17px] w-[17px]" />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
              data-tip={t("editor_h2")}
              data-tip-side="bottom"
              aria-label={t("editor_h2")}
              className={`glass-icon-btn h-7 w-7 ${
                editor?.isActive("heading", { level: 2 }) ? "glass-btn-active" : ""
              }`}
            >
              <Heading2Icon className="h-[17px] w-[17px]" />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}
              data-tip={t("editor_h3")}
              data-tip-side="bottom"
              aria-label={t("editor_h3")}
              className={`glass-icon-btn h-7 w-7 ${
                editor?.isActive("heading", { level: 3 }) ? "glass-btn-active" : ""
              }`}
            >
              <Heading3Icon className="h-[17px] w-[17px]" />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().setParagraph().run()}
              data-tip={t("editor_paragraph")}
              data-tip-side="bottom"
              aria-label={t("editor_paragraph")}
              className={`glass-icon-btn h-7 w-7 ${
                editor?.isActive("paragraph") ? "glass-btn-active" : ""
              }`}
            >
              <ParagraphIcon className="h-[17px] w-[17px]" />
            </button>

            <span className="mx-1 h-4 w-px bg-[var(--glass-border-strong)]" />

            {/* Bold / Italic / Underline */}
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleBold().run()}
              data-tip={t("editor_bold")}
              data-tip-side="bottom"
              aria-label={t("editor_bold")}
              className={`glass-icon-btn h-7 w-7 ${
                editor?.isActive("bold") ? "glass-btn-active" : ""
              }`}
            >
              <BoldIcon className="h-[17px] w-[17px]" />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleItalic().run()}
              data-tip={t("editor_italic")}
              data-tip-side="bottom"
              aria-label={t("editor_italic")}
              className={`glass-icon-btn h-7 w-7 ${
                editor?.isActive("italic") ? "glass-btn-active" : ""
              }`}
            >
              <ItalicIcon className="h-[17px] w-[17px]" />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleUnderline().run()}
              data-tip={t("editor_underline")}
              data-tip-side="bottom"
              aria-label={t("editor_underline")}
              className={`glass-icon-btn h-7 w-7 ${
                editor?.isActive("underline") ? "glass-btn-active" : ""
              }`}
            >
              <UnderlineIcon className="h-[17px] w-[17px]" />
            </button>

            {/* Text Color & Highlight Color */}
            <label
              data-tip={t("editor_text_color")}
              data-tip-side="bottom"
              aria-label={t("editor_text_color")}
              className="glass-icon-btn relative h-7 w-7 cursor-pointer overflow-hidden"
            >
              <TextColorIcon className="h-[17px] w-[17px]" color={textColor} />
              <input
                type="color"
                value={textColor}
                className="absolute inset-0 cursor-pointer opacity-0"
                onChange={(e) => {
                  const next = e.target.value;
                  setTextColor(next);
                  editor?.chain().focus().setColor(next).run();
                }}
              />
            </label>

            <div className="flex items-center">
              <label
                data-tip={t("editor_highlight")}
                data-tip-side="bottom"
                aria-label={t("editor_highlight")}
                className={`glass-icon-btn relative h-7 w-7 cursor-pointer overflow-hidden ${
                  highlightActive ? "glass-btn-active" : ""
                }`}
              >
                <HighlightColorIcon className="h-[17px] w-[17px]" color={highlightColor} />
                <input
                  type="color"
                  value={highlightColor}
                  className="absolute inset-0 cursor-pointer opacity-0"
                  onChange={(e) => {
                    const next = e.target.value;
                    setHighlightColor(next);
                    editor?.chain().focus().toggleHighlight({ color: next }).run();
                  }}
                />
              </label>
              {highlightActive && (
                <button
                  type="button"
                  onClick={() => editor?.chain().focus().unsetHighlight().run()}
                  data-tip={t("editor_remove_highlight")}
                  data-tip-side="bottom"
                  aria-label={t("editor_remove_highlight")}
                  className="glass-icon-btn h-6 w-5 text-[var(--text-muted)] hover:text-[var(--danger)]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <span className="mx-1 h-4 w-px bg-[var(--glass-border-strong)]" />

            {/* Lists */}
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleBulletList().run()}
              data-tip={t("editor_bullet_list")}
              data-tip-side="bottom"
              aria-label={t("editor_bullet_list")}
              className={`glass-icon-btn h-7 w-7 ${
                editor?.isActive("bulletList") ? "glass-btn-active" : ""
              }`}
            >
              <BulletListIcon className="h-[17px] w-[17px]" />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().toggleOrderedList().run()}
              data-tip={t("editor_ordered_list")}
              data-tip-side="bottom"
              aria-label={t("editor_ordered_list")}
              className={`glass-icon-btn h-7 w-7 ${
                editor?.isActive("orderedList") ? "glass-btn-active" : ""
              }`}
            >
              <OrderedListIcon className="h-[17px] w-[17px]" />
            </button>

            <span className="mx-1 h-4 w-px bg-[var(--glass-border-strong)]" />

            {/* Alignment */}
            <button
              type="button"
              onClick={() => editor?.chain().focus().setTextAlign("left").run()}
              data-tip={t("editor_align_left")}
              data-tip-side="bottom"
              aria-label={t("editor_align_left")}
              className={`glass-icon-btn h-7 w-7 ${
                editor?.isActive({ textAlign: "left" }) ? "glass-btn-active" : ""
              }`}
            >
              <AlignLeftIcon className="h-[17px] w-[17px]" />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().setTextAlign("center").run()}
              data-tip={t("editor_align_center")}
              data-tip-side="bottom"
              aria-label={t("editor_align_center")}
              className={`glass-icon-btn h-7 w-7 ${
                editor?.isActive({ textAlign: "center" }) ? "glass-btn-active" : ""
              }`}
            >
              <AlignCenterIcon className="h-[17px] w-[17px]" />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().setTextAlign("right").run()}
              data-tip={t("editor_align_right")}
              data-tip-side="bottom"
              aria-label={t("editor_align_right")}
              className={`glass-icon-btn h-7 w-7 ${
                editor?.isActive({ textAlign: "right" }) ? "glass-btn-active" : ""
              }`}
            >
              <AlignRightIcon className="h-[17px] w-[17px]" />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().setTextAlign("justify").run()}
              data-tip={t("editor_align_justify")}
              data-tip-side="bottom"
              aria-label={t("editor_align_justify")}
              className={`glass-icon-btn h-7 w-7 ${
                editor?.isActive({ textAlign: "justify" }) ? "glass-btn-active" : ""
              }`}
            >
              <AlignJustifyIcon className="h-[17px] w-[17px]" />
            </button>

            <span className="mx-1 h-4 w-px bg-[var(--glass-border-strong)]" />

            {/* Table & Image */}
            <button
              type="button"
              onClick={() =>
                editor
                  ?.chain()
                  .focus()
                  .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                  .run()
              }
              data-tip={t("editor_insert_table")}
              data-tip-side="bottom"
              aria-label={t("editor_insert_table")}
              className="glass-icon-btn h-7 w-7"
            >
              <TableGridIcon className="h-[17px] w-[17px]" />
            </button>
            <button
              type="button"
              onClick={handleInsertImage}
              data-tip={t("editor_insert_image")}
              data-tip-side="bottom"
              aria-label={t("editor_insert_image")}
              className="glass-icon-btn h-7 w-7"
            >
              <ImageInsertIcon className="h-[17px] w-[17px]" />
            </button>
            <button
              type="button"
              onClick={() =>
                editor?.chain().focus().insertContent('<hr data-page-break="true" />').run()
              }
              data-tip={t("editor_page_break")}
              data-tip-side="bottom"
              aria-label={t("editor_page_break")}
              className="glass-icon-btn h-7 w-7 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <SeparatorHorizontal className="h-[16px] w-[16px]" />
            </button>

            <span className="mx-1 h-4 w-px bg-[var(--glass-border-strong)]" />

            {/* Undo / Redo */}
            <button
              type="button"
              onClick={() => editor?.chain().focus().undo().run()}
              disabled={!editor?.can().undo()}
              data-tip={t("editor_undo")}
              data-tip-side="bottom"
              aria-label={t("Undo")}
              className="glass-icon-btn h-7 w-7"
            >
              <UndoIcon className="h-[17px] w-[17px]" />
            </button>
            <button
              type="button"
              onClick={() => editor?.chain().focus().redo().run()}
              disabled={!editor?.can().redo()}
              data-tip={t("editor_redo")}
              data-tip-side="bottom"
              aria-label={t("editor_redo")}
              className="glass-icon-btn h-7 w-7"
            >
              <RedoIcon className="h-[17px] w-[17px]" />
            </button>

            <span className="mx-1 h-4 w-px bg-[var(--glass-border-strong)]" />

            {/* Page format & orientation */}
            <select
              value={activePreset}
              onChange={(e) => {
                const chosen = PAGE_PRESETS.find((p) => p.id === e.target.value);
                if (!chosen) return;
                updatePageMeta(
                  isLandscape
                    ? { width_pt: chosen.h, height_pt: chosen.w }
                    : { width_pt: chosen.w, height_pt: chosen.h }
                );
              }}
              data-tip={t("editor_page_format")}
              data-tip-side="bottom"
              aria-label={t("editor_page_format")}
              className="glass-select h-7 w-[78px] py-0 pl-2 pr-4 text-[11px]"
            >
              {PAGE_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {t(p.labelKey)}
                </option>
              ))}
              {activePreset === "custom" && (
                <option value="custom">
                  {Math.round((effectiveMeta.width_pt * 25.4) / 72)}×
                  {Math.round((effectiveMeta.height_pt * 25.4) / 72)}
                </option>
              )}
            </select>

            <button
              type="button"
              onClick={() =>
                updatePageMeta({
                  width_pt: effectiveMeta.height_pt,
                  height_pt: effectiveMeta.width_pt,
                })
              }
              data-tip={isLandscape ? t("editor_to_portrait") : t("editor_to_landscape")}
              data-tip-side="bottom"
              aria-label={t("editor_toggle_orientation")}
              className={`glass-icon-btn h-7 w-7 ${isLandscape ? "glass-btn-active" : ""}`}
            >
              {isLandscape ? (
                <RectangleHorizontal className="h-[16px] w-[16px]" />
              ) : (
                <RectangleVertical className="h-[16px] w-[16px]" />
              )}
            </button>
          </div>

          {fileActions}
        </div>

        {/* Visual Paper Sheet (exact original page size, orientation & margins) */}
        <div
          ref={sheetScrollRef}
          dir="ltr"
          className="glass-scrollbar flex-1 overflow-auto bg-[var(--editor-canvas-bg)] px-6 py-8"
        >
          <div className="mx-auto flex w-fit min-w-full justify-center">
            <div
              ref={paperRef}
              className="ralvah-paper-sheet"
              style={
                {
                  "--sheet-w": `${pageW}px`,
                  "--sheet-h": `${pageH}px`,
                  "--sheet-pad-t": `${padT}px`,
                  "--sheet-pad-r": `${padR}px`,
                  "--sheet-pad-b": `${padB}px`,
                  "--sheet-pad-l": `${padL}px`,
                } as React.CSSProperties
              }
            >
              <EditorContent editor={editor} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ===================== SPREADSHEET (Interactive Grid) ===================== */
  if (doc.kind === "spreadsheet") {
    const rows = activeSheet?.rows?.length ? activeSheet.rows : [[""]];
    const maxCols = Math.max(
      1,
      rows.reduce((acc, r) => Math.max(acc, r.length), 0)
    );
    const cellRefLabel = `${colIndexToLetter(activeCell.col)}${activeCell.row + 1}`;
    const cellValue = rows[activeCell.row]?.[activeCell.col] ?? "";

    return (
      <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--canvas-backdrop)]">
        {/* Top Toolbar */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--glass-border)] bg-[var(--glass-surface)] px-4 py-2 backdrop-blur-xl">
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={addSheetRow} data-tip={t("editor_add_row_tip")} data-tip-side="bottom" className="glass-btn h-7 px-2.5 text-[11px]">
              <Plus className="h-3.5 w-3.5" />
              <span>{t("editor_row")}</span>
            </button>
            <button type="button" onClick={addSheetCol} data-tip={t("editor_add_col_tip")} data-tip-side="bottom" className="glass-btn h-7 px-2.5 text-[11px]">
              <Plus className="h-3.5 w-3.5" />
              <span>{t("editor_col")}</span>
            </button>
            <button
              type="button"
              onClick={deleteActiveSheetRow}
              disabled={rows.length <= 1}
              data-tip={t("editor_delete_row_tip")}
              data-tip-side="bottom"
              className="glass-btn glass-btn-danger h-7 px-2.5 text-[11px]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t("delete_row")}</span>
            </button>
          </div>

          {fileActions}
        </div>

        {/* Formula Bar */}
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--glass-border)] bg-[var(--glass-elevated)] px-4 py-1.5">
          <span className="inline-flex h-7 min-w-[52px] items-center justify-center rounded-lg border border-[var(--glass-border-strong)] bg-[var(--glass-surface)] px-2 font-mono text-xs font-semibold text-[var(--accent)]">
            {cellRefLabel}
          </span>
          <span className="text-xs font-semibold text-[var(--text-muted)]">fx</span>
          <input
            type="text"
            value={cellValue}
            onChange={(e) => updateSheetCell(activeCell.row, activeCell.col, e.target.value)}
            placeholder={t("editor_formula_placeholder")}
            className="glass-input h-7 flex-1 font-mono text-xs"
          />
        </div>

        {/* Editable Grid */}
        <div dir="ltr" className="glass-scrollbar flex-1 overflow-auto p-4">
          <div className="inline-block min-w-full overflow-hidden rounded-xl border border-[var(--glass-border-strong)] bg-white shadow-[var(--shadow-glass)]">
            <table className="border-collapse text-xs text-slate-900">
              <thead>
                <tr className="bg-slate-100">
                  <th className="sticky top-0 left-0 z-20 h-8 w-12 border-r border-b border-slate-300 bg-slate-200 text-center font-semibold text-slate-500">
                    #
                  </th>
                  {Array.from({ length: maxCols }).map((_, cIdx) => (
                    <th
                      key={cIdx}
                      className={`sticky top-0 z-10 h-8 min-w-[128px] border-r border-b border-slate-300 px-2 text-center font-semibold ${
                        activeCell.col === cIdx ? "bg-blue-100 text-blue-700" : "text-slate-600"
                      }`}
                    >
                      {colIndexToLetter(cIdx)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    <td
                      className={`sticky left-0 z-10 border-r border-b border-slate-300 px-2 text-center font-medium ${
                        activeCell.row === rIdx
                          ? "bg-blue-100 text-blue-700"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {rIdx + 1}
                    </td>
                    {Array.from({ length: maxCols }).map((_, cIdx) => {
                      const isSelected = activeCell.row === rIdx && activeCell.col === cIdx;
                      const val = row[cIdx] ?? "";
                      return (
                        <td
                          key={cIdx}
                          className={`border-r border-b border-slate-200 p-0 ${
                            isSelected ? "ring-2 ring-inset ring-blue-500" : ""
                          }`}
                        >
                          <input
                            type="text"
                            value={val}
                            onFocus={() => setActiveCell({ row: rIdx, col: cIdx })}
                            onChange={(e) => updateSheetCell(rIdx, cIdx, e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                setActiveCell({
                                  row: Math.min(rows.length - 1, rIdx + 1),
                                  col: cIdx,
                                });
                              } else if (e.key === "Tab") {
                                e.preventDefault();
                                setActiveCell({
                                  row: rIdx,
                                  col: (cIdx + (e.shiftKey ? maxCols - 1 : 1)) % maxCols,
                                });
                              }
                            }}
                            className="h-8 w-full min-w-[128px] bg-transparent px-2 text-xs text-slate-900 outline-none"
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Sheet Tabs */}
        <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-t border-[var(--glass-border)] bg-[var(--glass-surface)] px-4 py-2">
          {doc.sheets.map((sheet, idx) => (
            <button
              key={`${sheet.name}-${idx}`}
              type="button"
              onClick={() => {
                setActiveSheetIdx(idx);
                setActiveCell({ row: 0, col: 0 });
              }}
              className={`glass-btn h-7 px-3 text-[11px] ${
                idx === activeSheetIdx ? "glass-btn-active font-semibold" : "glass-btn-ghost"
              }`}
            >
              {sheet.name}
            </button>
          ))}
        </div>
      </div>
    );
  }

  /* ===================== PRESENTATION (16:9 Slide Canvas) ===================== */
  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--canvas-backdrop)]">
      {/* Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--glass-border)] bg-[var(--glass-surface)] px-4 py-2 backdrop-blur-xl">
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={addSlide} data-tip={t("editor_add_slide_tip")} data-tip-side="bottom" className="glass-btn h-7 px-2.5 text-[11px]">
            <Plus className="h-3.5 w-3.5" />
            <span>{t("editor_slide")}</span>
          </button>
          <button
            type="button"
            onClick={deleteActiveSlide}
            disabled={doc.slides.length <= 1}
            data-tip={t("editor_delete_slide_tip")}
            data-tip-side="bottom"
            className="glass-btn glass-btn-danger h-7 px-2.5 text-[11px]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{t("delete_slide")}</span>
          </button>
          <span className="ml-2 text-xs text-[var(--text-muted)]">
            {activeSlideIdx + 1} / {doc.slides.length}
          </span>
        </div>

        {fileActions}
      </div>

      {/* Main Slide Canvas + Thumbnail Strip */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Thumbnail strip */}
        <aside className="glass-scrollbar hidden w-44 shrink-0 flex-col gap-2.5 overflow-y-auto border-r border-[var(--glass-border)] bg-[var(--glass-surface)] p-3 md:flex">
          {doc.slides.map((sl, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setActiveSlideIdx(idx)}
              className={`group flex flex-col gap-1 rounded-xl border p-1.5 text-left transition-all ${
                idx === activeSlideIdx
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] shadow-[0_0_0_1px_var(--accent)]"
                  : "border-[var(--glass-border)] bg-[var(--glass-surface)] hover:border-[var(--glass-border-strong)]"
              }`}
            >
              <div className="flex aspect-video w-full flex-col justify-center overflow-hidden rounded-md bg-white px-2.5 py-2 text-slate-900 shadow-sm">
                <div className="truncate text-[9px] font-bold">
                  {sl.title || t("editor_slide_n", idx + 1)}
                </div>
                <div className="mt-0.5 line-clamp-3 text-[7px] leading-tight text-slate-500">
                  {sl.body || t("editor_no_content")}
                </div>
              </div>
              <span className="px-1 text-[10px] font-medium text-[var(--text-muted)]">
                {t("editor_slide_n", idx + 1)}
              </span>
            </button>
          ))}
        </aside>

        {/* Center 16:9 Editable Slide */}
        <div dir="ltr" className="glass-scrollbar flex flex-1 flex-col items-center justify-center overflow-auto p-6 md:p-10">
          {activeSlide && (
            <div className="flex aspect-video w-full max-w-[920px] flex-col rounded-xl bg-white p-10 text-slate-900 shadow-[0_22px_60px_rgba(0,0,0,0.35)] md:p-14">
              <input
                type="text"
                value={activeSlide.title}
                onChange={(e) => updateSlide("title", e.target.value)}
                placeholder={t("slide_title_placeholder")}
                className="w-full border-b border-transparent bg-transparent pb-2 text-3xl font-bold tracking-tight text-slate-900 outline-none placeholder:text-slate-300 focus:border-blue-400 md:text-4xl"
              />
              <textarea
                value={activeSlide.body}
                onChange={(e) => updateSlide("body", e.target.value)}
                placeholder={t("slide_body_placeholder")}
                className="mt-5 w-full flex-1 resize-none bg-transparent text-base leading-relaxed text-slate-700 outline-none placeholder:text-slate-300 md:text-lg"
              />
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-400">
                <span>{t("editor_presentation_footer")}</span>
                <span>
                  {activeSlideIdx + 1} / {doc.slides.length}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});

export default DirectSheetEditor;
