import { describe, expect, it } from "vitest";
import {
    candidateSide,
    districtFill,
    districtTextColor,
    formatMargin,
    formatVotes,
    houseMargin,
    marginCategory,
    marginColor,
    partyAbbreviation,
    statewideRaces,
    topTwoCandidates,
    twoPartyMargin,
} from "./margins.ts";
import type {
    Candidate,
    HouseRace,
    StateCode,
    StatewideRace,
    StatewideResults,
} from "./types.ts";

function candidate(
    name: string,
    party: string,
    votes: number,
    won = false,
): Candidate {
    return { name, party, votes, percent: 0, won };
}

function houseRace(overrides: Partial<HouseRace>): HouseRace {
    return {
        stateCode: "PA",
        districtNumber: 7,
        contest: "DvR",
        democraticVotes: 55,
        republicanVotes: 45,
        estimated: false,
        sideNote: null,
        estimate: null,
        candidates: [],
        winningParty: "D",
        flipped: false,
        runoff: false,
        rankedChoice: false,
        firstRound: null,
        called: true,
        eevp: 100,
        updatedAt: null,
        status: "final",
        ...overrides,
    };
}

describe("formatMargin", () => {
    it.each([
        [12.345, "D+12.3"],
        [-12.355, "R+12.4"],
        [15, "D+15.0"],
        [-15, "R+15.0"],
        [0.05, "D+0.1"],
        [-0.96, "R+1.0"],
        [0.95, "D+0.9"],
    ])("formats %d with one decimal as %s", (margin, expected) => {
        expect(formatMargin(margin)).toBe(expected);
    });

    it.each([
        [0.04, "D+0.04"],
        [-0.04, "R+0.04"],
        [0.049, "D+0.05"],
        [0.0004, "D+0.0004"],
        [1e-9, "D+1e-9"],
        [0, "D+0"],
        [-0, "D+0"],
    ])(
        "keeps one significant digit for %d, which would round to 0.0: %s",
        (margin, expected) => {
            expect(formatMargin(margin)).toBe(expected);
        },
    );

    it("uses an explicit side instead of the sign", () => {
        expect(formatMargin(3.2, "I")).toBe("I+3.2");
        expect(formatMargin(-3.2, "I")).toBe("I+3.2");
        expect(formatMargin(0.01, "I")).toBe("I+0.01");
        expect(formatMargin(4, "R")).toBe("R+4.0");
    });
});

describe("marginCategory", () => {
    it.each([
        [0, 0],
        [0.99, 0],
        [1, 1],
        [-1, 1],
        [4.99, 1],
        [5, 2],
        [14.99, 2],
        [15, 3],
        [-15, 3],
        [40, 3],
    ])("puts %d in category %d", (margin, expected) => {
        expect(marginCategory(margin)).toBe(expected);
    });
});

describe("marginColor", () => {
    it("picks the side's palette by category", () => {
        expect(marginColor(0.5)).toBe("#c6e1f5");
        expect(marginColor(-3)).toBe("#fa9984");
        expect(marginColor(10, "I")).toBe("#e1a933");
        expect(marginColor(-20)).toBe("#bf2a12");
    });
});

describe("twoPartyMargin", () => {
    it("is 100 × (D − R) / (D + R)", () => {
        expect(
            twoPartyMargin({ democraticVotes: 55, republicanVotes: 45 }),
        ).toBe(10);
        expect(
            twoPartyMargin({
                democraticVotes: 166671,
                republicanVotes: 129431,
            }),
        ).toBeCloseTo(12.577, 3);
        expect(
            twoPartyMargin({ democraticVotes: 0, republicanVotes: 300 }),
        ).toBe(-100);
    });
});

describe("candidateSide and partyAbbreviation", () => {
    it("maps the major parties and Democratic caucus independents", () => {
        expect(candidateSide(candidate("A", "Dem", 1))).toBe("D");
        expect(candidateSide(candidate("A", "GOP", 1))).toBe("R");
        expect(candidateSide(candidate("Angus King", "Ind", 1))).toBe("D");
        expect(candidateSide(candidate("Bernie Sanders", "Ind", 1))).toBe("D");
        expect(candidateSide(candidate("Dan Osborn", "Ind", 1))).toBe("I");
        expect(partyAbbreviation("Dem")).toBe("D");
        expect(partyAbbreviation("GOP")).toBe("R");
        expect(partyAbbreviation("Lib")).toBe("Lib");
    });
});

