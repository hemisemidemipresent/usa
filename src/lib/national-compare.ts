/**
 * The national comparison page (/compare/): two years' statewide elections side by side, county by
 * county, in every state that voted in both. Each race's margin is between its top two candidates
 * statewide, one on the Democratic side and one on the Republican; where one party is missing
 * from the top two, the other candidate there (an Independent, say) stands in for it. Races without
 * two such sides (two Democrats, one candidate) are left out.
 */
import { SWING_MAX, raceSlug, swingSides, type SwingSides } from "./compare.ts";
import { candidateSide } from "./margins.ts";
import type {
    CountyCode,
    CountyOffice,
    CountyResults,
    ElectionYear,
    PlaceCode,
} from "./types.ts";

/** An office's elections in one year, as the comparison page lists them. */
export interface CompareElection {
    /** In URLs: "2024-president", "2026-senate". */
    slug: string;
    year: ElectionYear;
    office: CountyOffice;
    /** "2024 President". */
    label: string;
    /** The states whose race can be compared (see raceEnds). */
    states: PlaceCode[];
}

type RaceCandidate = CountyResults["candidates"][number];

/** A race's two sides: margins are `left`'s votes minus `right`'s. */
export interface RaceEnds {
    /** The Democrat, or whoever stands in for one against a Republican. */
    left: RaceCandidate;
    /** The Republican, or whoever stands in for one against a Democrat. */
    right: RaceCandidate;
}

const raceEndsCache = new WeakMap<CountyResults, { ends: RaceEnds | null }>();

/** A race's two sides, from its top two candidates across its counties; null without two. */
export function raceEnds(results: CountyResults): RaceEnds | null {
    let cached = raceEndsCache.get(results);
    if (!cached) {
        cached = { ends: findEnds(results) };
        raceEndsCache.set(results, cached);
    }
    return cached.ends;
}

function findEnds(results: CountyResults): RaceEnds | null {
    const rows = Object.values(results.counties);
    const [first, second] = results.candidates
        .map((candidate, i) => ({
            candidate,
            votes: rows.reduce((sum, row) => sum + (row.votes[i] ?? 0), 0),
        }))
        .filter(({ candidate }) => candidate.name !== "Others")
        .sort((a, b) => b.votes - a.votes)
        .map(({ candidate }) => candidate);
    if (!first || !second) return null;
    const firstSide = candidateSide(first);
    const secondSide = candidateSide(second);
    if (firstSide === secondSide) return null;
    return firstSide === "D" || secondSide === "R"
        ? { left: first, right: second }
        : { left: second, right: first };
}

/** The states two elections can be compared in. */
export function sharedStates(
    a: CompareElection,
    b: CompareElection,
    alaskaPlan: (year: ElectionYear) => number,
): PlaceCode[] {
    const others = new Set(b.states);
    // Alaska's districts were redrawn: its results only compare under one plan.
    const sameAlaska = alaskaPlan(a.year) === alaskaPlan(b.year);
    return a.states.filter(
        (state) => others.has(state) && (state !== "AK" || sameAlaska),
    );
}

/**
 * The election to compare with by default: the last presidential one (before it, for a
 * presidential election; the same year's, for others), else the latest earlier one of any office,
 * else any other. `canCompare` says which share a state with it.
 */
export function defaultPreviousElection(
    elections: CompareElection[],
    current: CompareElection,
    canCompare: (election: CompareElection) => boolean,
): CompareElection | undefined {
    const others = elections
        .filter((election) => election !== current && canCompare(election))
        .sort((a, b) => b.year - a.year);
    return (
        others.find(
            ({ office, year }) =>
                office === "president" && year <= current.year,
        ) ??
        others.find(({ year }) => year < current.year) ??
        others[0]
    );
}

/** The national comparison page, opened on one election (under the site's base path). */
export function compareElectionsPath(current?: {
    year: ElectionYear;
    office: CountyOffice;
}): string {
    return current
        ? `compare/?current=${raceSlug(current.year, current.office, false)}`
        : "compare/";
}

interface Votes {
    left: number;
    right: number;
    total: number;
}

