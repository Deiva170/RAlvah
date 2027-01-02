import {
  ArrowLeftRight,
  BookCopy,
  Crop,
  Droplets,
  EyeOff,
  FileCheck2,
  FileEdit,
  FolderSync,
  GitCompare,
  Hash,
  Image as ImageIcon,
  Layers,
  Lock,
  Minimize2,
  PenTool,
  Printer,
  RotateCw,
  ScanText,
  Scissors,
  ShieldCheck,
  Stamp,
  Tag,
  Wrench,
} from "lucide-react";
import { t } from "../i18n";
import type { ToolId } from "../lib/types";

interface RightToolRailProps {
  activeTool: ToolId | null;
  inspectorOpen: boolean;
  onSelectTool: (tool: ToolId) => void;
}

interface RailItem {
  id: ToolId;
  labelKey: string;
  icon: typeof FileEdit;
}

const RAIL_ITEMS: RailItem[] = [
  { id: "edit", labelKey: "rail_edit", icon: FileEdit },
  { id: "ocr", labelKey: "rail_ocr", icon: ScanText },
  { id: "organize", labelKey: "rail_organize", icon: Layers },
  { id: "page_tools", labelKey: "rail_page_tools", icon: BookCopy },
  { id: "merge", labelKey: "rail_merge", icon: FileCheck2 },
  { id: "split", labelKey: "rail_split", icon: Scissors },
  { id: "rotate", labelKey: "rail_rotate", icon: RotateCw },
  { id: "crop", labelKey: "rail_crop", icon: Crop },
  { id: "watermark", labelKey: "rail_watermark", icon: Droplets },
  { id: "sign", labelKey: "rail_sign", icon: PenTool },
  { id: "page_numbers", labelKey: "rail_page_numbers", icon: Hash },
  { id: "security", labelKey: "rail_security", icon: Lock },
  { id: "compress", labelKey: "rail_compress", icon: Minimize2 },
  { id: "redact", labelKey: "rail_redact", icon: EyeOff },
  { id: "sanitize", labelKey: "rail_sanitize", icon: ShieldCheck },
  { id: "flatten", labelKey: "rail_flatten", icon: Stamp },
  { id: "metadata", labelKey: "rail_metadata", icon: Tag },
  { id: "compare", labelKey: "rail_compare", icon: GitCompare },
  { id: "repair", labelKey: "rail_repair", icon: Wrench },
  { id: "convert", labelKey: "rail_convert", icon: ArrowLeftRight },
  { id: "images", labelKey: "rail_images", icon: ImageIcon },
  { id: "print_tools", labelKey: "rail_print_tools", icon: Printer },
  { id: "batch_ocr", labelKey: "rail_batch_ocr", icon: FolderSync },
];

export default function RightToolRail({
  activeTool,
  inspectorOpen,
  onSelectTool,
}: RightToolRailProps) {
  return (
    <aside
      className="glass-panel glass-scrollbar relative z-20 flex h-full w-[52px] shrink-0 flex-col items-center gap-1 overflow-y-auto border-y-0 border-r-0 px-1.5 py-2.5"
      style={{ borderRadius: 0 }}
    >
      {RAIL_ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive = inspectorOpen && activeTool === item.id;
        const label = t(item.labelKey);
        return (
          <button
            key={item.id}
            type="button"
            data-tip={label}
            data-tip-side="left"
            aria-label={label}
            onClick={() => onSelectTool(item.id)}
            className={`group relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-all duration-150 ${
              isActive
                ? "bg-[var(--accent)] text-white shadow-[0_4px_14px_var(--accent-soft)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--glass-hover)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Icon className="h-[17px] w-[17px]" />
          </button>
        );
      })}
    </aside>
  );
}
