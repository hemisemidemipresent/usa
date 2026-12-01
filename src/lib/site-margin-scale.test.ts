import { describe, expect, it } from "vitest";
import { siteMarginScale } from "./site-margin-scale.ts";

describe("siteMarginScale", () => {
    it("is the same in both themes", () => {
        for (const side of ["D", "R", "I"] as const) {
            for (const margin of [0, 20, 60]) {
                expect(siteMarginScale(margin, side, "dark")).toBe(
                    siteMarginScale(margin, side, "light"),
                );
            }
        }
    });

    // The ends and middle of matplotlib's coolwarm.
    it("runs from D+60 through 0 to R+60", () => {
        expect(siteMarginScale(60, "D", "light")).toBe("#3b4cc0");
        expect(siteMarginScale(75, "D", "dark")).toBe("#3b4cc0");
        expect(siteMarginScale(0, "D", "light")).toBe("#dddddd");
        expect(siteMarginScale(0, "R", "light")).toBe("#dddddd");
        expect(siteMarginScale(60, "R", "light")).toBe("#b40426");
        expect(siteMarginScale(75, "R", "dark")).toBe("#b40426");
    });

    // matplotlib 3.11.2's coolwarm at entries 64 and 191 of 0–255.
    it.each([
        ["D", 127, "#8db0fe"],
        ["R", 127, "#f49a7b"],
    ] as const)(
        "fits coolwarm partway along the %s arm",
        (side, steps, expected) => {
            const color = siteMarginScale((60 * steps) / 255, side, "light");
            for (const start of [1, 3, 5]) {
                const channel = (hex: string) =>
                    parseInt(hex.slice(start, start + 2), 16);
                expect(
                    Math.abs(channel(color) - channel(expected)),
                ).toBeLessThanOrEqual(5);
            }
        },
    );

    it("runs to purple for Independents against R and magenta against D", () => {
        const color = siteMarginScale;
        for (const theme of ["light", "dark"] as const) {
            expect(color(0, "I", theme, "R")).toBe("#dddddd");
            expect(color(0, "I", theme, "D")).toBe("#dddddd");
            expect(color(60, "I", theme, "R")).toBe("#6e39b1");
            expect(color(75, "I", theme, "D")).toBe("#a0196a");
        }
        // Halfway, so the arms' own curves and hue drifts count: low for purple, high for magenta.
        expect(color(30, "I", "light", "R")).toBe("#b6a2f6");
        expect(color(30, "I", "light", "D")).toBe("#ef96a7");
    });
});
