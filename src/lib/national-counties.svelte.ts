/**
 * The Senate, governor and presidential maps by county: every county in the country on one map,
 * with each state's county results, and the roads and city labels over it. Owned by ResultsState.
 *
 * Connecticut and Rhode Island report by town; their towns are added up into counties here. Alaska
 * reports by state house district, which its map is drawn in.
 */
import { geoPath } from "d3-geo";
import type { MultiPolygon, Polygon } from "geojson";
import { feature, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import {
    countyResultsKey,
    fetchCountyResults,
    fetchCountyResultsIndex,
    fetchMapPlaces,
    fetchNationalCountyShapes,
} from "./results-client.ts";
import type {
    CountyCode,
    CountyOffice,
    CountyResults,
    ElectionYear,
    MapPlaces,
    NationalCountyTopology,
    PlaceCode,
} from "./types.ts";

/** One area of the national map: a county, or one of Alaska's districts. */
export interface NationalCounty {
    /** The area's own code: a FIPS code, or Alaska's district number. */
    code: CountyCode;
    stateCode: PlaceCode;
    name: string;
    path: string;
    /** Every ring of its outline (outer rings and holes alike), in map units. */
    rings: [number, number][][];
}

export interface NationalCountyMap {
    width: number;
    height: number;
    /** Every county but Alaska's. */
    counties: NationalCounty[];
    /** Alaska's districts, by plan. */
    alaska: { 2016: NationalCounty[]; 2022: NationalCounty[] };
    /** Each state's (and DC's) outline. */
    states: { code: PlaceCode; path: string }[];
    /** The lines between states. */
    stateBorders: string;
    /** The lines between counties, and between Alaska's districts by plan. */
    countyBorders: string;
    alaskaBorders: { 2016: string; 2022: string };
    /** The country's outline, coasts and borders. */
    nationBorder: string;
}

/** Counties with no results of their own, coloured by the county that counts their votes. */
export const COUNTED_WITH: Record<CountyCode, CountyCode> = {
    // Kalawao County, Hawaii, votes with Maui County.
    "15005": "15009",
};

/** States whose results are by town, added up here into their counties (the code's first five digits). */
const TOWN_STATES: ReadonlySet<PlaceCode> = new Set(["CT", "RI"]);

/** Alaska's district plan for a year: the 2022 one from 2022 on. */
export function alaskaPlan(year: ElectionYear): 2016 | 2022 {
    return year >= 2022 ? 2022 : 2016;
}

function decode(topology: NationalCountyTopology): NationalCountyMap {
    const path = geoPath();
    const shapes = topology as unknown as Topology;
    const areas = (
        object: "counties" | "ak2016" | "ak2022",
    ): NationalCounty[] => {
        const collection = feature(
            shapes,
            shapes.objects[object] as GeometryCollection<{
                st: PlaceCode;
                name: string;
            }>,
        );
        return collection.features.map((area) => {
            const geometry = area.geometry as Polygon | MultiPolygon | null;
            const rings = !geometry
                ? []
                : geometry.type === "Polygon"
                  ? geometry.coordinates
                  : geometry.coordinates.flat();
            return {
                code: String(area.id),
                stateCode: area.properties.st,
                name: area.properties.name,
                path: path(area) ?? "",
                rings: rings as [number, number][][],
            };
        });
    };
    const inner = (object: "counties" | "ak2016" | "ak2022") =>
        path(
            mesh(
                shapes,
                shapes.objects[object] as GeometryCollection,
                (a, b) => a !== b,
            ),
        ) ?? "";
    const states = shapes.objects.states as GeometryCollection;
    return {
        states: feature(shapes, states).features.map((state) => ({
            code: String(state.id) as PlaceCode,
            path: path(state) ?? "",
        })),
        width: topology.width,
        height: topology.height,
        counties: areas("counties"),
        alaska: { 2016: areas("ak2016"), 2022: areas("ak2022") },
        stateBorders: path(mesh(shapes, states, (a, b) => a !== b)) ?? "",
        countyBorders: inner("counties"),
        alaskaBorders: { 2016: inner("ak2016"), 2022: inner("ak2022") },
        nationBorder: path(mesh(shapes, states, (a, b) => a === b)) ?? "",
    };
}

/** Town results added up into the counties the towns are in. */
export function townsByCounty(results: CountyResults): CountyResults {
    const counties: CountyResults["counties"] = {};
    for (const [code, row] of Object.entries(results.counties)) {
        const county = code.slice(0, 5);
        const sum = (counties[county] ??= {
            votes: results.candidates.map(() => 0),
            total: 0,
        });
        row.votes.forEach((votes, i) => (sum.votes[i]! += votes));
        sum.total += Math.max(0, row.total);
    }
    return { ...results, counties };
}

/** A state's county results on the national map, and which of its races they are from. */
export interface StateCountyResults {
    results: CountyResults;
    /** The special election's results (shown only where the state held no regular one). */
    special: boolean;
}

/** The key of an office's results for a year. */
function officeKey(year: ElectionYear, office: CountyOffice): string {
    return `${year}/${office}`;
}

export class NationalCounties {
    /**
     * The area under the pointer, set by the map (its areas are drawn on a canvas, so the page's
     * elements cannot tell which it is).
     */
    hovered: { stateCode: PlaceCode; county: CountyCode } | null = null;
    #map: NationalCountyMap | null = $state.raw(null);
    /** Null where they failed to load: they are only decoration. */
    #places: MapPlaces | null | undefined = $state.raw(undefined);
    /** Each year's results for an office (see officeKey), by state, once every state's have loaded. */
    #results: Record<string, Partial<Record<PlaceCode, StateCountyResults>>> =
        $state.raw({});
    #loading = new Map<string, Promise<void>>();
    #mapRequest: Promise<void> | null = null;

    get map(): NationalCountyMap | null {
        return this.#map;
    }

    get places(): MapPlaces | null | undefined {
        return this.#places;
    }

    /** A year's county results for an office by state, once loaded. */
    results(
        year: ElectionYear,
        office: CountyOffice,
    ): Partial<Record<PlaceCode, StateCountyResults>> | undefined {
        return this.#results[officeKey(year, office)];
    }

    /** The areas drawn for a year: every county, with Alaska's districts for the year. */
    areas(year: ElectionYear): NationalCounty[] {
        const map = this.#map;
        if (!map) return [];
        return [...map.counties, ...map.alaska[alaskaPlan(year)]];
    }

    /** The results row an area is coloured by, and the results it is from. */
    resultsFor(
        year: ElectionYear,
        office: CountyOffice,
        stateCode: PlaceCode,
        code: CountyCode,
    ):
        | { results: CountyResults; code: CountyCode; special: boolean }
        | undefined {
        const state = this.#results[officeKey(year, office)]?.[stateCode];
        if (!state) return undefined;
        return {
            results: state.results,
            code: COUNTED_WITH[code] ?? code,
            special: state.special,
        };
    }

    /** Loads the map, its roads and labels, and a year's results for an office in every state. */
    load(year: ElectionYear, office: CountyOffice): Promise<void> {
        this.#mapRequest ??= fetchNationalCountyShapes().then((topology) => {
            this.#map = decode(topology);
        });
        if (this.#places === undefined) {
            fetchMapPlaces("national")
                .catch(() => null)
                .then((places) => (this.#places = places));
        }
        const key = officeKey(year, office);
        let loading = this.#loading.get(key);
        if (!loading) {
            loading = this.#loadResults(year, office);
            this.#loading.set(key, loading);
            loading.catch(() => this.#loading.delete(key));
        }
        return Promise.all([this.#mapRequest, loading]).then(() => {});
    }

    /**
     * Fetches each state's county results for an office: its regular race's, or where it held
     * only a special election, the special's.
     */
    async #loadResults(
        year: ElectionYear,
        office: CountyOffice,
    ): Promise<void> {
        const index = await fetchCountyResultsIndex();
        const available = new Set(index.races);
        const prefix = `${year}/${office}-`;
        const states = new Set(
            index.races
                .filter((race) => race.startsWith(prefix))
                .map((race) => race.slice(prefix.length, prefix.length + 2)),
        );
        const byState: Partial<Record<PlaceCode, StateCountyResults>> = {};
        await Promise.all(
            [...states].map(async (code) => {
                const stateCode = code as PlaceCode;
                const special = !available.has(
                    countyResultsKey(year, office, stateCode, false),
                );
                const key = countyResultsKey(year, office, stateCode, special);
                if (!available.has(key)) return;
                const results = await fetchCountyResults(key);
                byState[stateCode] = {
                    results: TOWN_STATES.has(stateCode)
                        ? townsByCounty(results)
                        : results,
                    special,
                };
            }),
        );
        this.#results = {
            ...this.#results,
            [officeKey(year, office)]: byState,
        };
    }
}
