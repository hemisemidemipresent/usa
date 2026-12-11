<!--
    The Senate, governor and presidential maps by county: every county in the country (Alaska by
    state house district), coloured on the same continuous scale as the county pop-ups, D+60 to
    R+60, with the roads and city names from The New York Times' state maps over it. More cities
    and the smaller roads show as the map is zoomed in. Clicking a county opens its state's county
    pop-up. For Senate and governor, only the states that held a race show their counties: the
    others are covered by a plain shape, without roads or cities.

    The counties are drawn on a canvas under the SVG (see county-canvas.ts), which keeps only the
    borders and labels, the roads drawn on the canvas too: thousands of SVG paths, and the long
    road paths above all, made zooming and changing years slow.
-->
<script lang="ts">
    import { onMount } from "svelte";
    import { CountyCanvas } from "../../lib/county-canvas.ts";
    import {
        alaskaPlan,
        type NationalCounty,
    } from "../../lib/national-counties.svelte.ts";
    import { fade } from "svelte/transition";
    import { countyFade } from "../../lib/county-fade.ts";
    import { countyColors } from "../../lib/county-results.ts";
    import { AWAITING_FILL, NO_DATA_FILL } from "../../lib/colors.ts";
    import { MapZoom, narrowScreen } from "../../lib/map-zoom.svelte.ts";
    import { mapFullscreen } from "../../lib/map-fullscreen.svelte.ts";
    import {
        NARROW_MAP_FRACTION,
        narrowAspectRatio,
        parseViewBox,
    } from "../../lib/zoom-view.ts";
    import { settings } from "../../lib/settings.svelte.ts";
    import { getResultsState } from "../../lib/state.svelte.ts";
    import type { CountyOffice, PlaceCode } from "../../lib/types.ts";
    import ZoomControls from "./ZoomControls.svelte";

    const results = getResultsState();
    const zoom = new MapZoom();
    const counties = results.nationalCounties;

    /** Space around the map, in its units. */
    const PAD = 6;
    /** Zoom at which the smaller roads show. */
    const MINOR_ROADS_ZOOM = 3;
    /** City names' size on screen, in pixels. */
    const FONT_SIZE = 12;
    /**
     * Cities named before others of their rank where both cannot fit, biggest metro area first
     * (New York City before Newark, Los Angeles before Las Vegas).
     */
    const BIG_CITIES = [
        "New York City",
        "Los Angeles",
        "Chicago",
        "Houston",
        "Philadelphia",
        "Miami",
        "Atlanta",
        "Boston",
        "Phoenix",
        "San Francisco",
        "Detroit",
        "Seattle",
        "Minneapolis",
        "Denver",
    ];
    const cityPriority = (name: string) => {
        const index = BIG_CITIES.indexOf(name);
        return index < 0 ? BIG_CITIES.length : index;
    };
    /** Shorter names on narrow screens, where the long ones run off the map. */
    const SHORT_NAMES: Record<string, string> = { "Los Angeles": "L.A." };

    let container: HTMLDivElement;
    let canvasElement: HTMLCanvasElement;
    let svg: SVGSVGElement;
    let probe: HTMLSpanElement;
    let canvas: CountyCanvas | null = $state.raw(null);
    let loadError: string | null = $state(null);
    let mapWidth = $state(0);
    let mapHeight = $state(0);
    let scale = $state(1);
    /** The part of the map in view (the SVG's viewBox, which zooming changes). */
    let view: [number, number, number, number] = $state([0, 0, 975, 610]);

    type Box = [number, number, number, number];
    type Anchor = "start" | "middle" | "end";
    /** Where a city's name may go: the Times' spot first, then the dot's other side. */
    function labelSpots(city: {
        anchor: Anchor;
        offset: [number, number];
    }): [Anchor, [number, number]][] {
        const [dx, dy] = city.offset;
        const side = Math.max(6, Math.abs(dx));
        const spots: [Anchor, [number, number]][] = [
            [city.anchor, city.offset],
        ];
        if (city.anchor !== "start") spots.push(["start", [side, dy]]);
        if (city.anchor !== "end") spots.push(["end", [-side, dy]]);
        return spots;
    }

    function readView() {
        const box = svg?.viewBox.baseVal;
        if (box && box.width > 0) view = [box.x, box.y, box.width, box.height];
    }

    const shown = $derived(results.showingCounties);
    /** The office the map is of, while shown. */
    const office = $derived(
        results.office === "house" ? null : (results.office as CountyOffice),
    );
    const OFFICE_NOUNS: Record<CountyOffice, string> = {
        president: "presidential",
        senate: "Senate",
        governor: "governor",
    };
    /**
     * For Senate and governor, the states that held a race this year, and whether its results
     * are still to be added; null for president, where every state voted.
     */
    const raceStates = $derived.by(() => {
        if (!shown || !office || office === "president") return null;
        if (!results.isLoaded(results.year, office)) return null;
        const states = new Map<PlaceCode, { awaiting: boolean }>();
        for (const race of results.statewideResults(office).races) {
            const awaiting = race.status === "noResults";
            const seen = states.get(race.stateCode);
            // A state with a regular and a special race is awaiting only if both are.
            states.set(race.stateCode, {
                awaiting: awaiting && (seen?.awaiting ?? true),
            });
        }
        return states;
    });
    /** Whether a state's counties are drawn: it voted for the office this year. */
    const hasRace = (stateCode: PlaceCode) =>
        !raceStates || raceStates.has(stateCode);
    const map = $derived(counties.map);
    const viewBox = $derived(
        map
            ? `${-PAD} ${-PAD} ${map.width + 2 * PAD} ${map.height + 2 * PAD}`
            : "0 0 975 610",
    );
    const frame = $derived(parseViewBox(viewBox)!);
    /** On narrow screens the map shows only part of its width at a time, and pans across the rest. */
    const widthFraction = $derived(
        mapFullscreen.narrowMap ? NARROW_MAP_FRACTION : 1,
    );
    /** An area's key on the canvas: Alaska's districts differ between plans. */
    const keyOf = (area: NationalCounty, year: number) =>
        area.stateCode === "AK"
            ? `AK${alaskaPlan(year)}-${area.code}`
            : `${area.stateCode}-${area.code}`;
    const areas = $derived(shown ? counties.areas(results.year) : []);
    const areasByKey = $derived(
        new Map(areas.map((area) => [keyOf(area, results.year), area])),
    );
    /** Each area's colour, once the year's results are in. */
    const fills = $derived.by(() => {
        const year = results.year;
        if (!office || !counties.results(year, office)) return null;
        return new Map(
            [...areasByKey].map(([key, area]) => {
                const row = counties.resultsFor(
                    year,
                    office,
                    area.stateCode,
                    area.code,
                );
                const fill = row
                    ? countyColors(row.results, row.code).fill
                    : raceStates?.get(area.stateCode)?.awaiting
                      ? AWAITING_FILL
                      : NO_DATA_FILL;
                // States without a race are covered over (see .no-race), and fade to the panel.
                return [key, hasRace(area.stateCode) ? fill : "var(--panel)"];
            }),
        );
    });

    $effect(() => {
        canvas?.setAreas(
            [...areasByKey].map(([key, area]) => ({
                key,
                path: area.path,
                rings: area.rings,
            })),
        );
    });
    $effect(() => {
        if (canvas && fills) canvas.setColors(fills);
    });
    /**
     * The areas of states that voted but have no county results, drawn grey: their roads turn
     * white in the dark theme, where black ones would not show.
     */
    const lightRoadKeys = $derived.by(() => {
        const year = results.year;
        const byState = office ? counties.results(year, office) : undefined;
        if (!byState) return [];
        return [...areasByKey]
            .filter(
                ([, area]) =>
                    hasRace(area.stateCode) && !byState[area.stateCode],
            )
            .map(([key]) => key);
    });
    $effect(() => {
        canvas?.setLightRoads(lightRoadKeys);
    });
    $effect(() => {
        canvas?.setRoads(places ? places.roads : null);
    });
    $effect(() => {
        if (canvas) canvas.minorRoads = scale >= MINOR_ROADS_ZOOM;
    });

    /** Map units per screen pixel at the current zoom, for labels that keep their size. */
    const pixel = $derived.by(() => {
        if (!map || mapWidth <= 0) return 0;
        // The unzoomed map fits the element's width or, full screen, perhaps its height.
        const perWidth = ((map.width + 2 * PAD) * widthFraction) / mapWidth;
        const perHeight =
            mapHeight > 0 ? (map.height + 2 * PAD) / mapHeight : 0;
        return Math.max(perWidth, perHeight) / scale;
    });
    const places = $derived(settings.showPlaces ? counties.places : null);
    /**
     * The cities to name at this zoom: the most important first, leaving out any whose name or
     * dot would overlap one already placed.
     */
    const cities = $derived.by(() => {
        if (!places || !pixel) return [];
        const maxRank = scale < 2 ? 1 : scale < 4 ? 2 : scale < 7 ? 3 : 4;
        const placed: [number, number, number, number][] = [];
        const charWidth = FONT_SIZE * 0.62 * pixel;
        const height = FONT_SIZE * pixel;
        const gap = 3 * pixel;
        return places.cities
            .filter(
                (city) =>
                    city.rank <= maxRank && (!city.st || hasRace(city.st)),
            )
            .map((city) => ({
                ...city,
                label:
                    (narrowScreen.current && SHORT_NAMES[city.name]) ||
                    city.name,
            }))
            .sort(
                (a, b) =>
                    a.rank - b.rank ||
                    cityPriority(a.name) - cityPriority(b.name),
            )
            .flatMap((city) => {
                const [px, py] = city.point;
                const width = city.label.length * charWidth;
                const dot: Box = [
                    px - 3 * pixel,
                    py - 3 * pixel,
                    px + 3 * pixel,
                    py + 3 * pixel,
                ];
                const overlaps = ([x0, y0, x1, y1]: Box) =>
                    placed.some(
                        ([u0, v0, u1, v1]) =>
                            x0 - gap < u1 &&
                            u0 < x1 + gap &&
                            y0 - gap < v1 &&
                            v0 < y1 + gap,
                    );
                if (overlaps(dot)) return [];
                // The name where the Times put it, or else on the dot's other side, whichever
                // stays on the map in view without covering a name already placed.
                for (const [anchor, offset] of labelSpots(city)) {
                    const x = px + offset[0] * pixel;
                    const y = py + offset[1] * pixel;
                    const left =
                        anchor === "end"
                            ? x - width
                            : anchor === "middle"
                              ? x - width / 2
                              : x;
                    const box: Box = [
                        left,
                        y - height * 0.8,
                        left + width,
                        y + height * 0.2,
                    ];
                    const [vx, vy, vw, vh] = view;
                    const inView =
                        box[0] >= vx &&
                        box[2] <= vx + vw &&
                        box[1] >= vy &&
                        box[3] <= vy + vh;
                    if (!inView || overlaps(box)) continue;
                    placed.push(dot, box);
                    return [{ ...city, anchor, offset }];
                }
                return [];
            });
    });

    $effect(() => {
        if (!shown || !office) return;
        loadError = null;
        counties.load(results.year, office).catch((error: Error) => {
            loadError = error.message;
        });
    });

    onMount(() => {
        results.elements.countyMap = container;
        const drawer = new CountyCanvas(canvasElement, svg, probe);
        // Colours are worked out again in the new theme, and change at once.
        drawer.onTheme = () => {
            if (fills) drawer.setColors(fills, false);
        };
        canvas = drawer;
        // Labels keep to the part of the map in view, as it zooms and pans.
        const viewObserver = new MutationObserver(readView);
        viewObserver.observe(svg, {
            attributes: true,
            attributeFilter: ["viewBox"],
        });
        readView();
        return () => {
            drawer.destroy();
            viewObserver.disconnect();
        };
    });

    /** The area under the pointer, unless it is in a state without a race. */
    function areaAt(event: MouseEvent) {
        const key = canvas?.areaAt(event.clientX, event.clientY);
        const area = key ? areasByKey.get(key) : undefined;
        return area && hasRace(area.stateCode) ? { key: key!, area } : null;
    }

    function onMouseMove(event: MouseEvent) {
        const hit = areaAt(event);
        if (canvas) canvas.hovered = hit?.key ?? null;
        counties.hovered = hit
            ? { stateCode: hit.area.stateCode, county: hit.area.code }
            : null;
        if (counties.hovered)
            results.showTooltip(
                { kind: "nationalCounty", ...counties.hovered },
                event,
            );
        else results.hideTooltip();
    }

    function onMouseLeave() {
        if (canvas) canvas.hovered = null;
        counties.hovered = null;
        results.hideTooltip();
    }

    function onClick(event: MouseEvent) {
        const area = areaAt(event)?.area;
        if (!area || !office) return;
        results.hideTooltip();
        // The race the map shows: the regular one, unless the state held only a special.
        const special =
            counties.resultsFor(results.year, office, area.stateCode, area.code)
                ?.special ?? false;
        results.openCounties({ stateCode: area.stateCode, special });
    }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
    class="county-map"
    data-county-map
    hidden={!shown}
    bind:this={container}
    bind:clientWidth={mapWidth}
    bind:clientHeight={mapHeight}
    use:zoom.action={{
        key: "counties",
        enabled: shown,
        maxScale: 24,
        widthFraction,
        onGesture: () => results.hideTooltip(),
        onZoom: (next) => (scale = next),
    }}
    onmousemove={onMouseMove}
    onmouseleave={onMouseLeave}
    onclick={onClick}
