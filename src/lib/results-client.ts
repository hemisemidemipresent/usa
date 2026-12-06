/**
 * Browser-side access to results and map shapes. Islands load data only through this module.
 *
 * Today these are static files in public/data/. For live results, point
 * `resultsUrl` at the live feed or a server route and poll it with `watchResults`; nothing else
 * needs to change.
 */
import type {
    CountyOffice,
    CountyResults,
    CountyResultsIndex,
    CountyShapes,
    NationalCountyTopology,
    ElectionYear,
    GeoNationalShapes,
    GeoStateShapes,
    HexMapShapes,
    MapPlaces,
    PlaceCode,
    PresidentialResults,
    RegionMap,
    StateCode,
    HouseResults,
    StatewideOffice,
    StatewideResults,
} from "./types.ts";

/**
 * The URL of public/data/, under the site's base path (`base` in astro.config.mjs), which may or
 * may not end in a slash.
 */
const DATA_URL = `${import.meta.env.BASE_URL.replace(/\/$/, "")}/data`;

export function resultsUrl(year: ElectionYear, office: "house"): string;
export function resultsUrl(year: ElectionYear, office: CountyOffice): string;
export function resultsUrl(
    year: ElectionYear,
    office: "house" | CountyOffice,
): string {
    return `${DATA_URL}/results/${year}/${office}.json`;
}

export const US_MAP_URL = `${DATA_URL}/shapes/usmap.svg`;

export function hexShapesUrl(year: ElectionYear): string {
    return `${DATA_URL}/shapes/hex${year}.json`;
}

async function fetchJson<T>(url: string): Promise<T> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return (await response.json()) as T;
}

export function fetchHouseResults(year: ElectionYear): Promise<HouseResults> {
    return fetchJson(resultsUrl(year, "house"));
}

export function fetchStatewideResults(
    year: ElectionYear,
    office: StatewideOffice,
): Promise<StatewideResults> {
    return fetchJson(resultsUrl(year, office));
}

export function fetchPresidentialResults(
    year: ElectionYear,
): Promise<PresidentialResults> {
    return fetchJson(resultsUrl(year, "president"));
}

const hexShapeRequests = new Map<ElectionYear, Promise<HexMapShapes>>();

/** Hexmap shapes for a year, fetched once and shared by every map on the page. */
export function fetchHexShapes(year: ElectionYear): Promise<HexMapShapes> {
    let request = hexShapeRequests.get(year);
    if (!request) {
        request = fetchJson<HexMapShapes>(hexShapesUrl(year));
        request.catch(() => hexShapeRequests.delete(year));
        hexShapeRequests.set(year, request);
    }
    return request;
}

const geoRequests = new Map<string, Promise<unknown>>();

/** Fetches a URL once per page; a failed request is forgotten so it can be retried. */
function fetchOnce<T>(url: string): Promise<T> {
    let request = geoRequests.get(url) as Promise<T> | undefined;
    if (!request) {
        request = fetchJson<T>(url);
        request.catch(() => geoRequests.delete(url));
        geoRequests.set(url, request);
    }
    return request;
}

export function geoNationalShapesUrl(year: ElectionYear): string {
    return `${DATA_URL}/shapes/geo${year}.json`;
}

export function geoStateShapesUrl(
    year: ElectionYear,
    stateCode: StateCode,
): string {
    return `${DATA_URL}/shapes/geo${year}/${stateCode}.json`;
}

/** The national geographic district map for a year. */
export function fetchGeoNationalShapes(
    year: ElectionYear,
): Promise<GeoNationalShapes> {
    return fetchOnce(geoNationalShapesUrl(year));
}

/** One state's detailed geographic district map for a year, for its pop-up. */
export function fetchGeoStateShapes(
    year: ElectionYear,
    stateCode: StateCode,
): Promise<GeoStateShapes> {
    return fetchOnce(geoStateShapesUrl(year, stateCode));
}

/** Which races have county results (avoids asking for files that do not exist). */
export function fetchCountyResultsIndex(): Promise<CountyResultsIndex> {
    return fetchOnce(`${DATA_URL}/counties/index.json`);
}

/** The key of a race's county results in the index, and the file's name under its year. */
export function countyResultsKey(
    year: ElectionYear,
    office: CountyOffice,
    stateCode: PlaceCode,
    special: boolean,
): string {
    return `${year}/${office}-${stateCode}${special ? "-special" : ""}`;
}

export function fetchCountyResults(key: string): Promise<CountyResults> {
    return fetchOnce(`${DATA_URL}/counties/${key}.json`);
}

/** Every county in the country on one map (see scripts/build-national-counties.mjs). */
export function fetchNationalCountyShapes(): Promise<NationalCountyTopology> {
    return fetchOnce(`${DATA_URL}/shapes/national-counties.json`);
}

/** A county map by name (see CountyResults.shapes): a state code. */
export function fetchCountyShapes(name: string): Promise<CountyShapes> {
    return fetchOnce(`${DATA_URL}/shapes/counties/${name}.json`);
}

/** The roads and city labels drawn over a county map, by the map's name. */
export function fetchMapPlaces(name: string): Promise<MapPlaces> {
    return fetchOnce(`${DATA_URL}/shapes/places/${name}.json`);
}

/** A state's region hexmap (see RegionMap); only states in REGION_MAP_STATES have one. */
export function fetchRegionMap(stateCode: StateCode): Promise<RegionMap> {
    return fetchOnce(`${DATA_URL}/shapes/regions/${stateCode}.json`);
}

const presidentMapRequests = new Map<ElectionYear, Promise<string>>();

/**
 * The presidential map's SVG markup, fetched once, by the first election it applies to (see
 * presidentMapYear).
 */
export function fetchPresidentMap(mapYear: ElectionYear): Promise<string> {
    let request = presidentMapRequests.get(mapYear);
    if (!request) {
        const url = `${DATA_URL}/shapes/president-${mapYear}.svg`;
        request = fetch(url).then((response) => {
            if (!response.ok)
                throw new Error(`${url}: HTTP ${response.status}`);
            return response.text();
        });
        request.catch(() => presidentMapRequests.delete(mapYear));
        presidentMapRequests.set(mapYear, request);
    }
    return request;
}

let usMapRequest: Promise<string> | undefined;

/** The national state map's SVG markup, fetched once. */
export function fetchUsMap(): Promise<string> {
    usMapRequest ??= fetch(US_MAP_URL).then((response) => {
        if (!response.ok)
            throw new Error(`${US_MAP_URL}: HTTP ${response.status}`);
        return response.text();
    });
    return usMapRequest;
}

/**
 * Calls `onUpdate` with fresh results every `intervalMs` until the returned function is called.
 * Unused while all results are final; this is where a live refresh timer plugs in.
 */
export function watchResults<T>(
    load: () => Promise<T>,
    onUpdate: (results: T) => void,
    intervalMs: number,
): () => void {
    let stopped = false;
    const timer = setInterval(async () => {
        try {
            const results = await load();
            if (!stopped) onUpdate(results);
        } catch {
            // Keep showing the last results; the next tick tries again.
        }
    }, intervalMs);
    return () => {
        stopped = true;
        clearInterval(timer);
    };
}
