import type { DictionaryKey } from "@/lib/i18n/dictionary";

/** Morning / afternoon / evening in India Standard Time. */
export function greetingKey(date: Date = new Date()): DictionaryKey {
  const hourText = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    hour12: false,
  }).format(date);
  const hour = Number.parseInt(hourText, 10);
  if (hour < 12) return "greeting_morning";
  if (hour < 17) return "greeting_afternoon";
  return "greeting_evening";
}

/**
 * Short original encouragement notes. They are our own words, so they are
 * never attributed to a famous person (ui-ux-guidelines section 6).
 */
export const DAILY_NOTES = [
  "A little progress still counts.",
  "One concept at a time is enough for today.",
  "You can restart your routine any day, including today.",
  "Understanding grows when you come back to it.",
  "A short review now saves a longer one later.",
  "Curiosity is the habit behind every good answer.",
  "Mistakes are information, not a verdict.",
] as const;

export function dailyNote(date: Date = new Date()): string {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const dayOfYear = Math.floor((date.getTime() - start) / 86_400_000);
  return DAILY_NOTES[dayOfYear % DAILY_NOTES.length] ?? DAILY_NOTES[0];
}
