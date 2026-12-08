/** Presidential results, checked against the known outcome of each election. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { regionResults, REGION_MAP_STATES } from "./county-results.ts";
import {
    closestContests,
    electoralVoteTally,
    placeElectoralVotes,
    popularVoteMargin,
    presidentMapYear,
    unitName,
} from "./president.ts";
import { byState } from "./state-codes.ts";
import type {
    CountyResults,
    CountyResultsIndex,
    CountyShapes,
    PlaceCode,
    PresidentialResults,
    RegionMap,
} from "./types.ts";

function read<T>(...path: string[]): T {
    return JSON.parse(
        readFileSync(join(process.cwd(), "public", "data", ...path), "utf8"),
    ) as T;
}
const resultsOf = (year: number) =>
    read<PresidentialResults>("results", String(year), "president.json");

const names: Record<PlaceCode, string> = {
    ...byState((code) => code as string),
    DC: "District of Columbia",
    ME: "Maine",
    NE: "Nebraska",
};

const OUTCOMES = [
    {
        year: 2000,
        votes: [267, 271],
        popular: ["D", 0.5],
        flips: "AR AZ FL KY LA MO NH NV OH TN WV",
    },
    { year: 2004, votes: [252, 286], popular: ["R", 2.5], flips: "IA NH NM" },
    {
        year: 2008,
        votes: [365, 173],
        popular: ["D", 7.3],
        flips: "CO FL IA IN NC NE-2 NM NV OH VA",
    },
    { year: 2012, votes: [332, 206], popular: ["D", 3.9], flips: "IN NC NE-2" },
    {
        year: 2016,
        votes: [232, 306],
        popular: ["D", 2.1],
        flips: "FL IA ME-2 MI OH PA WI",
    },
    {
        year: 2020,
        votes: [306, 232],
        popular: ["D", 4.5],
        flips: "AZ GA MI NE-2 PA WI",
    },
    {
        year: 2024,
        votes: [226, 312],
        popular: ["R", 1.5],
        flips: "AZ GA MI NV PA WI",
    },
];

describe.each(OUTCOMES)("$year", ({ year, votes, popular, flips }) => {
    const results = resultsOf(year);

    it("has the electoral vote, popular vote and flips", () => {
        const tally = electoralVoteTally(results);
        expect([tally.democratic, tally.republican]).toEqual(votes);
        const { side, margin } = popularVoteMargin(results);
        expect([side, Number(margin.toFixed(1))]).toEqual(popular);
        const contests = Object.values(results.contests);
        expect(contests).toHaveLength(56);
        expect(
            contests
                .filter((contest) => contest.flipped)
                .map((contest) => contest.unit)
                .join(" "),
        ).toBe(flips);
    });

    it("labels every place on its map", () => {
        const svg = readFileSync(
            join(
                process.cwd(),
                `public/data/shapes/president-${presidentMapYear(year)}.svg`,
            ),
            "utf8",
        );
        for (const attribute of ["data-unit", "data-label"]) {
            const found = [
                ...svg.matchAll(new RegExp(`${attribute}="([^"]+)"`, "g")),
            ].map((match) => match[1]);
            expect(found.sort()).toEqual(Object.keys(results.contests).sort());
        }
    });

    it("draws every county's results on its map", () => {
        const keys = read<CountyResultsIndex>("counties", "index.json").races;
        const own = keys.filter((key) => key.startsWith(`${year}/president-`));
        // Alaska's results by district start in 2016.
        expect(own).toHaveLength(year <= 2012 ? 50 : 51);
        for (const key of own) {
            const county = read<CountyResults>("counties", `${key}.json`);
            const { counties } = read<CountyShapes>(
                "shapes",
                "counties",
                `${county.shapes}.json`,
            );
            for (const code of Object.keys(county.counties)) {
                expect(counties, key).toHaveProperty([code]);
            }
        }
    });

    it.each([...REGION_MAP_STATES])("adds up %s by region", (state) => {
        const county = read<CountyResults>(
            "counties",
            String(year),
            `president-${state}.json`,
        );
        const map = read<RegionMap>("shapes", "regions", `${state}.json`);
        const regions = regionResults(county, map, state).counties;
        expect(Object.keys(regions)).toEqual(Object.keys(map.regions));
        const total = (rows: CountyResults["counties"]) =>
            Object.values(rows).reduce((sum, row) => sum + row.total, 0);
        expect(total(regions)).toBe(total(county.counties));
    });
});

describe("presidentMapYear", () => {
    it("uses the redrawn Maine and Nebraska districts from 2024 on", () => {
        expect(
            [2000, 2004, 2008, 2012, 2016, 2020, 2024].map(presidentMapYear),
        ).toEqual([2012, 2012, 2012, 2012, 2012, 2012, 2024]);
    });
});

describe("Maine and Nebraska", () => {
    it("split their electoral votes", () => {
        const split = (year: number, place: PlaceCode) =>
            placeElectoralVotes(resultsOf(year), place).map(
                ({ candidate, votes }) => `${candidate.party} ${votes}`,
            );
        expect(split(2012, "NE")).toEqual(["GOP 5"]);
        expect(split(2016, "ME")).toEqual(["Dem 3", "GOP 1"]);
        expect(split(2024, "NE")).toEqual(["GOP 4", "Dem 1"]);
    });

    it("name their statewide results and districts", () => {
        expect(unitName("ME", names)).toBe("Maine (statewide)");
        expect(unitName("NE-2", names)).toBe("Nebraska's 2nd district");
        expect(unitName("DC", names)).toBe("District of Columbia");
    });
});

it("ranks the closest contests, whoever won them", () => {
    const rows = closestContests(resultsOf(2020), names, 3);
    expect(rows.map((row) => row.label)).toEqual(["GA", "AZ", "WI"]);
    const michigan = closestContests(resultsOf(2016), names, 1)[0];
    expect([michigan?.label, michigan?.side]).toEqual(["MI", "R"]);
});
