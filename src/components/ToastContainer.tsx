import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import type { ToastItem } from "../lib/types";

interface ToastContainerProps {
  toasts: ToastItem[];
  rightOffset?: boolean;
  onDismiss: (id: number) => void;
}

export default function ToastContainer({
  toasts,
  rightOffset = false,
  onDismiss,
}: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className={`pointer-events-none fixed bottom-4 z-50 flex max-w-sm flex-col gap-2 transition-all duration-200 ${
        rightOffset ? "right-[68px]" : "right-4"
      }`}
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="glass-elevated animate-glass-in pointer-events-auto flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-xs"
        >
          {toast.type === "success" && (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]" />
          )}
          {toast.type === "error" && (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger)]" />
          )}
          {toast.type === "info" && (
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
          )}
          <span className="flex-1 leading-relaxed text-[var(--text-primary)]">
            {toast.message}
          </span>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            className="shrink-0 rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
