<!--
    The pop-up for one state's Senate, governor or presidential race by county: the statewide result, a county
    map coloured by each county's margin, and where the county numbers come from. States holding a
    regular and a special election can switch between them. Changing to a year with no race in the
    state keeps the map up, all grey, with "No election" in the figures.
-->
<script lang="ts">
    import {
        MARGIN_PALETTE,
        NO_DATA_FILL,
        type Side,
    } from "../../lib/colors.ts";
    import {
        challengerAxis,
        countyColors,
        countyLead,
        defaultCountyMap,
        hasIndependentCounty,
        hasRegionMap,
        independentOpponent,
        leadCircleRadius,
        leadKeyValues,
        localUnitName,
        totalCountyVotes,
    } from "../../lib/county-results.ts";
    import {
        boundsOfPaths,
        pathCentroid,
        stateMapFrame,
    } from "../../lib/geometry.ts";
    import {
        formatVotes,
        partyAbbreviation,
        topTwoCandidates,
    } from "../../lib/margins.ts";
    import { OFFICE_IN_SENTENCE } from "../../lib/copy.ts";
    import { comparePath } from "../../lib/compare.ts";
    import GitCompareArrows from "@lucide/svelte/icons/git-compare-arrows";
    import { placeElectoralVotes } from "../../lib/president.ts";
    import { getResultsState } from "../../lib/state.svelte.ts";
    import LeadLegend from "../shared/LeadLegend.svelte";
    import Legend from "../shared/Legend.svelte";
    import MarginText from "../shared/MarginText.svelte";
    import { tick, untrack } from "svelte";
    import { fade } from "svelte/transition";
    import { countyFade } from "../../lib/county-fade.ts";
    import { cubicOut } from "svelte/easing";
    import { Tween } from "svelte/motion";
    import { MediaQuery } from "svelte/reactivity";
    import PopUpShell from "./PopUpShell.svelte";
    import RegionKey from "./RegionKey.svelte";
    import { settings } from "../../lib/settings.svelte.ts";
    import type { ElectionYear } from "../../lib/types.ts";
    import CandidateBarChart from "../shared/CandidateBarChart.svelte";

    const results = getResultsState();

    const open = $derived(results.counties.open);
    const office = $derived(results.office === "house" ? null : results.office);
    const races = $derived(
        open && office ? results.placeRaces(office, open.stateCode) : [],
    );
    /** The race shown: the one asked for, or the state's only race this year. */
    const race = $derived(
        races.find((candidate) => candidate.special === open?.special) ??
            races[0],
    );
    /** The race whose county map is drawn; with no race this year, the state's usual map. */
    const countyRace = $derived(
        open && office ? results.shownCountyRace(office, open) : null,
    );
    const available = $derived(
        office && countyRace && race
            ? results.counties.hasResults(results.year, office, countyRace)
            : false,
    );
    const awaitingResults = $derived(race?.status === "noResults");
    const countyResults = $derived(
        office && countyRace && available
            ? results.counties.results(results.year, office, countyRace)
            : undefined,
    );
    const shapes = $derived(
        office && countyRace
            ? results.counties.shapes(results.year, office, countyRace)
            : undefined,
    );
    const bounds = $derived(
        shapes
            ? boundsOfPaths(Object.values(shapes.counties).map((c) => c.path))
            : null,
    );
    const frame = $derived(bounds ? stateMapFrame(bounds) : null);

    /** "Size of lead": county fills by margin, or grey counties under circles sized by each lead. */
    const showLead = $derived(results.counties.view === "lead");
    /** Map units of the state's longest side, which the circles scale with. */
    const mapSize = $derived(
        bounds ? Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]) : 0,
    );
    const totalVotes = $derived(
        countyResults ? totalCountyVotes(countyResults) : 0,
    );
    /** One circle per county with a lead, biggest first so smaller ones are drawn on top. */
    const leadCircles = $derived.by(() => {
        if (!showLead || !shapes || !countyResults) return [];
        const circles: {
            code: string;
            x: number;
            y: number;
            r: number;
            side: Side;
            votes: number;
        }[] = [];
        for (const [code, county] of Object.entries(shapes.counties)) {
            const lead = countyLead(countyResults, code);
            if (!lead) continue;
            const [x, y] = county.labelPoint ?? pathCentroid(county.path);
            const r = leadCircleRadius(lead.votes, totalVotes, mapSize);
            circles.push({ code, x, y, r, ...lead });
        }
        return circles.sort((a, b) => b.r - a.r);
    });
    /*
     * Year to year, each circle eases from the size it was drawn at to its new one. Eased here
     * rather than by a CSS transition on r: re-sorting the circles moves their nodes, and a moved
     * node drops its transition. A circle with no old size (coming in) starts at its new one.
     */
    const reducedMotion = new MediaQuery("prefers-reduced-motion: reduce");
    const growth = new Tween(1, { easing: cubicOut });
    let radiusFrom: Record<string, number> = {};
    let radiusTo: Record<string, number> = {};
    $effect.pre(() => {
        const next = Object.fromEntries(
            leadCircles.map((circle) => [circle.code, circle.r]),
        );
        untrack(() => {
            radiusFrom = Object.fromEntries(
                Object.keys(next).map((code) => [
                    code,
                    drawnRadius(code, next[code]!),
                ]),
            );
            radiusTo = next;
            growth.set(0, { duration: 0 });
            growth.set(1, { duration: reducedMotion.current ? 0 : 500 });
        });
    });
    function drawnRadius(code: string, fallback: number): number {
        const to = radiusTo[code] ?? fallback;
        const from = radiusFrom[code] ?? to;
        return from + (to - from) * growth.current;
    }
    const leadSides = $derived(
        (["D", "R", "I"] as const).filter((side) =>
            leadCircles.some((circle) => circle.side === side),
        ),
    );
    // Size key circles are drawn at the map's on-screen scale.
    let mapWidth = $state(0);
    let mapHeight = $state(0);
    const pixelsPerUnit = $derived.by(() => {
        const [, , width, height] = (frame?.viewBox ?? "0 0 0 0")
            .split(" ")
            .map(Number) as [number, number, number, number];
        return width > 0 && height > 0
            ? Math.min(mapWidth / width, mapHeight / height)
            : 0;
    });
    const leadSizes = $derived(
        leadKeyValues(leadCircles[0]?.votes ?? 0).map((votes) => ({
            votes,
            radius:
                leadCircleRadius(votes, totalVotes, mapSize) * pixelsPerUnit,
        })),
    );
    /** Roads and city names over the county map (not the region hexmap). */
    const places = $derived(
        office && countyRace
            ? results.counties.places(results.year, office, countyRace)
            : undefined,
    );
    /** How far in the map is zoomed (see map-zoom.svelte.ts). */
    let zoom = $state(1);
    /**
     * Map units per screen pixel, for city names and dots that keep their size as the map scales
     * or is zoomed.
     */
    const pixel = $derived(
        pixelsPerUnit > 0 ? 1 / (pixelsPerUnit * zoom) : 0,
    );
    const topTwo = $derived(race ? topTwoCandidates(race) : null);
    /** Whether this state also has a region hexmap, and whether it is the one drawn. */
    const hasRegions = $derived(open ? hasRegionMap(open.stateCode) : false);
    const showRegions = $derived(
        open ? results.counties.showsRegions(open.stateCode) : false,
    );
    /** For the key under the hexmap: the counties, the regions, and the region under the pointer. */
    const regionKey = $derived.by(() => {
        if (!showRegions || !open || !office || !countyRace) return null;
        const counties = results.counties.countyShapes(
            results.year,
            office,
            countyRace,
        );
        const map = results.counties.regionMap(open.stateCode);
        return counties && map ? { counties, map } : null;
    });
    /** Regions whose names are written in the page's ink, not on their fill (see RegionMap). */
    const regionMap = $derived(
        open ? results.counties.regionMap(open.stateCode) : undefined,
    );
    /** A region's name moved outside it, and the line pointing back to it (see RegionMap). */
    function callout(code: string, anchor: [number, number]) {
        const at = regionMap?.regions[code]?.callout;
        if (!at) return null;
        // The line leaves just past the end of the name and stops at the edge of any circle.
        const start: [number, number] = [at[0] + 8, at[1]];
        const r = showLead
            ? (leadCircles.find((c) => c.code === code)?.r ?? 0)
            : 0;
        const dx = anchor[0] - start[0];
        const dy = anchor[1] - start[1];
        const length = Math.hypot(dx, dy) || 1;
        const end: [number, number] = [
            anchor[0] - (dx / length) * r,
            anchor[1] - (dy / length) * r,
        ];
        return { at, start, end, dot: r === 0 };
    }
    let mapArea: HTMLDivElement | undefined = $state();

    /**
     * Switches between the county map and the region hexmap. The county map shrinks into the
     * region key's small map, or grows back out of it; the hexmap fades in.
     */
    async function switchLayout(layout: "county" | "region") {
        if (results.counties.layout === layout) return;
        const countiesNow = () =>
            mapArea?.querySelector<SVGGElement>("[data-county-shapes]");
        const from = countiesNow()?.getBoundingClientRect();
        const fillsBefore = countyFills(countiesNow());
        const heightBefore = mapArea?.offsetHeight ?? 0;
        results.counties.layout = layout;
        await tick();
        const group = countiesNow();
        const svg = group?.ownerSVGElement;
        if (
            !from ||
            !group ||
            !svg ||
            matchMedia("(prefers-reduced-motion: reduce)").matches
        )
            return;
        const to = group.getBoundingClientRect();
        const box = svg.getBoundingClientRect();
        if (!to.width || !from.width) return;
        const timing = {
            duration: 520,
            easing: "cubic-bezier(0.3, 0, 0.2, 1)",
        };
        // The panel eases to its new height (the key below the map on narrow screens comes and
        // goes) rather than jumping, so the moving map stays where it can be seen.
        const heightAfter = mapArea?.offsetHeight ?? 0;
        if (mapArea && heightBefore && heightAfter !== heightBefore) {
            mapArea.animate(
                [
                    { height: `${heightBefore}px` },
                    { height: `${heightAfter}px` },
                ],
                timing,
            );
        }
        // Each county fades from its old colour (margin or region) to its new one.
        for (const path of group.querySelectorAll<SVGPathElement>(
            "[data-county], [data-code]",
        )) {
            const code = path.dataset.county ?? path.dataset.code ?? "";
            const before = fillsBefore.get(code);
            const after = getComputedStyle(path).fill;
            if (!before || before === after) continue;
            const keyframes: Keyframe[] = [{ fill: before }, { fill: after }];
            if (path.dataset.code) {
                // The key's counties are outlined in their own colour.
                keyframes[0]!.stroke = before;
                keyframes[1]!.stroke = after;
            }
            path.animate(keyframes, timing);
        }
        // Scale about the counties' top-left corner, so they start exactly where they were.
        svg.animate(
            [
                {
                    transformOrigin: `${to.left - box.left}px ${to.top - box.top}px`,
                    transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`,
                },
                {
                    transformOrigin: `${to.left - box.left}px ${to.top - box.top}px`,
                    transform: "none",
                },
            ],
            timing,
        );
        if (layout === "region") {
            mapArea
                ?.querySelector(".main-map")
                ?.animate([{ opacity: 0 }, { opacity: 1 }], {
                    duration: 420,
                    delay: 160,
                    fill: "backwards",
                });
        }
    }

    /** The colour each county is drawn in now, by county code. */
    function countyFills(group: Element | null | undefined) {
        const fills = new Map<string, string>();
        for (const path of group?.querySelectorAll<SVGPathElement>(
            "[data-county], [data-code]",
        ) ?? []) {
            const code = path.dataset.county ?? path.dataset.code;
            if (code) fills.set(code, getComputedStyle(path).fill);
        }
        return fills;
    }

    const hoveredRegion = $derived(
        showRegions && results.tooltip?.target.kind === "county"
            ? results.tooltip.target.county
            : null,
    );
    const stateName = $derived(open ? results.stateNames[open.stateCode] : "");
    /** The comparison page, opened on this race; only for races with results by county. */
    const compareHref = $derived(
        open && office && race && countyResults && open.stateCode !== "DC"
            ? `${import.meta.env.BASE_URL.replace(/\/$/, "")}/${comparePath(
                  open.stateCode,
                  { year: results.year, office, special: race.special },
              )}`
            : null,
    );
    const officeName = $derived(office ? OFFICE_IN_SENTENCE[office] : "");
    /** DC is a single area, so there is nothing to break its result down by. */
    const wholePlace = $derived(open?.stateCode === "DC");
    const electoralVotes = $derived(
        open && office === "president"
            ? placeElectoralVotes(results.presidentialResults(), open.stateCode)
            : [],
    );
    /** What this map's areas are called: counties, towns (Connecticut and Rhode Island), house districts (Alaska). */
    const units = $derived(
        localUnitName(
            countyResults?.shapes ??
                (open && office
                    ? defaultCountyMap(open.stateCode, results.year)
                    : ""),
        ),
    );

    /**
     * The years the state held this kind of race, which ‹ and › step between as ←/→ do; until
     * they have loaded, every year.
     */
    let raceYears: ElectionYear[] | undefined = $state.raw();
    $effect(() => {
        const stateCode = open?.stateCode;
        if (!stateCode || !office) return;
        let current = true;
        raceYears = undefined;
        results
            .raceYears(office, stateCode)
            .then((years) => {
                if (current) raceYears = years;
            })
            .catch(() => {});
        return () => {
            current = false;
        };
    });

    // When the state has only the other race this year, follow it, so tooltips find its data.
    $effect(() => {
        if (open && race && race.special !== open.special) {
            results.counties.open = {
                stateCode: open.stateCode,
                special: race.special,
            };
        }
    });

    // The fallback race may need its county file.
    $effect(() => {
        if (office && countyRace && available && !countyResults) {
            results.counties.load(results.year, office, countyRace);
        }
    });

    function countyUnder(event: MouseEvent): string | null {
        return (
            (event.target as Element).closest<SVGElement>("[data-county]")
                ?.dataset.county ?? null
        );
    }

    function showCounty(event: MouseEvent) {
        const county = countyUnder(event);
        if (!county || !open) {
            results.hideTooltip();
            return;
        }
        results.showTooltip(
            { kind: "county", stateCode: open.stateCode, county },
            event,
        );
    }
</script>

{#if open && office && shapes && frame}
    <PopUpShell
        title={race
            ? `${stateName} ${officeName}${race.special ? " special election" : ""} results${wholePlace ? "" : ` by ${units.singular}`}, ${results.year}`
            : `${stateName} ${officeName}, ${results.year}`}
        hint={!race
            ? `${stateName} held no ${officeName} election in ${results.year}.`
            : awaitingResults
              ? `This election's results are not yet added.`
              : wholePlace
                ? `${stateName} has no counties, so its result is shown as a whole.`
                : showLead
                  ? `Each circle's area shows how many more votes the ${units.singular}'s leader got than the runner-up.`
                  : `Hover over a ${units.singular} for its margin and each candidate's share.`}
        onMapPointerMove={showCounty}
        onMapClick={showCounty}
        stepYears={raceYears}
        zoomKey="{open.stateCode}-{results.counties.layout}"
        onZoom={(scale) => (zoom = scale)}
    >
        {#snippet controls()}
            <!-- {#if races.length > 1}
                <div class="segmented" role="group" aria-label="Election">
                    {#each races as option (option.special)}<button
                            type="button"
                            aria-pressed={option.special === race?.special}
                            onclick={() =>
                                results.openCounties({
                                    stateCode: open.stateCode,
                                    special: option.special,
                                })}
                        >
                            {option.special ? "Special" : "Regular"}
                        </button>{/each}
                </div>
            {/if} -->
            {#if hasRegions}
                <div class="segmented" role="group" aria-label="Map">
                    <button
                        type="button"
                        aria-pressed={!showRegions}
                        onclick={() => switchLayout("county")}
                    >
                        County
                    </button><button
                        type="button"
                        aria-pressed={showRegions}
                        title="Regions drawn in hexagons, each region's area in proportion to its votes"
                        onclick={() => switchLayout("region")}
                    >
                        Region
                    </button>
                </div>
            {/if}
            <div class="segmented" role="group" aria-label="Map view">
                <button
                    type="button"
                    aria-pressed={!showLead}
                    onclick={() => (results.counties.view = "margin")}
                >
                    Margin
                </button><button
                    type="button"
                    aria-pressed={showLead}
                    onclick={() => (results.counties.view = "lead")}
                >
                    Size of lead
                </button>
            </div>
        {/snippet}
        {#snippet stats()}
            {#if race && topTwo}
                <div>
                    <span>
                        Margin{race.rankedChoice ? " (final round)" : ""}
                    </span>
                    <b>
                        <MarginText margin={topTwo.margin} side={topTwo.side} />
                    </b>
                </div>
                {#if electoralVotes.length}
                    <div>
                        <span>Electoral votes</span><b>
                            {electoralVotes
                                .map(({ candidate, votes }) =>
                                    electoralVotes.length > 1
                                        ? `${votes} (${partyAbbreviation(candidate.party)})`
                                        : String(votes),
                                )
                                .join(", ")}
                        </b>
                    </div>
                {/if}
                {#if compareHref}
                    <a class="compare-button" href={compareHref}>
                        <GitCompareArrows size={16} aria-hidden="true" />
                        Compare
                    </a>
                {/if}
                <div class="chart">
                    <CandidateBarChart candidates={race.candidates} />
                </div>
            {:else if race && awaitingResults}
                <div>
                    <span>
                        {officeName === "Senate" ? "Senate" : "Governor"}
                    </span><b>Results not yet added</b>
                </div>
            {:else}
                <div>
                    <span>
                        {officeName === "Senate" ? "Senate" : "Governor"}
                    </span><b>No election</b>
                </div>
            {/if}
        {/snippet}
        {#snippet map()}
            <div
                class="map-area"
                class:with-key={regionKey}
                bind:this={mapArea}
            >
                <svg
                    class="main-map"
                    bind:clientWidth={mapWidth}
                    bind:clientHeight={mapHeight}
                    viewBox={frame.viewBox}
                    xmlns="http://www.w3.org/2000/svg"
                    role="img"
                    aria-label="{stateName} {units.plural}"
                >
                    <g data-county-shapes={showRegions ? undefined : ""}>
                        {#each Object.entries(shapes.counties) as [code, county] (code)}
                            {@const fill = showLead
                                ? NO_DATA_FILL
                                : countyColors(countyResults, code).fill}
                            <!-- Without the county-borders setting, each county is outlined in its
                             own fill, only to close the hairline gaps between neighbours. Regions
                             keep their borders. -->
                            <path
                                class="county"
                                data-county={code}
                                d={county.path}
                                style:fill
                                style:stroke={showRegions ||
                                settings.countyBorders
                                    ? "var(--panel)"
                                    : fill}
                                fill-rule="evenodd"
                                stroke-width={showRegions
                                    ? 2
                                    : settings.countyBorders
                                      ? 0.8
                                      : 0.6}
                                stroke-linejoin="round"
                            />
                        {/each}
                    </g>
                    {#if places && settings.showPlaces}
                        <g
                            class="roads"
                            class:on-grey={showLead || !countyResults}
                            transition:fade={countyFade()}
                        >
                            <path class="minor-road" d={places.roads.minor} />
                            <path class="major-road" d={places.roads.major} />
                        </g>
                    {/if}
                    {#each leadCircles as circle (circle.code)}
                        <circle
                            transition:fade={{ duration: 400 }}
                            class="lead"
                            cx={circle.x}
                            cy={circle.y}
                            r={drawnRadius(circle.code, circle.r)}
                            fill={MARGIN_PALETTE[circle.side][2]}
                            fill-opacity="0.28"
                            stroke={MARGIN_PALETTE[circle.side][2]}
                            stroke-width="1.2"
                            vector-effect="non-scaling-stroke"
                        />
                    {/each}
                    <!-- Region names; with circles, each sits just under its region's circle. A name
                     with a callout sits outside the state, with a line to its region. -->
                    {#if showRegions}
                        {#each Object.entries(shapes.counties) as [code, region] (code)}
                            {@const point =
                                region.labelPoint ?? pathCentroid(region.path)}
                            {@const moved = callout(code, point)}
                            {@const below = showLead
                                ? (leadCircles.find((c) => c.code === code)
                                      ?.r ?? 0) + 16
                                : 0}
                            {#if moved}
                                <line
                                    class="callout"
                                    x1={moved.start[0]}
                                    y1={moved.start[1]}
                                    x2={moved.end[0]}
                                    y2={moved.end[1]}
                                />
                                {#if moved.dot}
                                    <circle
                                        class="callout-dot"
                                        cx={moved.end[0]}
                                        cy={moved.end[1]}
                                        r="3.5"
                                    />
                                {/if}
                                <text
                                    class="region-label"
                                    style:text-anchor="end"
                                    x={moved.at[0]}
                                    y={moved.at[1]}
                                    fill="var(--ink)"
                                >
                                    {region.name}
                                </text>
                            {:else}
                                <!-- Moved by a transform, not y, so it slides under the circle. -->
                                <text
                                    class="region-label"
                                    x={point[0]}
                                    y={point[1]}
                                    style:transform="translateY({below}px)"
                                    style:fill={showLead ||
                                    regionMap?.regions[code]?.plainLabel
                                        ? "var(--ink)"
                                        : countyColors(countyResults, code)
                                              .text}
                                >
                                    {region.name}
                                </text>
                            {/if}
                        {/each}
                    {/if}
                    {#if places && pixel && settings.showPlaces}
                        <g class="cities" transition:fade={countyFade()}>
                            {#each places.cities as city (city.name)}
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
                                    style:font-size="{12 * pixel}px"
                                    style:stroke-width="{3 * pixel}px"
                                >
                                    {city.name}
                                </text>
                            {/each}
                        </g>
                    {/if}
                </svg>
                {#if regionKey}
                    <RegionKey
                        counties={regionKey.counties}
                        map={regionKey.map}
                        highlighted={hoveredRegion}
                    />
                {/if}
            </div>
            {#if race && !available && !awaitingResults}
                <p class="no-counties">
                    Results by {units.singular} aren't available for this race.
                </p>
            {/if}
        {/snippet}
        {#snippet footer()}
            {#if showLead}
                <LeadLegend sides={leadSides} sizes={leadSizes} />
            {:else}
                <Legend
                    showIndependent={office !== "president" &&
                        !!countyResults &&
                        hasIndependentCounty(countyResults)}
                    continuous
                    opponent={countyResults
                        ? independentOpponent(countyResults)
                        : "R"}
                    axis={countyResults && challengerAxis(countyResults)}
                />
            {/if}
            {#if countyResults && race?.rankedChoice}
                <p class="source-note">
                    Results by {units.singular} are first choices. The margin and
                    votes above are from the ranked-choice final round.
                </p>
            {/if}

            {#if countyResults}
                <p class="source">
                    Results by {units.singular}:
                    <a href={countyResults.source.url}>
                        {countyResults.source.name}, “{countyResults.source
                            .title}”
                    </a>
                    (<a href={countyResults.source.licenseUrl}>
                        {countyResults.source.license}
                    </a>){#if countyResults.source.credit}, with data from {countyResults
                            .source.credit}{/if}.
                </p>
            {/if}
            {#if countyResults?.note}
                <p class="source">{countyResults.note}</p>
            {/if}
        {/snippet}
    </PopUpShell>
{/if}

<style>
    .chart {
        flex-basis: 100%;
    }
    svg {
        width: 100%;
        height: auto;
        max-height: 62vh;
        display: block;
    }
    /* Margin ↔ Size of lead, and year to year: fills and label colours crossfade, labels slide, circles fade. */
    .county {
        cursor: pointer;
        transition:
            fill var(--county-fade-time) var(--county-fade-ease),
            stroke var(--county-fade-time) var(--county-fade-ease);
    }
    .county:hover {
        filter: brightness(0.86);
    }
    /* Year to year, each circle recolours in place (its size eases in script; see growth). */
    .lead {
        pointer-events: none;
        transition:
            fill var(--county-fade-time) var(--county-fade-ease),
            stroke var(--county-fade-time) var(--county-fade-ease);
    }
    @media (prefers-reduced-motion: reduce) {
        .lead {
            transition: none;
        }
    }
    /* Roads and cities (from The New York Times' county maps) sit over the counties without
       catching the pointer, so hovering still finds the county underneath. */
    .roads,
    .cities {
        pointer-events: none;
    }
    /* Dark in both themes: the county fills under them are light in both. */
    .roads path {
        fill: none;
        stroke: #000;
        stroke-linejoin: round;
        stroke-linecap: round;
        vector-effect: non-scaling-stroke;
        /* Turning light or dark with the counties' colours. */
        transition: stroke var(--county-fade-time) var(--county-fade-ease);
    }
    /* Over grey counties ("Size of lead", or no county results), which are dark in the dark theme. */
    .roads.on-grey path {
        stroke: var(--ink);
    }
    .minor-road {
        stroke-width: 0.8px;
        stroke-opacity: 0.16;
    }
    .major-road {
        stroke-width: 1.3px;
        stroke-opacity: 0.3;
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
    /* With the region key: the hexmap on the left, the key in the bottom-right corner; on
       narrow screens, the key under the map, at the left. */
    .map-area.with-key {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 12px;
        align-items: end;
    }
    @media (max-width: 640px) {
        .map-area.with-key {
            grid-template-columns: minmax(0, 1fr);
            justify-items: start;
        }
    }
    .callout {
        stroke: var(--ink);
        stroke-width: 1.5;
        vector-effect: non-scaling-stroke;
        pointer-events: none;
    }
    .callout-dot {
        fill: var(--ink);
        pointer-events: none;
    }
    .region-label {
        font: 700 22px var(--mono);
        text-anchor: middle;
        dominant-baseline: central;
        pointer-events: none;
        transition:
            fill var(--county-fade-time) var(--county-fade-ease),
            transform var(--county-fade-time) var(--county-fade-ease);
    }
    .no-counties {
        position: absolute;
        left: 14px;
        right: 14px;
        bottom: 14px;
        margin: 0;
        padding: 8px 10px 8px 40px;
        background: var(--page);
        font-size: 14px;
    }
    .source {
        font: 400 12px var(--mono);
        color: var(--muted);
        margin: 8px 0 0;
    }
    .source-note {
        font-size: 13px;
        color: var(--muted);
        margin: 8px 0 0;
        /*max-width: 75ch;*/
    }
    .source a {
        color: inherit;
    }
    .compare-button {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        margin-top: 14px;
        margin-left: auto;
        padding: 6px 11px;
        border: 1px solid var(--ink);
        color: inherit;
        text-decoration: none;
        font: 500 14px var(--mono);
    }
    .compare-button:hover {
        background: var(--hover);
    }
</style>