>
    <canvas class="counties" bind:this={canvasElement} aria-hidden="true"
    ></canvas>
    <span class="probe" bind:this={probe}></span>
    <svg
        bind:this={svg}
        {viewBox}
        xmlns="http://www.w3.org/2000/svg"
        style:aspect-ratio={mapFullscreen.narrowMap
            ? narrowAspectRatio(frame)
            : undefined}
        role="img"
        aria-label="Map of the {office
            ? OFFICE_NOUNS[office]
            : ''} vote by county, {results.year}"
    >
        {#if map && settings.countyBorders}
            <path class="county-borders" d={map.countyBorders} />
            <path
                class="county-borders"
                d={map.alaskaBorders[alaskaPlan(results.year)]}
            />
        {/if}
        {#if map}
            <!-- Over the counties, their borders and the roads of states without a race. -->
            {#each map.states as state (state.code)}
                <path
                    class="state-shape"
                    class:no-race={!hasRace(state.code)}
                    d={state.path}
                />
            {/each}
            <path class="state-borders" d={map.stateBorders} />
        {/if}
        {#if places}
            <g class="cities">
                {#each cities as city (`${city.st}-${city.name}`)}
                    <g transition:fade={countyFade()}>
                        <circle
                            class="city-dot"
                            cx={city.point[0]}
                            cy={city.point[1]}
                            r={2.5 * pixel}
                        />
                        <text
                            class="city-name"
                            class:main={city.rank === 1}
                            x={city.point[0] + city.offset[0] * pixel}
                            y={city.point[1] + city.offset[1] * pixel}
                            style:text-anchor={city.anchor}
                            style:font-size="{FONT_SIZE * pixel}px"
                            style:stroke-width="{3 * pixel}px"
                        >
                            {city.label}
                        </text>
                    </g>
                {/each}
            </g>
        {/if}
    </svg>
</div>
{#if shown}
    <ZoomControls {zoom} pan={!mapFullscreen.active} />
{/if}
{#if loadError && shown}
    <p class="load-error">The county map could not be loaded ({loadError}).</p>
{/if}

<style>
    .county-map {
        position: relative;
        cursor: pointer;
    }
    svg {
        position: relative;
        width: 100%;
        height: auto;
        display: block;
    }
    /* Under the SVG, the same size. */
    .counties {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
    }
    .probe {
        display: none;
    }
    .county-borders {
        fill: none;
        stroke: var(--panel);
        stroke-width: 0.5px;
        stroke-linejoin: round;
        vector-effect: non-scaling-stroke;
        pointer-events: none;
    }
    /* A state without a race is a plain shape, faintly shaded, that fades in and out. */
    .state-shape {
        fill: color-mix(in srgb, var(--no-data) 45%, var(--panel));
        stroke: none;
        opacity: 0;
        transition: opacity var(--county-fade-time) var(--county-fade-ease);
        pointer-events: none;
    }
    .state-shape.no-race {
        opacity: 1;
    }
    @media (prefers-reduced-motion: reduce) {
        .state-shape {
            transition: none;
        }
    }
    .state-borders {
        fill: none;
        stroke: var(--panel);
        stroke-width: 1px;
        stroke-linejoin: round;
        vector-effect: non-scaling-stroke;
        pointer-events: none;
    }
    /* Cities (from The New York Times' county maps) sit over the counties without catching the
       pointer, so hovering still finds the county underneath. */
    .cities {
        pointer-events: none;
    }
    .city-dot {
        fill: var(--ink);
        stroke: var(--panel);
        stroke-width: 1.5px;
        vector-effect: non-scaling-stroke;
    }
    .city-name {
        font-family: var(--mono);
        font-weight: 500;
        fill: var(--ink);
        stroke: var(--panel);
        stroke-linejoin: round;
        paint-order: stroke;
    }
    .city-name.main {
        font-weight: 700;
    }
    .load-error {
        padding: 20px;
        margin: 0;
    }
</style>
