/**
 * The Senate, governor and presidential county pop-up: which race is open, and the county shapes and results
 * loaded for it. Owned by ResultsState, which opens, reloads and closes it with the page.
 */
import {
    countyResultsKey,
    fetchCountyResults,
    fetchCountyResultsIndex,
    fetchCountyShapes,
    fetchMapPlaces,
    fetchRegionMap,
} from "./results-client.ts";
import {
    defaultCountyMap,
    hasRegionMap,
    regionMapName,
    regionResults,
    regionShapes,
} from "./county-results.ts";
import type {
    CountyOffice,
    CountyResults,
    CountyShapes,
    ElectionYear,
    MapPlaces,
    PlaceCode,
    RegionMap,
    StateCode,
} from "./types.ts";

export interface OpenCountyRace {
    stateCode: PlaceCode;
    /** Show the special election rather than the regular one, when the state has both. */
    special: boolean;
}

export class CountyPanel {
    open: OpenCountyRace | null = $state(null);
    /** How the map shows results: county fills by margin, or circles sized by each lead in votes. */
    view: "margin" | "lead" = $state("margin");
    /**
     * What the map is made of: counties, or (in states with one, see REGION_MAP_STATES) the
     * region hexmap. On the hexmap, shapes() and results() give regions in place of counties.
     */
    layout: "county" | "region" = $state("county");
    /** Only the states in REGION_MAP_STATES, and only once loaded. */
    #regionMaps: Partial<Record<StateCode, RegionMap>> = $state.raw({});
    /** County results added up by region, worked out once per results file. */
    #regionResults = new WeakMap<CountyResults, CountyResults>();

    /** Whether a state's map is drawn as its region hexmap now. */
    showsRegions(stateCode: PlaceCode): stateCode is StateCode {
        return this.layout === "region" && hasRegionMap(stateCode);
    }
    /** County maps by name (see CountyResults.shapes). */
    #shapes: Record<string, CountyShapes> = $state.raw({});
    /** Roads and city labels by county map name; null where they failed to load. */
    #places: Record<string, MapPlaces | null> = $state.raw({});
    #results: Record<string, CountyResults> = $state.raw({});
    #available: Set<string> | null = $state.raw(null);

    /**
     * The county map for a race: the one its results name, or the state's usual map for the year
     * when it has no county results.
     */
    shapes(
        year: ElectionYear,
        office: CountyOffice,
        race: OpenCountyRace,
    ): CountyShapes | undefined {
        if (this.showsRegions(race.stateCode)) {
            const map = this.regionMap(race.stateCode);
            return map ? regionShapes(map) : undefined;
        }
        return this.countyShapes(year, office, race);
    }

    /** The county map for a race, even while the region hexmap is shown. */
    countyShapes(
        year: ElectionYear,
        office: CountyOffice,
        race: OpenCountyRace,
    ): CountyShapes | undefined {
        return this.#shapes[this.#countyMapName(year, office, race)];
    }

    /** The name of the map drawn for a race: two races with the same one differ only in colour. */
    mapName(
        year: ElectionYear,
        office: CountyOffice,
        race: OpenCountyRace,
    ): string {
        return this.showsRegions(race.stateCode)
            ? regionMapName(race.stateCode)
            : this.#countyMapName(year, office, race);
    }

    #countyMapName(
        year: ElectionYear,
        office: CountyOffice,
        race: OpenCountyRace,
    ): string {
        return (
            this.#countyResults(year, office, race)?.shapes ??
            defaultCountyMap(race.stateCode, year, office)
        );
    }

    /**
     * The roads and city labels drawn over a race's county map, once loaded; none over the region
     * hexmap, whose coordinates are its own.
     */
    places(
        year: ElectionYear,
        office: CountyOffice,
        race: OpenCountyRace,
    ): MapPlaces | undefined {
        if (this.showsRegions(race.stateCode)) return undefined;
        return (
            this.#places[this.#countyMapName(year, office, race)] ?? undefined
        );
    }

    /** A state's region hexmap, once loaded (see REGION_MAP_STATES). */
    regionMap(stateCode: PlaceCode): RegionMap | undefined {
        return hasRegionMap(stateCode)
            ? this.#regionMaps[stateCode]
            : undefined;
    }

    async #loadShapes(name: string): Promise<void> {
        if (name in this.#shapes) return;
        // Roads and cities are only decoration: the map is drawn without them if they fail.
        fetchMapPlaces(name)
            .catch(() => null)
            .then((places) => {
                this.#places = { ...this.#places, [name]: places };
            });
        const shapes = await fetchCountyShapes(name);
        this.#shapes = { ...this.#shapes, [name]: shapes };
    }

    /**
     * County results for a race (by region, on a region hexmap), or undefined while loading or
     * when there are none.
     */
    results(
        year: ElectionYear,
        office: CountyOffice,
        race: OpenCountyRace,
    ): CountyResults | undefined {
        const results = this.#countyResults(year, office, race);
        const { stateCode } = race;
        if (!results || !this.showsRegions(stateCode)) return results;
        const map = this.regionMap(stateCode);
        if (!map) return undefined;
        let regions = this.#regionResults.get(results);
        if (!regions) {
            regions = regionResults(results, map, stateCode);
            this.#regionResults.set(results, regions);
        }
        return regions;
    }

    #countyResults(
        year: ElectionYear,
        office: CountyOffice,
        race: OpenCountyRace,
    ): CountyResults | undefined {
        return this.#results[
            countyResultsKey(year, office, race.stateCode, race.special)
        ];
    }

    /** Whether county results exist for a race (false until the index has loaded). */
    hasResults(
        year: ElectionYear,
        office: CountyOffice,
        race: OpenCountyRace,
    ): boolean {
        return (
            this.#available?.has(
                countyResultsKey(year, office, race.stateCode, race.special),
            ) ?? false
        );
    }

    /** Loads a race's county results, if there are any, and the county map they are drawn on. */
    async load(
        year: ElectionYear,
        office: CountyOffice,
        race: OpenCountyRace,
    ): Promise<void> {
        if (!this.#available) {
            const index = await fetchCountyResultsIndex();
            this.#available = new Set(index.races);
        }
        const key = countyResultsKey(
            year,
            office,
            race.stateCode,
            race.special,
        );
        if (this.#available.has(key) && !(key in this.#results)) {
            const results = await fetchCountyResults(key);
            this.#results = { ...this.#results, [key]: results };
        }
        await Promise.all([
            this.#loadShapes(
                this.#results[key]?.shapes ??
                    defaultCountyMap(race.stateCode, year, office),
            ),
            this.#loadRegionMap(race.stateCode),
        ]);
    }

    async #loadRegionMap(stateCode: PlaceCode): Promise<void> {
        if (!hasRegionMap(stateCode) || stateCode in this.#regionMaps) return;
        const map = await fetchRegionMap(stateCode);
        this.#regionMaps = { ...this.#regionMaps, [stateCode]: map };
    }
}
