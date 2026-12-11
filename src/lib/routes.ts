/**
 * Page URLs. Each year and office has a page (/2024/senate/), and each state's pop-up within it
 * has its own (/2024/senate/MT/, and /2020/senate/GA-special/ for a special election). The map
 * toggles that differ from their defaults follow as a query (/2024/house/?map=states&districts=geo,
 * /2024/senate/?map=counties).
 * Shared by the build (which pages exist) and the browser (which URL to show).
 */
import { parsePlaceCode } from "./state-codes.ts";
import type {
    DistrictShapeKind,
    ElectionYear,
    MapView,
    Office,
    PlaceCode,
    MapShapeKind,
} from "./types.ts";

/** The pop-up a URL opens: a state's House districts, or a state's (or DC's) county map. */
export interface OpenPlace {
    stateCode: PlaceCode;
    /** The special election rather than the regular one (Senate and governor only). */
    special: boolean;
}

const SPECIAL_SUFFIX = "-special";

/** The last segment of a pop-up's URL, e.g. "MT" or "GA-special". */
export function placeSlug({ stateCode, special }: OpenPlace): string {
    return special ? `${stateCode}${SPECIAL_SUFFIX}` : stateCode;
}

/** The pop-up a URL segment names, in either case, or null if it names none. */
export function parsePlaceSlug(slug: string | undefined): OpenPlace | null {
    if (!slug) return null;
    const special = slug.toLowerCase().endsWith(SPECIAL_SUFFIX);
    const stateCode = parsePlaceCode(
        special ? slug.slice(0, -SPECIAL_SUFFIX.length) : slug,
    );
    return stateCode ? { stateCode, special } : null;
}

/** The path below the site's base for a year, an office and optionally a pop-up, e.g. "2024/senate/MT". */
export function pagePath(
    year: ElectionYear,
    office: Office,
    place?: OpenPlace | null,
): string {
    const page = `${year}/${office}`;
    return place ? `${page}/${placeSlug(place)}` : page;
}

/** The year, office and pop-up a path made by pagePath names; null if it names no page. */
export function parsePagePath(
    path: string,
): { year: ElectionYear; office: Office; place: OpenPlace | null } | null {
    const [year, office, slug] = path.split("/").filter(Boolean);
    if (!year || !/^\d{4}$/.test(year)) return null;
    if (
        office !== "house" &&
        office !== "senate" &&
        office !== "governor" &&
        office !== "president"
    ) {
        return null;
    }
    return { year: Number(year), office, place: parsePlaceSlug(slug) };
}

/** The map toggles' choices. */
export interface MapOptions {
    /** The House map: states or districts. */
    view: MapView;
    /** House districts as hexagons or geographic shapes (the national map and the pop-ups). */
    districtShapes: DistrictShapeKind;
    /** The Senate, governor and presidential map: states or counties. */
    mapShapes: MapShapeKind;
}

export const DEFAULT_MAP_OPTIONS: Readonly<MapOptions> = {
    view: "district",
    districtShapes: "hex",
    mapShapes: "state",
};

/**
 * The query naming an office's map options that differ from the defaults, e.g.
 * "?map=states&districts=geo"; "" when all are defaults. Options of other offices are left out.
 */
export function mapQuery(office: Office, options: MapOptions): string {
    const params = new URLSearchParams();
    if (office === "house") {
        if (options.view === "state") params.set("map", "states");
        if (options.districtShapes === "geo") params.set("districts", "geo");
    } else {
        if (options.mapShapes === "county") params.set("map", "counties");
    }
    const query = params.toString();
    return query ? `?${query}` : "";
}

/**
 * An office's map options as a query names them, in either case, the defaults filling in what
 * it leaves out or does not recognise. Options of other offices are not included.
 */
export function parseMapQuery(
    office: Office,
    search: string,
): Partial<MapOptions> {
    const params = new URLSearchParams(search);
    const param = (name: string) => params.get(name)?.toLowerCase();
    if (office === "house") {
        return {
            view: param("map") === "states" ? "state" : "district",
            districtShapes: param("districts") === "geo" ? "geo" : "hex",
        };
    }
    return {
        mapShapes: param("map") === "counties" ? "county" : "state",
    };
}
