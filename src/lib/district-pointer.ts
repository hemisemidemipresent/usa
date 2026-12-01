/**
 * Pointer handling shared by the national district maps (hexagons and geographic): hover shows
 * a district's tooltip, click opens its state's pop-up. Districts carry data-district="PA-7".
 */
import { parseStateCode } from "./state-codes.ts";
import type { ResultsState } from "./state.svelte.ts";
import type { StateCode } from "./types.ts";

function districtUnder(event: MouseEvent): [StateCode, number] | null {
    const key = (event.target as Element).closest<SVGElement>("[data-district]")
        ?.dataset.district;
    const [code, number] = key?.split("-") ?? [];
    const stateCode = parseStateCode(code);
    return stateCode ? [stateCode, Number(number)] : null;
}

export function nationalDistrictHandlers(results: ResultsState) {
    return {
        onmousemove(event: MouseEvent) {
            const district = districtUnder(event);
            if (!district) {
                results.hideTooltip();
                return;
            }
            const [stateCode, districtNumber] = district;
            results.showTooltip(
                { kind: "district", stateCode, districtNumber },
                event,
            );
        },
        onmouseleave() {
            results.hideTooltip();
        },
        onclick(event: MouseEvent) {
            const district = districtUnder(event);
            if (!district) return;
            results.hideTooltip();
            results.openDistricts(district[0]);
        },
    };
}
