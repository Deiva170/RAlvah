import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { pdfGetLayout, pdfRenderPage, type PdfPageSize } from "../lib/api";
import {
  AlertTriangle,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileEdit,
  Loader2,
  Lock,
  Maximize2,
  Minus,
  PanelRightOpen,
  Plus,
  ZoomIn,
} from "lucide-react";
import { formatErrorMessage } from "../lib/types";
import { t } from "../i18n";

interface PdfContinuousViewerProps {
  path: string;
  bookView: boolean;
  inspectorOpen: boolean;
  onBookViewChange: (enabled: boolean) => void;
  onRequestEdit: () => void;
  onRequestUnlock: () => void;
  onToggleInspector: () => void;
  onPageCountChange?: (count: number) => void;
}

interface PdfPageImageProps {
  path: string;
  pageNumber: number;
  baseSize: PdfPageSize;
  zoom: number;
  scrollRootRef: React.RefObject<HTMLDivElement | null>;
  onVisibilityChange: (pageNumber: number, ratio: number) => void;
}

function PdfPageImage({
  path,
  pageNumber,
  baseSize,
  zoom,
  scrollRootRef,
  onVisibilityChange,
}: PdfPageImageProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const [shouldRender, setShouldRender] = useState(pageNumber <= 2);
  const [imgSrc, setImgSrc] = useState<string | null>(null);
  const [renderedKey, setRenderedKey] = useState<string>("");

  const displayWidth = Math.max(120, Math.round(baseSize.width * zoom));
  const displayHeight = Math.max(160, Math.round(baseSize.height * zoom));
  const dpr = Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, 2.5);
  const currentKey = `${path}|${pageNumber}@${zoom.toFixed(3)}@${dpr.toFixed(2)}`;

  // Revoke any active object URL when unmounting
  useEffect(() => {
    return () => {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, []);

  // Reset image when switching documents
  useEffect(() => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setImgSrc(null);
    setRenderedKey("");
    setShouldRender(pageNumber <= 2);
  }, [path, pageNumber]);

  // Lazy load trigger with generous rootMargin so adjacent pages are pre-rendered
  useEffect(() => {
    const el = wrapperRef.current;
    const root = scrollRootRef.current;
    if (!el) return;

    const lazyObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setShouldRender(true);
          }
        }
      },
      {
        root,
        rootMargin: "800px 0px",
        threshold: 0.01,
      }
    );

    lazyObserver.observe(el);
    return () => lazyObserver.disconnect();
  }, [scrollRootRef]);

  // Visibility tracker to update "Page X / N" automatically on scroll
  useEffect(() => {
    const el = wrapperRef.current;
    const root = scrollRootRef.current;
    if (!el) return;

    const visObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          onVisibilityChange(pageNumber, entry.isIntersecting ? entry.intersectionRatio : 0);
        }
      },
      {
        root,
        threshold: [0, 0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 1],
      }
    );

    visObserver.observe(el);
    return () => {
      visObserver.disconnect();
      onVisibilityChange(pageNumber, 0);
    };
  }, [onVisibilityChange, pageNumber, scrollRootRef]);

  // Fetch native PDFium rasterized PNG bytes from Rust (debounced slightly on zoom changes)
  useEffect(() => {
    if (!shouldRender) return;
    if (renderedKey === currentKey) return;

    let cancelled = false;
    const delayMs = imgSrc ? 70 : 0;

    const timer = window.setTimeout(async () => {
      try {
        const bytes = await pdfRenderPage(path, pageNumber, zoom, dpr);
        if (cancelled) return;
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const nextUrl = URL.createObjectURL(new Blob([copy], { type: "image/png" }));
        const prevUrl = blobUrlRef.current;
        blobUrlRef.current = nextUrl;
        setImgSrc(nextUrl);
        setRenderedKey(currentKey);
        if (prevUrl) {
          window.setTimeout(() => URL.revokeObjectURL(prevUrl), 250);
        }
      } catch {
        // Keep previous frame stable if zoom changed mid-flight
      }
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [currentKey, dpr, imgSrc, pageNumber, path, renderedKey, shouldRender, zoom]);

  const hasImage = imgSrc !== null;

  return (
    <div
      ref={wrapperRef}
      data-page-number={pageNumber}
      className="pdf-page-frame relative shrink-0 select-none"
      style={{
        width: `${displayWidth}px`,
        height: `${displayHeight}px`,
      }}
    >
      {hasImage && (
        <img
          src={imgSrc}
          alt={t("pdf_page_n", pageNumber)}
          draggable={false}
          className="block h-full w-full select-none object-fill"
          style={{ transition: "opacity 140ms ease" }}
        />
      )}
      {!hasImage && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin opacity-60" />
          <span className="text-[11px] font-medium">{t("pdf_page_n", pageNumber)}</span>
        </div>
      )}
    </div>
  );
}

const DEFAULT_PAGE_SIZE: PdfPageSize = { width: 595.28, height: 841.89 };

export default function PdfContinuousViewer({
  path,
  bookView,
  inspectorOpen,
  onBookViewChange,
  onRequestEdit,
  onRequestUnlock,
  onToggleInspector,
  onPageCountChange,
}: PdfContinuousViewerProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const visibilityMapRef = useRef<Map<number, number>>(new Map());
  const prevBookViewRef = useRef(bookView);

  const [pageSizes, setPageSizes] = useState<PdfPageSize[]>([]);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [zoom, setZoom] = useState(bookView ? 1.05 : 1.15);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isEncrypted, setIsEncrypted] = useState(false);

  // Auto-adjust zoom when toggling Book View (105% in Book View ↔ 150% in single page)
  useEffect(() => {
    if (prevBookViewRef.current !== bookView) {
      prevBookViewRef.current = bookView;
      setZoom(bookView ? 1.05 : 1.5);
    }
  }, [bookView]);

  // Load exact page dimensions directly from native Rust PDFium engine
  useEffect(() => {
    let cancelled = false;
    visibilityMapRef.current.clear();

    const load = async () => {
      setLoading(true);
      setErrorMsg(null);
      setIsEncrypted(false);
      setPageSizes([]);
      setPageCount(0);
      setCurrentPage(1);
      setPageInput("1");

      try {
        const layout = await pdfGetLayout(path);
        if (cancelled) return;

        const sizes = layout.pages.length > 0 ? layout.pages : [DEFAULT_PAGE_SIZE];
        const total = layout.page_count;

        if (bookView) {
          setZoom(1.05);
        } else {
          const container = scrollContainerRef.current;
          const baseFallback = sizes[0] || DEFAULT_PAGE_SIZE;
          if (container) {
            const availableW = Math.max(360, container.clientWidth - 88);
            const autoZoom = Math.min(1.5, Math.max(0.65, availableW / baseFallback.width));
            setZoom(Number(autoZoom.toFixed(2)));
          }
        }

        setPageSizes(sizes);
        setPageCount(total);
        onPageCountChange?.(total);
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        const msg = formatErrorMessage(err);
        const lower = msg.toLowerCase();
        if (lower.includes("password") || lower.includes("encrypted")) {
          setIsEncrypted(true);
          setErrorMsg(t("pdf_encrypted_desc"));
        } else {
          setErrorMsg(msg);
        }
        setLoading(false);
      }
    };

    load();

    return () => {
      cancelled = true;
    };
  }, [path]);

  const handleVisibilityChange = useCallback((pageNum: number, ratio: number) => {
    if (ratio <= 0) {
      visibilityMapRef.current.delete(pageNum);
    } else {
      visibilityMapRef.current.set(pageNum, ratio);
    }

    let bestPage = -1;
    let bestRatio = 0;
    visibilityMapRef.current.forEach((r, p) => {
      if (r > bestRatio + 0.02 || (Math.abs(r - bestRatio) <= 0.02 && p < bestPage)) {
        bestRatio = r;
        bestPage = p;
      }
    });

    if (bestPage > 0) {
      setCurrentPage(bestPage);
      setPageInput(String(bestPage));
    }
  }, []);

  const scrollToPage = useCallback(
    (target: number) => {
      if (pageCount === 0) return;
      const clamped = Math.max(1, Math.min(pageCount, target));
      const root = scrollContainerRef.current;
      if (!root) return;
      const el = root.querySelector(`[data-page-number="${clamped}"]`) as HTMLElement | null;
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      setCurrentPage(clamped);
      setPageInput(String(clamped));
    },
    [pageCount]
  );

  const handleFitWidth = useCallback(() => {
    const container = scrollContainerRef.current;
    const refSize = pageSizes[currentPage - 1] || pageSizes[0] || DEFAULT_PAGE_SIZE;
    if (!container) return;
    const availableW = Math.max(320, container.clientWidth - (bookView ? 120 : 84));
    const targetW = bookView ? refSize.width * 2 + 20 : refSize.width;
    const nextZoom = Math.min(2.6, Math.max(0.45, availableW / targetW));
    setZoom(Number(nextZoom.toFixed(2)));
  }, [bookView, currentPage, pageSizes]);

  const handlePageInputSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(pageInput, 10);
    if (!Number.isNaN(parsed)) {
      scrollToPage(parsed);
    } else {
      setPageInput(String(currentPage));
    }
  };

  // Group pages into 1-page rows or 2-page Book View spreads while preserving continuous vertical scroll
  const pageRows = useMemo(() => {
    const rows: number[][] = [];
    if (bookView) {
      for (let p = 1; p <= pageCount; p += 2) {
        if (p + 1 <= pageCount) {
          rows.push([p, p + 1]);
        } else {
          rows.push([p]);
        }
      }
    } else {
      for (let p = 1; p <= pageCount; p++) {
        rows.push([p]);
      }
    }
    return rows;
  }, [bookView, pageCount]);

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--canvas-backdrop)]">
      {/* Floating Glass Viewer Toolbar */}
      <div className="pointer-events-none sticky top-0 z-20 flex w-full justify-center px-4 pt-3 pb-1">
        <div className="glass-elevated pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-2xl px-2.5 py-1.5">
          {/* Page navigation / indicator */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={currentPage <= 1 || pageCount === 0}
              onClick={() => scrollToPage(currentPage - (bookView ? 2 : 1))}
              data-tip={t("pdf_prev_page")}
              data-tip-side="bottom"
              aria-label={t("pdf_prev_page")}
              className="glass-icon-btn h-7 w-7 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <form onSubmit={handlePageInputSubmit} className="flex items-center gap-1.5 px-1">
              <span className="text-[11px] font-medium text-[var(--text-muted)]">{t("pdf_page_label")}</span>
              <input
                type="text"
                inputMode="numeric"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                onBlur={() => setPageInput(String(currentPage))}
                className="glass-input h-7 w-11 px-1.5 text-center text-xs font-semibold tabular-nums"
              />
              <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                / {pageCount || "—"}
              </span>
            </form>

            <button
              type="button"
              disabled={currentPage >= pageCount || pageCount === 0}
              onClick={() => scrollToPage(currentPage + (bookView ? 2 : 1))}
              data-tip={t("pdf_next_page")}
              data-tip-side="bottom"
              aria-label={t("pdf_next_page")}
              className="glass-icon-btn h-7 w-7 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <span className="mx-1 h-4 w-px bg-[var(--glass-border-strong)]" />

          {/* Zoom controls */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))}
              data-tip={t("Zoom out")}
              data-tip-side="bottom"
              aria-label={t("Zoom out")}
              className="glass-icon-btn h-7 w-7 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="flex min-w-[48px] items-center justify-center gap-1 text-xs font-medium text-[var(--text-primary)] tabular-nums">
              <ZoomIn className="h-3 w-3 text-[var(--text-muted)]" />
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3.0, Number((z + 0.15).toFixed(2))))}
              data-tip={t("Zoom in")}
              data-tip-side="bottom"
              aria-label={t("Zoom in")}
              className="glass-icon-btn h-7 w-7 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleFitWidth}
              data-tip={t("fit_width")}
              data-tip-side="bottom"
              aria-label={t("fit_width")}
              className="glass-btn glass-btn-ghost h-7 px-2 text-[11px]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t("Fit")}</span>
            </button>
          </div>

          <span className="mx-1 h-4 w-px bg-[var(--glass-border-strong)]" />

          {/* Book View toggle (2 pages side-by-side continuous scroll) */}
          <button
            type="button"
            onClick={() => onBookViewChange(!bookView)}
            data-tip={t("book_view_toggle")}
            data-tip-side="bottom"
            aria-label={t("book_view_toggle")}
            className={`glass-btn h-7 px-2.5 text-[11px] ${
              bookView ? "glass-btn-active" : "glass-btn-ghost"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{t("pdf_book_short")}</span>
          </button>

          {/* Edit (opens ConvertBeforeEditModal) */}
          <button
            type="button"
            onClick={onRequestEdit}
            data-tip={t("pdf_edit_tooltip")}
            data-tip-side="bottom"
            aria-label={t("rail_edit")}
            className="glass-btn glass-btn-primary h-7 px-2.5 text-[11px]"
          >
            <FileEdit className="h-3.5 w-3.5" />
            <span>{t("rail_edit")}</span>
          </button>

          {!inspectorOpen && (
            <button
              type="button"
              onClick={onToggleInspector}
              data-tip={t("pdf_show_tools")}
              data-tip-side="bottom"
              aria-label={t("pdf_show_tools")}
              className="glass-icon-btn h-7 w-7 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <PanelRightOpen className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable continuous viewport */}
      <div
        ref={scrollContainerRef}
        dir="ltr"
        className="glass-scrollbar flex-1 overflow-y-auto overflow-x-auto px-6 pt-3 pb-12"
      >
        {loading && (
          <div className="flex h-full min-h-[420px] flex-col items-center justify-center gap-3 text-[var(--text-secondary)]">
            <Loader2 className="h-8 w-8 animate-spin text-[var(--accent)]" />
            <p className="text-sm font-medium">{t("pdf_loading_pages")}</p>
          </div>
        )}

        {!loading && errorMsg && (
          <div className="flex h-full min-h-[420px] items-center justify-center p-6">
            <div className="glass-elevated flex max-w-md flex-col items-center gap-3 rounded-2xl p-6 text-center">
              {isEncrypted ? (
                <Lock className="h-10 w-10 text-[var(--warning)]" />
              ) : (
                <AlertTriangle className="h-10 w-10 text-[var(--danger)]" />
              )}
              <h3 className="text-base font-semibold text-[var(--text-primary)]">
                {isEncrypted ? t("pdf_protected_title") : t("pdf_open_error_title")}
              </h3>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {errorMsg}
              </p>
              {isEncrypted && (
                <button
                  type="button"
                  onClick={onRequestUnlock}
                  className="glass-btn glass-btn-primary mt-1"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>{t("Unlock PDF")}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {!loading && !errorMsg && pageCount > 0 && (
          <div className="mx-auto flex w-fit min-w-full flex-col items-center gap-6">
            {pageRows.map((row) => (
              <div
                key={row.join("-")}
                className="flex flex-nowrap items-start justify-center gap-5"
              >
                {row.map((pageNum) => (
                  <PdfPageImage
                    key={pageNum}
                    path={path}
                    pageNumber={pageNum}
                    baseSize={pageSizes[pageNum - 1] || DEFAULT_PAGE_SIZE}
                    zoom={zoom}
                    scrollRootRef={scrollContainerRef}
                    onVisibilityChange={handleVisibilityChange}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
