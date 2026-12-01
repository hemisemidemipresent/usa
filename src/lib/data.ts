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
import { byState, stateEntries } from "./state-codes.ts";
import type {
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
