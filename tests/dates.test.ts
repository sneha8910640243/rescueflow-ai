import { describe, expect, it } from "vitest";
import {
  getIstDateParts,
  normalizeSlot,
  validateReattemptDate,
  resolveWeekdayToIso,
  hasUnsupportedSlotMention,
} from "@/lib/engine/dates";

describe("IST Date & Slot Validation", () => {
  // Thursday 2026-12-24 10:00 IST (04:30 UTC)
  const thursdayIst = new Date("2026-12-24T04:30:00.000Z");

  it("computes correct Asia/Kolkata date parts across UTC midnight boundary", () => {
    // 2026-12-24 20:00 UTC is 2026-12-25 01:30 IST
    const lateUtc = new Date("2026-12-24T20:00:00.000Z");
    const parts = getIstDateParts(lateUtc);
    expect(parts.iso).toBe("2026-12-25");
  });

  it("accepts today through +3 days when not Sunday", () => {
    expect(validateReattemptDate("2026-12-24", thursdayIst).valid).toBe(true); // Thu (0)
    expect(validateReattemptDate("2026-12-25", thursdayIst).valid).toBe(true); // Fri (+1)
    expect(validateReattemptDate("2026-12-26", thursdayIst).valid).toBe(true); // Sat (+2)
  });

  it("rejects Sunday delivery dates", () => {
    // 2026-12-27 is Sunday (+3)
    const res = validateReattemptDate("2026-12-27", thursdayIst);
    expect(res.valid).toBe(false);
    expect(res.reason).toBe("SUNDAY_NOT_ALLOWED");
    expect(res.validOptions.every((o) => o.iso !== "2026-12-27")).toBe(true);
  });

  it("rejects past dates and dates beyond +3 days", () => {
    const past = validateReattemptDate("2026-12-23", thursdayIst);
    expect(past.valid).toBe(false);
    expect(past.reason).toBe("PAST_DATE");

    const far = validateReattemptDate("2026-12-29", thursdayIst);
    expect(far.valid).toBe(false);
    expect(far.reason).toBe("TOO_FAR_AHEAD");
  });

  it("resolves multilingual weekdays", () => {
    expect(resolveWeekdayToIso("Sunday", thursdayIst)).toBe("2026-12-27");
    expect(resolveWeekdayToIso("रविवार", thursdayIst)).toBe("2026-12-27");
    expect(resolveWeekdayToIso("ஞாயிறு", thursdayIst)).toBe("2026-12-27");
  });

  it("normalizes supported slots in EN/HI/Hinglish/TA and flags unsupported slots", () => {
    expect(normalizeSlot("morning")).toBe("morning");
    expect(normalizeSlot("subah")).toBe("morning");
    expect(normalizeSlot("सुबह")).toBe("morning");
    expect(normalizeSlot("காலை")).toBe("morning");
    expect(normalizeSlot("dopahar")).toBe("afternoon");
    expect(normalizeSlot("दोपहर")).toBe("afternoon");
    expect(normalizeSlot("மதியம்")).toBe("afternoon");
    expect(normalizeSlot("shaam")).toBe("evening");
    expect(normalizeSlot("शाम")).toBe("evening");
    expect(normalizeSlot("மாலை")).toBe("evening");
    expect(hasUnsupportedSlotMention("Deliver at midnight 12 am")).toBe(true);
    expect(hasUnsupportedSlotMention("Deliver at 11 pm late night")).toBe(true);
  });
});
