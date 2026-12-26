import type { DeliverySlot } from "@/lib/types";

export const VALID_SLOTS: DeliverySlot[] = ["morning", "afternoon", "evening"];
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export interface IstDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  dayOfWeek: number; // 0 = Sunday, 6 = Saturday
  iso: string; // YYYY-MM-DD
}

export function getIstDateParts(baseDate: Date = new Date()): IstDateParts {
  const istMs = baseDate.getTime() + IST_OFFSET_MS;
  const d = new Date(istMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const dayOfWeek = d.getUTCDay();
  const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { year, month, day, dayOfWeek, iso };
}

export function addDaysToIstIso(baseIso: string, offsetDays: number): IstDateParts {
  const [y, m, d] = baseIso.split("-").map(Number);
  const utc = Date.UTC(y, m - 1, d + offsetDays);
  const dt = new Date(utc);
  const year = dt.getUTCFullYear();
  const month = dt.getUTCMonth() + 1;
  const day = dt.getUTCDate();
  return {
    year,
    month,
    day,
    dayOfWeek: dt.getUTCDay(),
    iso: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
  };
}

export function diffDaysBetweenIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split("-").map(Number);
  const [ty, tm, td] = toIso.split("-").map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86400000);
}

export interface DateValidationResult {
  valid: boolean;
  iso?: string;
  dayOffset?: number;
  reason?: "INVALID_FORMAT" | "PAST_DATE" | "TOO_FAR_AHEAD" | "SUNDAY_NOT_ALLOWED";
  validOptions: Array<{ iso: string; label: string; dayOffset: number }>;
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function getValidDeliveryDateOptions(now: Date = new Date()): Array<{
  iso: string;
  label: string;
  dayOffset: number;
}> {
  const today = getIstDateParts(now);
  const options: Array<{ iso: string; label: string; dayOffset: number }> = [];
  for (let offset = 0; offset <= 3; offset++) {
    const candidate = addDaysToIstIso(today.iso, offset);
    if (candidate.dayOfWeek !== 0) {
      const dayLabel = DAY_NAMES[candidate.dayOfWeek];
      options.push({
        iso: candidate.iso,
        label: `${dayLabel} (${candidate.iso})`,
        dayOffset: offset,
      });
    }
  }
  return options;
}

export function validateReattemptDate(
  dateIso: string | null | undefined,
  now: Date = new Date()
): DateValidationResult {
  const validOptions = getValidDeliveryDateOptions(now);
  if (!dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
    return { valid: false, reason: "INVALID_FORMAT", validOptions };
  }

  const today = getIstDateParts(now);
  const [y, m, d] = dateIso.split("-").map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return { valid: false, reason: "INVALID_FORMAT", validOptions };
  }

  const offset = diffDaysBetweenIso(today.iso, dateIso);
  if (offset < 0) {
    return { valid: false, iso: dateIso, dayOffset: offset, reason: "PAST_DATE", validOptions };
  }
  if (offset > 3) {
    return { valid: false, iso: dateIso, dayOffset: offset, reason: "TOO_FAR_AHEAD", validOptions };
  }
  if (check.getUTCDay() === 0) {
    return {
      valid: false,
      iso: dateIso,
      dayOffset: offset,
      reason: "SUNDAY_NOT_ALLOWED",
      validOptions,
    };
  }
  return { valid: true, iso: dateIso, dayOffset: offset, validOptions };
}

export function resolveWeekdayToIso(weekdayName: string, now: Date = new Date()): string | null {
  const target = weekdayName.trim().toLowerCase();
  const map: Record<string, number> = {
    sunday: 0, sun: 0, ravivar: 0, itwaar: 0, "रविवार": 0, "ஞாயிறு": 0,
    monday: 1, mon: 1, somvar: 1, "सोमवार": 1, "திங்கள்": 1,
    tuesday: 2, tue: 2, mangalvar: 2, "मंगलवार": 2, "செவ்வாய்": 2,
    wednesday: 3, wed: 3, budhvar: 3, "बुधवार": 3, "புதன்": 3,
    thursday: 4, thu: 4, guruvar: 4, "गुरुवार": 4, "வியாழன்": 4,
    friday: 5, fri: 5, shukravar: 5, "शुक्रवार": 5, "வெள்ளி": 5,
    saturday: 6, sat: 6, shanivar: 6, "शनिवार": 6, "சனி": 6,
  };
  const dow = map[target];
  if (dow === undefined) return null;
  const today = getIstDateParts(now);
  for (let offset = 0; offset <= 7; offset++) {
    const candidate = addDaysToIstIso(today.iso, offset);
    if (candidate.dayOfWeek === dow) return candidate.iso;
  }
  return null;
}

export function normalizeSlot(raw: string | null | undefined): DeliverySlot | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (
    s === "morning" ||
    /\b(morning|subah|savere|am|9\s*am|10\s*am|11\s*am)\b/i.test(s) ||
    /सुबह|सवेरे|காலை/.test(raw)
  ) {
    return "morning";
  }
  if (
    s === "afternoon" ||
    /\b(afternoon|dopahar|dopeher|noon|12\s*pm|1\s*pm|2\s*pm|3\s*pm)\b/i.test(s) ||
    /दोपहर|மதியம்/.test(raw)
  ) {
    return "afternoon";
  }
  if (
    s === "evening" ||
    /\b(evening|shaam|sham|raat|night|4\s*pm|5\s*pm|6\s*pm|7\s*pm|8\s*pm)\b/i.test(s) ||
    /शाम|सायं|மாலை/.test(raw)
  ) {
    return "evening";
  }
  return null;
}

export function hasUnsupportedSlotMention(text: string): boolean {
  return /\b(midnight|12\s*am|1\s*am|2\s*am|3\s*am|4\s*am|5\s*am|6\s*am|10\s*pm|11\s*pm|late\s*night|aadhi\s*raat|early\s*morning\s*5)\b/i.test(
    text
  );
}
