export type Appearance = "light" | "dark";

export function normalizeAppearance(value: unknown): Appearance {
  return value === "dark" ? "dark" : "light";
}