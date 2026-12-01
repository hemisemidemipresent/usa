import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
    challengerAxis,
    countyCandidates,
    countyColors,
    countyLead,
    defaultCountyMap,
    independentOpponent,
    leadCircleRadius,
    leadKeyValues,
    localUnitName,
    REGION_MAP_STATES,
    regionResults,
    regionShapes,
    sameSideRunnerUp,
    totalCountyVotes,
} from "./county-results.ts";
import type { CountyResults, CountyShapes, RegionMap } from "./types.ts";
import { siteMarginScale } from "./site-margin-scale.ts";

const sample: CountyResults = {
    source: {
        name: "Example",
        title: "Example",
        url: "https://example.org",
        license: "CC BY 4.0",
        licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
        revisionId: null,
        credit: null,
        updatedAt: null,
    },
    shapes: "AL",
    note: null,
    candidates: [
        { name: "Dee Mocrat", party: "Dem" },
        { name: "Ray Publican", party: "GOP" },
    ],
    counties: {
        "01001": { votes: [400, 550], total: 1000 },
        "01003": { votes: [0, 0], total: 0 },
    },
};

describe("countyCandidates", () => {
    it("orders rows by votes and adds Others for the rest of the total", () => {
        const rows = countyCandidates(sample, "01001");
        expect(rows?.map((row) => [row.name, row.votes])).toEqual([
            ["Ray Publican", 550],
            ["Dee Mocrat", 400],
            ["Others", 50],
        ]);
        expect(rows?.[0]?.percent).toBe(55);
    });

    it("marks no row as won (a county leader is not a winner)", () => {
        expect(countyCandidates(sample, "01001")?.some((row) => row.won)).toBe(
            false,
        );
    });

    it("is null for counties without votes or without results", () => {
        expect(countyCandidates(sample, "01003")).toBeNull();
        expect(countyCandidates(sample, "99999")).toBeNull();
    });
});

describe("countyColors", () => {
    it("colours by the leader's margin as a share of all votes", () => {
        // R+15.0 is a quarter of the way along coolwarm's red arm, in both themes.
        expect(countyColors(sample, "01001")).toEqual({
            fill: "light-dark(#f4c4ad, #f4c4ad)",
            text: "light-dark(#1c1c1c, #1c1c1c)",
        });
    });

    it("leaves counties without results grey", () => {
        expect(countyColors(sample, "01003").fill).toBe("var(--no-data)");
        expect(countyColors(undefined, "01001").fill).toBe("var(--no-data)");
    });
});

describe("defaultCountyMap", () => {
    it("uses Alaska's 2022 house districts from 2022 on", () => {
        expect(defaultCountyMap("AK", 2020)).toBe("AK");
        expect(defaultCountyMap("AK", 2021)).toBe("AK");
        expect(defaultCountyMap("AK", 2022)).toBe("AK-2022");
        expect(defaultCountyMap("AK", 2023)).toBe("AK-2022");
        expect(defaultCountyMap("AK", 2025)).toBe("AK-2022");
        expect(defaultCountyMap("CT", 2025)).toBe("CT");
    });

    it("draws Connecticut by county for president and by town otherwise", () => {
        expect(defaultCountyMap("CT", 2024, "president")).toBe("CT-counties");
        expect(defaultCountyMap("CT", 2024, "senate")).toBe("CT");
        expect(defaultCountyMap("CT", 2022, "governor")).toBe("CT");
    });
});

describe("localUnitName", () => {
    it("names each map's areas", () => {
        expect(localUnitName("AK").singular).toBe("state house district");
        expect(localUnitName("AK-2022").plural).toBe("state house districts");
        expect(localUnitName("CT").plural).toBe("towns");
        expect(localUnitName("TX").plural).toBe("counties");
    });
});

describe("generated county results", () => {
    const root = join(process.cwd(), "public", "data");
    const index = JSON.parse(
        readFileSync(join(root, "counties", "index.json"), "utf8"),
    ) as { races: string[] };

    it("lists exactly the files that exist", () => {
        const files = readdirSync(join(root, "counties"), {
            recursive: true,
        })
            .map(String)
            .filter((file) => /\d{4}[\\/].+\.json$/.test(file))
            .map((file) => file.replace(/\\/g, "/").replace(".json", ""));
        expect(files.sort()).toEqual([...index.races].sort());
    });

    it.each(index.races)("%s: every county has a shape", (key) => {
        const results = JSON.parse(
            readFileSync(join(root, "counties", `${key}.json`), "utf8"),
        ) as CountyResults;
        const shapes = JSON.parse(
            readFileSync(
                join(root, "shapes", "counties", `${results.shapes}.json`),
                "utf8",
            ),
        ) as CountyShapes;
        for (const code of Object.keys(results.counties)) {
            expect(shapes.counties[code], code).toBeDefined();
        }
        for (const county of Object.values(results.counties)) {
            expect(county.votes).toHaveLength(results.candidates.length);
        }
    });
});

