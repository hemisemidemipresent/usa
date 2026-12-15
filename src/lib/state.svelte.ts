/**
 * Shared state for the results view: year, office, map view, the open state pop-up, the tooltip
 * and the results loaded so far. One instance per page, provided to every component through
 * Svelte context (a module-level $state would be shared by every page during the static build).
 */
import { getContext, setContext, tick } from "svelte";
import type { Bounds } from "./geometry.ts";
import { CountyPanel, type OpenCountyRace } from "./counties.svelte.ts";
import { LegendHighlight } from "./legend-highlight.svelte.ts";
import { fadeIn, leaveFadingSnapshot } from "./map-transitions.ts";
import { targetAt } from "./tooltip-targets.ts";
import {
    DEFAULT_MAP_OPTIONS,
    type MapOptions,
    type OpenPlace,
} from "./routes.ts";
import { DistrictShapes } from "./district-shapes.svelte.ts";
import { NationalCounties } from "./national-counties.svelte.ts";
import { contestRace, presidentMapYear, type PlaceRace } from "./president.ts";
import { statewideRaces } from "./margins.ts";
import {
    fetchHouseResults,
    fetchPresidentMap,
    fetchPresidentialResults,
    fetchStatewideResults,
} from "./results-client.ts";
import type {
    CountyCode,
    CountyOffice,
    DistrictShapeKind,
    ElectionYear,
    ElectoralUnit,
    HouseResults,
    MapView,
    Office,
    PlaceCode,
    PresidentialResults,
    MapShapeKind,
    StateCode,
    StatewideOffice,
    StatewideResults,
} from "./types.ts";

/** One office's results for one year. */
export type OfficeResults =
    HouseResults | StatewideResults | PresidentialResults;

export type { MapView, MapShapeKind } from "./types.ts";

/** What the tooltip describes. Its content is rendered from the current results. */
export type TooltipTarget =
    | { kind: "houseState"; stateCode: StateCode }
    | { kind: "statewide"; stateCode: StateCode; part: "regular" | "special" }
    | { kind: "district"; stateCode: StateCode; districtNumber: number }
    | { kind: "presidential"; unit: ElectoralUnit }
    | { kind: "county"; stateCode: PlaceCode; county: CountyCode }
    /** A county on the national presidential county map. */
    | { kind: "nationalCounty"; stateCode: PlaceCode; county: CountyCode };

export interface PointerPosition {
    clientX: number;
    clientY: number;
}

export interface ResultsInit {
    /** The years with results for each office. */
    officeYears: Record<Office, ElectionYear[]>;
    /** The states' names, and DC's. */
    stateNames: Record<PlaceCode, string>;
    year: ElectionYear;
    office: Office;
    /** The state pop-up the page opens with, if any. */
    place: OpenPlace | null;
    results: OfficeResults;
    hexBounds: { national: Bounds; states: Record<StateCode, Bounds> };
}

/** DOM elements the transitions work on, registered by the components that render them. */
export interface MapElements {
    panel?: HTMLElement;
    usMap?: HTMLElement;
    presidentMap?: HTMLElement;
    countyMap?: HTMLElement;
    hexMap?: HTMLElement;
    geoMap?: HTMLElement;
    /** The open pop-up's map panel and map (one pop-up is open at a time). */
    popUpPanel?: HTMLElement;
    popUpMap?: HTMLElement;
    closeButton?: HTMLElement;
}

interface Selection {
    year: ElectionYear;
    office: Office;
    view: MapView;
    districtShapes: DistrictShapeKind;
    mapShapes: MapShapeKind;
}

function resultsKey(year: ElectionYear, office: Office): string {
    return `${year}/${office}`;
}

/**
 * Which map is drawn: a district map (hexagons or geographic) redraws and crossfades per year;
 * the presidential map redraws only when its districts change. The state map only recolours.
 */
function drawnMapKey({
    year,
    office,
    view,
    districtShapes,
    mapShapes,
}: Selection): string {
    if (office === "president") {
        return mapShapes === "county"
            ? "presidentCounties"
            : `president${presidentMapYear(year)}`;
    }
    if (office !== "house" && mapShapes === "county") {
        return `${office}Counties`;
    }
    return office === "house" && view === "district"
        ? `${districtShapes}${year}`
        : "us";
}

export class ResultsState {
    readonly officeYears: Record<Office, ElectionYear[]>;
    readonly stateNames: Record<PlaceCode, string>;
    readonly hexBounds: ResultsInit["hexBounds"];
    readonly elements: MapElements = {};

