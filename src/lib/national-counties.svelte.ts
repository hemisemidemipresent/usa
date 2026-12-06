/**
 * The presidential map by county: every county in the country on one map, with each state's
 * county results, and the roads and city labels over it. Owned by ResultsState.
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

export class NationalCounties {
    /**
     * The area under the pointer, set by the map (its areas are drawn on a canvas, so the page's
     * elements cannot tell which it is).
     */
    hovered: { stateCode: PlaceCode; county: CountyCode } | null = null;
    #map: NationalCountyMap | null = $state.raw(null);
    /** Null where they failed to load: they are only decoration. */
    #places: MapPlaces | null | undefined = $state.raw(undefined);
    /** Each year's results, by state, once every state's have loaded. */
    #results: Record<ElectionYear, Partial<Record<PlaceCode, CountyResults>>> =
        $state.raw({});
    #loading = new Map<ElectionYear, Promise<void>>();
    #mapRequest: Promise<void> | null = null;

    get map(): NationalCountyMap | null {
        return this.#map;
    }

    get places(): MapPlaces | null | undefined {
        return this.#places;
    }

    /** A year's county results by state, once loaded. */
    results(
        year: ElectionYear,
    ): Partial<Record<PlaceCode, CountyResults>> | undefined {
        return this.#results[year];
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
        stateCode: PlaceCode,
        code: CountyCode,
    ): { results: CountyResults; code: CountyCode } | undefined {
        const results = this.#results[year]?.[stateCode];
        if (!results) return undefined;
        return { results, code: COUNTED_WITH[code] ?? code };
    }

    /** Loads the map, its roads and labels, and a year's results in every state. */
    load(year: ElectionYear): Promise<void> {
        this.#mapRequest ??= fetchNationalCountyShapes().then((topology) => {
            this.#map = decode(topology);
        });
        if (this.#places === undefined) {
            fetchMapPlaces("national")
                .catch(() => null)
                .then((places) => (this.#places = places));
        }
        let loading = this.#loading.get(year);
        if (!loading) {
            loading = this.#loadResults(year);
            this.#loading.set(year, loading);
            loading.catch(() => this.#loading.delete(year));
        }
        return Promise.all([this.#mapRequest, loading]).then(() => {});
    }

    async #loadResults(year: ElectionYear): Promise<void> {
        const index = await fetchCountyResultsIndex();
        const prefix = `${year}/president-`;
        const keys = index.races.filter(
            (race) =>
                race.startsWith(prefix) && race.length === prefix.length + 2,
        );
        const byState: Partial<Record<PlaceCode, CountyResults>> = {};
        await Promise.all(
            keys.map(async (key) => {
                const stateCode = key.slice(prefix.length) as PlaceCode;
                if (
                    key !==
                    countyResultsKey(year, "president", stateCode, false)
                )
                    return;
                const results = await fetchCountyResults(key);
                byState[stateCode] = TOWN_STATES.has(stateCode)
                    ? townsByCounty(results)
                    : results;
            }),
        );
        this.#results = { ...this.#results, [year]: byState };
    }
}
