/**
 * County results as the pop-up and its tooltips show them: candidate rows and fill colours.
 * The words for a state's local units ("county", or "state house district" in Alaska).
 */
import { NO_DATA_FILL, textColorOnFill, type Side } from "./colors.ts";
import {
    candidateSide,
    PARTY_AXIS,
    topTwoCandidates,
    type MarginAxis,
    type MarginAxisEnd,
} from "./margins.ts";
import { siteMarginScale } from "./site-margin-scale.ts";
import type {
    Candidate,
    CountyCode,
    CountyResults,
    CountyShapes,
    RegionMap,
    PlaceCode,
    StateCode,
} from "./types.ts";

/** States whose statewide races can also be shown on a region hexmap (see RegionMap). */
export const REGION_MAP_STATES: ReadonlySet<StateCode> = new Set([
    "TX",
    "GA",
    "WI",
    "IA",
    "PA",
    "OH",
]);

/** Whether a place has a region hexmap (DC has none). */
export function hasRegionMap(place: PlaceCode): place is StateCode {
    return place !== "DC" && REGION_MAP_STATES.has(place);
}

/** The name a region hexmap goes by where a county map's name would (CountyResults.shapes). */
export const regionMapName = (stateCode: StateCode) => `regions/${stateCode}`;

/** A region hexmap drawn as a county map: one area per region, keyed by region. */
export function regionShapes(map: RegionMap): CountyShapes {
    return {
        counties: Object.fromEntries(
            Object.entries(map.regions).map(([id, region]) => [
                id,
                {
                    name: region.name,
                    path: region.path,
                    labelPoint: region.labelPoint,
                },
            ]),
        ),
    };
}

/**
 * County results added up by region, keyed by region as county results are by county. A region
 * missing any of its counties' figures is left out rather than shown short.
 */
export function regionResults(
    results: CountyResults,
    map: RegionMap,
    stateCode: StateCode,
): CountyResults {
    const regions: CountyResults["counties"] = {};
    for (const [id, region] of Object.entries(map.regions)) {
        const rows = region.counties.map((code) => results.counties[code]);
        if (rows.some((row) => !row)) continue;
        regions[id] = {
            votes: results.candidates.map((_, i) =>
                rows.reduce((sum, row) => sum + (row?.votes[i] ?? 0), 0),
            ),
            total: rows.reduce(
                (sum, row) => sum + Math.max(0, row?.total ?? 0),
                0,
            ),
        };
    }
    return { ...results, shapes: regionMapName(stateCode), counties: regions };
}

/**
 * How big the "Size of lead" circles are: a county whose lead equals every vote cast in the state
 * would get a circle of this radius, as a share of the map's longest side. Circle areas are
 * proportional to leads, so radii grow with their square root.
 */
export const LEAD_CIRCLE_SCALE = 0.24;

/**
 * The county map a state is drawn on when no county results name one (a year with no race, or a
 * race without county results): Alaska's house districts were redrawn for 2022, so from 2022 on
 * it is the 2022 plan's map.
 */
export function defaultCountyMap(stateCode: string, year: number): string {
    return stateCode === "AK" && year >= 2022 ? "AK-2022" : stateCode;
}

/**
 * What a county map's areas are called, by the map's name (CountyResults.shapes, or a state code):
 * Alaska's state house districts (either plan), Connecticut's and Rhode Island's towns, otherwise
 * counties.
 */
export function localUnitName(shapesName: string): {
    singular: string;
    plural: string;
} {
    switch (shapesName) {
        case "AK":
        case "AK-2022":
            return {
                singular: "state house district",
                plural: "state house districts",
            };
        case "CT":
        case "RI":
            return { singular: "town", plural: "towns" };
        default:
            if (shapesName.startsWith("regions/"))
                return { singular: "region", plural: "regions" };
            return { singular: "county", plural: "counties" };
    }
}

/**
 * A county's results as candidate rows (most votes first), with an "Others" row for votes not
 * cast for the named candidates, so margins are shares of all votes as for whole states. No row
 * is marked as won: a county's leader is not a winner.
 */
