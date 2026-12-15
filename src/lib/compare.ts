/**
 * The state comparison page (/compare/{ST}/): two of a state's statewide races side by side, county
 * by county. One candidate is picked from each race; each county shows how that candidate's margin
 * (over their race's main opponent) or vote count changed from the previous race to the current one.
 */
import { MARGIN_PALETTE, type Side } from "./colors.ts";
import { CONTINUOUS_MARGIN_MAX, candidateSide } from "./margins.ts";
import { siteMarginScale } from "./site-margin-scale.ts";
import type {
    CountyCode,
    CountyOffice,
    CountyResults,
    ElectionYear,
} from "./types.ts";

/** The margin swing at which the comparison map reaches its heaviest colours. */
export const SWING_MAX = 30;

/** One statewide race with county results, as the comparison page lists it. */
export interface CompareRace {
    /** In URLs: "2024-president", "2020-senate-special". */
    slug: string;
    year: ElectionYear;
    office: CountyOffice;
    special: boolean;
    /** "2024 President", "2020 Senate (special)". */
    label: string;
    /** The county map its results are drawn on (CountyResults.shapes). */
    shapes: string;
    /** The candidates with county results, most votes statewide first. */
    candidates: { name: string; party: string; votes: number }[];
    /** The statewide winner's name. */
    winner: string;
}

const OFFICE_LABELS: Record<CountyOffice, string> = {
    president: "President",
    senate: "Senate",
    governor: "Governor",
};

export function raceSlug(
    year: ElectionYear,
    office: CountyOffice,
    special: boolean,
): string {
    return `${year}-${office}${special ? "-special" : ""}`;
}

export function raceLabel(
    year: ElectionYear,
    office: CountyOffice,
    special: boolean,
): string {
    return `${year} ${OFFICE_LABELS[office]}${special ? " (special)" : ""}`;
}

interface RaceName {
    year: ElectionYear;
    office: CountyOffice;
    special: boolean;
}

/**
 * The comparison page for a state, opened on one race, or on two (under the site's base path).
 */
export function comparePath(
    stateCode: string,
    current?: RaceName,
    previous?: RaceName,
): string {
    const page = `compare/${stateCode}/`;
    if (!current) return page;
    const slug = (race: RaceName) =>
        raceSlug(race.year, race.office, race.special);
    return `${page}?current=${slug(current)}${previous ? `&previous=${slug(previous)}` : ""}`;
}

/**
 * The race to compare with by default: the latest earlier race for the same office on the same
 * map, else the latest earlier race of any office on it, else any other race on it.
 */
export function defaultPrevious(
    races: CompareRace[],
    current: CompareRace,
): CompareRace | undefined {
    const others = races
        .filter((race) => race !== current && race.shapes === current.shapes)
        .sort((a, b) => b.year - a.year);
    const earlier = others.filter((race) => race.year < current.year);
    return (
        earlier.find((race) => race.office === current.office) ??
        earlier[0] ??
        others[0]
    );
}

/** The candidate of the previous race nearest in party to `candidate`; else its winner. */
export function matchingCandidate(
    race: CompareRace,
    candidate: { name: string; party: string },
): string {
    const sameName = race.candidates.find((c) => c.name === candidate.name);
    if (sameName) return sameName.name;
    const side = candidateSide(candidate);
    return (
        race.candidates.find((c) => c.party === candidate.party)?.name ??
        race.candidates.find((c) => candidateSide(c) === side)?.name ??
        race.winner
    );
}

/** A race's main opponent of a candidate: the other candidate with the most votes statewide. */
export function mainOpponent(
    race: CompareRace,
    candidate: string,
): { name: string; party: string } | null {
    return race.candidates.find((c) => c.name !== candidate) ?? null;
}

/**
 * The two ends of a comparison's colour scale: the current candidate's side for gains, and their
 * main opponent's for losses. Two candidates on one side (D against D) are told apart by giving
 * the opponent the Independent colours. `independentOpponent` is the major party the Independent
 * end is coloured against (purple against R, magenta against D).
 */
export interface SwingSides {
    gain: Side;
    loss: Side;
    independentOpponent: "D" | "R";
}

export function swingSides(
    candidate: { name: string; party: string },
    opponent: { name: string; party: string } | null,
): SwingSides {
    const gain = candidateSide(candidate);
    let loss: Side = opponent
        ? candidateSide(opponent)
        : gain === "R"
          ? "D"
          : "R";
    if (loss === gain) loss = gain === "I" ? "R" : "I";
    const major = gain === "I" ? loss : gain;
    return {
        gain,
        loss,
        independentOpponent: major === "D" ? "D" : "R",
    };
}