    year: ElectionYear = $state(0);
    office: Office = $state("house");
    /** The House map opens on the district hexmap. */
    view: MapView = $state(DEFAULT_MAP_OPTIONS.view);
    /** Districts are drawn as hexagons unless the reader picks the geographic map. */
    districtShapes: DistrictShapeKind = $state(
        DEFAULT_MAP_OPTIONS.districtShapes,
    );
    /** The Senate, governor and presidential maps show states unless the reader picks counties. */
    mapShapes: MapShapeKind = $state(DEFAULT_MAP_OPTIONS.mapShapes);
    /** The state whose House district pop-up is open. */
    openState: StateCode | null = $state(null);
    /** The Senate, governor or presidential county pop-up. */
    readonly counties = new CountyPanel();
    /** House district shapes: hexmaps and geographic maps. */
    readonly shapes = new DistrictShapes();
    /** The Senate, governor and presidential maps by county. */
    readonly nationalCounties = new NationalCounties();
    /** What the legend picks out on the national maps. */
    readonly legendHighlight = new LegendHighlight();
    tooltip: { target: TooltipTarget; pointer: PointerPosition } | null =
        $state(null);

    #results: Record<string, OfficeResults> = $state.raw({});
    /** The presidential maps loaded, by presidentMapYear. */
    #presidentMaps: Record<ElectionYear, string> = $state.raw({});
    #changeCount = 0;
    /** Where the pointer was last seen, so the tooltip can come back after the map changes. */
    lastPointer: PointerPosition | null = null;

    constructor(init: ResultsInit) {
        this.officeYears = init.officeYears;
        this.stateNames = init.stateNames;
        this.hexBounds = init.hexBounds;
        this.year = init.year;
        this.office = init.office;
        this.#results = { [resultsKey(init.year, init.office)]: init.results };
    }

    /** The years with results for the selected office. */
    get years(): ElectionYear[] {
        return this.officeYears[this.office];
    }

    get showingDistricts(): boolean {
        return this.office === "house" && this.view === "district";
    }

    /** Whether the Senate, governor or presidential map shows every county. */
    get showingCounties(): boolean {
        return this.office !== "house" && this.mapShapes === "county";
    }

    /** The map toggles' choices, as the URL's query gives them. */
    get mapOptions(): MapOptions {
        return {
            view: this.view,
            districtShapes: this.districtShapes,
            mapShapes: this.mapShapes,
        };
    }

    /** Whether a pop-up (House districts or counties) is open. */
    get drawerOpen(): boolean {
        return this.openState !== null || this.counties.open !== null;
    }

    isLoaded(year: ElectionYear, office: Office): boolean {
        return (
            resultsKey(year, office) in this.#results &&
            (office !== "house" || this.shapes.hasHex(year))
        );
    }

    houseResults(year: ElectionYear = this.year): HouseResults {
        const results = this.#results[resultsKey(year, "house")];
        if (!results || results.office !== "house") {
            throw new Error(`House results for ${year} are not loaded`);
        }
        return results;
    }

    statewideResults(
        office: StatewideOffice,
        year: ElectionYear = this.year,
    ): StatewideResults {
        const results = this.#results[resultsKey(year, office)];
        if (
            !results ||
            (results.office !== "senate" && results.office !== "governor")
        ) {
            throw new Error(`${office} results for ${year} are not loaded`);
        }
        return results;
    }

    presidentialResults(year: ElectionYear = this.year): PresidentialResults {
        const results = this.#results[resultsKey(year, "president")];
        if (!results || results.office !== "president") {
            throw new Error(`Presidential results for ${year} are not loaded`);
        }
        return results;
    }

    /** A presidential map's SVG, once loaded. */
    presidentMap(mapYear: ElectionYear): string | undefined {
        return this.#presidentMaps[mapYear];
    }

    /**
     * A state's races for an office with county results, the regular one first; for president,
     * its statewide result. Empty when there was none.
     */
    placeRaces(
        office: CountyOffice,
        place: PlaceCode,
        year: ElectionYear = this.year,
    ): PlaceRace[] {
        if (office === "president") {
            return [
                contestRace(this.presidentialResults(year).contests[place]),
            ];
        }
        return place === "DC"
            ? []
            : statewideRaces(this.statewideResults(office, year), place);
    }

    /**
     * The race the county pop-up shows in a year: the one asked for, or the state's only race;
     * with no race, the one asked for, whose map is drawn grey.
     */
    shownCountyRace(
        office: CountyOffice,
        open: OpenCountyRace,
        year: ElectionYear = this.year,
    ): OpenCountyRace {
        const races = this.placeRaces(office, open.stateCode, year);
        const race =
            races.find((candidate) => candidate.special === open.special) ??
            races[0];
        return {
            stateCode: open.stateCode,
            special: race?.special ?? open.special,
        };
    }

    /** Results for the selected year and office. */
    get current(): OfficeResults {
        if (this.office === "president") return this.presidentialResults();
        return this.office === "house"
            ? this.houseResults()
            : this.statewideResults(this.office);
    }

