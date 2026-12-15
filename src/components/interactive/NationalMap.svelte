<!--
    The national map of states, from usmap.svg. The SVG is fetched once and recoloured in place,
    so fills and labels morph with a CSS transition when the year or office changes. A state with
    a regular and a special Senate election gets a circle, coloured by the special one. Flipped
    seats are striped by a copy of the state or circle laid over it. Circles and stripes fade in
    and out.
-->
<script lang="ts">
    import { onMount } from "svelte";
    import {
        AWAITING_FILL,
        NO_DATA_TEXT,
        textColorOnFill,
    } from "../../lib/colors.ts";
    import { flipPatternsMarkup } from "../../lib/flip-patterns.ts";
    import { paintStripes } from "../../lib/flip-stripes.ts";
    import {
        SPECIAL_CIRCLE_OFFSETS,
        SPECIAL_CIRCLE_RADIUS,
        specialCirclePosition,
    } from "../../lib/geometry.ts";
    import {
        formatMargin,
        marginColor,
        statewideRaces,
        topTwoCandidates,
    } from "../../lib/margins.ts";
    import { fetchUsMap } from "../../lib/results-client.ts";
    import { MapZoom, wideScreen } from "../../lib/map-zoom.svelte.ts";
    import { mapFullscreen } from "../../lib/map-fullscreen.svelte.ts";
    import ZoomControls from "./ZoomControls.svelte";
    import { getResultsState } from "../../lib/state.svelte.ts";
    import { settings } from "../../lib/settings.svelte.ts";
    import {
        nationalMapTarget,
        stateCodeOf,
    } from "../../lib/tooltip-targets.ts";
    import { hasWinner } from "../../lib/summaries.ts";
    import { parseStateCode, STATE_CODES } from "../../lib/state-codes.ts";
    import type { StateCode, StatewideRace } from "../../lib/types.ts";

    const results = getResultsState();
    const zoom = new MapZoom();
    const svgNamespace = "http://www.w3.org/2000/svg";
    /** How far an abbreviation with no margin under it moves down, to the label's centre. */
    const CENTRED_LABEL_SHIFT = 7;

    let container: HTMLDivElement;
    let svgReady = $state(false);
    let loadError: string | null = $state(null);
    /** The House by district, the presidency and the maps by county have their own maps. */
    const shown = $derived(
        !results.showingDistricts &&
            !results.showingCounties &&
            results.office !== "president",
    );
    const circlePositions = new Map<StateCode, [number, number]>();

    interface StateResult {
        fill: string;
        /** The margin line under the abbreviation, or null for none. */
        label: string | null;
        text: string;
        flipped: boolean;
    }

    function statewideResult(
        race: StatewideRace | undefined,
    ): StateResult | null {
        if (race?.status === "noResults") {
            return {
                fill: AWAITING_FILL,
                label: null,
                text: NO_DATA_TEXT,
                flipped: false,
            };
        }
        if (
            !race ||
            race.status === "pendingRunoff" ||
            race.status === "vacant"
        ) {
            return null;
        }
        const topTwo = topTwoCandidates(race);
        if (!topTwo) return null;
        const fill = marginColor(topTwo.margin, topTwo.side);
        return {
            fill,
            label: formatMargin(topTwo.margin, topTwo.side),
            text: textColorOnFill(fill),
            flipped: race.flipped,
        };
    }

    /** The fill and margin label for a state on the current map, or null for no race. */
    function stateResult(stateCode: StateCode | null): StateResult | null {
        if (!stateCode || results.office === "president") return null;
        if (results.office === "house") {
            const summary = results.houseResults().states[stateCode];
            const fill = marginColor(summary.margin);
            return {
                fill,
                label: formatMargin(summary.margin),
                text: textColorOnFill(fill),
                flipped: false,
            };
        }
        const races = statewideRaces(
            results.statewideResults(results.office),
            stateCode,
        );
        return statewideResult(races[0]);
    }

    function prepareSvg(svg: SVGSVGElement) {
        svg.removeAttribute("width");
        svg.removeAttribute("height");
        // A <style> in inline SVG applies to the whole page: scoped to the map, so it does not
        // stroke the icons and other SVGs (in dark mode, it turned them as dark as the panel).
        svg.querySelectorAll("style").forEach((style) => {
            style.textContent =
                "[data-us-map] path, [data-us-map] rect { stroke: var(--panel); stroke-width: 1; stroke-linejoin: round; }";
        });
        const defs = document.createElementNS(svgNamespace, "defs");
        defs.innerHTML = flipPatternsMarkup(
            "states",
            svg.getAttribute("viewBox") ?? "",
        );
        svg.prepend(defs);
    }

    /** Recolours every state, dimming those outside the legend key picked out. */
    function paintStates(svg: SVGSVGElement) {
        svg.querySelectorAll<SVGElement>("[data-st]").forEach((shape) => {
            if (shape.dataset.lab) return;
            const result = stateResult(parseStateCode(shape.dataset.st));
            shape.style.fill = result ? result.fill : "var(--no-data)";
            shape.classList.toggle(
                "dimmed",
                results.legendHighlight.dims(result),
            );
            paintStripes(shape, result, "states");
        });
        svg.querySelectorAll<SVGElement>("[data-lab]").forEach((owner) => {
            const text =
                owner.tagName.toLowerCase() === "text"
                    ? owner
                    : owner.querySelector("text");
            if (!text) return;
            const result = stateResult(parseStateCode(owner.dataset.lab));
            const margin = text.querySelectorAll("tspan")[1];
            const label = settings.showMargins ? (result?.label ?? null) : null;
            if (margin) {
                // Keeps its text while it fades out. (Opacity doesn't apply to tspans.)
                if (label !== null) margin.textContent = label;
                margin.style.fillOpacity = label !== null ? "1" : "0";
            }
            // The whole label slides, as a tspan can't. Not `transform`, which some labels
            // already have as an attribute: `translate` adds to it.
            text.style.translate =
                label !== null ? "0 0" : `0 ${CENTRED_LABEL_SHIFT}px`;
            text.style.fill =
                result && !results.legendHighlight.dims(result)
                    ? result.text
                    : NO_DATA_TEXT;
        });
    }

    function circlePosition(stateCode: StateCode): [number, number] {
        const cached = circlePositions.get(stateCode);
        if (cached) return cached;
        const owner = container.querySelector<SVGGraphicsElement>(
            `[data-st="${stateCode.toLowerCase()}"]:not([data-lab])`,
        );
        const shape =
            owner?.tagName.toLowerCase() === "path"
                ? (owner as SVGGeometryElement)
                : owner?.querySelector<SVGGeometryElement>(
                      "path:not([map-type])",
                  );
        if (!shape) return [0, 0];
        const box = shape.getBBox();
        const [x, y] = specialCirclePosition(
            box,
            shape.isPointInFill
                ? (x, y) => shape.isPointInFill(new DOMPoint(x, y))
                : undefined,
        );
        const [dx, dy] = SPECIAL_CIRCLE_OFFSETS[stateCode] ?? [0, 0];
        const position: [number, number] = [x + dx, y + dy];
        circlePositions.set(stateCode, position);
        return position;
    }

    function paintSpecialCircles(svg: SVGSVGElement) {
        let layer = svg.querySelector("g.special-elections");
        if (!layer) {
            layer = document.createElementNS(svgNamespace, "g");
            layer.setAttribute("class", "special-elections");
            svg.appendChild(layer);
        }
        const shown = new Set<StateCode>();
        if (results.office === "senate" || results.office === "governor") {
            const office = results.office;
            for (const stateCode of STATE_CODES) {
                const races = statewideRaces(
                    results.statewideResults(office),
                    stateCode,
                );
                if (races.length < 2) continue;
                const special = statewideResult(races[1]);
                if (!special) continue;
                shown.add(stateCode);
                let circle = layer.querySelector<SVGCircleElement>(
                    `[data-special="${stateCode}"]`,
                );
                if (!circle) {
                    const [x, y] = circlePosition(stateCode);
                    circle = document.createElementNS(svgNamespace, "circle");
                    circle.setAttribute("cx", String(x));
                    circle.setAttribute("cy", String(y));
                    circle.setAttribute("r", String(SPECIAL_CIRCLE_RADIUS));
                    circle.setAttribute("class", "special-election");
                    circle.dataset.special = stateCode;
                    circle.style.opacity = "0";
                    layer.appendChild(circle);
                }
                if (getComputedStyle(circle).opacity === "0") {
                    // Fades in already in its colour, not from the one it last had.
                    circle.style.transition = "none";
                    circle.style.fill = special.fill;
                    void getComputedStyle(circle).fill;
                    circle.style.transition = "";
                }
                circle.style.fill = special.fill;
                circle.style.setProperty("--circle-fill", special.fill);
                circle.classList.toggle(
                    "dimmed",
                    results.legendHighlight.dims(special),
                );
                paintStripes(circle, special, "states");
            }
        }
        layer
            .querySelectorAll<SVGCircleElement>("[data-special]")
            .forEach((circle) => {
                const stateCode = parseStateCode(circle.dataset.special);
                const isShown = stateCode !== null && shown.has(stateCode);
                circle.style.opacity = isShown ? "1" : "0";
                // Unseen, it leaves the pointer to the state under it.
                circle.style.pointerEvents = isShown ? "" : "none";
                // Its stripes fade out with it.
                if (!isShown) paintStripes(circle, null, "states");
            });
    }

    onMount(() => {
        results.elements.usMap = container;
        fetchUsMap()
            .then((markup) => {
                container.innerHTML = markup;
                const svg = container.querySelector("svg");
                if (svg) prepareSvg(svg);
                svgReady = true;
            })
            .catch((error: Error) => {
                loadError = error.message;
            });
    });

    $effect(() => {
        if (!svgReady || !shown) return;
        const svg = container.querySelector("svg");
        if (!svg) return;
        paintStates(svg);
        paintSpecialCircles(svg);
    });

    /** Hovering a state also darkens its special-election circle. */
    function markCircle(stateCode: StateCode | null) {
        container
            .querySelectorAll<SVGCircleElement>("circle.special-election")
            .forEach((circle) =>
                circle.classList.toggle(
                    "hovered",
                    circle.dataset.special === stateCode,
                ),
            );
    }

    function onMouseMove(event: MouseEvent) {
        const target = event.target as Element;
        markCircle(
            target.closest("[data-special]") ? null : stateCodeOf(target),
        );
        const tooltip = nationalMapTarget(results, target);
        if (tooltip) results.showTooltip(tooltip, event);
        else results.hideTooltip();
    }

    function onMouseLeave() {
        markCircle(null);
        results.hideTooltip();
    }

    function onClick(event: MouseEvent) {
        const target = nationalMapTarget(results, event.target as Element);
        if (!target) return;
        if (target.kind === "houseState") {
            results.hideTooltip();
            results.openDistricts(target.stateCode);
            return;
        }
        if (
            target.kind !== "statewide" ||
            (results.office !== "senate" && results.office !== "governor")
        ) {
            return;
        }
        const races = statewideRaces(
            results.statewideResults(results.office),
            target.stateCode,
        );
        if (races.length === 0) {
            results.showTooltip(target, event);
            return;
        }
        results.hideTooltip();
        results.openCounties({
            stateCode: target.stateCode,
            // The circle is the special election; the state is its regular race, if it has one.
            special:
                target.part === "special" ||
                races.every((race) => race.special),
        });
    }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
    class="us-map"
    data-us-map
    role="img"
    aria-label="Map of results by state"
    hidden={!shown}
    bind:this={container}
    use:zoom.action={{
        key: results.office,
        enabled: !wideScreen.current || mapFullscreen.active,
        onGesture: () => results.hideTooltip(),
    }}
    onmousemove={onMouseMove}
    onmouseleave={onMouseLeave}
    onclick={onClick}
