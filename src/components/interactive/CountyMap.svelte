<!--
    Every county in the country (Alaska by state house district), in colours the caller gives, with
    the roads and city names from The New York Times' state maps over it. More cities and the
    smaller roads show as the map is zoomed in. States the caller leaves out are covered by a plain
    shape, without roads or cities. Used by the national results' county map and the national
    comparison page.

    The counties are drawn on a canvas under the SVG (see county-canvas.ts), which keeps only the
    borders and labels, the roads drawn on the canvas too: thousands of SVG paths, and the long
    road paths above all, made zooming and changing years slow.
-->
<script lang="ts">
    import { onMount } from "svelte";
    import { CountyCanvas } from "../../lib/county-canvas.ts";
    import {
        alaskaPlan,
        type NationalCounties,
        type NationalCounty,
    } from "../../lib/national-counties.svelte.ts";
    import { fade } from "svelte/transition";
    import { countyFade } from "../../lib/county-fade.ts";
    import { MapZoom, narrowScreen } from "../../lib/map-zoom.svelte.ts";
    import { mapFullscreen } from "../../lib/map-fullscreen.svelte.ts";
    import {
        NARROW_MAP_FRACTION,
        narrowAspectRatio,
        parseViewBox,
    } from "../../lib/zoom-view.ts";
    import { settings } from "../../lib/settings.svelte.ts";
    import type { ElectionYear, PlaceCode } from "../../lib/types.ts";
    import ZoomControls from "./ZoomControls.svelte";

    interface Props {
        counties: NationalCounties;
        /** The year drawn, which Alaska's districts depend on. */
        year: ElectionYear;
        /**
         * Each area's colour, and whether it is grey for want of results (roads over it turn white
         * in the dark theme, where black ones would not show). Null until the results are in: the
         * map keeps its colours.
         */
        paint:
            ((area: NationalCounty) => { fill: string; grey: boolean }) | null;
        /** Whether a state's counties are shown, rather than covered by a plain shape. */
        includes?: (stateCode: PlaceCode) => boolean;
        shown?: boolean;
        label: string;
        /** Why the map could not be loaded, if it could not. */
        error?: string | null;
        /** The area under the pointer, or null as it leaves them. */
        onHover: (area: NationalCounty | null, event?: MouseEvent) => void;
        onSelect: (area: NationalCounty) => void;
        /** The map's element. */
        container?: HTMLDivElement;
    }

    let {
        counties,
        year,
        paint,
        includes = () => true,
        shown = true,
        label,
        error = null,
        onHover,
        onSelect,
        container = $bindable(),
    }: Props = $props();

    const zoom = new MapZoom();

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

    let canvasElement: HTMLCanvasElement;
    let svg: SVGSVGElement;
    let probe: HTMLSpanElement;
    let canvas: CountyCanvas | null = $state.raw(null);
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

    const map = $derived(counties.map);
    const allPlaces = $derived(counties.places);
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
    const keyOf = (area: NationalCounty) =>
        area.stateCode === "AK"
            ? `AK${alaskaPlan(year)}-${area.code}`
            : `${area.stateCode}-${area.code}`;
    const areasByKey = $derived(
        new Map(
            (shown ? counties.areas(year) : []).map((area) => [
                keyOf(area),
                area,
            ]),
        ),
    );
    /** Each area's colour, once the results are in. */
    const painted = $derived.by(() => {
        const paintArea = paint;
        if (!paintArea) return null;
        return [...areasByKey].map(([key, area]) => {
            // States left out are covered over (see .left-out), and fade to the panel.
            if (!includes(area.stateCode))
                return { key, fill: "var(--panel)", grey: false };
            return { key, ...paintArea(area) };
        });
    });
    const fills = $derived(
        painted && new Map(painted.map(({ key, fill }) => [key, fill])),
    );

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
    $effect(() => {
        canvas?.setLightRoads(
            (painted ?? []).filter(({ grey }) => grey).map(({ key }) => key),
        );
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
    const places = $derived(settings.showPlaces ? (allPlaces ?? null) : null);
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
                    city.rank <= maxRank && (!city.st || includes(city.st)),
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

    onMount(() => {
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

    /** The area under the pointer, unless it is in a state left out. */
    function areaAt(event: MouseEvent) {
        const key = canvas?.areaAt(event.clientX, event.clientY);
        const area = key ? areasByKey.get(key) : undefined;
        return area && includes(area.stateCode) ? { key: key!, area } : null;
    }

    function onMouseMove(event: MouseEvent) {
        const hit = areaAt(event);
        if (canvas) canvas.hovered = hit?.key ?? null;
        onHover(hit?.area ?? null, event);
    }

    function onMouseLeave() {
        if (canvas) canvas.hovered = null;
        onHover(null);
    }

    function onClick(event: MouseEvent) {
        const area = areaAt(event)?.area;
        if (area) onSelect(area);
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
        onGesture: () => onHover(null),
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
        aria-label={label}
    >
        {#if map && settings.countyBorders}
            <path class="county-borders" d={map.countyBorders} />
            <path
                class="county-borders"
                d={map.alaskaBorders[alaskaPlan(year)]}
            />
        {/if}
        {#if map}
            <!-- Over the counties, their borders and the roads of states left out. -->
            {#each map.states as state (state.code)}
                <path
                    class="state-shape"
                    class:left-out={!includes(state.code)}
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
{#if error && shown}
    <p class="load-error">The county map could not be loaded ({error}).</p>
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
    /* A state left out is a plain shape, faintly shaded, that fades in and out. */
    .state-shape {
        fill: color-mix(in srgb, var(--no-data) 45%, var(--panel));
        stroke: none;
        opacity: 0;
        transition: opacity var(--county-fade-time) var(--county-fade-ease);
        pointer-events: none;
    }
    .state-shape.left-out {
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