export function countyCandidates(
    results: CountyResults,
    county: CountyCode,
): Candidate[] | null {
    const row = results.counties[county];
    if (!row || row.total <= 0) return null;
    const named = results.candidates.map((candidate, i) => ({
        name: candidate.name,
        party: candidate.party,
        votes: row.votes[i] ?? 0,
        percent: (100 * (row.votes[i] ?? 0)) / row.total,
        won: false,
    }));
    named.sort((a, b) => b.votes - a.votes);
    const others = row.total - named.reduce((sum, c) => sum + c.votes, 0);
    if (others > 0) {
        named.push({
            name: "Others",
            party: "Oth",
            votes: others,
            percent: (100 * others) / row.total,
            won: false,
        });
    }
    return named;
}

interface RaceSides {
    sameSideRunnerUp: string | null;
    independentOpponent: "D" | "R";
    challengerAxis: MarginAxis | null;
}

/** Each race's sides (see `raceSides`), worked out once per results object. */
const raceSidesCache = new WeakMap<CountyResults, RaceSides>();

/** What a race's votes, added up across its counties, say about how to colour its candidates. */
function raceSides(results: CountyResults): RaceSides {
    const cached = raceSidesCache.get(results);
    if (cached) return cached;
    const totals = results.candidates.map((candidate, i) => ({
        candidate,
        votes: Object.values(results.counties).reduce(
            (sum, row) => sum + (row.votes[i] ?? 0),
            0,
        ),
    }));
    totals.sort((a, b) => b.votes - a.votes);
    const [first, second] = totals.map(({ candidate }) => candidate);
    const firstSide = first && partySide(first.party);
    const runnerUp =
        first && second && firstSide && firstSide === partySide(second.party)
            ? second.name
            : null;
    const opponent = totals
        .map(({ candidate }) => partySide(candidate.party))
        .find((side) => side !== null);
    const axis = first && second ? topTwoAxis(first, second, runnerUp) : null;
    const sides: RaceSides = {
        sameSideRunnerUp: runnerUp,
        independentOpponent: opponent ?? "R",
        // A three-way race where a third candidate led somewhere has no two-ended axis.
        challengerAxis:
            axis && everyLeaderOnAxis(results, axis, runnerUp) ? axis : null,
    };
    raceSidesCache.set(results, sides);
    return sides;
}

/** Whether each county's leader (as `countyLead` colours it) is one of the axis's ends. */
function everyLeaderOnAxis(
    results: CountyResults,
    axis: MarginAxis,
    runnerUp: string | null,
): boolean {
    const ends = [axis.left.side, axis.right.side];
    const named = results.candidates
        .map((candidate, i) => ({ candidate, i }))
        .filter(({ candidate }) => candidate.name !== "Others");
    return Object.values(results.counties).every((row) => {
        const ranked = [...named].sort(
            (a, b) => (row.votes[b.i] ?? 0) - (row.votes[a.i] ?? 0),
        );
        const [lead, next] = ranked;
        if (
            !lead ||
            (row.votes[lead.i] ?? 0) <= (next ? (row.votes[next.i] ?? 0) : 0)
        )
            return true;
        const side =
            lead.candidate.name === runnerUp
                ? "I"
                : candidateSide(lead.candidate);
        return ends.includes(side);
    });
}

/**
 * When a race's top two candidates, by votes added up across its counties, are from the same
 * major party (D against D, or R against R), the name of the second; otherwise null.
 */
export function sameSideRunnerUp(results: CountyResults): string | null {
    return raceSides(results).sameSideRunnerUp;
}

/**
 * The major party that a race's Independents, or its same-party runner-up, ran against: the party
 * of the major-party candidate with the most votes across its counties (R if there are none). It
 * is the same in every county, so a race has one Independent colour.
 */
export function independentOpponent(results: CountyResults): "D" | "R" {
    return raceSides(results).independentOpponent;
}

/**
 * The legend's axis when a race's top two candidates, by votes added up across its counties, are a
 * major party's and either an Independent or a same-party runner-up (see `sameSideRunnerUp`);
 * otherwise null. The challenger takes the missing party's end.
 */
export function challengerAxis(results: CountyResults): MarginAxis | null {
    return raceSides(results).challengerAxis;
}

/** `challengerAxis` for a race's top two candidates, most votes first. */
function topTwoAxis(
    first: CountyResults["candidates"][number],
    second: CountyResults["candidates"][number],
    runnerUp: string | null,
): MarginAxis | null {
    const firstSide = candidateSide(first);
    const secondSide = candidateSide(second);
    let party: MarginAxisEnd;
    let challenger: MarginAxisEnd;
    if (runnerUp !== null) {
        // Both are the same party's, so only their names tell the ends apart.
        party = { side: firstSide, letter: firstSide, label: first.name };
        challenger = { side: "I", letter: firstSide, label: second.name };
    } else if ((firstSide === "I") !== (secondSide === "I")) {
        party =
            firstSide === "D" || secondSide === "D"
                ? PARTY_AXIS.left
                : PARTY_AXIS.right;
        challenger = { side: "I", letter: "I", label: "Independent" };
    } else {
        return null;
    }
    return party.side === "D"
        ? { left: party, right: challenger }
        : { left: challenger, right: party };
}

