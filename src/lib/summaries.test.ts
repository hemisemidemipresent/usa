/** Seat tallies and closest races, checked against known results for each year and office. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MARGIN_PALETTE, NO_DATA_FILL, deeperShade } from "./colors.ts";
import { formatMargin } from "./margins.ts";
import { byState } from "./state-codes.ts";
import {
    closestHouseRaces,
    closestStatewideRaces,
    districtLabel,
    houseSeatTally,
    statewideSeatTally,
} from "./summaries.ts";
import type {
    StatesMeta,
    YearResults,
    StatewideResults,
    HouseResults,
} from "./types.ts";

/** A year's House results; the years tested here all have them. */
function houseOf(results: YearResults): HouseResults {
    if (!results.house) throw new Error(`no House results for ${results.year}`);
    return results.house;
}

/** A year's Senate or governor results; the years tested here all have them. */
function statewideOf(
    results: YearResults,
    office: "senate" | "governor",
): StatewideResults {
    const statewide = results[office];
    if (!statewide) throw new Error(`no ${office} results for ${results.year}`);
    return statewide;
}

const meta = JSON.parse(
    readFileSync(join(process.cwd(), "data", "meta", "states.json"), "utf8"),
) as StatesMeta;
const stateNames = byState(
    (code) => meta.states.find((state) => state.code === code)?.name ?? code,
);

function resultsOf(year: number): YearResults {
    return JSON.parse(
        readFileSync(
            join(process.cwd(), "data", "results", `${year}.json`),
            "utf8",
        ),
    ) as YearResults;
}

const SEGMENT_NAMES: Record<string, string> = {
    [MARGIN_PALETTE.D[3]]: "D",
    [MARGIN_PALETTE.R[3]]: "R",
    [NO_DATA_FILL]: "grey",
    [deeperShade(MARGIN_PALETTE.D[3])]: "dark D",
    [deeperShade(MARGIN_PALETTE.R[3])]: "dark R",
};