></div>
{#if shown && (!wideScreen.current || mapFullscreen.active)}
    <ZoomControls {zoom} />
{/if}
{#if loadError}
    <p class="load-error">
        The results data could not be loaded ({loadError}).
    </p>
{/if}

<style>
    /* the map's SVG is injected at runtime, so its parts are styled through :global() */
    .us-map:empty {
        aspect-ratio: 959 / 593;
    }
    .us-map :global(svg) {
        width: 100%;
        height: auto;
        display: block;
    }
    .us-map :global([data-st]),
    .us-map :global(text) {
        transition:
            fill var(--map-time) ease,
            opacity 0.2s ease,
            translate 0.3s ease;
    }
    /* The margin, which fades as its label slides. */
    .us-map :global(text tspan:last-child) {
        font-family: var(--thin-mono);
        transition: fill-opacity 0.3s ease;
    }
    .us-map :global(text) {
        font-family: var(--mono) !important;
        font-weight: 500 !important;
    }
    /* the state abbreviation, above its margin */
    .us-map :global(tspan:first-child) {
        font-weight: 700;
    }
    .us-map :global([data-st]) {
        cursor: pointer;
    }
    .us-map :global([data-st]:hover) {
        filter: brightness(0.9);
    }
    /* special Senate election held alongside the regular one */
    .us-map :global(circle.special-election) {
        stroke: var(--panel);
        stroke-width: 1;
        cursor: pointer;
        transition:
            fill var(--map-time) ease,
            opacity 0.5s ease;
    }
    /* Dimmed by colour, not opacity, which would show the state under it. */
    .us-map :global(circle.special-election.dimmed) {
        fill: color-mix(
            in srgb,
            var(--circle-fill) 15%,
            var(--panel)
        ) !important;
        opacity: 1;
        transition-duration: 0.2s, 0.5s;
    }
    .us-map :global(circle.special-election:hover),
    .us-map :global(circle.special-election.hovered) {
        filter: brightness(0.9);
    }
    .us-map :global(.flip-stripes),
    .us-map :global(circle.flip-stripes) {
        pointer-events: none;
        transition: opacity 0.5s ease;
    }
    /* Over a dimmed shape, whose own colour is enough. Stripes set their opacity inline. */
    .us-map :global(.dimmed + .flip-stripes) {
        opacity: 0 !important;
        transition-duration: 0.2s;
    }
    .us-map :global([data-st]:hover + .flip-stripes),
    .us-map :global(circle:hover + .flip-stripes),
    .us-map :global(circle.hovered + .flip-stripes) {
        filter: brightness(0.9);
    }
    .load-error {
        padding: 20px;
        margin: 0;
    }
</style>