function partySide(party: string): "D" | "R" | null {
    return party === "Dem" ? "D" : party === "GOP" ? "R" : null;
}

/**
 * The side a county's candidate is coloured as: their own, except that a same-party runner-up
 * (see `sameSideRunnerUp`) takes the Independent colour, so the two can be told apart.
 */
export function countyCandidateSide(
    results: CountyResults,
    candidate: Candidate,
): Side {
    return candidate.name === sameSideRunnerUp(results)
        ? "I"
        : candidateSide(candidate);
}

/**
 * Whether any county is coloured Independent: its leader is neither a Democrat nor a Republican,
 * or is a same-party runner-up (see `sameSideRunnerUp`).
 */
export function hasIndependentCounty(results: CountyResults): boolean {
    return Object.keys(results.counties).some((county) => {
        const candidates = countyCandidates(results, county);
        const topTwo = candidates
            ? topTwoCandidates({ candidates, called: true })
            : null;
        return (
            topTwo !== null &&
            countyCandidateSide(results, topTwo.winner) === "I"
        );
    });
}

/**
 * A county's lead in votes: how many more votes its leader got than the runner-up, and the
 * leader's side. Null with no votes or a tie.
 */
export function countyLead(
    results: CountyResults,
    county: CountyCode,
): { side: Side; votes: number } | null {
    const named = countyCandidates(results, county)?.filter(
        (candidate) => candidate.name !== "Others",
    );
    const leader = named?.[0];
    if (!named || !leader) return null;
    const votes = leader.votes - (named[1]?.votes ?? 0);
    if (votes <= 0) return null;
    return { side: countyCandidateSide(results, leader), votes };
}

/** Every vote cast in a race, adding up its counties. */
export function totalCountyVotes(results: CountyResults): number {
    return Object.values(results.counties).reduce(
        (sum, row) => sum + Math.max(0, row.total),
        0,
    );
}

/** The radius, in map units, of a lead's circle on a map whose longest side is `mapSize`. */
export function leadCircleRadius(
    votes: number,
    totalVotes: number,
    mapSize: number,
): number {
    if (votes <= 0 || totalVotes <= 0) return 0;
    return LEAD_CIRCLE_SCALE * mapSize * Math.sqrt(votes / totalVotes);
}

/**
 * Round vote counts for the size key: the largest 1, 2 or 5 × 10ⁿ no bigger than the largest lead,
 * and the same for a tenth of that.
 */
export function leadKeyValues(largestLead: number): number[] {
    const roundDown = (value: number): number => {
        if (value < 1) return 0;
        const power = 10 ** Math.floor(Math.log10(value));
        const step = [5, 2, 1].find((s) => s * power <= value) ?? 1;
        return step * power;
    };
    const top = roundDown(largestLead);
    return [top, roundDown(top / 10)].filter((value) => value > 0);
}

/**
 * A county's fill and label colour: its leader's margin over the runner-up on the site's
 * continuous scale, or grey. Both
 * are CSS `light-dark()` pairs, which follow the page's `color-scheme`. In a race between
 * two Democrats or two Republicans, the runner-up's counties use the Independent colours, which
 * depend on the party run against (see `independentOpponent`).
 */
export function countyColors(
    results: CountyResults | undefined,
    county: CountyCode,
): { fill: string; text: string } {
    const candidates = results ? countyCandidates(results, county) : null;
    const topTwo = candidates
        ? topTwoCandidates({ candidates, called: true })
        : null;
    if (!results || !topTwo)
        return { fill: NO_DATA_FILL, text: "var(--no-data-ink)" };
    const side = countyCandidateSide(results, topTwo.winner);
    const opponent = independentOpponent(results);
    const light = siteMarginScale(topTwo.margin, side, "light", opponent);
    const dark = siteMarginScale(topTwo.margin, side, "dark", opponent);
    return {
        fill: `light-dark(${light}, ${dark})`,
        text: `light-dark(${textColorOnFill(light)}, ${textColorOnFill(dark)})`,
    };
}