describe("topTwoCandidates", () => {
    it("measures the winner's lead over the runner-up as a share of all votes", () => {
        const result = topTwoCandidates({
            called: true,
            candidates: [
                candidate("Loser", "GOP", 400),
                candidate("Winner", "Dem", 500, true),
                candidate("Others", "Oth", 100),
            ],
        });
        expect(result?.side).toBe("D");
        expect(result?.winner.name).toBe("Winner");
        expect(result?.margin).toBe(10);
        expect(result?.called).toBe(true);
    });

    it("never treats the Others row as a candidate, even when it is largest", () => {
        const result = topTwoCandidates({
            called: true,
            candidates: [
                candidate("Others", "Oth", 900),
                candidate("A", "GOP", 60, true),
                candidate("B", "Dem", 40),
            ],
        });
        expect(result?.winner.name).toBe("A");
        expect(result?.margin).toBe(2);
    });

    it("uses the marked winner even when they trail (runoffs, ranked choice)", () => {
        const result = topTwoCandidates({
            called: true,
            candidates: [
                candidate("Leader", "GOP", 60),
                candidate("Winner", "Dem", 40, true),
            ],
        });
        expect(result?.winner.name).toBe("Winner");
        expect(result?.margin).toBe(-20);
    });

    it("falls back to the leader when no one has won", () => {
        const result = topTwoCandidates({
            called: false,
            candidates: [candidate("B", "Dem", 40), candidate("A", "Ind", 60)],
        });
        expect(result?.winner.name).toBe("A");
        expect(result?.side).toBe("I");
        expect(result?.called).toBe(false);
    });

    it("gives the whole share as the margin when unopposed", () => {
        const result = topTwoCandidates({
            called: true,
            candidates: [candidate("Solo", "GOP", 1000, true)],
        });
        expect(result?.margin).toBe(100);
    });

    it("handles races with no votes counted yet", () => {
        const result = topTwoCandidates({
            called: false,
            candidates: [candidate("A", "Dem", 0), candidate("B", "GOP", 0)],
        });
        expect(result?.margin).toBe(0);
    });

    it("is null without named candidates", () => {
        expect(topTwoCandidates({ called: false, candidates: [] })).toBeNull();
        expect(
            topTwoCandidates({
                called: false,
                candidates: [candidate("Others", "Oth", 5)],
            }),
        ).toBeNull();
    });

    it("does not reorder the race's candidates", () => {
        const candidates = [candidate("B", "Dem", 1), candidate("A", "GOP", 2)];
        topTwoCandidates({ called: true, candidates });
        expect(candidates.map((row) => row.name)).toEqual(["B", "A"]);
    });
});

describe("statewideRaces", () => {
    const race = (stateCode: StateCode, special: boolean): StatewideRace => ({
        stateCode,
        special,
        candidates: [],
        flipped: false,
        runoff: false,
        rankedChoice: false,
        firstRound: null,
        duplicate: false,
        called: true,
        eevp: 100,
        updatedAt: null,
        status: "final",
    });
    const results: StatewideResults = {
        year: 2018,
        office: "senate",
        resultsAsOf: null,
        seatsNotUp: { democratic: 0, republican: 0, independent: 0 },
        races: [race("MN", true), race("MN", false), race("MS", false)],
    };

    it("returns the regular race before the special one", () => {
        expect(
            statewideRaces(results, "MN").map((entry) => entry.special),
        ).toEqual([false, true]);
        expect(statewideRaces(results, "MS")).toHaveLength(1);
        expect(statewideRaces(results, "PA")).toEqual([]);
    });
});

describe("houseMargin", () => {
    it("uses the final round of a ranked-choice race (ME-2 in 2018)", () => {
        const race = houseRace({
            democraticVotes: 132013,
            republicanVotes: 134184,
            rankedChoice: true,
            candidates: [
                candidate("Jared Golden", "Dem", 142440, true),
                candidate("Bruce Poliquin", "GOP", 138931),
            ],
        });
        expect(twoPartyMargin(race)).toBeLessThan(0);
        expect(formatMargin(houseMargin(race))).toBe("D+1.2");
        expect(districtFill(race)).toBe(marginColor(1.2));
    });

    it("is negative when a Republican wins the final round against an independent", () => {
        const race = houseRace({
            winningParty: "R",
            rankedChoice: true,
            candidates: [
                candidate("Nick Begich", "GOP", 140412, true),
                candidate("Bill Hill", "NP", 133044),
            ],
        });
        expect(formatMargin(houseMargin(race))).toBe("R+2.7");
    });

    it("is the two-party margin in other races, runoffs included (LA-5 in 2020)", () => {
        const race = houseRace({
            democraticVotes: 99566,
            republicanVotes: 209990,
            winningParty: "R",
            runoff: true,
            candidates: [
                candidate("Luke Letlow", "GOP", 49183, true),
                candidate("Lance Harris", "GOP", 30124),
            ],
        });
        expect(houseMargin(race)).toBe(twoPartyMargin(race));
    });
});

describe("districtFill and districtTextColor", () => {
    it("colours contested races by margin", () => {
        const race = houseRace({ democraticVotes: 57, republicanVotes: 43 });
        expect(districtFill(race)).toBe("#3895d6");
        expect(districtTextColor(race)).toBe("#ffffff");
    });

    it("gives estimated races the deepest shade of the winner's party", () => {
        const race = houseRace({
            estimated: true,
            democraticVotes: 10,
            republicanVotes: 90,
            winningParty: "D",
        });
        expect(districtFill(race)).toBe("#06355d");
        expect(districtFill({ ...race, winningParty: null })).toBe("#6e1507");
    });

    it("leaves races without a result grey", () => {
        for (const status of ["pendingRunoff", "vacant"] as const) {
            const race = houseRace({ status, winningParty: null });
            expect(districtFill(race)).toBe("var(--no-data)");
            expect(districtTextColor(race)).toBe("var(--no-data-ink)");
        }
        const notCounted = houseRace({
            status: "counting",
            democraticVotes: 0,
            republicanVotes: 0,
        });
        expect(districtFill(notCounted)).toBe("var(--no-data)");
    });

    it("colours races still counting by their current margin", () => {
        const race = houseRace({
            status: "counting",
            called: false,
            democraticVotes: 48,
            republicanVotes: 52,
        });
        expect(districtFill(race)).toBe("#fa9984");
    });
});

describe("formatVotes", () => {
    it("rounds and adds thousands separators", () => {
        expect(formatVotes(1234567.4)).toBe("1,234,567");
        expect(formatVotes(0)).toBe("0");
    });
});
