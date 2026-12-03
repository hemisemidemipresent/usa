/**
 * Page URLs. Each year and office has a page (/2024/senate/), and each state's pop-up within it
 * has its own (/2024/senate/MT/, and /2020/senate/GA-special/ for a special election).
 * Shared by the build (which pages exist) and the browser (which URL to show).
 */
import { parsePlaceCode } from "./state-codes.ts";
import type { ElectionYear, Office, PlaceCode } from "./types.ts";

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
