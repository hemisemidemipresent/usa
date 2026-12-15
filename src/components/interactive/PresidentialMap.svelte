<!--
    The national map of electoral votes, from president-2012.svg or president-2024.svg, whose
    Maine and Nebraska districts differ. As on NationalMap, the SVG is recoloured in place, and
    flipped places are striped by a copy laid over them. Maine's and Nebraska's shapes are their
    districts; boxes beside them show the statewide results.
-->
<script lang="ts">
    import { onMount } from "svelte";
    import { NO_DATA_TEXT, textColorOnFill } from "../../lib/colors.ts";
    import { flipPatternsMarkup } from "../../lib/flip-patterns.ts";
    import { paintStripes } from "../../lib/flip-stripes.ts";
    import { marginColor, topTwoCandidates } from "../../lib/margins.ts";
    import { contestFor, presidentMapYear } from "../../lib/president.ts";
    import { getResultsState } from "../../lib/state.svelte.ts";
    import { presidentialMapTarget } from "../../lib/tooltip-targets.ts";
    import { MapZoom } from "../../lib/map-zoom.svelte.ts";
    import ZoomControls from "./ZoomControls.svelte";
    import type { ElectionYear, PresidentialResults } from "../../lib/types.ts";

    const results = getResultsState();
    const zoom = new MapZoom();
    const svgNamespace = "http://www.w3.org/2000/svg";

    let container: HTMLDivElement;
    let loadError: string | null = $state(null);
    /** Which map's SVG is in the page. */
    let drawn: ElectionYear | null = null;

    const shown = $derived(
        results.office === "president" && !results.showingCounties,
    );

    function draw(markup: string) {
        container.innerHTML = markup;
        const svg = container.querySelector("svg");
        if (!svg) return;
        const defs = document.createElementNS(svgNamespace, "defs");
        defs.innerHTML = flipPatternsMarkup(
            "president",
            svg.getAttribute("viewBox") ?? "",
        );
        svg.prepend(defs);
    }

    function unitResult(president: PresidentialResults, unit?: string) {
        const contest = contestFor(president, unit);
        const topTwo = contest
            ? topTwoCandidates({ candidates: contest.candidates, called: true })
            : null;
        if (!contest || !topTwo) return null;
        const fill = marginColor(topTwo.margin, topTwo.side);
        return { fill, flipped: contest.flipped, text: textColorOnFill(fill) };
    }

    /** Recolours every place, dimming those outside the legend key picked out. */
    function paint(president: PresidentialResults) {
        container
            .querySelectorAll<SVGElement>("[data-unit]")
            .forEach((shape) => {
                const result = unitResult(president, shape.dataset.unit);
                shape.style.fill = result?.fill ?? "var(--no-data)";
                shape.classList.toggle(
                    "dimmed",
                    results.legendHighlight.dims(result),
                );
                paintStripes(shape, result, "president");
            });
        container
            .querySelectorAll<SVGElement>("[data-label]")
            .forEach((label) => {
                const unit = label.dataset.label;
                const result = unitResult(president, unit);
                label.style.fill =
                    result && !results.legendHighlight.dims(result)
                        ? result.text
                        : NO_DATA_TEXT;
                // The 2012 map also serves 2000–2020, whose electoral votes differ.
                const votes = label.querySelector('[map-type="value-text"]');
                const contest = contestFor(president, unit);
                if (votes && contest) {
                    votes.textContent = String(contest.electoralVotes);
                }
            });
    }

    $effect(() => {
        if (!shown) return;
        const mapYear = presidentMapYear(results.year);
        const markup = results.presidentMap(mapYear);
        if (!markup) return;
        if (drawn !== mapYear) {
            draw(markup);
            drawn = mapYear;
        }
        paint(results.presidentialResults());
    });

    onMount(() => {
        results.elements.presidentMap = container;
        if (results.office !== "president") return;
        // Later selections load the map before it is shown.
        results.load(results.year, "president").catch((error: Error) => {
            loadError = error.message;
        });
    });

    function onMouseMove(event: MouseEvent) {
        const target = presidentialMapTarget(results, event.target as Element);
        if (target) results.showTooltip(target, event);
        else results.hideTooltip();
    }

    function onClick(event: MouseEvent) {
        const target = presidentialMapTarget(results, event.target as Element);
        if (target?.kind !== "presidential") return;
        const contest = results.presidentialResults().contests[target.unit];
        results.hideTooltip();
        results.openCounties({ stateCode: contest.stateCode, special: false });
    }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
    class="president-map"
    data-president-map
    role="img"
    aria-label="Map of electoral votes by state"
    hidden={!shown}
    bind:this={container}
    use:zoom.action={{
        key: presidentMapYear(results.year),
        onGesture: () => results.hideTooltip(),
    }}
    onmousemove={onMouseMove}
    onmouseleave={() => results.hideTooltip()}
    onclick={onClick}
></div>
{#if shown}
    <ZoomControls {zoom} />
{/if}
{#if loadError && shown}
    <p class="load-error">The map could not be loaded ({loadError}).</p>
{/if}

<style>
    /* the map's SVG is injected at runtime, so its parts are styled through :global() */
    .president-map:empty {
        aspect-ratio: 959 / 593;
    }
    .president-map :global(svg) {
        width: 100%;
        height: auto;
        display: block;
    }
    .president-map :global(path),
    .president-map :global(rect) {
        stroke: var(--panel);
        stroke-width: 1;
        stroke-linejoin: round;
    }
    .president-map :global([data-unit]) {
        cursor: pointer;
        transition:
            fill var(--map-time) ease,
            opacity 0.2s ease;
    }
    .president-map :global([data-unit]:hover),
    .president-map :global([data-unit]:hover + .flip-stripes) {
        filter: brightness(0.9);
    }
    .president-map :global(.flip-stripes) {
        pointer-events: none;
        transition: opacity 0.5s ease;
    }
    /* Over a dimmed shape, whose own colour is enough. Stripes set their opacity inline. */
    .president-map :global(.dimmed + .flip-stripes) {
        opacity: 0 !important;
        transition-duration: 0.2s;
    }
    /* Labels sit on their shapes, which take the pointer. */
    .president-map :global([data-label]) {
        pointer-events: none;
        transition: fill var(--map-time) ease;
    }
    .president-map :global(text),
    .president-map :global(tspan) {
        font-family: var(--mono);
        font-weight: 500;
    }
    /* the abbreviation, above or beside its electoral votes */
    .president-map :global(tspan:first-child) {
        font-weight: 700;
    }
    .load-error {
        padding: 20px;
        margin: 0;
    }
</style>
