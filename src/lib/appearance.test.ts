import { describe, expect, it } from "vitest";
import { normalizeAppearance } from "./appearance";

describe("appearance preference", () => {
  it("keeps the saved Light choice", () => {
    expect(normalizeAppearance("light")).toBe("light");
  });
  it("keeps the saved Dark choice", () => {
    expect(normalizeAppearance("dark")).toBe("dark");
  });
  it("defaults an unset preference to Light", () => {
    expect(normalizeAppearance(null)).toBe("light");
    expect(normalizeAppearance(undefined)).toBe("light");
  });
});