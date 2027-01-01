import { useSyncExternalStore } from "react";

type LocaleDict = Record<string, string>;

const localeModules = import.meta.glob<{ default: LocaleDict }>(
  "./locales/*.json",
  { eager: true }
);

const locales: Record<string, LocaleDict> = {};

for (const [filePath, mod] of Object.entries(localeModules)) {
  const match = filePath.match(/\/([a-zA-Z0-9_-]+)\.json$/);
  if (match && mod && mod.default) {
    locales[match[1].toLowerCase()] = mod.default;
  }
}

let currentLanguage = locales["es"] ? "es" : locales["en"] ? "en" : Object.keys(locales)[0] || "en";

const listeners = new Set<(lang: string) => void>();

export interface LanguageOption {
  code: string;
  name: string;
}

export function isRtlLanguage(code: string = currentLanguage): boolean {
  return code === "ar" || code === "ur";
}

function syncDocumentLanguage(code: string): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = code;
    document.documentElement.dir = isRtlLanguage(code) ? "rtl" : "ltr";
  }
}

syncDocumentLanguage(currentLanguage);

export function getAvailableLanguages(): LanguageOption[] {
  return Object.entries(locales)
    .map(([code, dict]) => ({
      code,
      name: dict["_language_name"] || code.toUpperCase(),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getLanguage(): string {
  return currentLanguage;
}

export function setLanguage(code: string): string {
  const normalized = (code || "").toLowerCase();
  if (locales[normalized]) {
    currentLanguage = normalized;
  } else if (normalized.includes("-")) {
    const base = normalized.split("-")[0];
    if (locales[base]) {
      currentLanguage = base;
    }
  }
  syncDocumentLanguage(currentLanguage);
  listeners.forEach((fn) => fn(currentLanguage));
  return currentLanguage;
}

export function subscribeLanguage(fn: (lang: string) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useLanguage(): string {
  return useSyncExternalStore(subscribeLanguage, getLanguage, getLanguage);
}

function formatMessage(template: string, args: Array<string | number>): string {
  if (!args.length) return template;

  // Support indexed placeholders ({0}, {1}, ...) first
  let hasIndexed = false;
  let result = template.replace(/\{(\d+)\}/g, (_match, indexStr) => {
    const idx = Number(indexStr);
    if (idx >= 0 && idx < args.length) {
      hasIndexed = true;
      return String(args[idx]);
    }
    return _match;
  });

  if (hasIndexed) return result;

  // Support sequential placeholders ({})
  let seqIdx = 0;
  result = result.replace(/\{\}/g, () => {
    if (seqIdx < args.length) {
      return String(args[seqIdx++]);
    }
    return "{}";
  });

  return result;
}

export function t(key: string, ...args: Array<string | number>): string {
  const activeDict = locales[currentLanguage];
  const fallbackEn = locales["en"];
  const raw =
    (activeDict && Object.prototype.hasOwnProperty.call(activeDict, key)
      ? activeDict[key]
      : undefined) ??
    (fallbackEn && Object.prototype.hasOwnProperty.call(fallbackEn, key)
      ? fallbackEn[key]
      : undefined) ??
    key;

  return formatMessage(raw, args);
}