/** Each year and office's seats [D, R], seat bar, number of closest races and the closest five. */
const EXPECTED: {
    year: number;
    office: "house" | "senate" | "governor";
    seats: [number, number];
    bar: string;
    rows: number;
    closest: string[];
}[] = [
    {
        year: 2018,
        office: "house",
        seats: [235, 200],
        bar: "D 235, R 200",
        rows: 12,
        closest: [
            "GA 7th district R+0.1",
            "UT 4th district D+0.3 flip",
            "NC 9th district R+0.3",
            "NY 27th district R+0.4",
            "TX 23rd district R+0.5",
        ],
    },
    {
        year: 2018,
        office: "senate",
        seats: [47, 53],
        bar: "dark D 23, D 24, R 11, dark R 42",
        rows: 12,
        closest: [
            "Florida R+0.1 flip",
            "Arizona D+2.3 flip",
            "Texas R+2.6",
            "West Virginia D+3.3",
            "Montana D+3.6",
        ],
    },
    {
        year: 2018,
        office: "governor",
        seats: [23, 27],
        bar: "dark D 7, D 16, R 20, dark R 7",
        rows: 12,
        closest: [
            "Florida R+0.4",
            "Wisconsin D+1.1 flip",
            "Georgia R+1.4",
            "Iowa R+2.7",
            "Connecticut D+3.2",
        ],
    },
    {
        year: 2020,
        office: "house",
        seats: [222, 213],
        bar: "D 222, R 213",
        rows: 12,
        closest: [
            "IA 2nd district R+0.002 flip",
            "NY 22nd district R+0.03 flip",
            "CA 25th district R+0.1 flip",
            "CA 21st district R+0.9 flip",
            "UT 4th district R+1.1 flip",
        ],
    },
    {
        year: 2020,
        office: "senate",
        seats: [50, 50],
        bar: "dark D 35, D 15, R 20, dark R 30",
        rows: 12,
        closest: [
            "Georgia D+1.2 flip",
            "Michigan D+1.7",
            "North Carolina R+1.7",
            "Georgia (special) D+2.1 flip",
            "Arizona (special) D+2.3 flip",
        ],
    },
    {
        year: 2020,
        office: "governor",
        seats: [23, 27],
        bar: "dark D 20, D 3, R 8, dark R 19",
        rows: 11,
        closest: [
            "North Carolina D+4.5",
            "Montana R+12.9 flip",
            "Washington D+13.4",
            "Missouri R+16.4",
            "Delaware D+20.8",
        ],
    },
    {
        year: 2022,
        office: "house",
        seats: [213, 222],
        bar: "D 213, R 222",
        rows: 12,
        closest: [
            "CO 3rd district R+0.2",
            "CA 13th district R+0.4 flip",
            "MI 10th district R+0.5",
            "NY 17th district R+0.6 flip",
            "IA 3rd district R+0.7 flip",
        ],
    },
    {
        year: 2022,
        office: "senate",
        seats: [51, 49],
        bar: "dark D 36, D 15, R 20, dark R 29",
        rows: 12,
        closest: [
            "Nevada D+0.8",
            "Wisconsin R+1.0",
            "Georgia D+2.8",
            "North Carolina R+3.2",
            "Arizona D+4.9",
        ],
    },
    {
        year: 2022,
        office: "governor",
        seats: [24, 26],
        bar: "dark D 6, D 18, R 18, dark R 8",
        rows: 12,
        closest: [
            "Arizona D+0.7 flip",
            "Nevada R+1.5 flip",
            "Kansas D+2.2",
            "Wisconsin D+3.4",
            "Oregon D+3.4",
        ],
    },
    {
        year: 2024,
        office: "house",
        seats: [215, 220],
        bar: "D 215, R 220",
        rows: 12,
        closest: [
            "CA 13th district D+0.1 flip",
            "IA 1st district R+0.2",
            "CA 45th district D+0.2 flip",
            "OH 9th district D+0.7",
            "ME 2nd district D+0.7",
        ],
    },
    {
        year: 2024,
        office: "senate",
        seats: [47, 53],
        bar: "dark D 28, D 19, R 15, dark R 38",
        rows: 12,
        closest: [
            "Pennsylvania R+0.2 flip",
            "Michigan D+0.3",
            "Wisconsin D+0.8",
            "Nevada D+1.6",
            "Arizona D+2.4",
        ],
    },
    {
        year: 2024,
        office: "governor",
        seats: [23, 27],
        bar: "dark D 20, D 3, R 8, dark R 19",
        rows: 11,
        closest: [
            "New Hampshire R+9.3",
            "Washington D+11.2",
            "Delaware D+12.1",
            "Indiana R+13.3",
            "North Carolina D+14.8",
        ],
    },
    {
        year: 2026,
        office: "house",
        seats: [260, 173],
        bar: "D 260, grey 2, R 173",
        rows: 12,
        closest: [
            "MN 1st district D+0.1 flip",
            "NC 3rd district D+0.1 flip",
            "NC 5th district D+0.1 flip",
            "TN 4th district D+0.1 flip",
            "FL 27th district R+0.4",
        ],
    },
    {
        year: 2026,
        office: "senate",
        seats: [56, 44],
        bar: "dark D 34, D 22, R 13, dark R 31",
        rows: 12,
        closest: [
            "Mississippi D+0.8 flip",
            "Louisiana R+1.8",
            "Florida (special) R+2.9",
            "Iowa D+4.2 flip",
            "Alaska D+4.3 flip",
        ],
    },
    {
        year: 2026,
        office: "governor",
        seats: [30, 20],
        bar: "dark D 6, D 24, R 12, dark R 8",
        rows: 12,
        closest: [
            "Kansas D+1.0",
            "Florida R+1.3",
            "Tennessee R+2.5",
            "Alabama R+4.0",
            "New Hampshire R+4.3",
        ],
    },
];

describe("seat tallies and closest races", () => {
    it.each(EXPECTED)(
        "$year $office",
        ({ year, office, seats, bar, rows: rowCount, closest }) => {
            const results = resultsOf(year);
            const tally =
                office === "house"
                    ? houseSeatTally(houseOf(results))
                    : statewideSeatTally(statewideOf(results, office));
            expect([tally.democratic, tally.republican]).toEqual(seats);
            expect(
                tally.segments
                    .map(
                        ({ color, seats: count }) =>
                            `${SEGMENT_NAMES[color]} ${count}`,
                    )
                    .join(", "),
            ).toBe(bar);

            const rows =
                office === "house"
                    ? closestHouseRaces(houseOf(results))
                    : closestStatewideRaces(
                          statewideOf(results, office),
                          stateNames,
                      );
            expect(rows).toHaveLength(rowCount);
            expect(
                rows
                    .slice(0, 5)
                    .map(
                        (row) =>
                            `${row.label} ${formatMargin(row.margin, row.side)}${row.flipped ? " flip" : ""}`,
                    ),
            ).toEqual(closest);
        },
    );
});

