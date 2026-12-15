import { describe, expect, it } from "vitest";
import {
    compareElectionsPath,
    defaultPreviousElection,
    fittedSwingMax,
    nationalSwing,
    raceEnds,
    sharedStates,
    type CompareElection,
} from "./national-compare.ts";
import type { CountyOffice, CountyResults, PlaceCode } from "./types.ts";

function results(
    candidates: [string, string][],
    counties: Record<string, [votes: number[], total: number]>,
): CountyResults {
    return {
        source: {} as CountyResults["source"],
        shapes: "",
        note: null,
        candidates: candidates.map(([name, party]) => ({ name, party })),
        counties: Object.fromEntries(
            Object.entries(counties).map(([code, [votes, total]]) => [
                code,
                { votes, total },
            ]),
        ),
    };
}

function election(
    year: number,
    office: CountyOffice,
    states: PlaceCode[],
): CompareElection {
    const slug = `${year}-${office}`;
    return { slug, year, office, label: slug, states };
}

const plan = (year: number) => (year >= 2022 ? 2022 : 2016);

describe("raceEnds", () => {
    const names = (race: CountyResults) => {
        const ends = raceEnds(race);
        return ends && [ends.left.name, ends.right.name];
    };
    it("puts the Democrat on the left whoever leads", () => {
        expect(
            names(
                results(
                    [
                        ["Rep", "GOP"],
                        ["Dem", "Dem"],
                    ],
                    { "1": [[60, 40], 100] },
                ),
            ),
        ).toEqual(["Dem", "Rep"]);
    });
    it("lets an Independent in the top two stand in for the missing party", () => {
        const candidates: [string, string][] = [
            ["Rep", "GOP"],
            ["Dem", "Dem"],
            ["Ind", "Ind"],
        ];
        expect(
            names(results(candidates, { "1": [[50, 10, 40], 100] })),
        ).toEqual(["Ind", "Rep"]);
        expect(
            names(results(candidates, { "1": [[10, 50, 40], 100] })),
        ).toEqual(["Dem", "Ind"]);
    });
    it("counts Independents who caucus with Democrats as Democrats", () => {
        expect(
            names(
                results(
                    [
                        ["Rep", "GOP"],
                        ["Angus King", "Ind"],
                    ],
                    { "1": [[40, 60], 100] },
                ),
            ),
        ).toEqual(["Angus King", "Rep"]);
    });
    it("is null for one party's race and for a single candidate", () => {
        expect(
            raceEnds(
                results(
                    [
                        ["A", "Dem"],
                        ["B", "Dem"],
                    ],
                    { "1": [[60, 40], 100] },
                ),
            ),
        ).toBeNull();
        expect(
            raceEnds(
                results(
                    [
                        ["A", "GOP"],
                        ["Others", "Oth"],
                    ],
                    { "1": [[60, 40], 100] },
                ),
            ),
        ).toBeNull();
    });
});

describe("sharedStates", () => {
    it("keeps states in both elections", () => {
        expect(
            sharedStates(
                election(2026, "senate", ["GA", "TX"]),
                election(2024, "senate", ["AZ", "TX"]),
                plan,
            ),
        ).toEqual(["TX"]);
    });
    it("keeps Alaska only when both use the same districts", () => {
        const now = election(2026, "senate", ["AK"]);
        expect(
            sharedStates(now, election(2024, "president", ["AK"]), plan),
        ).toEqual(["AK"]);
        expect(
            sharedStates(now, election(2020, "president", ["AK"]), plan),
        ).toEqual([]);
    });
});

describe("defaultPreviousElection", () => {
    const sen26 = election(2026, "senate", ["TX"]);
    const pres24 = election(2024, "president", ["TX"]);
    const sen24 = election(2024, "senate", ["TX"]);
    const pres20 = election(2020, "president", ["TX"]);
    const all = [sen26, pres24, sen24, pres20];
    it("is the last presidential election", () => {
        expect(defaultPreviousElection(all, sen26, () => true)).toBe(pres24);
        expect(defaultPreviousElection(all, sen24, () => true)).toBe(pres24);
        expect(defaultPreviousElection(all, pres24, () => true)).toBe(pres20);
    });
    it("skips elections that share no state", () => {
        expect(defaultPreviousElection(all, sen26, (e) => e === sen24)).toBe(
            sen24,
        );
        expect(
            defaultPreviousElection(all, sen26, () => false),
        ).toBeUndefined();
    });
});

describe("nationalSwing", () => {
    const parties: [string, string][] = [
        ["Dem", "Dem"],
        ["Rep", "GOP"],
    ];
    const now = {
        TX: {
            results: results(parties, {
                "1": [[60, 40], 100],
                "2": [[100, 200], 300],
                "3": [[5, 5], 10],
            }),
        },
        GA: { results: results(parties, { "9": [[1, 0], 1] }) },
    };
    const before = {
        TX: {
            results: results([...parties].reverse(), {
                "1": [[50, 50], 100],
                "2": [[150, 150], 300],
                "4": [[5, 5], 10],
            }),
        },
    };
    const swing = nationalSwing(now, before, ["TX", "GA"]);
    it("compares only counties with results in both elections", () => {
        expect([...swing.states.keys()]).toEqual(["TX"]);
        expect([...swing.states.get("TX")!.counties.keys()]).toEqual([
            "1",
            "2",
        ]);
        expect(swing.countyCount).toBe(2);
    });
    it("is positive toward the Democratic side", () => {
        expect(swing.states.get("TX")!.counties.get("1")).toEqual({
            current: 20,
            previous: 0,
            swing: 20,
        });
    });
    it("adds up those counties only", () => {
        expect(swing.overall).toEqual({
            current: -20,
            previous: 0,
            swing: -20,
        });
    });
    it("does not divide by a total short of the candidates' votes", () => {
        const short = {
            TX: { results: results(parties, { "1": [[40, 60], 40] }) },
        };
        expect(
            nationalSwing(short, before, ["TX"])
                .states.get("TX")!
                .counties.get("1")!.current,
        ).toBe(-20);
    });
    it("fits the scale to all but the most extreme counties", () => {
        const many = (shift: (i: number) => number) => ({
            TX: {
                results: results(
                    parties,
                    Object.fromEntries(
                        Array.from({ length: 100 }, (_, i) => [
                            i,
                            [[50 + shift(i), 50 - shift(i)], 100],
                        ]),
                    ),
                ),
            },
        });
        const fit = (shift: (i: number) => number) =>
            fittedSwingMax(
                nationalSwing(
                    many(shift),
                    many(() => 0),
                    ["TX"],
                ),
            );
        expect(fit((i) => (i === 0 ? 40 : 3))).toBe(10);
        expect(fit(() => 0)).toBe(5);
        expect(fit(() => 40)).toBe(30);
    });
});

it("links to an election's comparison", () => {
    expect(compareElectionsPath()).toBe("compare/");
    expect(compareElectionsPath({ year: 2026, office: "senate" })).toBe(
        "compare/?current=2026-senate",
    );
});
