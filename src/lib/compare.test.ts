import { describe, expect, it } from "vitest";
import {
    countyMargin,
    defaultPrevious,
    countyVoteMargin,
    formatVoteMargin,
    mainOpponent,
    matchingCandidate,
    stateTotals,
    swingScaleMax,
    swingSides,
    voteChangeColor,
    type CompareRace,
} from "./compare.ts";
import { MARGIN_PALETTE } from "./colors.ts";
import { siteMarginScale } from "./site-margin-scale.ts";
import type { CountyResults } from "./types.ts";

function race(
    slug: string,
    year: number,
    office: CompareRace["office"],
    candidates: [string, string][],
    shapes = "PA",
): CompareRace {
    return {
        slug,
        year,
        office,
        special: false,
        label: slug,
        shapes,
        candidates: candidates.map(([name, party], i) => ({
            name,
            party,
            votes: 100 - i,
        })),
        winner: candidates[0]?.[0] ?? "",
    };
}

const pres24 = race("2024-president", 2024, "president", [
    ["Trump", "GOP"],
    ["Harris", "Dem"],
]);
const sen24 = race("2024-senate", 2024, "senate", [
    ["McCormick", "GOP"],
    ["Casey", "Dem"],
]);
const pres20 = race("2020-president", 2020, "president", [
    ["Biden", "Dem"],
    ["Trump", "GOP"],
]);
const gov22 = race("2022-governor", 2022, "governor", [
    ["Shapiro", "Dem"],
    ["Mastriano", "GOP"],
]);
const races = [pres24, sen24, gov22, pres20];

describe("defaultPrevious", () => {
    it("prefers the latest earlier race for the same office", () => {
        expect(defaultPrevious(races, pres24)).toBe(pres20);
    });
    it("falls back to the latest earlier race of any office", () => {
        expect(defaultPrevious(races, sen24)).toBe(gov22);
    });
    it("skips races on another map", () => {
        const ak = race("2024-president", 2024, "president", [], "AK-2022");
        const old = race("2020-president", 2020, "president", [], "AK");
        expect(defaultPrevious([ak, old], ak)).toBeUndefined();
    });
});

describe("matchingCandidate", () => {
    it("finds the same person, else the same party", () => {
        expect(matchingCandidate(pres20, { name: "Trump", party: "GOP" })).toBe(
            "Trump",
        );
        expect(
            matchingCandidate(pres20, { name: "McCormick", party: "GOP" }),
        ).toBe("Trump");
        expect(matchingCandidate(gov22, { name: "Casey", party: "Dem" })).toBe(
            "Shapiro",
        );
    });
    it("falls back to the winner", () => {
        expect(matchingCandidate(gov22, { name: "King", party: "Ind" })).toBe(
            "Shapiro",
        );
    });
});

describe("swingSides", () => {
    it("colours gains by the candidate and losses by the opponent", () => {
        expect(
            swingSides(
                { name: "Trump", party: "GOP" },
                mainOpponent(pres24, "Trump"),
            ),
        ).toEqual({ gain: "R", loss: "D", independentOpponent: "R" });
    });
    it("gives an Independent opponent the colour for the party they ran against", () => {
        const sides = swingSides(
            { name: "Fischer", party: "GOP" },
            { name: "Osborn", party: "Ind" },
        );
        expect(sides).toEqual({
            gain: "R",
            loss: "I",
            independentOpponent: "R",
        });
        expect(voteChangeColor(-5, sides)).toBe(
            siteMarginScale(60, "I", "light", "R"),
        );
        expect(voteChangeColor(5, sides)).toBe(MARGIN_PALETTE.R[2]);
    });
    it("colours an Independent's gains yellow", () => {
        const sides = swingSides(
            { name: "Osborn", party: "Ind" },
            { name: "Fischer", party: "GOP" },
        );
        expect(voteChangeColor(5, sides)).toBe(MARGIN_PALETTE.I[2]);
        expect(voteChangeColor(-5, sides)).toBe(MARGIN_PALETTE.R[2]);
    });
    it("tells two candidates of one party apart", () => {
        expect(
            swingSides(
                { name: "A", party: "Dem" },
                { name: "B", party: "Dem" },
            ),
        ).toEqual({ gain: "D", loss: "I", independentOpponent: "D" });
    });
});

describe("margins", () => {
    const results: CountyResults = {
        source: {
            name: "",
            title: "",
            url: "",
            license: "",
            licenseUrl: "",
            revisionId: null,
            credit: null,
            updatedAt: null,
        },
        shapes: "PA",
        note: null,
        candidates: [
            { name: "Trump", party: "GOP" },
            { name: "Harris", party: "Dem" },
        ],
        counties: {
            "1": { votes: [60, 40], total: 100 },
            "2": { votes: [20, 70], total: 100 },
            "3": { votes: [0, 0], total: 0 },
        },
    };
    it("is the candidate's share minus their opponent's", () => {
        expect(countyMargin(results, "1", "Trump", "Harris")).toBe(20);
        expect(countyMargin(results, "2", "Trump", "Harris")).toBe(-50);
        expect(countyMargin(results, "3", "Trump", "Harris")).toBeNull();
    });
    it("is the candidate's votes minus their opponent's", () => {
        expect(countyVoteMargin(results, "1", "Trump", "Harris")).toBe(20);
        expect(countyVoteMargin(results, "2", "Trump", "Harris")).toBe(-50);
        expect(countyVoteMargin(results, "3", "Trump", "Harris")).toBeNull();
    });
    it("adds up the state", () => {
        expect(stateTotals(results, "Trump", "Harris")).toEqual({
            margin: -15,
            voteMargin: -30,
            total: 200,
        });
    });
});

it("formats margins in votes", () => {
    expect(formatVoteMargin(4000, "R")).toBe("R+4,000");
    expect(formatVoteMargin(-1000, "D")).toBe("D+1,000");
    expect(formatVoteMargin(0, "D")).toBe("0");
});

describe("swingScaleMax", () => {
    it("fits the scale to the largest swing, rounded up, when under 30", () => {
        expect(swingScaleMax(7.2, true)).toBe(8);
        expect(swingScaleMax(0.3, true)).toBe(1);
        expect(swingScaleMax(42, true)).toBe(30);
        expect(swingScaleMax(7.2, false)).toBe(30);
    });
});
