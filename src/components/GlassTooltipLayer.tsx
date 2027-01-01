import { useEffect, useRef, useState } from "react";

type TipSide = "top" | "bottom" | "left" | "right";

interface TooltipState {
  text: string;
  side: TipSide;
  x: number;
  y: number;
}

const SHOW_DELAY_MS = 80;
const GAP = 8;
const VIEWPORT_PAD = 8;

function computeCoords(
  rect: DOMRect,
  side: TipSide,
  tipW: number,
  tipH: number
): { x: number; y: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let x = 0;
  let y = 0;

  if (side === "left") {
    x = rect.left - tipW - GAP;
    y = rect.top + rect.height / 2 - tipH / 2;
  } else if (side === "right") {
    x = rect.right + GAP;
    y = rect.top + rect.height / 2 - tipH / 2;
  } else if (side === "top") {
    x = rect.left + rect.width / 2 - tipW / 2;
    y = rect.top - tipH - GAP;
  } else {
    x = rect.left + rect.width / 2 - tipW / 2;
    y = rect.bottom + GAP;
  }

  x = Math.max(VIEWPORT_PAD, Math.min(vw - tipW - VIEWPORT_PAD, x));
  y = Math.max(VIEWPORT_PAD, Math.min(vh - tipH - VIEWPORT_PAD, y));
  return { x, y };
}

export default function GlassTooltipLayer() {
  const [tip, setTip] = useState<TooltipState | null>(null);
  const timerRef = useRef<number | null>(null);
  const activeElRef = useRef<HTMLElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const pendingRectRef = useRef<{ rect: DOMRect; side: TipSide; text: string } | null>(
    null
  );

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const hide = () => {
      clearTimer();
      activeElRef.current = null;
      pendingRectRef.current = null;
      setTip(null);
    };

    const handleMouseOver = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const el = target?.closest?.("[data-tip]") as HTMLElement | null;
      if (!el) {
        hide();
        return;
      }
      if (el === activeElRef.current) return;

      const text = el.getAttribute("data-tip")?.trim();
      if (!text) {
        hide();
        return;
      }
      const rawSide = el.getAttribute("data-tip-side");
      const side: TipSide =
        rawSide === "top" || rawSide === "left" || rawSide === "right"
          ? rawSide
          : "bottom";

      clearTimer();
      activeElRef.current = el;

      timerRef.current = window.setTimeout(() => {
        if (activeElRef.current !== el || !el.isConnected) return;
        const rect = el.getBoundingClientRect();
        pendingRectRef.current = { rect, side, text };
        const estW = Math.min(320, text.length * 6.8 + 22);
        const estH = 30;
        const { x, y } = computeCoords(rect, side, estW, estH);
        setTip({ text, side, x, y });
      }, SHOW_DELAY_MS);
    };

    const handleMouseOut = (e: MouseEvent) => {
      const current = activeElRef.current;
      if (!current) return;
      const related = e.relatedTarget as Node | null;
      if (related && current.contains(related)) return;
      hide();
    };

    document.addEventListener("mouseover", handleMouseOver, true);
    document.addEventListener("mouseout", handleMouseOut, true);
    window.addEventListener("mousedown", hide, true);
    window.addEventListener("wheel", hide, true);
    window.addEventListener("keydown", hide, true);
    window.addEventListener("blur", hide);

    return () => {
      clearTimer();
      document.removeEventListener("mouseover", handleMouseOver, true);
      document.removeEventListener("mouseout", handleMouseOut, true);
      window.removeEventListener("mousedown", hide, true);
      window.removeEventListener("wheel", hide, true);
      window.removeEventListener("keydown", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, []);

  // Re-clamp accurately once rendered tooltip dimensions are known
  useEffect(() => {
    if (!tip || !tipRef.current || !pendingRectRef.current) return;
    const { rect, side } = pendingRectRef.current;
    const box = tipRef.current.getBoundingClientRect();
    const { x, y } = computeCoords(rect, side, box.width, box.height);
    if (Math.abs(x - tip.x) > 1 || Math.abs(y - tip.y) > 1) {
      setTip((prev) => (prev ? { ...prev, x, y } : prev));
    }
  }, [tip]);

  if (!tip) return null;

  return (
    <div
      ref={tipRef}
      role="tooltip"
      className="glass-tooltip"
      style={{
        left: `${Math.round(tip.x)}px`,
        top: `${Math.round(tip.y)}px`,
      }}
    >
      {tip.text}
    </div>
  );
}