/** A candidate's share minus their opponent's share of a county's votes, in points; null without votes. */
export function countyMargin(
    results: CountyResults,
    county: CountyCode,
    candidate: string,
    opponent: string | null,
): number | null {
    const row = results.counties[county];
    if (!row || row.total <= 0) return null;
    const votes = (name: string | null) => {
        const i = results.candidates.findIndex((c) => c.name === name);
        return i < 0 ? 0 : (row.votes[i] ?? 0);
    };
    return (100 * (votes(candidate) - votes(opponent))) / row.total;
}

/** A candidate's votes minus their opponent's in a county; null when the county has no results. */
export function countyVoteMargin(
    results: CountyResults,
    county: CountyCode,
    candidate: string,
    opponent: string | null,
): number | null {
    const row = results.counties[county];
    if (!row || row.total <= 0) return null;
    const votes = (name: string | null) => {
        const i = results.candidates.findIndex((c) => c.name === name);
        return i < 0 ? 0 : (row.votes[i] ?? 0);
    };
    return votes(candidate) - votes(opponent);
}

/**
 * The whole state's figures, adding up the counties: the margin as a share of all votes, and in
 * votes (the candidate's minus the opponent's).
 */
export function stateTotals(
    results: CountyResults,
    candidate: string,
    opponent: string | null,
): { margin: number; voteMargin: number; total: number } {
    const index = (name: string | null) =>
        results.candidates.findIndex((c) => c.name === name);
    const a = index(candidate);
    const b = index(opponent);
    let votes = 0;
    let against = 0;
    let total = 0;
    for (const row of Object.values(results.counties)) {
        if (row.total <= 0) continue;
        votes += a < 0 ? 0 : (row.votes[a] ?? 0);
        against += b < 0 ? 0 : (row.votes[b] ?? 0);
        total += row.total;
    }
    return {
        margin: total > 0 ? (100 * (votes - against)) / total : 0,
        voteMargin: votes - against,
        total,
    };
}

/** The side a swing or change favours: gains go to the candidate's side, losses to the opponent's. */
export function swingSide(change: number, sides: SwingSides): Side {
    return change >= 0 ? sides.gain : sides.loss;
}

/**
 * The swing at the comparison scale's ends: SWING_MAX, or, fitted to the map, the largest county
 * swing rounded up to a whole point when that is smaller.
 */
export function swingScaleMax(largestSwing: number, fit: boolean): number {
    if (!fit || !(largestSwing < SWING_MAX)) return SWING_MAX;
    return Math.max(1, Math.ceil(largestSwing));
}

/**
 * A county's fill for a margin swing: the site's continuous scale, stretched so that its ends are
 * at `max` points (SWING_MAX unless fitted) rather than CONTINUOUS_MARGIN_MAX.
 */
export function swingFill(
    swing: number,
    sides: SwingSides,
    max: number = SWING_MAX,
): string {
    const margin = (Math.abs(swing) * CONTINUOUS_MARGIN_MAX) / max;
    const side = swingSide(swing, sides);
    const light = siteMarginScale(
        margin,
        side,
        "light",
        sides.independentOpponent,
    );
    const dark = siteMarginScale(
        margin,
        side,
        "dark",
        sides.independentOpponent,
    );
    return `light-dark(${light}, ${dark})`;
}

/**
 * A vote-margin change's circle colour: changes toward the current candidate in their party's
 * colour (an Independent's in yellow), changes toward their main opponent in the opponent's (an
 * Independent opponent's in the purple or magenta of the margin scale).
 */
export function voteChangeColor(change: number, sides: SwingSides): string {
    if (change >= 0) return MARGIN_PALETTE[sides.gain][2];
    return sides.loss === "I"
        ? siteMarginScale(
              CONTINUOUS_MARGIN_MAX,
              "I",
              "light",
              sides.independentOpponent,
          )
        : MARGIN_PALETTE[sides.loss][2];
}

/** Share of the map's longest side that the largest vote-change circle's radius takes. */
export const VOTE_CIRCLE_SCALE = 0.05;

/** Circle radii in map units: areas follow the changes, and the largest gets VOTE_CIRCLE_SCALE. */
export function voteCircleRadius(
    change: number,
    largestChange: number,
    mapSize: number,
): number {
    if (change === 0 || largestChange <= 0) return 0;
    return (
        VOTE_CIRCLE_SCALE *
        mapSize *
        Math.sqrt(Math.abs(change) / largestChange)
    );
}

/** A margin in votes for a side: "R+4,000"; "0" for a tie. */
export function formatVoteMargin(votes: number, side: Side): string {
    const size = Math.abs(Math.round(votes));
    return size === 0 ? "0" : `${side}+${size.toLocaleString("en-US")}`;
}
