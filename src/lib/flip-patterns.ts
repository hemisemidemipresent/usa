/**
 * The stripes that mark flipped seats on the maps: the seat's own margin colour alternating with
 * a slightly different shade of it. Each map's SVG holds its own set of patterns, one per fill,
 * because the stripes' width depends on the map's scale.
 */
import {
    FLIP_STRIPE_PALETTE,
    MARGIN_PALETTE,
    UNCONTESTED_COLORS,
    UNCONTESTED_STRIPE_COLORS,
} from "./colors.ts";
import { districtFill, hasHouseResult } from "./margins.ts";
import type { HouseRace } from "./types.ts";

/** Every fill a flipped seat can have, with its stripe colour. */
const STRIPED_FILLS: readonly (readonly [fill: string, stripe: string])[] = [
    ...(["D", "R", "I"] as const).flatMap((side) =>
        ([0, 1, 2, 3] as const).map(
            (category) =>
                [
                    MARGIN_PALETTE[side][category],
                    FLIP_STRIPE_PALETTE[side][category],
                ] as const,
        ),
    ),
    [UNCONTESTED_COLORS.D, UNCONTESTED_STRIPE_COLORS.D],
    [UNCONTESTED_COLORS.R, UNCONTESTED_STRIPE_COLORS.R],
];

/**
 * The map a set of patterns belongs to, which keeps their ids apart. Every map on the page needs
 * its own: an id shared with a hidden map finds that map's pattern, which is not drawn.
 */
export type FlipPatternMap = "hex" | "geo" | "states" | "president" | "pop-up";

/**
 * Width in screen pixels of one pair of stripes, on a map drawn at full size. Whole states (the
 * Senate, governor and presidential maps) have room for wider stripes than districts.
 */
const STRIPE_PERIODS: Record<FlipPatternMap, number> = {
    hex: 7,
    geo: 7,
    "pop-up": 30,
    states: 12,
    president: 12,
};
/** The room a full-size map has on screen, in pixels: the page's width and a pop-up's height. */
const FULL_SIZE = { width: 1000, height: 600 };

function patternId(map: FlipPatternMap, fill: string): string {
    return `flip-${map}-${fill.slice(1)}`;
}

/** Width of one pair of stripes in a map's own units. */
export function stripePeriod(map: FlipPatternMap, viewBox: string): number {
    const [, , width = 0, height = 0] = viewBox.split(" ").map(Number);
    const unitsPerPixel = Math.max(
        width / FULL_SIZE.width,
        height / FULL_SIZE.height,
    );
    return Number((STRIPE_PERIODS[map] * unitsPerPixel).toFixed(3));
}

/**
 * SVG markup of a map's patterns, to go in its `<defs>`. Every fill is always included, so a
 * fading copy of the map still finds its patterns after the map itself is redrawn.
 */
export function flipPatternsMarkup(
    map: FlipPatternMap,
    viewBox: string,
): string {
    const period = stripePeriod(map, viewBox);
    // Inline styles, as usmap.svg's own stylesheet outlines every rect.
    const rect = (width: number, fill: string) =>
        `<rect width="${width}" height="${period}" style="fill:${fill};stroke:none"/>`;
    return STRIPED_FILLS.map(
        ([fill, stripe]) =>
            `<pattern id="${patternId(map, fill)}" width="${period}" height="${period}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
            rect(period, fill) +
            rect(period / 2, stripe) +
            "</pattern>",
    ).join("");
}

/** The striped paint for a flipped seat, or its plain fill where the pattern can't be drawn. */
export function flipPaint(map: FlipPatternMap, fill: string): string {
    return `url(#${patternId(map, fill)}) ${fill}`;
}

/** How a House district is painted: `districtFill`, striped if the seat flipped. */
export function districtPaint(race: HouseRace, map: FlipPatternMap): string {
    const fill = districtFill(race);
    return race.flipped && hasHouseResult(race) ? flipPaint(map, fill) : fill;
}
