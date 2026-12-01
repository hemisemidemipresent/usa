import { describe, expect, it } from "vitest";
import {
    MARGIN_PALETTE,
    UNCONTESTED_COLORS,
    deeperShade,
    hexToOklch,
    oklchToHex,
    relativeLuminance,
    textColorOnFill,
} from "./colors.ts";

const allPaletteColors = [
    ...MARGIN_PALETTE.D,
    ...MARGIN_PALETTE.R,
    ...MARGIN_PALETTE.I,
    UNCONTESTED_COLORS.D,
    UNCONTESTED_COLORS.R,
];

describe("textColorOnFill", () => {
    it.each([
        ["#c6e1f5", "#1c1c1c"],
        ["#8ac2ea", "#1c1c1c"],
        ["#3895d6", "#ffffff"],
        ["#0b5fa0", "#ffffff"],
        ["#fdd0c6", "#1c1c1c"],
        ["#fa9984", "#1c1c1c"],
        ["#ef563c", "#ffffff"],
        ["#bf2a12", "#ffffff"],
        ["#f6e7c1", "#1c1c1c"],
        ["#eecf80", "#1c1c1c"],
        ["#e1a933", "#1c1c1c"],
        ["#a5761a", "#1c1c1c"],
        ["#06355d", "#ffffff"],
        ["#6e1507", "#ffffff"],
        ["#ffffff", "#1c1c1c"],
        ["#000000", "#ffffff"],
        ["#808080", "#1c1c1c"],
    ])("%s takes %s", (fill, expected) => {
        expect(textColorOnFill(fill)).toBe(expected);
    });

    it("always puts white on likely D and likely R, even where dark text has more contrast", () => {
        const likelyDemocratic = MARGIN_PALETTE.D[2];
        const luminance = relativeLuminance(likelyDemocratic);
        const contrastWithWhite = 1.05 / (luminance + 0.05);
        const contrastWithDark =
            (luminance + 0.05) / (relativeLuminance("#1c1c1c") + 0.05);
        expect(contrastWithDark).toBeGreaterThan(contrastWithWhite);
        expect(textColorOnFill(likelyDemocratic)).toBe("#ffffff");
        expect(textColorOnFill(MARGIN_PALETTE.R[2])).toBe("#ffffff");
    });
});

describe("relativeLuminance", () => {
    it("is 0 for black and 1 for white", () => {
        expect(relativeLuminance("#000000")).toBe(0);
        expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 10);
    });
});

describe("OKLCH", () => {
    it.each(allPaletteColors)("round-trips %s exactly", (hex) => {
        expect(oklchToHex(hexToOklch(hex))).toBe(hex);
    });

    it("round-trips greys, black and white", () => {
        for (const hex of ["#000000", "#ffffff", "#d9d9d9", "#808080"]) {
            expect(oklchToHex(hexToOklch(hex))).toBe(hex);
        }
    });

    it("matches the reference OKLCH values", () => {
        const [lightness, chroma, hue] = hexToOklch("#0b5fa0");
        expect(lightness).toBeCloseTo(0.47586535145467834, 12);
        expect(chroma).toBeCloseTo(0.12702481277692432, 12);
        expect(hue).toBeCloseTo(-1.9330797135238322, 12);
    });

    it("clips out-of-gamut colours", () => {
        expect(oklchToHex([1.2, 0, 0])).toBe("#ffffff");
        expect(oklchToHex([-0.2, 0, 0])).toBe("#000000");
    });
});

describe("deeperShade", () => {
    it.each([
        ["#0b5fa0", "#00386b"],
        ["#bf2a12", "#850000"],
        ["#a5761a", "#754f00"],
        ["#c6e1f5", "#9db3c4"],
    ])("darkens %s to %s", (hex, expected) => {
        expect(deeperShade(hex)).toBe(expected);
    });

    it("lowers lightness by 0.14 and keeps the hue (up to sRGB clipping)", () => {
        for (const hex of [MARGIN_PALETTE.D[3], MARGIN_PALETTE.R[3]]) {
            const [lightness, , hue] = hexToOklch(hex);
            const [deeperLightness, , deeperHue] = hexToOklch(deeperShade(hex));
            expect(deeperLightness).toBeCloseTo(lightness - 0.14, 1);
            expect(Math.abs(deeperHue - hue)).toBeLessThan(0.1);
        }
    });
});
