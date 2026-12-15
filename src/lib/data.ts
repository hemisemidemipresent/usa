/**
 * Build-time access to results. Pages and static components get results only through these
 * functions; islands get small slices of them as props. Never import this module from code that
 * runs in the browser (use results-client.ts there).
 *
 * To serve live results from a server route later, replace the file reads below; the accessors'
 * signatures stay the same.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
    EMPTY_BOUNDS,
    boundsOfPaths,
    unionBounds,
    type Bounds,
} from "./geometry.ts";
import { raceLabel, raceSlug, type CompareRace } from "./compare.ts";
import { raceEnds, type CompareElection } from "./national-compare.ts";
import { byState, stateEntries } from "./state-codes.ts";
import type {
    CountyOffice,
    CountyResults,
    CountyResultsIndex,
    DistrictKey,
    ElectionYear,
    HexMapShapes,
    HouseRace,
    HouseResults,
    Office,
    PlaceCode,
    PresidentialResults,
    StateCode,
    StateInfo,
    StatesMeta,
    StatewideOffice,
    StatewideResults,
    YearResults,
} from "./types.ts";

const dataDirectory = join(process.cwd(), "data");

function readJson<T>(...pathParts: string[]): T {
    return JSON.parse(
        readFileSync(join(dataDirectory, ...pathParts), "utf8"),
    ) as T;
}

let statesMeta: StatesMeta | undefined;
const yearCache = new Map<ElectionYear, YearResults>();

function meta(): StatesMeta {
    statesMeta ??= readJson<StatesMeta>("meta", "states.json");
    return statesMeta;
}

export const OFFICES: readonly Office[] = [
    "house",
    "senate",
    "governor",
    "president",
];

/** Election years with results, oldest first. */
export function electionYears(): ElectionYear[] {
    return meta().years;
}

/** The years with races for an office (the Senate and House are not up in odd years). */
export function officeYears(office: Office): ElectionYear[] {
    return meta().officeYears[office];
}

/** Every office's years, small enough to pass to islands. */
export function allOfficeYears(): Record<Office, ElectionYear[]> {
    return meta().officeYears;
}

/** The latest House year: the home page's results. */
export function latestYear(): ElectionYear {
    const years = officeYears("house");
    const latest = years[years.length - 1];
    if (latest === undefined)
        throw new Error("No election years in states.json");
    return latest;
}

/** All 50 states in alphabetical order of name. */
export function allStates(): StateInfo[] {
    return meta().states;
}

export function stateInfo(stateCode: StateCode): StateInfo {
    const state = meta().states.find(
        (candidate) => candidate.code === stateCode,
    );
    if (!state) throw new Error(`Unknown state ${stateCode}`);
    return state;
}

/** State names keyed by code, with DC's, small enough to pass to islands. */
export function stateNames(): Record<PlaceCode, string> {
    return {
        ...byState((code) => stateInfo(code).name),
        DC: "District of Columbia",
    };
}

export function yearResults(year: ElectionYear): YearResults {
    let results = yearCache.get(year);
    if (!results) {
        results = readJson<YearResults>("results", `${year}.json`);
        yearCache.set(year, results);
    }
    return results;
}

export function houseResults(year: ElectionYear): HouseResults {
    const results = yearResults(year).house;
    if (!results) throw new Error(`No House results for ${year}`);
    return results;
}

export function statewideResults(
    year: ElectionYear,
    office: StatewideOffice,
): StatewideResults {
    const results = yearResults(year)[office];
    if (!results) throw new Error(`No ${office} results for ${year}`);
    return results;
}

/** Read from the same file as the page fetches: it is not among data/results/. */
export function presidentialResults(year: ElectionYear): PresidentialResults {
    return JSON.parse(
        readFileSync(
            join(
                process.cwd(),
                "public",
                "data",
                "results",
                String(year),
                "president.json",
            ),
            "utf8",
        ),
    ) as PresidentialResults;
}

export function officeResults(
    year: ElectionYear,
    office: Office,
): HouseResults | StatewideResults | PresidentialResults {
    if (office === "president") return presidentialResults(year);
    return office === "house"
        ? houseResults(year)
        : statewideResults(year, office);
}

export interface HexMapBounds {
    /** All districts in all years: the national hexmap keeps one frame across years. */
    national: Bounds;
    /** Each state's districts across all years, so its pop-up map keeps one frame too. */
    states: Record<StateCode, Bounds>;
}

let hexBoundsCache: HexMapBounds | undefined;

