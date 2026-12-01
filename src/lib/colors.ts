/**
 * Colours used on the maps, the seat bar and the closest-races pills, and the helpers that derive
 * text colours and shades from them.
 */

/** A side on a margin map: Democratic, Republican or Independent. */
export type Side = "D" | "R" | "I";

/** Margin fills for each side, from narrowest to widest: tilt (<1), lean (1–5), likely (5–15), safe (15+). */
export const MARGIN_PALETTE = {
    D: ["#c6e1f5", "#8ac2ea", "#3895d6", "#0b5fa0"],
    R: ["#fdd0c6", "#fa9984", "#ef563c", "#bf2a12"],
    I: ["#f6e7c1", "#eecf80", "#e1a933", "#a5761a"],
} as const satisfies Record<Side, readonly [string, string, string, string]>;

/** Fills for House districts whose margin is estimated (uncontested or same-party races). */
export const UNCONTESTED_COLORS = {
    D: "#06355d",
    R: "#6e1507",
} as const;

/** The second stripe colour on flipped seats, for each fill in MARGIN_PALETTE. */
export const FLIP_STRIPE_PALETTE = {
    D: ["#92caf5", "#64aada", "#167cbc", "#004887"],
    R: ["#f6a695", "#f37258", "#e03b1e", "#8b0000"],
    I: ["#dccda8", "#d4b567", "#c79000", "#8c5e00"],
} as const satisfies Record<Side, readonly [string, string, string, string]>;

/** The second stripe colour on flipped seats, for each fill in UNCONTESTED_COLORS. */
export const UNCONTESTED_STRIPE_COLORS = {
    D: "#1f4b75",
    R: "#882f20",
} as const;

/** Party colours for text, which change with the theme. */
export const PARTY_TEXT_COLORS: Record<Side, string> = {
    D: "var(--democratic-text)",
    R: "var(--republican-text)",
    I: "var(--independent-text)",
};

/** Fill for states and districts with no result. */
export const NO_DATA_FILL = "var(--no-data)";
export const NO_DATA_TEXT = "var(--no-data-ink)";
/** Fill for races that were held but whose results are not in the data yet. */
export const AWAITING_FILL = "var(--awaiting)";

/** The dark text colour used on light fills. */
export const DARK_TEXT = "#1c1c1c";
export const WHITE_TEXT = "#ffffff";

/** Likely-D blue and likely-R red always take white text, whatever the contrast calculation says. */
const ALWAYS_WHITE_TEXT: ReadonlySet<string> = new Set([
    MARGIN_PALETTE.D[2],
    MARGIN_PALETTE.R[2],
]);

function hexToChannels(hex: string): [number, number, number] {
    const value = parseInt(hex.slice(1), 16);
    return [value >> 16, (value >> 8) & 255, value & 255];
}

/** WCAG relative luminance of a `#rrggbb` colour. */
export function relativeLuminance(hex: string): number {
    const weights = [0.2126, 0.7152, 0.0722];
    return hexToChannels(hex)
        .map((channel) => {
            const fraction = channel / 255;
            return fraction <= 0.03928
                ? fraction / 12.92
                : Math.pow((fraction + 0.055) / 1.055, 2.4);
        })
        .reduce((sum, linear, i) => sum + linear * (weights[i] ?? 0), 0);
}

const darkTextLuminance = relativeLuminance(DARK_TEXT);

/** White or dark text for a `#rrggbb` fill, whichever has more contrast (likely D and likely R: always white). */
export function textColorOnFill(fill: string): string {
    if (ALWAYS_WHITE_TEXT.has(fill)) return WHITE_TEXT;
    const luminance = relativeLuminance(fill);
    const contrastWithWhite = 1.05 / (luminance + 0.05);
    const contrastWithDark = (luminance + 0.05) / (darkTextLuminance + 0.05);
    return contrastWithWhite > contrastWithDark ? WHITE_TEXT : DARK_TEXT;
}

/** OKLCH colour: lightness 0–1, chroma, hue in radians. */
export type Oklch = [lightness: number, chroma: number, hue: number];

/** Converts `#rrggbb` to OKLCH (Björn Ottosson's OKLab, in polar form). */
export function hexToOklch(hex: string): Oklch {
    const [red, green, blue] = hexToChannels(hex).map((channel) => {
        const fraction = channel / 255;
        return fraction <= 0.04045
            ? fraction / 12.92
            : Math.pow((fraction + 0.055) / 1.055, 2.4);
    }) as [number, number, number];
    const long = Math.cbrt(
        0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue,
    );
    const medium = Math.cbrt(
        0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue,
    );
    const short = Math.cbrt(
        0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue,
    );
    const lightness =
        0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short;
    const a = 1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short;
    const b = 0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short;
    return [lightness, Math.hypot(a, b), Math.atan2(b, a)];
}

/** Converts OKLCH to `#rrggbb`, clipping each channel to the sRGB gamut. */
export function oklchToHex([lightness, chroma, hue]: Oklch): string {
    const a = chroma * Math.cos(hue);
    const b = chroma * Math.sin(hue);
    const long = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const medium = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const short = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const linear = [
        4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
        -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
        -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
    ];
    return (
        "#" +
        linear
            .map((channel) => {
                const clipped = Math.min(1, Math.max(0, channel));
                const encoded =
                    clipped <= 0.0031308
                        ? 12.92 * clipped
                        : 1.055 * Math.pow(clipped, 1 / 2.4) - 0.055;
                return Math.round(encoded * 255)
                    .toString(16)
                    .padStart(2, "0");
            })
            .join("")
    );
}

/** The same hue, darker: OKLCH lightness −0.14 and chroma ×0.85. Used for seats not up for election. */
export function deeperShade(hex: string): string {
    const [lightness, chroma, hue] = hexToOklch(hex);
    return oklchToHex([lightness - 0.14, chroma * 0.85, hue]);
}