/** A county's votes for a race's two sides; null without votes. */
function countyVotes(
    results: CountyResults,
    ends: RaceEnds,
    county: CountyCode,
): Votes | null {
    const row = results.counties[county];
    if (!row || row.total <= 0) return null;
    const votes = (end: RaceCandidate) =>
        row.votes[results.candidates.indexOf(end)] ?? 0;
    return {
        left: votes(ends.left),
        right: votes(ends.right),
        // A few sources' totals fall short of their candidates' votes.
        total: Math.max(
            row.total,
            row.votes.reduce((sum, count) => sum + (count ?? 0), 0),
        ),
    };
}

/** Left minus right as a share of all votes, in points: positive for the Democratic side. */
const marginOf = ({ left, right, total }: Votes) =>
    total > 0 ? (100 * (left - right)) / total : 0;

/** One county's margins in two elections, positive for the Democratic side. */
export interface CountySwing {
    current: number;
    previous: number;
    /** current − previous: positive toward the Democratic side. */
    swing: number;
}

/** One state's race in each election, and its counties' swings. */
export interface StateSwing {
    current: RaceEnds;
    previous: RaceEnds;
    /** The colours of swings: the current race's two sides. */
    sides: SwingSides;
    counties: Map<CountyCode, CountySwing>;
}

export interface NationalSwing {
    states: Map<PlaceCode, StateSwing>;
    /** Counties with results in both elections. */
    countyCount: number;
    /** All those counties together. */
    overall: CountySwing;
}

type StateResults = Partial<Record<PlaceCode, { results: CountyResults }>>;

/** Compares two elections in the given states, over the counties with results in both. */
export function nationalSwing(
    current: StateResults,
    previous: StateResults,
    stateCodes: PlaceCode[],
): NationalSwing {
    const states: NationalSwing["states"] = new Map();
    const sums = {
        current: { left: 0, right: 0, total: 0 },
        previous: { left: 0, right: 0, total: 0 },
    };
    let countyCount = 0;
    const add = (sum: Votes, votes: Votes) => {
        sum.left += votes.left;
        sum.right += votes.right;
        sum.total += votes.total;
    };
    for (const stateCode of stateCodes) {
        const now = current[stateCode]?.results;
        const before = previous[stateCode]?.results;
        const nowEnds = now && raceEnds(now);
        const beforeEnds = before && raceEnds(before);
        if (!nowEnds || !beforeEnds) continue;
        const counties: StateSwing["counties"] = new Map();
        for (const code of Object.keys(now.counties)) {
            const nowVotes = countyVotes(now, nowEnds, code);
            const beforeVotes = countyVotes(before, beforeEnds, code);
            if (!nowVotes || !beforeVotes) continue;
            counties.set(code, swingOf(nowVotes, beforeVotes));
            add(sums.current, nowVotes);
            add(sums.previous, beforeVotes);
        }
        countyCount += counties.size;
        states.set(stateCode, {
            current: nowEnds,
            previous: beforeEnds,
            sides: swingSides(nowEnds.left, nowEnds.right),
            counties,
        });
    }
    return {
        states,
        countyCount,
        overall: swingOf(sums.current, sums.previous),
    };
}

function swingOf(now: Votes, before: Votes): CountySwing {
    const current = marginOf(now);
    const previous = marginOf(before);
    return { current, previous, swing: current - previous };
}

/**
 * The swing at the ends of a scale fitted to the map: covering all but the largest twentieth of
 * counties' swings, rounded up to 5 points, and at most SWING_MAX. (One odd county would
 * otherwise set the scale for 3,000.)
 */
export function fittedSwingMax({ states }: NationalSwing): number {
    const sizes = [...states.values()]
        .flatMap(({ counties }) => [...counties.values()])
        .map(({ swing }) => Math.abs(swing))
        .sort((a, b) => a - b);
    const typical = sizes[Math.ceil(sizes.length * 0.95) - 1] ?? SWING_MAX;
    return Math.min(SWING_MAX, Math.max(5, 5 * Math.ceil(typical / 5)));
}