/** Bounds of the hexmap shapes, from the files the maps fetch at runtime. */
export function hexMapBounds(): HexMapBounds {
    if (hexBoundsCache) return hexBoundsCache;
    let national = EMPTY_BOUNDS;
    const states = byState(() => EMPTY_BOUNDS);
    for (const year of officeYears("house")) {
        const shapes = JSON.parse(
            readFileSync(
                join(
                    process.cwd(),
                    "public",
                    "data",
                    "shapes",
                    `hex${year}.json`,
                ),
                "utf8",
            ),
        ) as HexMapShapes;
        for (const [stateCode, districts] of stateEntries(shapes)) {
            const bounds = boundsOfPaths(
                Object.values(districts).map((shape) => shape.path),
            );
            states[stateCode] = unionBounds(states[stateCode], bounds);
            national = unionBounds(national, bounds);
        }
    }
    hexBoundsCache = { national, states };
    return hexBoundsCache;
}

export function houseRace(
    year: ElectionYear,
    districtKey: DistrictKey,
): HouseRace | undefined {
    return houseResults(year).districts[districtKey];
}

function readPublicJson<T>(...pathParts: string[]): T {
    return JSON.parse(
        readFileSync(
            join(process.cwd(), "public", "data", ...pathParts),
            "utf8",
        ),
    ) as T;
}

const OFFICE_ORDER: Record<CountyOffice, number> = {
    president: 0,
    senate: 1,
    governor: 2,
};

/**
 * A place's statewide races with county results, newest first, for the comparison page: their
 * candidates (by votes added up across the counties) and statewide winner.
 */
export function compareRaces(stateCode: PlaceCode): CompareRace[] {
    const index = readPublicJson<CountyResultsIndex>("counties", "index.json");
    const races: CompareRace[] = [];
    for (const key of index.races) {
        const match =
            /^(\d{4})\/(president|senate|governor)-([A-Z]{2})(-special)?$/.exec(
                key,
            );
        if (!match || match[3] !== stateCode) continue;
        const year = Number(match[1]);
        const office = match[2] as CountyOffice;
        const special = Boolean(match[4]);
        const results = readPublicJson<CountyResults>(
            "counties",
            `${key}.json`,
        );
        const candidates = results.candidates
            .map((candidate, i) => ({
                name: candidate.name,
                party: candidate.party,
                votes: Object.values(results.counties).reduce(
                    (sum, row) => sum + (row.votes[i] ?? 0),
                    0,
                ),
            }))
            .sort((a, b) => b.votes - a.votes);
        const leader = candidates[0];
        if (!leader) continue;
        races.push({
            slug: raceSlug(year, office, special),
            year,
            office,
            special,
            label: raceLabel(year, office, special),
            shapes: results.shapes,
            candidates,
            winner:
                statewideWinner(year, office, stateCode, special, candidates) ??
                leader.name,
        });
    }
    return races.sort(
        (a, b) =>
            b.year - a.year ||
            OFFICE_ORDER[a.office] - OFFICE_ORDER[b.office] ||
            Number(a.special) - Number(b.special),
    );
}

/**
 * Every year's elections for an office with county results, newest first, for the national
 * comparison page, with the states whose race can be compared: the regular one, or the special
 * one where there was no other (as the national county map picks them).
 */
export function compareElections(): CompareElection[] {
    const index = readPublicJson<CountyResultsIndex>("counties", "index.json");
    const keys = new Set(index.races);
    const elections = new Map<string, CompareElection>();
    for (const key of index.races) {
        const match =
            /^(\d{4})\/(president|senate|governor)-([A-Z]{2})(-special)?$/.exec(
                key,
            );
        if (!match) continue;
        const special = Boolean(match[4]);
        if (special && keys.has(key.replace(/-special$/, ""))) continue;
        const results = readPublicJson<CountyResults>(
            "counties",
            `${key}.json`,
        );
        if (!raceEnds(results)) continue;
        const year = Number(match[1]);
        const office = match[2] as CountyOffice;
        const slug = raceSlug(year, office, false);
        let election = elections.get(slug);
        if (!election) {
            election = {
                slug,
                year,
                office,
                label: raceLabel(year, office, false),
                states: [],
            };
            elections.set(slug, election);
        }
        election.states.push(match[3] as PlaceCode);
    }
    return [...elections.values()].sort(
        (a, b) =>
            b.year - a.year || OFFICE_ORDER[a.office] - OFFICE_ORDER[b.office],
    );
}

/** The statewide winner's name, when they are among the candidates with county results. */
function statewideWinner(
    year: ElectionYear,
    office: CountyOffice,
    stateCode: PlaceCode,
    special: boolean,
    candidates: { name: string }[],
): string | undefined {
    let statewide: { name: string; won: boolean }[] = [];
    try {
        if (office === "president") {
            statewide =
                presidentialResults(year).contests[stateCode]?.candidates ?? [];
        } else {
            statewide =
                statewideResults(year, office).races.find(
                    (race) =>
                        race.stateCode === stateCode &&
                        race.special === special,
                )?.candidates ?? [];
        }
    } catch {
        return undefined;
    }
    const winner = statewide.find((candidate) => candidate.won)?.name;
    return candidates.some((candidate) => candidate.name === winner)
        ? winner
        : undefined;
}
