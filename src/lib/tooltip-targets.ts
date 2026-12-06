/**
 * Which tooltip belongs to the map element under the pointer. Used by the national map's
 * handlers and to bring the tooltip back after the map changes under a stationary pointer.
 */
import { contestFor } from "./president.ts";
import type { ResultsState, TooltipTarget } from "./state.svelte.ts";
import { parseStateCode } from "./state-codes.ts";
import type { StateCode } from "./types.ts";

/** The state an element of the national map belongs to (its shape or its label). */
export function stateCodeOf(element: Element): StateCode | null {
    const owner = element.closest<SVGElement>("[data-st],[data-lab]");
    return parseStateCode(owner?.dataset.st || owner?.dataset.lab);
}

/** The tooltip target for the national state map element under the pointer, if any. */
export function nationalMapTarget(
    results: ResultsState,
    element: Element,
): TooltipTarget | null {
    const circle = element.closest<SVGElement>("[data-special]");
    const specialState = parseStateCode(circle?.dataset.special);
    if (specialState) {
        return { kind: "statewide", stateCode: specialState, part: "special" };
    }
    const stateCode = stateCodeOf(element);
    if (!stateCode) return null;
    return results.office === "house"
        ? { kind: "houseState", stateCode }
        : { kind: "statewide", stateCode, part: "regular" };
}

/** The tooltip target for the presidential map element under the pointer, if any. */
export function presidentialMapTarget(
    results: ResultsState,
    element: Element,
): TooltipTarget | null {
    if (results.office !== "president") return null;
    const unit = element.closest<SVGElement>("[data-unit]")?.dataset.unit;
    const contest = contestFor(results.presidentialResults(), unit);
    return contest ? { kind: "presidential", unit: contest.unit } : null;
}

/** The tooltip target for whatever map element is under a point on the page. */
export function targetAt(
    results: ResultsState,
    element: Element,
): TooltipTarget | null {
    if (results.drawerOpen) {
        const county = element.closest<SVGElement>(
            "[data-pop-up-map] [data-county]",
        );
        if (county?.dataset.county && results.counties.open) {
            return {
                kind: "county",
                stateCode: results.counties.open.stateCode,
                county: county.dataset.county,
            };
        }
    }
    const district = element.closest<SVGElement>(
        results.drawerOpen
            ? "[data-pop-up-map] [data-district]"
            : "[data-hexmap] [data-district], [data-geomap] [data-district]",
    );
    const [code, number] = district?.dataset.district?.split("-") ?? [];
    const stateCode = parseStateCode(code);
    if (stateCode) {
        return { kind: "district", stateCode, districtNumber: Number(number) };
    }
    if (!results.drawerOpen && element.closest("[data-us-map]")) {
        return nationalMapTarget(results, element);
    }
    if (!results.drawerOpen) {
        const hovered = results.nationalCounties.hovered;
        if (
            hovered &&
            results.showingCounties &&
            element.closest("[data-county-map]")
        ) {
            return { kind: "nationalCounty", ...hovered };
        }
    }
    if (!results.drawerOpen && element.closest("[data-president-map]")) {
        return presidentialMapTarget(results, element);
    }
    return null;
}
