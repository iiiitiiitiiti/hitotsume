import { describe, expect, it } from "vitest";
import { formatAsOf } from "../src/dashboard/Boxes";

describe("formatAsOf", () => {
  it("取った時刻を「H:MM現在」で出す", () => {
    expect(formatAsOf(new Date(2026, 11, 15, 12, 45).toISOString())).toBe("12:45現在");
    expect(formatAsOf(new Date(2026, 11, 15, 9, 5).toISOString())).toBe("9:05現在");
  });
  it("読めない時刻なら空", () => {
    expect(formatAsOf("")).toBe("");
  });
});
