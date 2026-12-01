/**
 * Margins, sides and formatting. Margins are in percentage
 * points, positive for the Democratic side and negative for the Republican side, unless a side
 * is given explicitly (top-two margins are always positive, with their own side).
 */
import {
    MARGIN_PALETTE,
    NO_DATA_FILL,
    NO_DATA_TEXT,
    UNCONTESTED_COLORS,
    textColorOnFill,
    type Side,
} from "./colors.ts";
import type {
    Candidate,
    HouseRace,
    RaceStatus,
    StateCode,
    StatewideRace,
    StatewideResults,
} from "./types.ts";

/** AP party codes shown with a single letter. */
const MAJOR_PARTY_LETTERS: Record<string, "D" | "R"> = { Dem: "D", GOP: "R" };

/** Independents who caucus with the Democrats, counted on the Democratic side. */
export const CAUCUSES_WITH_DEMOCRATS: ReadonlySet<string> = new Set([
    "Angus King",
    "Bernie Sanders",
]);

/** Margin categories: 0 tilt (<1), 1 lean (1–5), 2 likely (5–15), 3 safe (15+). */
export type MarginCategory = 0 | 1 | 2 | 3;

/** The side a candidate counts for: their major party, D for Democratic caucus members, else I. */
export function candidateSide(
    candidate: Pick<Candidate, "name" | "party">,
): Side {
    return (
        MAJOR_PARTY_LETTERS[candidate.party] ??
        (CAUCUSES_WITH_DEMOCRATS.has(candidate.name) ? "D" : "I")
    );
}

/** "D" or "R" for the two major parties; any other AP code unchanged. */
export function partyAbbreviation(party: string): string {
    return MAJOR_PARTY_LETTERS[party] ?? party;
}

/** The side a margin favours: the given side if any, else D for zero or more, R below zero. */
export function marginSide(margin: number, side?: Side | null): Side {
    return side || (margin >= 0 ? "D" : "R");
}

/** Two-party margin of a House race or state: 100 × (D − R) / (D + R). */
export function twoPartyMargin(votes: {
    democraticVotes: number;
    republicanVotes: number;
}): number {
    return (
        (100 * (votes.democraticVotes - votes.republicanVotes)) /
        (votes.democraticVotes + votes.republicanVotes)
    );
}

/**
 * A House race's margin, positive for the Democratic side: the final round's in a ranked-choice
 * race, otherwise the two-party margin.
 */
export function houseMargin(race: HouseRace): number {
    const twoParty = twoPartyMargin(race);
    const topTwo = race.rankedChoice ? topTwoCandidates(race) : null;
    if (!topTwo) return twoParty;
    const side = race.winningParty ?? marginSide(twoParty);
    return side === "D" ? topTwo.margin : -topTwo.margin;
}

export function marginCategory(margin: number): MarginCategory {
    const size = Math.abs(margin);
    return size < 1 ? 0 : size < 5 ? 1 : size < 15 ? 2 : 3;
}

/** Map fill for a margin, from the side's palette. */
export function marginColor(margin: number, side?: Side | null): string {
    return MARGIN_PALETTE[marginSide(margin, side)][marginCategory(margin)];
}

/** The margin at which the continuous scale reaches its side's heaviest colour. */
export const CONTINUOUS_MARGIN_MAX = 60;

/**
 * A continuous map fill for a margin's size and side, in one theme. A scale can colour
 * Independents by the major party they ran against, `opponent` (R if not given).
 */
export type MarginScale = (
    margin: number,
    side: Side,
    theme: "light" | "dark",
    opponent?: "D" | "R",
) => string;

/** One end of the continuous legend's bar. */
export interface MarginAxisEnd {
    /** The side whose colours it has. */
    side: Side;
    /** The letter its margins are written with: not the side's, for a same-party runner-up. */
    letter: Side;
    /** Who it stands for. */
    label: string;
}

