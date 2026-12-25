import {
  ArrowLeftRight,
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
  RotateCw,
  ScanText,
  Scissors,
  Stamp,
  Tag,
  Wrench,
} from "lucide-react";
import type { ToolId } from "../lib/types";

interface RightToolRailProps {
  activeTool: ToolId | null;
  inspectorOpen: boolean;
  onSelectTool: (tool: ToolId) => void;
}

interface RailItem {
  id: ToolId;
  label: string;
  icon: typeof FileEdit;
}

const RAIL_ITEMS: RailItem[] = [
  { id: "edit", label: "Editar", icon: FileEdit },
  { id: "ocr", label: "OCR", icon: ScanText },
  { id: "organize", label: "Organizar", icon: Layers },
  { id: "merge", label: "Fusionar", icon: FileCheck2 },
  { id: "split", label: "Dividir", icon: Scissors },
  { id: "rotate", label: "Rotar", icon: RotateCw },
  { id: "crop", label: "Recortar", icon: Crop },
  { id: "watermark", label: "Marca de agua", icon: Droplets },
  { id: "sign", label: "Firmar", icon: PenTool },
  { id: "page_numbers", label: "Núm. página", icon: Hash },
  { id: "security", label: "Contraseña", icon: Lock },
  { id: "compress", label: "Comprimir", icon: Minimize2 },
  { id: "redact", label: "Censurar", icon: EyeOff },
  { id: "flatten", label: "Aplanar", icon: Stamp },
  { id: "metadata", label: "Metadatos", icon: Tag },
  { id: "compare", label: "Comparar", icon: GitCompare },
  { id: "repair", label: "Reparar", icon: Wrench },
  { id: "convert", label: "Convertir", icon: ArrowLeftRight },
  { id: "images", label: "Imágenes ↔ PDF", icon: ImageIcon },
  { id: "batch_ocr", label: "OCR por lotes", icon: FolderSync },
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
        return (
          <button
            key={item.id}
            type="button"
            data-tip={item.label}
            data-tip-side="left"
            aria-label={item.label}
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
