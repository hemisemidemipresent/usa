/**
 * The House district shapes loaded so far: hexmaps, national geographic maps and states'
 * detailed geographic maps, each fetched once through results-client.ts.
 */
import {
    fetchGeoNationalShapes,
    fetchGeoStateShapes,
    fetchHexShapes,
} from "./results-client.ts";
import type {
    ElectionYear,
    GeoNationalShapes,
    GeoStateShapes,
    HexMapShapes,
    StateCode,
} from "./types.ts";

export class DistrictShapes {
    #hex: Record<ElectionYear, HexMapShapes> = $state.raw({});
    #geoNational: Record<ElectionYear, GeoNationalShapes> = $state.raw({});
    #geoStates: Record<string, GeoStateShapes> = $state.raw({});

    hex(year: ElectionYear): HexMapShapes | undefined {
        return this.#hex[year];
    }

    geoNational(year: ElectionYear): GeoNationalShapes | undefined {
        return this.#geoNational[year];
    }

    geoState(
        year: ElectionYear,
        stateCode: StateCode,
    ): GeoStateShapes | undefined {
        return this.#geoStates[`${year}/${stateCode}`];
    }

    hasHex(year: ElectionYear): boolean {
        return year in this.#hex;
    }

    async loadHex(year: ElectionYear): Promise<void> {
        if (year in this.#hex) return;
        const shapes = await fetchHexShapes(year);
        this.#hex = { ...this.#hex, [year]: shapes };
    }

    /**
     * Fetches the geographic maps a selection needs: the national map for the district view,
     * and the open state's detailed map for its pop-up.
     */
    async loadGeo(
        year: ElectionYear,
        national: boolean,
        stateCode: StateCode | null,
    ): Promise<void> {
        const pending: Promise<void>[] = [];
        if (national && !(year in this.#geoNational)) {
            pending.push(
                fetchGeoNationalShapes(year).then((shapes) => {
                    this.#geoNational = {
                        ...this.#geoNational,
                        [year]: shapes,
                    };
                }),
            );
        }
        const stateKey = `${year}/${stateCode}`;
        if (stateCode && !(stateKey in this.#geoStates)) {
            pending.push(
                fetchGeoStateShapes(year, stateCode).then((shapes) => {
                    this.#geoStates = {
                        ...this.#geoStates,
                        [stateKey]: shapes,
                    };
                }),
            );
        }
        await Promise.all(pending);
    }
}
