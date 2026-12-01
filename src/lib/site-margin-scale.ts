/**
 * The continuous margin scale the site's county maps and their legend use: coolwarm, worked out
 * from formulas.
 */
import { oklchToHex } from "./colors.ts";
import { CONTINUOUS_MARGIN_MAX, type MarginScale } from "./margins.ts";

/** A polynomial's coefficients for s, s², s³ and so on. There is no constant, so it is 0 at s = 0. */
type Polynomial = readonly number[];

/**
 * How an arm runs from the grey middle (s = 0) to its end (s = 1). Each polynomial goes from 0 to
 * 1: the share of the way to the end's lightness, chroma and hue.
 */
interface ArmShape {
    lightness: Polynomial;
    chroma: Polynomial;
    hue: Polynomial;
    /** How far the hue starts from the end's, in degrees. */
    hueDrift: number;
}

/** One side's half of the scale. */
interface Arm {
    /** The colour at the end, in OKLCH, with the hue in degrees. */
    end: readonly [lightness: number, chroma: number, hue: number];
    shape: ArmShape;
}

/** Lightness of the middle, which is grey (no chroma). */
const MIDDLE_LIGHTNESS = 0.8966;

/** Coolwarm's blue arm, below its middle. */
const LOW_ARM: ArmShape = {
    lightness: [0.18032, 0.98408, -0.08184, -0.08256],
    chroma: [1.41352, 0.0892, -0.6472, 0.14448],
    hue: [0.95837, 0.4157, -0.37407],
    hueDrift: -12.42,
};

/** Coolwarm's red arm, above its middle. */
const HIGH_ARM: ArmShape = {
    lightness: [0.12915, 1.04514, -0.12453, -0.04976],
    chroma: [1.39311, -0.33451, -0.17067, 0.11206],
    hue: [0.54835, 0.73566, -0.28401],
    hueDrift: 30.08,
};

const BLUE: Arm = { end: [0.4755, 0.1814, 271.13], shape: LOW_ARM };
const RED: Arm = { end: [0.4872, 0.1947, 22.33], shape: HIGH_ARM };

/**
 * Independents, by the major party they ran against. Each takes the arm opposite that party's:
 * purple replaces blue against red, and magenta replaces red against blue.
 */
const INDEPENDENT: Record<"D" | "R", Arm> = {
    R: { end: [0.4755, 0.1814, 300], shape: LOW_ARM },
    D: { end: [0.4755, 0.1814, 350], shape: HIGH_ARM },
};

function evaluate(polynomial: Polynomial, s: number): number {
    return polynomial.reduceRight(
        (sum, coefficient) => (sum + coefficient) * s,
        0,
    );
}

/** The colour at `s` along an arm, from 0 (the middle) to 1 (the end). */
function armColor({ end, shape }: Arm, s: number): string {
    const [lightness, chroma, hue] = end;
    const hueDegrees = hue + shape.hueDrift * (1 - evaluate(shape.hue, s));
    return oklchToHex([
        MIDDLE_LIGHTNESS +
            (lightness - MIDDLE_LIGHTNESS) * evaluate(shape.lightness, s),
        chroma * evaluate(shape.chroma, s),
        (hueDegrees * Math.PI) / 180,
    ]);
}

/**
 * A close fit to matplotlib's `coolwarm`, with two more arms for Independents: grey at 0 and each
 * arm's end at CONTINUOUS_MARGIN_MAX and beyond, the same in both themes.
 */
export const siteMarginScale: MarginScale = (
    margin,
    side,
    _theme,
    opponent = "R",
) => {
    const arm =
        side === "D" ? BLUE : side === "R" ? RED : INDEPENDENT[opponent];
    return armColor(arm, Math.min(1, Math.abs(margin) / CONTINUOUS_MARGIN_MAX));
};
