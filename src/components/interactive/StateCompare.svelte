<!--
    The state comparison page's island: two of a state's statewide races compared county by county.
    Pick a current and a previous race and a candidate from each; the map shows how the current
    candidate's margin swung from the previous candidate's (counties shaded, D+30 to R+30), or how
    many votes they gained or lost (circles). The choices are kept in the page's URL.
-->
<script lang="ts">
    import { onMount } from "svelte";
    import {
        NO_DATA_FILL,
        PARTY_TEXT_COLORS,
        type Side,
    } from "../../lib/colors.ts";
    import {
        SWING_MAX,
        countyMargin,
        countyVoteMargin,
        defaultPrevious,
        formatVoteMargin,
        mainOpponent,
        matchingCandidate,
        stateTotals,
        swingFill,
        swingScaleMax,
        swingSide,
        swingSides,
        voteChangeColor,
        voteCircleRadius,
        type CompareRace,
        type SwingSides,
    } from "../../lib/compare.ts";
    import { leadKeyValues, localUnitName } from "../../lib/county-results.ts";
    import {
        boundsOfPaths,
        pathCentroid,
        stateMapFrame,
    } from "../../lib/geometry.ts";
    import { type MarginAxis } from "../../lib/margins.ts";
    import {
        countyResultsKey,
        fetchCountyResults,
        fetchCountyShapes,
        fetchMapPlaces,
    } from "../../lib/results-client.ts";
    import { pagePath } from "../../lib/routes.ts";
    import type {
        CountyResults,
        CountyShapes,
        MapPlaces,
        PlaceCode,
    } from "../../lib/types.ts";
    import LeadLegend from "../shared/LeadLegend.svelte";
    import Legend from "../shared/Legend.svelte";
    import MarginText from "../shared/MarginText.svelte";
    import ThemeToggle from "./ThemeToggle.svelte";
    import { MapZoom } from "../../lib/map-zoom.svelte.ts";
    import ZoomControls from "./ZoomControls.svelte";
    import ArrowLeft from "@lucide/svelte/icons/arrow-left";
    import ChevronDown from "@lucide/svelte/icons/chevron-down";
    import Expand from "@lucide/svelte/icons/expand";
    import Shrink from "@lucide/svelte/icons/shrink";
    import Vote from "@lucide/svelte/icons/vote";

    interface Props {
        stateCode: PlaceCode;
        stateName: string;
        /** The state's races with county results, newest first. */
        races: CompareRace[];
    }

    let { stateCode, stateName, races }: Props = $props();

    const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

    type View = "margin" | "votes";
    interface Choice {
        current: CompareRace;
        previous: CompareRace | undefined;
        currentCandidate: string;
        previousCandidate: string;
        view: View;
    }

    /** The default choices for a current race: its winner against the nearest earlier race. */
    function choiceFor(current: CompareRace, view: View = "margin"): Choice {
        const previous = defaultPrevious(races, current);
        const winner =
            current.candidates.find((c) => c.name === current.winner) ??
            current.candidates[0]!;
        return {
            current,
            previous,
            currentCandidate: winner.name,
            previousCandidate: previous
                ? matchingCandidate(previous, winner)
                : "",
            view,
        };
    }

    // svelte-ignore state_referenced_locally
    let choice: Choice = $state(choiceFor(races[0]!));
    /** Set once the choices have been read from the URL, which is only then written to. */
    let ready = $state(false);
    /**
     * Fit the margin scale to the largest county swing when it is under SWING_MAX, rather than
     * always running from D+30 to R+30.
     */
    let fitScale = $state(true);

    onMount(() => {
        const params = new URLSearchParams(location.search);
        const current = races.find((r) => r.slug === params.get("current"));
        const view: View = params.get("view") === "votes" ? "votes" : "margin";
        const next = choiceFor(current ?? races[0]!, view);
        const previous = races.find(
            (r) =>
                r.slug === params.get("previous") &&
                r !== next.current &&
                r.shapes === next.current.shapes,
        );
        if (previous) {
            next.previous = previous;
            next.previousCandidate = matchingCandidate(
                previous,
                candidateIn(next.current, next.currentCandidate),
            );
        }
        choice = next;
        fitScale = params.get("scale") !== "full";
        ready = true;
    });

    // Keep the URL in step, so the comparison can be shared or reloaded.
    $effect(() => {
        if (!ready) return;
        const params = new URLSearchParams();
        params.set("current", choice.current.slug);
        if (choice.previous) params.set("previous", choice.previous.slug);
        if (choice.view === "votes") params.set("view", "votes");
        if (!fitScale) params.set("scale", "full");
        history.replaceState(history.state, "", `?${params}`);
    });

    function candidateIn(race: CompareRace, name: string) {
        return (
            race.candidates.find((c) => c.name === name) ?? race.candidates[0]!
        );
    }

    function selectCurrent(slug: string) {
        const race = races.find((r) => r.slug === slug);
        if (!race) return;
        const next = choiceFor(race, choice.view);
        // Keep the previous race when it can still be compared.
        const kept = choice.previous;
        if (kept && kept !== race && kept.shapes === race.shapes) {
            next.previous = kept;
            next.previousCandidate = matchingCandidate(
                kept,
                candidateIn(race, next.currentCandidate),
            );
        }
        choice = next;
    }

    function selectPrevious(slug: string) {
        const race = races.find((r) => r.slug === slug);
        if (!race) return;
        choice = {
            ...choice,
            previous: race,
            previousCandidate: matchingCandidate(
                race,
                candidateIn(choice.current, choice.currentCandidate),
            ),
        };
    }

    // County results and maps, loaded as races are chosen.
    let results: Record<string, CountyResults> = $state.raw({});
    let shapesByName: Record<string, CountyShapes> = $state.raw({});
    /** Roads and city names by county map name; null where they failed to load. */
    let placesByName: Record<string, MapPlaces | null> = $state.raw({});
    let loadError = $state(false);

    const keyOf = (race: CompareRace) =>
        countyResultsKey(race.year, race.office, stateCode, race.special);

    $effect(() => {
        const wanted = [choice.current, choice.previous].filter(
            (race): race is CompareRace => !!race,
        );
        loadError = false;
        for (const race of wanted) {
            const key = keyOf(race);
            if (!(key in results)) {
                fetchCountyResults(key)
                    .then((r) => (results = { ...results, [key]: r }))
                    .catch(() => (loadError = true));
            }
            if (!(race.shapes in placesByName)) {
                // Only decoration: the map is drawn without them if they fail.
                fetchMapPlaces(race.shapes)
                    .catch(() => null)
                    .then(
                        (places) =>
                            (placesByName = {
                                ...placesByName,
                                [race.shapes]: places,
                            }),
                    );
            }
            if (!(race.shapes in shapesByName)) {
                fetchCountyShapes(race.shapes)
                    .then(
                        (s) =>
                            (shapesByName = {
                                ...shapesByName,
                                [race.shapes]: s,
                            }),
                    )
                    .catch(() => (loadError = true));
            }
        }
    });

    const currentResults = $derived(results[keyOf(choice.current)]);
    const previousResults = $derived(
        choice.previous ? results[keyOf(choice.previous)] : undefined,
    );
    const shapes = $derived(shapesByName[choice.current.shapes]);
    const places = $derived(placesByName[choice.current.shapes] ?? undefined);
    const bounds = $derived(
        shapes
            ? boundsOfPaths(Object.values(shapes.counties).map((c) => c.path))
            : null,
    );
    const frame = $derived(bounds ? stateMapFrame(bounds) : null);
    const mapSize = $derived(
        bounds ? Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]) : 0,
    );
    const units = $derived(localUnitName(choice.current.shapes));

    const currentCandidate = $derived(
        candidateIn(choice.current, choice.currentCandidate),
    );
    const currentOpponent = $derived(
        mainOpponent(choice.current, currentCandidate.name),
    );
    const previousCandidate = $derived(
        choice.previous
            ? candidateIn(choice.previous, choice.previousCandidate)
            : null,
    );
    const previousOpponent = $derived(
        choice.previous && previousCandidate
            ? mainOpponent(choice.previous, previousCandidate.name)
            : null,
    );
    /** Colours: gains (and swings toward) the current candidate, losses toward their opponent. */
    const sides: SwingSides = $derived(
        swingSides(currentCandidate, currentOpponent),
    );
    const previousSides = $derived(
        previousCandidate
            ? swingSides(previousCandidate, previousOpponent)
            : sides,
    );

    interface CountyChange {
        code: string;
        name: string;
        current: number;
        previous: number;
        swing: number;
        /** The candidate's votes minus their opponent's, in each race. */
        currentLead: number;
        previousLead: number;
        /** currentLead − previousLead: positive toward the current candidate. */
        change: number;
    }

    /** Each county's change, for counties with results in both races. */
    const changes = $derived.by(() => {
        const map = new Map<string, CountyChange>();
        if (
            !shapes ||
            !currentResults ||
            !previousResults ||
            !previousCandidate
        )
            return map;
        for (const [code, county] of Object.entries(shapes.counties)) {
            const current = countyMargin(
                currentResults,
                code,
                currentCandidate.name,
                currentOpponent?.name ?? null,
            );
            const previous = countyMargin(
                previousResults,
                code,
                previousCandidate.name,
                previousOpponent?.name ?? null,
            );
            const currentLead = countyVoteMargin(
                currentResults,
                code,
                currentCandidate.name,
                currentOpponent?.name ?? null,
            );
            const previousLead = countyVoteMargin(
                previousResults,
                code,
                previousCandidate.name,
                previousOpponent?.name ?? null,
            );
            if (
                current === null ||
                previous === null ||
                currentLead === null ||
                previousLead === null
            )
                continue;
            map.set(code, {
                code,
                name: county.name,
                current,
                previous,
                swing: current - previous,
                currentLead,
                previousLead,
                change: currentLead - previousLead,
            });
        }
        return map;
    });

    const statewide = $derived.by(() => {
        if (!currentResults || !previousResults || !previousCandidate)
            return null;
        const current = stateTotals(
            currentResults,
            currentCandidate.name,
            currentOpponent?.name ?? null,
        );
        const previous = stateTotals(
            previousResults,
            previousCandidate.name,
            previousOpponent?.name ?? null,
        );
        return {
            current,
            previous,
            swing: current.margin - previous.margin,
            change: current.voteMargin - previous.voteMargin,
        };
    });

    const largestChange = $derived(
        Math.max(0, ...[...changes.values()].map((c) => Math.abs(c.change))),
    );
    const circles = $derived.by(() => {
        if (choice.view !== "votes" || !shapes) return [];
        return [...changes.values()]
            .filter((c) => c.change !== 0)
            .map((c) => {
                const county = shapes.counties[c.code]!;
                const [x, y] = county.labelPoint ?? pathCentroid(county.path);
                return {
                    code: c.code,
                    x,
                    y,
                    r: voteCircleRadius(c.change, largestChange, mapSize),
                    color: voteChangeColor(c.change, sides),
                };
            })
            .sort((a, b) => b.r - a.r);
    });

    /** The largest swing in any county, in points. */
    const largestSwing = $derived(
        Math.max(0, ...[...changes.values()].map((c) => Math.abs(c.swing))),
    );
    /** Whether the scale can be fitted to the map: only when no county swings SWING_MAX or more. */
    const canFit = $derived(changes.size > 0 && Math.ceil(largestSwing) < SWING_MAX);
    const scaleMax = $derived(swingScaleMax(largestSwing, fitScale));
    const fittedMax = $derived(swingScaleMax(largestSwing, true));

    function fillFor(code: string): string {
        const change = changes.get(code);
        if (choice.view === "votes" || !change) return NO_DATA_FILL;
        return swingFill(change.swing, sides, scaleMax);
    }

    /** The legend's ends: whichever side is Democratic on the left, as on the site's other maps. */
    const axis: MarginAxis = $derived.by(() => {
        const name = (side: Side, candidate: { name: string } | null) =>
            side === "D"
                ? "Democratic swing"
                : side === "R"
                  ? "Republican swing"
                  : `Swing to ${candidate?.name ?? "Independent"}`;
        const gain = {
            side: sides.gain,
            letter: sides.gain,
            label: name(sides.gain, currentCandidate),
        };
        const loss = {
            side: sides.loss,
            letter: sides.loss,
            label: name(sides.loss, currentOpponent),
        };
        return sides.gain === "R" || sides.loss === "D"
            ? { left: loss, right: gain }
            : { left: gain, right: loss };
    });

    // Size key circles, at the map's on-screen scale.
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
    /** The map's zoom (see map-zoom.svelte.ts), and how far in it is. */
    const mapZoom = new MapZoom();
    let zoom = $state(1);
    /**
     * Map units per screen pixel, for city names and dots that keep their size as the map scales
     * or is zoomed.
     */
    const pixel = $derived(
        pixelsPerUnit > 0 ? 1 / (pixelsPerUnit * zoom) : 0,
    );
    const sizeKey = $derived(
        leadKeyValues(largestChange).map((votes) => ({
            votes,
            radius:
                voteCircleRadius(votes, largestChange, mapSize) * pixelsPerUnit,
        })),
    );
    const voteKeys = $derived([
        {
            color: voteChangeColor(1, sides),
            label: `Toward ${currentCandidate.name}`,
        },
        {
            color: voteChangeColor(-1, sides),
            label: `Toward ${currentOpponent?.name ?? "the runner-up"}`,
        },
    ]);

    // The hover box.
    let hovered: { code: string; x: number; y: number } | null = $state(null);
    let tooltip: HTMLDivElement | undefined = $state();
    function hover(event: MouseEvent) {
        const code =
            (event.target as Element).closest<SVGElement>("[data-county]")
                ?.dataset.county ?? null;
        hovered = code ? { code, x: event.clientX, y: event.clientY } : null;
    }
    const hoveredChange = $derived(
        hovered ? (changes.get(hovered.code) ?? null) : null,
    );
    const hoveredName = $derived(
        hovered ? (shapes?.counties[hovered.code]?.name ?? hovered.code) : "",
    );
    $effect(() => {
        if (!hovered || !tooltip) return;
        const padding = 14;
        let x = hovered.x + padding;
        let y = hovered.y + padding;
        const width = tooltip.offsetWidth;
        const height = tooltip.offsetHeight;
        if (x + width > innerWidth - 8)
            x = Math.max(8, hovered.x - width - padding);
        if (y + height > innerHeight - 8)
            y = Math.max(8, innerHeight - height - 8);
        tooltip.style.left = `${x}px`;
        tooltip.style.top = `${y}px`;
    });

    const backHref = $derived(
        `${BASE}/${pagePath(choice.current.year, choice.current.office, {
            stateCode,
            special: choice.current.special,
        })}/`,
    );
    const sameMap = (race: CompareRace) =>
        race.shapes === choice.current.shapes;