describe("statewideSeatTally", () => {
    it("counts pending runoffs and uncalled races for neither party", () => {
        const results = statewideOf(resultsOf(2018), "senate");
        const before = statewideSeatTally(results);
        const races = results.races.map((race) =>
            race.stateCode === "MS" && race.special
                ? { ...race, status: "pendingRunoff" as const }
                : race.stateCode === "AZ"
                  ? { ...race, called: false, status: "counting" as const }
                  : race,
        );
        const after = statewideSeatTally({ ...results, races });
        expect(after.democratic + after.republican).toBe(
            before.democratic + before.republican - 2,
        );
    });
});

describe("independents", () => {
    it("shows an independent governor in yellow between the parties", () => {
        for (const year of [2016, 2017]) {
            const tally = statewideSeatTally(
                statewideOf(resultsOf(year), "governor"),
            );
            expect(tally.independent).toBe(1);
            const colors = tally.segments.map(({ color }) => color);
            const yellow = colors.indexOf(MARGIN_PALETTE.I[3]);
            expect(tally.segments[yellow]?.seats).toBe(1);
            expect(colors[yellow - 1]).toBe(MARGIN_PALETTE.D[3]);
        }
        const later = statewideSeatTally(
            statewideOf(resultsOf(2018), "governor"),
        );
        expect(later.independent).toBe(0);
    });

    it("counts an independent winner separately for governor, with Democrats for Senate", () => {
        for (const office of ["governor", "senate"] as const) {
            const results = statewideOf(resultsOf(2018), office);
            const before = statewideSeatTally(results);
            const races = results.races.map((race) =>
                race.stateCode === "TX"
                    ? {
                          ...race,
                          candidates: race.candidates.map((candidate) =>
                              candidate.won
                                  ? { ...candidate, party: "Ind" }
                                  : candidate,
                          ),
                      }
                    : race,
            );
            const after = statewideSeatTally({ ...results, races });
            expect(after.republican).toBe(before.republican - 1);
            expect(after.democratic - before.democratic).toBe(
                office === "senate" ? 1 : 0,
            );
            expect(after.independent).toBe(office === "senate" ? undefined : 1);
        }
    });
});

describe("closest races", () => {
    it("leaves out pending runoffs (LA-5 and LA-6 in 2026) and estimated races", () => {
        const rows = closestHouseRaces(houseOf(resultsOf(2026)), 1000);
        expect(rows.some((row) => row.label === "LA 5th district")).toBe(false);
        expect(rows.some((row) => row.label === "LA 6th district")).toBe(false);
        const estimated = Object.values(
            houseOf(resultsOf(2026)).districts,
        ).filter((race) => race.estimated).length;
        expect(rows).toHaveLength(435 - estimated - 2);
    });

    it("ranks ranked-choice races by their final round", () => {
        const me2 = closestHouseRaces(houseOf(resultsOf(2018)), 1000).find(
            (row) => row.label === "ME 2nd district",
        );
        expect(me2 && formatMargin(me2.margin, me2.side)).toBe("D+1.2");
        const alaska = closestHouseRaces(houseOf(resultsOf(2022)), 1000).find(
            (row) => row.label === "AK at-large",
        );
        expect(alaska && formatMargin(alaska.margin, alaska.side)).toBe(
            "D+9.9",
        );
    });

    it("labels single-district states at-large", () => {
        expect(districtLabel("AK", 1, 1)).toBe("AK at-large");
        expect(districtLabel("PA", 7, 17)).toBe("PA 7th district");
    });

    it("uses the right ordinal suffix", () => {
        expect(districtLabel("TX", 3, 38)).toBe("TX 3rd district");
        expect(districtLabel("TX", 11, 38)).toBe("TX 11th district");
        expect(districtLabel("TX", 12, 38)).toBe("TX 12th district");
        expect(districtLabel("TX", 13, 38)).toBe("TX 13th district");
        expect(districtLabel("TX", 21, 38)).toBe("TX 21st district");
        expect(districtLabel("TX", 22, 38)).toBe("TX 22nd district");
        expect(districtLabel("TX", 33, 38)).toBe("TX 33rd district");
    });
});
