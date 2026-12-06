import { describe, expect, it } from "vitest";
import { accentOptions, resolveAccent } from "../src/theme";

function luminance(hex: string): number {
  const channels = [1, 3, 5]
    .map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255)
    .map((value) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
    );
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}
function contrast(foreground: string, background: string): number {
  const values = [luminance(foreground), luminance(background)];
  return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
}

describe("accent palettes", () => {
  it("offers twelve distinct colors with readable button text in light and dark themes", () => {
    expect(accentOptions).toHaveLength(12);
    expect(new Set(accentOptions.map((option) => option.id)).size).toBe(12);
    expect(new Set(accentOptions.map((option) => option.light)).size).toBe(12);
    for (const option of accentOptions) {
      expect(
        contrast(option.light, "#ffffff"),
        `${option.id} light button`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(option.dark, "#102830"),
        `${option.id} dark button`,
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(option.dark, "#14242c"),
        `${option.id} dark text`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("uses each legacy theme's corresponding accent until a color is chosen", () => {
    expect(resolveAccent("classic")).toBe("indigo");
    expect(resolveAccent("aqua-light")).toBe("teal");
    expect(resolveAccent("aqua-dark")).toBe("teal");
    expect(resolveAccent("aqua-dark", "rose")).toBe("rose");
    expect(resolveAccent("classic", "rose")).toBe("rose");
  });
});
