import { useState, type ReactNode } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { t } from "../i18n";
import { sanitizePdf } from "../lib/api";
import { getBaseName } from "../lib/types";

interface SanitizePanelProps {
  activePdfPath: string;
  busy: boolean;
  runAction: (fn: () => Promise<void>) => Promise<void>;
  pickSavePdf: (suffix: string) => Promise<string | null>;
  onOpenDocument: (path: string) => void;
  onToast: (type: "success" | "error" | "info", message: string) => void;
  requirePdfNotice: () => ReactNode;
}

export default function SanitizePanel({
  activePdfPath,
  busy,
  runAction,
  pickSavePdf,
  onOpenDocument,
  onToast,
  requirePdfNotice,
}: SanitizePanelProps) {
  const [stripMetadata, setStripMetadata] = useState(true);
  const [stripJavascript, setStripJavascript] = useState(true);
  const [stripActions, setStripActions] = useState(true);
  const [stripAttachments, setStripAttachments] = useState(true);
  const [stripAnnotations, setStripAnnotations] = useState(false);

  const options = [
    { labelKey: "san_metadata", checked: stripMetadata, set: setStripMetadata },
    { labelKey: "san_javascript", checked: stripJavascript, set: setStripJavascript },
    { labelKey: "san_actions", checked: stripActions, set: setStripActions },
    { labelKey: "san_attachments", checked: stripAttachments, set: setStripAttachments },
    { labelKey: "san_annotations", checked: stripAnnotations, set: setStripAnnotations },
  ];

  return (
    <div className="flex flex-col gap-3">
      {!activePdfPath && requirePdfNotice()}
      <p className="text-[11px] leading-snug text-[var(--text-muted)]">{t("san_desc")}</p>

      <div className="flex flex-col gap-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-surface)] p-3">
        {options.map((opt) => (
          <label
            key={opt.labelKey}
            className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]"
          >
            <input
              type="checkbox"
              checked={opt.checked}
              onChange={(e) => opt.set(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>{t(opt.labelKey)}</span>
          </label>
        ))}
      </div>

      <button
        type="button"
        disabled={busy || !activePdfPath}
        onClick={() =>
          runAction(async () => {
            const out = await pickSavePdf("_sanitized");
            if (!out) return;
            const res = await sanitizePdf(
              activePdfPath,
              out,
              stripMetadata,
              stripJavascript,
              stripActions,
              stripAnnotations,
              stripAttachments
            );
            onToast("success", t("san_done", getBaseName(res)));
            onOpenDocument(res);
          })
        }
        className="glass-btn glass-btn-primary w-full"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
        <span>{t("san_apply")}</span>
      </button>
    </div>
  );
}