/** The two ends of the continuous legend's bar. */
export interface MarginAxis {
    left: MarginAxisEnd;
    right: MarginAxisEnd;
}

/** Democratic to Republican, as in most races. */
export const PARTY_AXIS: MarginAxis = {
    left: { side: "D", letter: "D", label: "Democratic" },
    right: { side: "R", letter: "R", label: "Republican" },
};

/**
 * "D+12.3", "R+0.4", "I+3.2". One decimal, but margins that would round to 0.0 keep one
 * significant digit instead ("D+0.04"), so very close races don't read as ties.
 */
export function formatMargin(margin: number, side?: Side | null): string {
    const size = Math.abs(margin);
    const prefix = marginSide(margin, side) + "+";
    return size.toFixed(1) !== "0.0"
        ? prefix + size.toFixed(1)
        : prefix + size.toPrecision(1);
}

/** Whole votes with thousands separators: "1,234,567". */
export function formatVotes(votes: number): string {
    return Math.round(votes).toLocaleString("en-US");
}

/** Share of a total as a one-decimal percentage, without the % sign. */
export function formatShare(part: number, total: number): string {
    return ((100 * part) / total).toFixed(1);
}

export interface TopTwo {
    /** The winner's side. */
    side: Side;
    /** Winner's share minus the runner-up's share of all votes, in points (always ≥ 0 when the leader won). */
    margin: number;
    winner: Candidate;
    called: boolean;
}

/**
 * The winner (or leader) and their margin over the runner-up, as shares of all votes. The
 * "Others" row is never a top-two candidate but counts in the total. Null when there are no
 * named candidates.
 */
export function topTwoCandidates(race: {
    candidates: Candidate[];
    called: boolean;
}): TopTwo | null {
    const named = race.candidates
        .filter((candidate) => candidate.name !== "Others")
        .sort((a, b) => b.votes - a.votes);
    const leader = named[0];
    if (!leader) return null;
    const totalVotes =
        race.candidates.reduce((sum, candidate) => sum + candidate.votes, 0) ||
        1;
    const winner = named.find((candidate) => candidate.won) ?? leader;
    const runnerUpVotes =
        named.find((candidate) => candidate !== winner)?.votes ?? 0;
    return {
        side: candidateSide(winner),
        margin: (100 * (winner.votes - runnerUpVotes)) / totalVotes,
        winner,
        called: race.called,
    };
}

/** A state's Senate or governor races in a year: the regular race first, then the special one. */
export function statewideRaces(
    results: StatewideResults,
    stateCode: StateCode,
): StatewideRace[] {
    return results.races
        .filter((race) => race.stateCode === stateCode)
        .sort((a, b) => Number(a.special) - Number(b.special));
}

/** Statuses with no result to colour by. */
const UNFILLED_STATUSES: ReadonlySet<RaceStatus> = new Set([
    "pendingRunoff",
    "vacant",
]);

/** Whether a House race has a result to colour by (not awaiting a runoff, not vacant, has votes). */
export function hasHouseResult(race: HouseRace): boolean {
    return (
        !UNFILLED_STATUSES.has(race.status) &&
        race.democraticVotes + race.republicanVotes > 0
    );
}

/**
 * Fill for a House district: its margin colour, the deepest shade for estimated margins, or the
 * no-data grey for races without a result.
 */
export function districtFill(race: HouseRace): string {
    if (!hasHouseResult(race)) return NO_DATA_FILL;
    const margin = houseMargin(race);
    if (race.estimated) {
        return UNCONTESTED_COLORS[
            race.winningParty ?? (margin >= 0 ? "D" : "R")
        ];
    }
    return marginColor(margin);
}

/** Text colour for a district's label, readable on `districtFill`. */
export function districtTextColor(race: HouseRace): string {
    return hasHouseResult(race)
        ? textColorOnFill(districtFill(race))
        : NO_DATA_TEXT;
}