    #mapElement(key: string): HTMLElement | undefined {
        if (key === "us") return this.elements.usMap;
        if (key.endsWith("Counties")) return this.elements.countyMap;
        if (key.startsWith("president")) return this.elements.presidentMap;
        return key.startsWith("geo")
            ? this.elements.geoMap
            : this.elements.hexMap;
    }

    /** Fetches a year's results for an office (and the House hexmap or presidential map) unless already loaded. */
    async load(year: ElectionYear, office: Office): Promise<void> {
        const key = resultsKey(year, office);
        const pending: Promise<void>[] = [];
        if (!(key in this.#results)) {
            const request: Promise<OfficeResults> =
                office === "house"
                    ? fetchHouseResults(year)
                    : office === "president"
                      ? fetchPresidentialResults(year)
                      : fetchStatewideResults(year, office);
            pending.push(
                request.then((results) => {
                    this.#results = { ...this.#results, [key]: results };
                }),
            );
        }
        if (office === "house") pending.push(this.shapes.loadHex(year));
        if (office === "president") {
            pending.push(this.#loadPresidentMap(presidentMapYear(year)));
        }
        await Promise.all(pending);
    }

    async #loadPresidentMap(mapYear: ElectionYear): Promise<void> {
        if (mapYear in this.#presidentMaps) return;
        const markup = await fetchPresidentMap(mapYear);
        this.#presidentMaps = { ...this.#presidentMaps, [mapYear]: markup };
    }

    /** Loads every year of an office in the background, so stepping through years is instant. */
    prefetchYears(office: Office): void {
        for (const year of this.officeYears[office]) {
            this.load(year, office).catch(() => {
                // Loaded again, with an error shown, if the year is actually selected.
            });
        }
    }

    /** Every year in which a state held a race for an office, loading them all. */
    async raceYears(
        office: CountyOffice,
        stateCode: PlaceCode,
    ): Promise<ElectionYear[]> {
        const years = this.officeYears[office];
        await Promise.all(years.map((year) => this.load(year, office)));
        return years.filter(
            (year) => this.placeRaces(office, stateCode, year).length > 0,
        );
    }

    /**
     * The nearest year before (step -1) or after (step 1) this one in which a state held a race
     * for an office, loading those years' results as needed; undefined if none.
     */
    async adjacentRaceYear(
        office: CountyOffice,
        stateCode: PlaceCode,
        step: 1 | -1,
    ): Promise<ElectionYear | undefined> {
        const years = this.officeYears[office];
        for (
            let index = years.indexOf(this.year) + step;
            index >= 0 && index < years.length;
            index += step
        ) {
            const year = years[index]!;
            await this.load(year, office);
            if (this.placeRaces(office, stateCode, year).length > 0) {
                return year;
            }
        }
        return undefined;
    }

    /**
     * Changes year, office or view: loads what the new selection needs, crossfades a redrawn map,
     * keeps or closes the pop-up (when only the year changes, a county map just recolours, unless
     * the new year is drawn on another map), then shows the tooltip for whatever is now under the pointer.
     */
    async change(next: Partial<Selection>): Promise<void> {
        const changeNumber = ++this.#changeCount;
        const before: Selection = {
            year: this.year,
            office: this.office,
            view: this.view,
            districtShapes: this.districtShapes,
            mapShapes: this.mapShapes,
        };
        const after: Selection = { ...before, ...next };
        // An office without races in the year (no Senate or House in odd years) moves to its nearest year.
        const available = this.officeYears[after.office];
        if (!available.includes(after.year)) {
            after.year = available.reduce((best, year) =>
                Math.abs(year - after.year) < Math.abs(best - after.year)
                    ? year
                    : best,
            );
        }
        const keepDrawer = this.openState !== null && after.office === "house";
        const openCounties = this.counties.open;
        const keepCounties = openCounties !== null && after.office !== "house";
        await this.load(after.year, after.office);
        let redrawCounties = false;
        if (keepCounties && after.office !== "house") {
            const shown = this.shownCountyRace(
                after.office,
                openCounties,
                after.year,
            );
            await this.counties.load(after.year, after.office, shown);
            redrawCounties =
                after.office !== before.office ||
                this.counties.mapName(after.year, after.office, shown) !==
                    this.counties.mapName(
                        before.year,
                        after.office,
                        this.shownCountyRace(
                            after.office,
                            openCounties,
                            before.year,
                        ),
                    );
        }
        if (after.office === "house" && after.districtShapes === "geo") {
            await this.shapes.loadGeo(
                after.year,
                after.view === "district",
                keepDrawer ? this.openState : null,
            );
        }
        if (after.office !== "house" && after.mapShapes === "county") {
            // A failure shows on the county map, which loads again itself.
            await this.nationalCounties
                .load(after.year, after.office)
                .catch(() => {});
        }
        if (changeNumber !== this.#changeCount) return; // a later change superseded this one

        this.hideTooltip();
        const redrawMap = drawnMapKey(before) !== drawnMapKey(after);
        if (redrawMap) {
            leaveFadingSnapshot(
                this.#mapElement(drawnMapKey(before)),
                this.elements.panel,
            );
        }
        const redrawPopUp =
            redrawCounties ||
            (keepDrawer &&
                (after.year !== before.year ||
                    after.districtShapes !== before.districtShapes));
        if (redrawPopUp) {
            leaveFadingSnapshot(
                this.elements.popUpMap,
                this.elements.popUpPanel,
                { whole: true },
            );
        }
        if (!keepDrawer) this.openState = null;
        if (!keepCounties) this.counties.open = null;
        this.year = after.year;
        this.office = after.office;
        this.view = after.view;
        this.districtShapes = after.districtShapes;
        this.mapShapes = after.mapShapes;
        await tick();
        if (redrawMap) fadeIn(this.#mapElement(drawnMapKey(after)));
        if (redrawPopUp) fadeIn(this.elements.popUpMap);
        this.refreshTooltip();
    }

    /** Opens (or switches) the district pop-up for a state. */
    async openDistricts(stateCode: StateCode): Promise<void> {
        await this.load(this.year, "house");
        if (this.districtShapes === "geo") {
            await this.shapes.loadGeo(this.year, false, stateCode);
        }
        const wasOpen = this.openState !== null;
        const redraw = wasOpen && this.openState !== stateCode;
        if (redraw) {
            leaveFadingSnapshot(
                this.elements.popUpMap,
                this.elements.popUpPanel,
                { whole: true },
            );
        }
        this.openState = stateCode;
        await tick();
        if (redraw) fadeIn(this.elements.popUpMap);
        if (!wasOpen) this.elements.closeButton?.focus();
    }

    /** Opens (or switches) the county pop-up for a state's Senate, governor or presidential race. */
    async openCounties(race: OpenCountyRace): Promise<void> {
        if (this.office === "house") return;
        await this.counties.load(this.year, this.office, race);
        const current = this.counties.open;
        const wasOpen = current !== null;
        const redraw =
            wasOpen &&
            (current.stateCode !== race.stateCode ||
                current.special !== race.special);
        if (redraw) {
            leaveFadingSnapshot(
                this.elements.popUpMap,
                this.elements.popUpPanel,
                { whole: true },
            );
        }
        this.counties.open = race;
        await tick();
        if (redraw) fadeIn(this.elements.popUpMap);
        if (!wasOpen) this.elements.closeButton?.focus();
    }

    /**
     * The open pop-up as its URL names it: the state and, for Senate and governor, whether the
     * race shown is the special election. Null with no pop-up open.
     */
    get openPlace(): OpenPlace | null {
        if (this.office === "house") {
            return this.openState === null
                ? null
                : { stateCode: this.openState, special: false };
        }
        const open = this.counties.open;
        if (!open) return null;
        if (this.office === "president") {
            return { stateCode: open.stateCode, special: false };
        }
        if (!this.isLoaded(this.year, this.office)) return open;
        return this.shownCountyRace(this.office, open);
    }

    /** Opens the pop-up a URL names for the selected office, or closes any open one. */
    async openPlaceFromUrl(place: OpenPlace | null): Promise<void> {
        if (!place) {
            this.closePopUps();
        } else if (this.office === "house") {
            if (place.stateCode !== "DC") {
                await this.openDistricts(place.stateCode);
            }
        } else {
            await this.openCounties(place);
        }
    }

    /** Closes whichever pop-up is open. */
    closePopUps(): void {
        this.openState = null;
        this.counties.open = null;
        this.hideTooltip();
    }

    showTooltip(target: TooltipTarget, pointer: PointerPosition): void {
        this.tooltip = {
            target,
            pointer: { clientX: pointer.clientX, clientY: pointer.clientY },
        };
    }

    hideTooltip(): void {
        this.tooltip = null;
    }

    /** Shows the tooltip again for whatever is now under a stationary pointer, or hides it. */
    refreshTooltip(): void {
        const pointer = this.lastPointer;
        const element = pointer
            ? document.elementFromPoint(pointer.clientX, pointer.clientY)
            : null;
        const target = element ? targetAt(this, element) : null;
        if (target && pointer) this.showTooltip(target, pointer);
        else this.hideTooltip();
    }
}

const contextKey = Symbol("results-state");

export function setResultsState(state: ResultsState): ResultsState {
    return setContext(contextKey, state);
}

export function getResultsState(): ResultsState {
    return getContext<ResultsState>(contextKey);
}
