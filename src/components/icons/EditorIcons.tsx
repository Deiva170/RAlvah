import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

interface SwatchIconProps extends IconProps {
  color?: string;
}

const baseProps: Pick<SVGProps<SVGSVGElement>, "viewBox" | "fill" | "xmlns" | "aria-hidden"> = {
  viewBox: "0 0 20 20",
  fill: "none",
  xmlns: "http://www.w3.org/2000/svg",
  "aria-hidden": true,
};

/* ===================== HEADER & THEME ICONS ===================== */

export function ThemeSunIcon({ className = "h-[18px] w-[18px]", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <circle cx="10" cy="10" r="3.6" fill="#FBBF24" fillOpacity="0.28" stroke="#FBBF24" strokeWidth="1.7" />
      <path
        d="M10 2.1v2.05M10 15.85v2.05M2.1 10h2.05M15.85 10h2.05M4.42 4.42l1.45 1.45M14.13 14.13l1.45 1.45M15.58 4.42l-1.45 1.45M5.87 14.13l-1.45 1.45"
        stroke="#FBBF24"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ThemeMoonIcon({ className = "h-[18px] w-[18px]", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M14.85 12.68A6.3 6.3 0 0 1 7.32 5.15a6.3 6.3 0 0 1 .48-2.42 6.55 6.55 0 1 0 9.47 9.47c-.76.3-1.58.48-2.42.48Z"
        fill="#60A5FA"
        fillOpacity="0.28"
        stroke="#60A5FA"
        strokeWidth="1.65"
        strokeLinejoin="round"
      />
      <path
        d="M14.2 3.2v2.4M13 4.4h2.4"
        stroke="#60A5FA"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <circle cx="16.9" cy="7.4" r="0.9" fill="#60A5FA" />
    </svg>
  );
}

export function SettingsGearIcon({ className = "h-[18px] w-[18px]", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <circle cx="10" cy="10" r="2.75" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M10 2.5l1.15.12.42 1.7a5.6 5.6 0 0 1 1.4.58l1.52-.87 1.63 1.63-.87 1.52c.25.44.44.91.58 1.4l1.7.42.12 1.15-.12 1.15-1.7.42a5.6 5.6 0 0 1-.58 1.4l.87 1.52-1.63 1.63-1.52-.87a5.6 5.6 0 0 1-1.4.58l-.42 1.7L10 17.5l-1.15-.12-.42-1.7a5.6 5.6 0 0 1-1.4-.58l-1.52.87-1.63-1.63.87-1.52a5.6 5.6 0 0 1-.58-1.4l-1.7-.42L2.35 10l.12-1.15 1.7-.42c.14-.49.33-.96.58-1.4l-.87-1.52 1.63-1.63 1.52.87c.44-.25.91-.44 1.4-.58l.42-1.7L10 2.5Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* ===================== WINDOW CONTROLS ===================== */

export function WinMinimizeIcon({ className = "h-3.5 w-3.5", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path d="M4 10h12" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
    </svg>
  );
}

export function WinMaximizeIcon({ className = "h-3.5 w-3.5", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <rect x="4.5" y="4.5" width="11" height="11" rx="1.6" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

export function WinRestoreIcon({ className = "h-3.5 w-3.5", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <rect x="4" y="6.8" width="9.2" height="9.2" rx="1.4" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M6.8 6.8V5.4A1.4 1.4 0 0 1 8.2 4h6.4A1.4 1.4 0 0 1 16 5.4v6.4a1.4 1.4 0 0 1-1.4 1.4h-1.4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function WinCloseIcon({ className = "h-3.5 w-3.5", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M5 5l10 10M15 5L5 15"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

/* ===================== RICH-TEXT EDITOR ICONS ===================== */

export function Heading1Icon({ className = "h-4 w-4", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M3.2 5v10M9.8 5v10M3.2 10h6.6"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
      />
      <path
        d="M13.6 7.5 15.8 5.8V15M13.5 15h4.2"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Heading2Icon({ className = "h-4 w-4", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M2.8 5v10M9.2 5v10M2.8 10h6.4"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
      />
      <path
        d="M12.3 8.1c0-1.5 1.15-2.4 2.75-2.4 1.5 0 2.65.85 2.65 2.2 0 1.2-.85 2.1-2.1 3.15L12.3 15h5.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Heading3Icon({ className = "h-4 w-4", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M2.8 5v10M9.2 5v10M2.8 10h6.4"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
      />
      <path
        d="M12.5 7.2c.45-.9 1.35-1.5 2.55-1.5 1.45 0 2.45.8 2.45 2 0 1.15-.8 1.95-2.1 2.15 1.45.15 2.4 1 2.4 2.35 0 1.55-1.15 2.75-2.9 2.75-1.25 0-2.15-.55-2.65-1.45"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ParagraphIcon({ className = "h-4 w-4", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M9.6 10.6H7.2a3.3 3.3 0 1 1 0-6.6h7.5"
        fill="currentColor"
        fillOpacity="0.14"
      />
      <path
        d="M9.6 10.6H7.2a3.3 3.3 0 1 1 0-6.6h7.8M10.2 4v12M14 4v12"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BoldIcon({ className = "h-4 w-4", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M5.5 4h5.3a3.2 3.2 0 0 1 .4 6.38H5.5V4Z"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
      <path
        d="M5.5 10.35h6.15a3.3 3.3 0 0 1 0 6.6H5.5v-6.6Z"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ItalicIcon({ className = "h-4 w-4", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M9 4h6M5 16h6M12 4 8 16"
        stroke="currentColor"
        strokeWidth="1.95"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function UnderlineIcon({ className = "h-4 w-4", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M5.5 3.8v5.5a4.5 4.5 0 0 0 9 0V3.8"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path d="M4.2 16.6h11.6" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

export function TextColorIcon({
  className = "h-4 w-4",
  color = "#111827",
  ...props
}: SwatchIconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M5.6 13.4 10 3.2l4.4 10.2M7.3 9.9h5.4"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="3" y="15.2" width="14" height="2.8" rx="1.2" fill={color} />
      <rect x="3" y="15.2" width="14" height="2.8" rx="1.2" stroke="currentColor" strokeOpacity="0.28" strokeWidth="0.6" />
    </svg>
  );
}

export function HighlightColorIcon({
  className = "h-4 w-4",
  color = "#fef08a",
  ...props
}: SwatchIconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M12.7 3.2 16.4 6.9 9.5 13.8l-3.7-3.7 6.9-6.9Z"
        fill="currentColor"
        fillOpacity="0.14"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinejoin="round"
      />
      <path
        d="M5.8 10.1 4.2 13.6l2.3.5 3-0.3"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="3" y="15.4" width="14" height="2.8" rx="1.2" fill={color} />
      <rect x="3" y="15.4" width="14" height="2.8" rx="1.2" stroke="currentColor" strokeOpacity="0.32" strokeWidth="0.6" />
    </svg>
  );
}

export function BulletListIcon({ className = "h-4 w-4", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <circle cx="4.2" cy="5.2" r="1.4" fill="currentColor" />
      <circle cx="4.2" cy="10" r="1.4" fill="currentColor" />
      <circle cx="4.2" cy="14.8" r="1.4" fill="currentColor" />
      <path
        d="M8.1 5.2h8.4M8.1 10h8.4M8.1 14.8h8.4"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function OrderedListIcon({ className = "h-4 w-4", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M3.2 4.6 4.5 3.6V7M3.2 7h2.6"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3 10.2c0-.8.6-1.2 1.4-1.2s1.4.4 1.4 1.1c0 .7-.6 1.1-1.6 1.9L3 12.6h2.9"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3.1 15.1c.25-.4.7-.6 1.3-.6.8 0 1.4.4 1.4 1 0 .55-.45.95-1.15 1.05.75.1 1.25.5 1.25 1.1 0 .7-.65 1.15-1.55 1.15-.6 0-1.1-.2-1.35-.6"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M8.6 5.2h8M8.6 10h8M8.6 14.8h8"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function AlignLeftIcon({ className = "h-4 w-4", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M3 4.8h14M3 8.3h9.2M3 11.8h13M3 15.3h7.8"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function AlignCenterIcon({ className = "h-4 w-4", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M3 4.8h14M5.4 8.3h9.2M3.6 11.8h12.8M6.1 15.3h7.8"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function AlignRightIcon({ className = "h-4 w-4", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M3 4.8h14M7.8 8.3H17M4 11.8h13M9.2 15.3H17"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function AlignJustifyIcon({ className = "h-4 w-4", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M3 4.8h14M3 8.3h14M3 11.8h14M3 15.3h14"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function TableGridIcon({ className = "h-4 w-4", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <rect x="2.8" y="3.3" width="14.4" height="4" rx="1" fill="currentColor" fillOpacity="0.22" />
      <rect x="2.8" y="3.3" width="14.4" height="13.4" rx="2" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M2.8 7.5h14.4M2.8 12.1h14.4M7.6 7.5v9.2M12.4 7.5v9.2"
        stroke="currentColor"
        strokeWidth="1.45"
      />
    </svg>
  );
}

export function ImageInsertIcon({ className = "h-4 w-4", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <rect x="2.8" y="3.3" width="14.4" height="13.4" rx="2.2" fill="currentColor" fillOpacity="0.1" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="7.1" cy="7.4" r="1.5" fill="currentColor" />
      <path
        d="M3.4 14.5l3.6-3.7a1.1 1.1 0 0 1 1.56 0l1.94 2 2.1-2.2a1.1 1.1 0 0 1 1.6.03l2.45 2.7"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function UndoIcon({ className = "h-4 w-4", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M7.6 5.2 3.8 8.9l3.8 3.7"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M4.2 8.9h7.3a4.3 4.3 0 0 1 0 8.6H9.6"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function RedoIcon({ className = "h-4 w-4", ...props }: IconProps) {
  return (
    <svg {...baseProps} className={className} {...props}>
      <path
        d="M12.4 5.2 16.2 8.9l-3.8 3.7"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M15.8 8.9H8.5a4.3 4.3 0 0 0 0 8.6h1.9"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}
