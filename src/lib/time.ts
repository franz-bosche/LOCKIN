/** Un giorno di calendario locale, "YYYY-MM-DD". Mai un istante: così l'ora legale non lo sposta. */
export type Day = string;

const cache = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string) {
  let f = cache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    cache.set(tz, f);
  }
  return f;
}

export function localNow(at: Date, tz: string): { day: Day; minutes: number } {
  const p = Object.fromEntries(formatter(tz).formatToParts(at).map((x) => [x.type, x.value]));
  return {
    day: `${p.year}-${p.month}-${p.day}`,
    minutes: Number(p.hour) * 60 + Number(p.minute),
  };
}

export function isValidTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function isDay(value: string): value is Day {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function addDays(day: Day, n: number): Day {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: Day, to: Day) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** 0 = lunedì … 6 = domenica */
export function weekday(day: Day) {
  return (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
}

export function parseTime(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return h! * 60 + m!;
}

function tzOffsetMinutes(utcMs: number, tz: string) {
  const local = localNow(new Date(utcMs), tz);
  const [y, mo, d] = local.day.split("-").map(Number);
  const localAsUtc = Date.UTC(y!, mo! - 1, d!, Math.floor(local.minutes / 60), local.minutes % 60);
  return (localAsUtc - utcMs) / 60_000;
}

/** Converte giorno locale + "HH:MM" nel fuso orario dell'utente in un istante UTC (gestisce ora legale e orari inesistenti). */
export function localDateTimeToUtc(day: Day, hhmm: string, tz: string): Date {
  const [y, mo, d] = day.split("-").map(Number);
  const [h, m] = hhmm.split(":").map(Number);
  const target = Date.UTC(y!, mo! - 1, d!, h!, m!, 0, 0);
  const off1 = tzOffsetMinutes(target, tz);
  let candidate = target - off1 * 60_000;
  const off2 = tzOffsetMinutes(candidate, tz);
  if (off2 !== off1) candidate = target - off2 * 60_000;
  return new Date(candidate);
}

const DEFAULT_DAY_OPTIONS: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" };
const dayFormatters = new Map<string, Intl.DateTimeFormat>();

function dayFormatter(options: Intl.DateTimeFormatOptions) {
  const key = Object.keys(options)
    .sort()
    .map((k) => `${k}:${String(options[k as keyof Intl.DateTimeFormatOptions])}`)
    .join("|");
  let f = dayFormatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("it-IT", { ...options, timeZone: "UTC" });
    dayFormatters.set(key, f);
  }
  return f;
}

export function formatDay(day: Day, options: Intl.DateTimeFormatOptions = DEFAULT_DAY_OPTIONS) {
  return dayFormatter(options).format(new Date(`${day}T00:00:00Z`));
}

export function formatMinutes(min: number) {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const rest = m % 60;
  return rest ? `${Math.floor(m / 60)} h ${rest} min` : `${Math.floor(m / 60)} h`;
}
