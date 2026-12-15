import { describe, expect, it } from "vitest";
import { MARGIN_PALETTE, UNCONTESTED_COLORS } from "./colors.ts";
import {
    districtMatchesLegendKey,
    matchesLegendKey,
    type LegendKey,
} from "./legend-keys.ts";
import type { HouseRace } from "./types.ts";

function race(overrides: Partial<HouseRace>): HouseRace {
    return {
        status: "final",
        democraticVotes: 60,
        republicanVotes: 40,
        estimated: false,
        flipped: false,
        winningParty: "D",
        candidates: [],
        ...overrides,
    } as HouseRace;
}

/** The margin bands and labelled keys a race belongs to. */
function keysOf(house: HouseRace): LegendKey[] {
    const all: LegendKey[] = [
        ...Object.values(MARGIN_PALETTE).flat(),
        "uncontested",
        "flipped",
    ];
    return all.filter((key) => districtMatchesLegendKey(key, house));
}

describe("legend keys", () => {
    it("puts a contested district in its margin band alone", () => {
        expect(keysOf(race({}))).toEqual([MARGIN_PALETTE.D[3]]);
        expect(
            keysOf(race({ democraticVotes: 49, republicanVotes: 51 })),
        ).toEqual([MARGIN_PALETTE.R[1]]);
    });

    it("keeps uncontested districts out of the widest band", () => {
        expect(keysOf(race({ estimated: true }))).toEqual(["uncontested"]);
    });

    it("puts a flipped district under its band and the flipped key", () => {
        expect(keysOf(race({ flipped: true }))).toEqual([
            MARGIN_PALETTE.D[3],
            "flipped",
        ]);
    });

    it("leaves out districts with no result, even if marked flipped", () => {
        expect(keysOf(race({ status: "vacant", flipped: true }))).toEqual([]);
        expect(matchesLegendKey("flipped", null)).toBe(false);
    });

    it("counts both parties' uncontested seats", () => {
        for (const fill of Object.values(UNCONTESTED_COLORS)) {
            expect(
                matchesLegendKey("uncontested", { fill, flipped: false }),
            ).toBe(true);
        }
    });
});
