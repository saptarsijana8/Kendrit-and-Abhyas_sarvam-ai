const LOCALE_BY_LANGUAGE: Record<string, string> = {
  en: "en-IN",
  hi: "hi-IN",
  bn: "bn-IN",
  ta: "ta-IN",
};

export function localeFor(language: string): string {
  return LOCALE_BY_LANGUAGE[language] ?? "en-IN";
}

export function formatDate(value: string | Date | null | undefined, language = "en"): string {
  if (!value) return "";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(localeFor(language), { day: "numeric", month: "short", year: "numeric" }).format(date);
}

export function formatTime(value: string | Date | null | undefined, language = "en"): string {
  if (!value) return "";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(localeFor(language), { hour: "numeric", minute: "2-digit" }).format(date);
}

/** Start of day in UTC as an ISO string, used for weekly buckets. */
export function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/** The last `count` days, oldest first, as YYYY-MM-DD keys. */
export function lastNDayKeys(count: number, now: Date = new Date()): string[] {
  const keys: string[] = [];
  const today = startOfUtcDay(now);
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(today.getTime() - i * 24 * 60 * 60 * 1000);
    keys.push(d.toISOString().slice(0, 10));
  }
  return keys;
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1).trimEnd() + "…";
}
