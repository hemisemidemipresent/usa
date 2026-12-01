/**
 * The results files, which are edited by hand: that their two copies match, that House seat
 * totals agree with the districts, and that 2016 and the odd years have the known results
 * (summaries.test.ts checks the other years' totals and closest races).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { statewideSeatTally } from "./summaries.ts";
import type { YearResults } from "./types.ts";

const OFFICES = ["house", "senate", "governor"] as const;
const buildFolder = join(process.cwd(), "data", "results");
const browserFolder = join(process.cwd(), "public", "data", "results");

const read = (...path: string[]): unknown =>
    JSON.parse(readFileSync(join(...path), "utf8"));
const resultsOf = (year: number | string) =>
    read(buildFolder, `${year}.json`) as YearResults;

const years = readdirSync(buildFolder).map((file) => file.replace(".json", ""));
// 2012 has only a president.json, which has no copy in data/results.
const browserYears = readdirSync(browserFolder).filter((year) =>
    OFFICES.some((office) =>
        existsSync(join(browserFolder, year, `${office}.json`)),
    ),
);

describe("the two copies of the results", () => {
    it("cover the same years", () => {
        expect(browserYears.sort()).toEqual([...years].sort());
    });

    it.each(years)("%s: match", (year) => {
        const results = resultsOf(year);
        for (const office of OFFICES) {
            const file = join(browserFolder, year, `${office}.json`);
            const copy = existsSync(file) ? read(file) : null;
            expect(copy, `${year} ${office}`).toEqual(results[office]);
        }
    });
});

describe("House seats", () => {
    const houseYears = years.filter((year) => resultsOf(year).house);

    it.each(houseYears)("%s: state totals agree with the districts", (year) => {
        const house = resultsOf(year).house;
        if (!house) throw new Error(`no House results for ${year}`);
        const districts = Object.values(house.districts);
        for (const [stateCode, state] of Object.entries(house.states)) {
            const own = districts.filter(
                (race) => race.stateCode === stateCode,
            );
            const won = (party: "D" | "R") =>
                own.filter((race) => race.winningParty === party).length;
            expect(
                [state.seats.democratic, state.seats.republican],
                `${year} ${stateCode}`,
            ).toEqual([won("D"), won("R")]);
        }
    });

    it.each(houseYears)(
        "%s: marked winners are the winning party's",
        (year) => {
            const parties: Record<string, string> = { Dem: "D", GOP: "R" };
            for (const [key, race] of Object.entries(
                resultsOf(year).house?.districts ?? {},
            )) {
                const winners = race.candidates
                    .filter((candidate) => candidate.won)
                    .map((candidate) => parties[candidate.party]);
                expect(winners, `${year} ${key}`).toEqual(
                    race.winningParty ? [race.winningParty] : [],
                );
            }
        },
    );

    it("has 2016's totals and flips", () => {
        const districts = Object.entries(
            resultsOf(2016).house?.districts ?? {},
        );
        const won = (party: "D" | "R") =>
            districts.filter(([, race]) => race.winningParty === party).length;
        expect([won("D"), won("R")]).toEqual([194, 241]);
        expect(
            districts
                .filter(([, race]) => race.flipped)
                .map(([key, race]) => `${key} ${race.winningParty}`)
                .sort(),
        ).toEqual(
            [
                "FL-2 R",
                "FL-7 D",
                "FL-10 D",
                "FL-13 D",
                "FL-18 R",
                "IL-10 D",
                "NE-2 R",
                "NH-1 D",
                "NJ-5 D",
                "NV-3 D",
                "NV-4 D",
                "VA-4 D",
            ].sort(),
        );
    });
});

/** Seats are [D, R, independent] after the election, and -S marks a special election. */
const KNOWN: {
    year: number;
    office: "senate" | "governor";
    seats: [number, number, number];
    flips: string[];
    winners: Record<string, string>;
}[] = [
    {
        year: 2016,
        office: "senate",
        seats: [48, 52, 0],
        flips: ["IL", "NH"],
        winners: {
            AK: "Lisa Murkowski",
            AL: "Richard Shelby",
            AR: "John Boozman",
            AZ: "John McCain",
            CA: "Kamala Harris",
            CO: "Michael Bennet",
            CT: "Richard Blumenthal",
            FL: "Marco Rubio",
            GA: "Johnny Isakson",
            HI: "Brian Schatz",
            IA: "Chuck Grassley",
            ID: "Mike Crapo",
            IL: "Tammy Duckworth",
            IN: "Todd Young",
            KS: "Jerry Moran",
            KY: "Rand Paul",
            LA: "John Neely Kennedy",
            MD: "Chris Van Hollen",
            MO: "Roy Blunt",
            NC: "Richard Burr",
            ND: "John Hoeven",
            NH: "Maggie Hassan",
            NV: "Catherine Cortez Masto",
            NY: "Chuck Schumer",
            OH: "Rob Portman",
            OK: "James Lankford",
            OR: "Ron Wyden",
            PA: "Pat Toomey",
            SC: "Tim Scott",
            SD: "John Thune",
            UT: "Mike Lee",
            VT: "Patrick Leahy",
            WA: "Patty Murray",
            WI: "Ron Johnson",
        },
    },
    {
        // Alaska's governor was an independent, Bill Walker, until 2018.
        year: 2016,
        office: "governor",
        seats: [16, 33, 1],
        flips: ["MO", "NC", "NH", "VT"],
        winners: {
            DE: "John Carney",
            IN: "Eric Holcomb",
            MO: "Eric Greitens",
            MT: "Steve Bullock",
            NC: "Roy Cooper",
            ND: "Doug Burgum",
            NH: "Chris Sununu",
            "OR-S": "Kate Brown",
            UT: "Gary Herbert",
            VT: "Phil Scott",
            WA: "Jay Inslee",
            WV: "Jim Justice",
        },
    },
    {
        year: 2017,
        office: "governor",
        seats: [16, 33, 1],
        flips: ["NJ"],
        winners: { NJ: "Phil Murphy", VA: "Ralph Northam" },
    },
    {
        year: 2019,
        office: "governor",
        seats: [24, 26, 0],
        flips: ["KY"],
        winners: {
            KY: "Andy Beshear",
            LA: "John Bel Edwards",
            MS: "Tate Reeves",
        },
    },
    {
        year: 2021,
        office: "governor",
        seats: [22, 28, 0],
        flips: ["VA"],
        winners: {
            "CA-S": "Gavin Newsom",
            NJ: "Phil Murphy",
            VA: "Glenn Youngkin",
        },
    },
    {
        year: 2023,
        office: "governor",
        seats: [23, 27, 0],
        flips: ["LA"],
        winners: {
            KY: "Andy Beshear",
            LA: "Jeff Landry",
            MS: "Tate Reeves",
        },
    },
    {
        year: 2025,
        office: "governor",
        seats: [24, 26, 0],
        flips: ["VA"],
        winners: { NJ: "Mikie Sherrill", VA: "Abigail Spanberger" },
    },
];

describe("known statewide results", () => {
    it("cover every odd year", () => {
        expect(KNOWN.map(({ year }) => String(year))).toEqual(
            expect.arrayContaining(years.filter((year) => Number(year) % 2)),
        );
    });

    it.each(KNOWN)(
        "$year $office",
        ({ year, office, seats, flips, winners }) => {
            const results = resultsOf(year)[office];
            if (!results) throw new Error(`no ${office} results for ${year}`);
            const key = (race: { stateCode: string; special: boolean }) =>
                race.stateCode + (race.special ? "-S" : "");
            expect(
                Object.fromEntries(
                    results.races.map((race) => [
                        key(race),
                        race.candidates
                            .filter((candidate) => candidate.won)
                            .map((candidate) => candidate.name)
                            .join(", "),
                    ]),
                ),
            ).toEqual(winners);
            expect(
                results.races
                    .filter((race) => race.flipped)
                    .map(key)
                    .sort(),
            ).toEqual(flips);
            const tally = statewideSeatTally(results);
            expect([
                tally.democratic,
                tally.republican,
                tally.independent ?? 0,
            ]).toEqual(seats);
            expect(
                tally.segments.reduce((sum, segment) => sum + segment.seats, 0),
            ).toBe(tally.total);
        },
    );
});
