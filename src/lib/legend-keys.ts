/** The legend's keys that pick out seats on a map, and which seats belong to each. */
import { MARGIN_PALETTE, UNCONTESTED_COLORS, type Side } from "./colors.ts";
import { districtFill, hasHouseResult } from "./margins.ts";
import type { HouseRace } from "./types.ts";

/** One of the margin bands, named by its colour, or one of the legend's labelled keys. */
export type LegendKey =
    (typeof MARGIN_PALETTE)[Side][number] | "uncontested" | "flipped";

/** Whether a seat belongs to a legend key, by how it is painted. Null for no result, which never does. */
export function matchesLegendKey(
    key: LegendKey,
    result: { fill: string; flipped: boolean } | null,
): boolean {
    if (!result) return false;
    if (key === "flipped") return result.flipped;
    if (key === "uncontested") {
        return Object.values<string>(UNCONTESTED_COLORS).includes(result.fill);
    }
    return result.fill === key;
}

/** Whether a House district belongs to a legend key. */
export function districtMatchesLegendKey(
    key: LegendKey,
    race: HouseRace,
): boolean {
    return matchesLegendKey(
        key,
        hasHouseResult(race)
            ? { fill: districtFill(race), flipped: race.flipped }
            : null,
    );
}