</script>

<!-- A margin (points, or votes in "Vote change"), written and coloured for the side it favours:
     positive for the race's candidate, negative for their opponent. -->
{#snippet figure(value: number, raceSides: SwingSides)}
    {#if choice.view === "votes"}
        <span
            class="vote-margin"
            style:color={PARTY_TEXT_COLORS[swingSide(value, raceSides)]}
        >
            {formatVoteMargin(value, swingSide(value, raceSides))}
        </span>
    {:else}
        <MarginText margin={value} side={swingSide(value, raceSides)} />
    {/if}
{/snippet}

<header class="masthead">
    <div class="masthead-inner">
        <a class="wordmark" href={`${BASE}/`}>
            <svg width="22" height="14" viewBox="0 0 22 14" aria-hidden="true">
                <rect width="10" height="14" fill="var(--democratic-text)" />
                <rect
                    x="12"
                    width="10"
                    height="14"
                    fill="var(--republican-text)"
                />
            </svg>
            Yet another results website
        </a>
        <div class="settings"><ThemeToggle /></div>
    </div>
</header>

<main class="page">
    <div class="headline-block">
        <a class="back" href={backHref}>
            <ArrowLeft size={14} aria-hidden="true" />{choice.current.label} results
        </a>
        <h1>{stateName}: comparing races by {units.singular}</h1>
    </div>

    <section class="choices" aria-label="Races to compare">
        <div class="race-choice">
            <label>
                <span>Current race</span>
                <span class="select">
                    <Vote class="select-icon" size={16} aria-hidden="true" />
                    <select
                        value={choice.current.slug}
                        onchange={(e) => selectCurrent(e.currentTarget.value)}
                    >
                        {#each races as race (race.slug)}
                            <option value={race.slug}>{race.label}</option>
                        {/each}
                    </select>
                    <ChevronDown
                        class="select-chevron"
                        size={16}
                        aria-hidden="true"
                    />
                </span>
            </label>
        </div>
        <div class="race-choice">
            <label>
                <span>Previous race</span>
                <span class="select">
                    <Vote class="select-icon" size={16} aria-hidden="true" />
                    <select
                        value={choice.previous?.slug ?? ""}
                        onchange={(e) => selectPrevious(e.currentTarget.value)}
                    >
                        {#if !choice.previous}
                            <option value="" disabled>None to compare</option>
                        {/if}
                        {#each races as race (race.slug)}
                            <option
                                value={race.slug}
                                disabled={race === choice.current ||
                                    !sameMap(race)}
                            >
                                {race.label}{sameMap(race)
                                    ? ""
                                    : ` (different ${units.singular} map)`}
                            </option>
                        {/each}
                    </select>
                    <ChevronDown
                        class="select-chevron"
                        size={16}
                        aria-hidden="true"
                    />
                </span>
            </label>
        </div>
        <div class="segmented" role="group" aria-label="Map view">
            <button
                type="button"
                aria-pressed={choice.view === "margin"}
                onclick={() => (choice = { ...choice, view: "margin" })}
            >
                Margin change
            </button><button
                type="button"
                aria-pressed={choice.view === "votes"}
                onclick={() => (choice = { ...choice, view: "votes" })}
            >
                Vote change
            </button>
        </div>
    </section>

    <p class="hint">
        {#if !choice.previous}
            {stateName} has no other race with results by {units.singular} on the
            same map to compare with.
        {:else if choice.view === "margin"}
            Each {units.singular} is shaded by its swing: the change in {currentCandidate.name}'s
            margin over {currentOpponent?.name ?? "the runner-up"}
            ({choice.current.year}) from {previousCandidate?.name}'s margin over
            {previousOpponent?.name ?? "the runner-up"} ({choice.previous
                .year}).
        {:else}
            Each circle's area shows how far the margin in votes moved: {currentCandidate.name}'s
            lead over {currentOpponent?.name ?? "the runner-up"} ({choice
                .current.year}) minus {previousCandidate?.name}'s lead over {previousOpponent?.name ??
                "the runner-up"} ({choice.previous.year}).
        {/if}
    </p>

    {#if statewide && previousCandidate && choice.previous}
        {@const votesView = choice.view === "votes"}
        <div class="stats">
            <div>
                <span>{choice.current.label}: {currentCandidate.name}</span>
                <b>
                    {@render figure(
                        votesView
                            ? statewide.current.voteMargin
                            : statewide.current.margin,
                        sides,
                    )}
                </b>
            </div>
            <div>
                <span>{choice.previous.label}: {previousCandidate.name}</span>
                <b>
                    {@render figure(
                        votesView
                            ? statewide.previous.voteMargin
                            : statewide.previous.margin,
                        previousSides,
                    )}
                </b>
            </div>
            <div>
                <span>{votesView ? "Vote margin change" : "Swing"}</span>
                <b>
                    {@render figure(
                        votesView ? statewide.change : statewide.swing,
                        sides,
                    )}
                </b>
            </div>
        </div>
    {/if}

    <div
        class="map-panel"
        use:mapZoom.action={{
            key: stateCode,
            onGesture: () => (hovered = null),
            onZoom: (scale) => (zoom = scale),
        }}
    >
        {#if shapes && frame}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <svg
                viewBox={frame.viewBox}
                bind:clientWidth={mapWidth}
                bind:clientHeight={mapHeight}
                xmlns="http://www.w3.org/2000/svg"
                role="img"
                aria-label="{stateName} {units.plural}"
                onmousemove={hover}
                onmouseleave={() => (hovered = null)}
            >
                {#each Object.entries(shapes.counties) as [code, county] (code)}
                    {@const fill = fillFor(code)}
                    <path
                        class="county"
                        data-county={code}
                        d={county.path}
                        style:fill
                        style:stroke={choice.view === "votes"
                            ? "var(--panel)"
                            : fill}
                        stroke-width={choice.view === "votes" ? 0.8 : 0.6}
                        fill-rule="evenodd"
                        stroke-linejoin="round"
                    />
                {/each}
                {#if places}
                    <g class="roads" class:on-grey={choice.view === "votes"}>
                        <path class="minor-road" d={places.roads.minor} />
                        <path class="major-road" d={places.roads.major} />
                    </g>
                {/if}
                {#each circles as circle (circle.code)}
                    <circle
                        class="change"
                        cx={circle.x}
                        cy={circle.y}
                        r={circle.r}
                        fill={circle.color}
                        fill-opacity="0.28"
                        stroke={circle.color}
                        stroke-width="1.2"
                        vector-effect="non-scaling-stroke"
                    />
                {/each}
                {#if places && pixel}
                    <g class="cities">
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
            <ZoomControls zoom={mapZoom} />
        {:else}
            <p class="loading">
                {loadError ? "The results could not be loaded." : "Loading…"}
            </p>
        {/if}
    </div>

    {#if choice.previous}
        {#if choice.view === "margin"}
            <div class="legend-row">
                <Legend
                    continuous
                    {axis}
                    maxMargin={scaleMax}
                    opponent={sides.independentOpponent}
                />
                {#if canFit}
                    <button
                        type="button"
                        class="scale-button"
                        onclick={() => (fitScale = !fitScale)}
                    >
                        {#if fitScale}
                            <Expand size={14} aria-hidden="true" />
                            Use the usual scale ({axis.left.letter}+{SWING_MAX} to
                            {axis.right.letter}+{SWING_MAX})
                        {:else}
                            <Shrink size={14} aria-hidden="true" />
                            Fit the scale to this map ({axis.left
                                .letter}+{fittedMax} to {axis.right
                                .letter}+{fittedMax})
                        {/if}
                    </button>
                {/if}
            </div>
        {:else}
            <LeadLegend
                sides={[]}
                keys={voteKeys}
                sizes={sizeKey}
                sizeLabel="votes of margin change"
            />
        {/if}
    {/if}
    <p class="note">
        Figures are added up from the results by {units.singular}, which count
        only the main candidates and, in ranked-choice races, first choices.
        Margins are shares of all votes cast; each candidate's opponent is the
        other candidate with the most votes statewide in their race.
    </p>
</main>

<div
    class="tooltip"
    hidden={!hovered}
    bind:this={tooltip}
    style:border-top-color={hoveredChange
        ? PARTY_TEXT_COLORS[
              swingSide(
                  choice.view === "votes"
                      ? hoveredChange.change
                      : hoveredChange.swing,
                  sides,
              )
          ]
        : "var(--no-data)"}
>
    {#if hovered}
        <h3>{hoveredName}</h3>
        {#if hoveredChange && choice.previous && previousCandidate}
            {@const votesView = choice.view === "votes"}
            {@const change = votesView
                ? hoveredChange.change
                : hoveredChange.swing}
            <div class="swing">
                {@render figure(change, sides)}
                <small>{votesView ? "change in vote margin" : "swing"}</small>
            </div>
            <table>
                <tbody>
                    <tr>
                        <td>{choice.previous.year}</td>
                        <td class="number">
                            {@render figure(
                                votesView
                                    ? hoveredChange.previousLead
                                    : hoveredChange.previous,
                                previousSides,
                            )}
                        </td>
                    </tr>
                    <tr>
                        <td>{choice.current.year}</td>
                        <td class="number">
                            {@render figure(
                                votesView
                                    ? hoveredChange.currentLead
                                    : hoveredChange.current,
                                sides,
                            )}
                        </td>
                    </tr>
                    <tr>
                        <td>Change</td>
                        <td class="number">{@render figure(change, sides)}</td>
                    </tr>
                </tbody>
            </table>
        {:else}
            <div class="meta">No results in both races.</div>
        {/if}
    {/if}
</div>

<style>
    .masthead {
        border-bottom: 1px solid var(--hairline);
    }
    .masthead-inner {
        max-width: 1080px;
        margin: 0 auto;
        padding: 12px 20px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 24px;
    }
    .wordmark {
        display: flex;
        align-items: center;
        gap: 10px;
        font-weight: 800;
        font-size: 17px;
        letter-spacing: -0.01em;
        color: inherit;
        text-decoration: none;
    }
    .headline-block {
        padding: 22px 0 16px;
        border-bottom: 4px solid var(--rule);
    }
    .back {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font: 500 13px var(--mono);
        color: var(--muted);
        text-decoration: none;
    }
    .back:hover {
        color: var(--ink);
    }
    h1 {
        font-weight: 800;
        font-size: clamp(26px, 3.6vw, 38px);
        line-height: 1.08;
        letter-spacing: -0.02em;
        margin: 6px 0 0;
        font-variation-settings: "wdth" 85;
        text-wrap: balance;
    }
    .choices {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 14px 32px;
        margin-top: 18px;
    }
    .race-choice {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
    }
    label {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 13px;
        color: var(--muted);
    }
    /* A native select, restyled: a Lucide icon before the text and a chevron after it. */
    .select {
        position: relative;
        display: inline-flex;
        align-items: center;
        color: var(--ink);
    }
    select {
        appearance: none;
        font: 500 14px var(--mono);
        color: var(--ink);
        background: var(--page);
        border: 1px solid var(--ink);
        border-radius: 0;
        padding: 6px 32px 6px 32px;
        min-width: 13ch;
        cursor: pointer;
    }
    select:hover {
        background: var(--hover);
    }
    select:disabled {
        cursor: default;
        color: var(--muted);
        border-color: var(--hairline);
    }
    select option {
        background: var(--page);
        color: var(--ink);
    }
    .select :global(.select-icon),
    .select :global(.select-chevron) {
        position: absolute;
        pointer-events: none;
    }
    .select :global(.select-icon) {
        left: 9px;
        color: var(--muted);
    }
    .select :global(.select-chevron) {
        right: 9px;
    }
    .select:has(select:disabled) :global(.select-chevron) {
        color: var(--muted);
    }
    /* Roads and cities (from The New York Times' county maps) over the counties, as on the
       county pop-up; they don't catch the pointer, so hovering still finds the county. */
    .roads,
    .cities {
        pointer-events: none;
    }
    .roads path {
        fill: none;
        stroke: #000;
        stroke-linejoin: round;
        stroke-linecap: round;
        vector-effect: non-scaling-stroke;
    }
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
    .hint {
        color: var(--muted);
        margin: 14px 0 0;
        font-size: 15px;
        line-height: 1.4;

    }
    .stats {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 36px;
        margin: 14px 0;
        padding: 10px 0;
        border-top: 1px solid var(--hairline);
        border-bottom: 1px solid var(--hairline);
    }
    .stats > div {
        display: flex;
        flex-direction: column;
    }
    .stats > div > span {
        font-size: 13px;
        color: var(--muted);
    }
    .stats b {
        font: 500 22px var(--mono);
        letter-spacing: -0.02em;
    }
    .map-panel {
        position: relative;
        background: var(--panel);
        padding: 14px;
        margin-top: 14px;
    }
    .map-panel svg {
        width: 100%;
        height: auto;
        max-height: 72vh;
        display: block;
    }
    .county {
        cursor: pointer;
        transition:
            fill 0.4s ease,
            stroke 0.4s ease;
    }
    .county:hover {
        filter: brightness(0.86);
    }
    .change {
        pointer-events: none;
    }
    .loading {
        margin: 0;
        padding: 40px 0;
        text-align: center;
        color: var(--muted);
    }
    .vote-margin {
        font-family: var(--mono);
    }
    .legend-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0 24px;
    }
    .scale-button {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        margin-top: 12px;
        padding: 5px 10px;
        background: none;
        border: 1px solid var(--ink);
        cursor: pointer;
        font: 500 13px var(--mono);
    }
    .scale-button:hover {
        background: var(--hover);
    }
    .note {
        font-size: 13px;
        color: var(--muted);
        margin: 10px 0 0;
        max-width: 75ch;
    }
    .tooltip {
        position: fixed;
        z-index: 40;
        pointer-events: none;
        background: var(--page);
        color: var(--ink);
        border: 1px solid var(--hairline);
        border-top: 4px solid var(--ink);
        box-shadow: var(--shadow);
        padding: 10px 12px 11px;
        width: max-content;
        max-width: min(370px, calc(100vw - 24px));
        font-size: 13.5px;
        line-height: 1.4;
    }
    .tooltip h3 {
        font-weight: 800;
        font-size: 17px;
        letter-spacing: -0.01em;
        margin: 0;
    }
    .tooltip .swing {
        margin: 2px 0 6px;
        font: 500 18px var(--mono);
    }
    .tooltip .swing small {
        font: 400 12px var(--sans);
        color: var(--muted);
    }
    .tooltip .meta {
        color: var(--muted);
        font-size: 12.5px;
    }
    .tooltip table {
        border-collapse: collapse;
        width: 100%;
        font-variant-numeric: tabular-nums;
    }
    .tooltip td {
        padding: 4px 4px 4px 0;
        border-top: 1px solid var(--hairline);
    }
    .tooltip td.number {
        text-align: right;
        white-space: nowrap;
        font-family: var(--mono);
        font-size: 12.5px;
        padding-left: 10px;
    }
    @media (max-width: 560px) {
        .map-panel {
            padding: 6px;
        }
    }
</style>