describe("challengerAxis", () => {
    const race = (...candidates: [name: string, party: string][]) =>
        challengerAxis({
            ...sample,
            candidates: candidates.map(([name, party]) => ({ name, party })),
            counties: {
                "01001": {
                    votes: candidates.map((_, i) => 500 - 100 * i),
                    total: 1500,
                },
            },
        });
    const independent = { side: "I", letter: "I", label: "Independent" };
    const democratic = { side: "D", letter: "D", label: "Democratic" };
    const republican = { side: "R", letter: "R", label: "Republican" };

    it("puts an Independent in the missing party's place, ahead or behind", () => {
        const againstRepublican = { left: independent, right: republican };
        expect(race(["A", "GOP"], ["B", "Ind"], ["C", "Dem"])).toEqual(
            againstRepublican,
        );
        expect(race(["B", "Lib"], ["A", "GOP"])).toEqual(againstRepublican);
        expect(race(["A", "Dem"], ["B", "Ind"])).toEqual({
            left: democratic,
            right: independent,
        });
    });

    it("names the candidates in a same-party race, under their party's letter", () => {
        expect(race(["A", "Dem"], ["B", "Dem"])).toEqual({
            left: { side: "D", letter: "D", label: "A" },
            right: { side: "I", letter: "D", label: "B" },
        });
        expect(race(["A", "GOP"], ["B", "GOP"])).toEqual({
            left: { side: "I", letter: "R", label: "B" },
            right: { side: "R", letter: "R", label: "A" },
        });
    });

    it("is null when the top two are the two parties'", () => {
        expect(challengerAxis(sample)).toBeNull();
        expect(race(["A", "GOP"], ["B", "Dem"], ["C", "NP"])).toBeNull();
        expect(race(["Angus King", "Ind"], ["A", "GOP"])).toBeNull();
    });

    it("has every county's leader on it, in every race with one", () => {
        const root = join(process.cwd(), "public", "data", "counties");
        const { races } = JSON.parse(
            readFileSync(join(root, "index.json"), "utf8"),
        ) as { races: string[] };
        for (const key of races) {
            const results = JSON.parse(
                readFileSync(join(root, `${key}.json`), "utf8"),
            ) as CountyResults;
            const axis = challengerAxis(results);
            if (!axis) continue;
            for (const county of Object.keys(results.counties)) {
                const lead = countyLead(results, county);
                if (!lead) continue;
                expect(
                    [axis.left.side, axis.right.side],
                    `${key} ${county}`,
                ).toContain(lead.side);
            }
        }
    });
});

describe("size of lead", () => {
    it("gives a county's lead in votes and its leader's side", () => {
        expect(countyLead(sample, "01001")).toEqual({ side: "R", votes: 150 });
        expect(countyLead(sample, "01003")).toBeNull();
        expect(countyLead(sample, "99999")).toBeNull();
    });

    it("has no lead in a tie", () => {
        const tied: CountyResults = {
            ...sample,
            counties: { "01001": { votes: [500, 500], total: 1000 } },
        };
        expect(countyLead(tied, "01001")).toBeNull();
    });

    it("adds up every county's votes", () => {
        expect(totalCountyVotes(sample)).toBe(1000);
    });

    it("sizes circles by area", () => {
        const small = leadCircleRadius(100, 10000, 1000);
        const large = leadCircleRadius(400, 10000, 1000);
        expect(large).toBeCloseTo(2 * small);
        expect(leadCircleRadius(0, 10000, 1000)).toBe(0);
        expect(leadCircleRadius(100, 0, 1000)).toBe(0);
    });

    it("picks round numbers for the size key", () => {
        expect(leadKeyValues(734_000)).toEqual([500_000, 50_000]);
        expect(leadKeyValues(2_400)).toEqual([2_000, 200]);
        expect(leadKeyValues(12)).toEqual([10, 1]);
        expect(leadKeyValues(0)).toEqual([]);
    });
});

