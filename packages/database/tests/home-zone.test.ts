import { describe, expect, it } from "vitest";
import { homeTime, validZone, zoneCity } from "../src/view/home-zone.ts";

const row = (zone: unknown, date: unknown) =>
  ({ id: "r", values: { tz: zone, when: date } }) as never;

describe("EC-DBX-50 · an event's own time zone", () => {
  it("shows the start time in the row's zone when it differs from the view's", () => {
    const h = homeTime(row("America/New_York", "2026-03-10T15:00:00Z"), "tz", "when", "UTC", "en");
    expect(h).toEqual({ time: "11:00 AM", zone: "America/New_York" });
  });

  it("is DST-correct (the same wall time in January and July is a different UTC offset)", () => {
    const winter = homeTime(row("Europe/Paris", "2026-01-15T09:00:00Z"), "tz", "when", "UTC", "en");
    const summer = homeTime(row("Europe/Paris", "2026-07-15T09:00:00Z"), "tz", "when", "UTC", "en");
    expect(winter?.time).toBe("10:00 AM");
    expect(summer?.time).toBe("11:00 AM");
  });

  it("reads the start of a range", () => {
    const value = { start: "2026-03-10T15:00:00Z", end: "2026-03-10T16:00:00Z" };
    expect(homeTime(row("Asia/Riyadh", value), "tz", "when", "UTC", "en")?.time).toBe("6:00 PM");
  });

  it("is null for no zone, an invalid zone, the same zone, or an all-day date", () => {
    expect(homeTime(row("", "2026-03-10T15:00:00Z"), "tz", "when", "UTC", "en")).toBeNull();
    expect(
      homeTime(row("Mars/Olympus", "2026-03-10T15:00:00Z"), "tz", "when", "UTC", "en"),
    ).toBeNull();
    expect(homeTime(row("UTC", "2026-03-10T15:00:00Z"), "tz", "when", "UTC", "en")).toBeNull();
    expect(homeTime(row("Asia/Riyadh", "2026-03-10"), "tz", "when", "UTC", "en")).toBeNull();
    expect(homeTime(row(42, "2026-03-10T15:00:00Z"), "tz", "when", "UTC", "en")).toBeNull();
  });

  it("validZone / zoneCity", () => {
    expect(validZone(" Asia/Riyadh ")).toBe("Asia/Riyadh");
    expect(validZone("nope")).toBeNull();
    expect(zoneCity("America/Argentina/Buenos_Aires")).toBe("Buenos Aires");
  });
});