describe("region hexmaps", () => {
    const map: RegionMap = {
        regions: {
            north: {
                name: "North",
                path: "M0,0 L10,0 L10,10Z",
                labelPoint: [5, 3],
                counties: ["01001", "01003"],
            },
            south: {
                name: "South",
                path: "M0,20 L10,20 L10,30Z",
                labelPoint: [5, 23],
                counties: ["01005"],
            },
        },
    };

    it("adds up each region's counties, leaving out regions with a county missing", () => {
        const regions = regionResults(sample, map, "AL");
        expect(regions.counties).toEqual({
            north: { votes: [400, 550], total: 1000 },
        });
        expect(regions.shapes).toBe("regions/AL");
        expect(localUnitName(regions.shapes).singular).toBe("region");
        expect(regionShapes(map).counties.south?.labelPoint).toEqual([5, 23]);
    });

    it.each([...REGION_MAP_STATES])(
        "puts every county of %s in exactly one region, and every county's votes in its region",
        (stateCode) => {
            const read = <T>(...path: string[]): T =>
                JSON.parse(
                    readFileSync(join(process.cwd(), ...path), "utf8"),
                ) as T;
            const regionMap = read<RegionMap>(
                "public",
                "data",
                "shapes",
                "regions",
                `${stateCode}.json`,
            );
            const counties = read<CountyShapes>(
                "public",
                "data",
                "shapes",
                "counties",
                `${stateCode}.json`,
            ).counties;
            const placed = Object.values(regionMap.regions).flatMap(
                (region) => region.counties,
            );
            expect(placed.sort()).toEqual(Object.keys(counties).sort());

            for (const file of readdirSync(
                join(process.cwd(), "public", "data", "counties"),
                { recursive: true },
            ).filter((name) =>
                String(name).match(
                    new RegExp(`-${stateCode}(-special)?\.json$`),
                ),
            )) {
                const results = read<CountyResults>(
                    "public",
                    "data",
                    "counties",
                    String(file),
                );
                const regions = regionResults(results, regionMap, stateCode);
                expect(totalCountyVotes(regions), String(file)).toBe(
                    totalCountyVotes(results),
                );
            }
        },
    );
});

describe("same-party races", () => {
    const twoDemocrats: CountyResults = {
        ...sample,
        candidates: [
            { name: "Ann Able", party: "Dem" },
            { name: "Bo Baker", party: "Dem" },
            { name: "Ray Publican", party: "GOP" },
        ],
        counties: {
            "01001": { votes: [600, 300, 100], total: 1000 },
            "01003": { votes: [350, 550, 100], total: 1000 },
        },
    };

    it("names the runner-up when the top two share a party", () => {
        expect(sameSideRunnerUp(twoDemocrats)).toBe("Bo Baker");
        expect(sameSideRunnerUp(sample)).toBeNull();
    });

    it("picks one opponent per race: the strongest major party's side", () => {
        const race = (...parties: string[]): CountyResults => ({
            ...sample,
            candidates: parties.map((party, i) => ({ name: `C${i}`, party })),
            counties: {
                "01001": {
                    votes: parties.map((_, i) => 500 - 100 * i),
                    total: 1500,
                },
            },
        });
        expect(independentOpponent(race("Dem", "Dem", "GOP"))).toBe("D");
        expect(independentOpponent(race("GOP", "GOP", "Dem"))).toBe("R");
        expect(independentOpponent(race("Dem", "Ind"))).toBe("D");
        // An Independent in front still ran against the major party behind them.
        expect(independentOpponent(race("Ind", "GOP"))).toBe("R");
        // Alaska's governor in 2022: an Independent in third, behind both parties.
        expect(independentOpponent(race("GOP", "Dem", "NP"))).toBe("R");
        expect(independentOpponent(race("Ind"))).toBe("R");
    });

    it("colours the runner-up's counties in the Independent colours", () => {
        expect(countyColors(twoDemocrats, "01001").fill).toBe(
            `light-dark(${siteMarginScale(30, "D", "light")}, ${siteMarginScale(30, "D", "dark")})`,
        );
        expect(countyColors(twoDemocrats, "01003").fill).toBe(
            `light-dark(${siteMarginScale(20, "I", "light", "D")}, ${siteMarginScale(20, "I", "dark", "D")})`,
        );
        expect(countyLead(twoDemocrats, "01003")).toEqual({
            side: "I",
            votes: 200,
        });
    });
});
