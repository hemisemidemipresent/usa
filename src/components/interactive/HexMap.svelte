<!--
    The national House hexmap: one hexagon per district. Hover for the district's tooltip; click
    to open its state's pop-up. The frame covers every year's shapes, so it stays put across years.
    On narrow screens only its east or west half shows, drawn larger, with buttons to switch.
-->
<script lang="ts">
    import { onMount } from "svelte";
    import { nationalDistrictHandlers } from "../../lib/district-pointer.ts";
    import { districtPaint, flipPatternsMarkup } from "../../lib/flip-patterns.ts";
    import { HEXMAP_PADDING, viewBoxAround } from "../../lib/geometry.ts";
    import { STATE_CODES } from "../../lib/state-codes.ts";
    import { getResultsState } from "../../lib/state.svelte.ts";
    import { districtKey, houseRaceFor } from "../../lib/summaries.ts";
    import MapHalfToggle from "./MapHalfToggle.svelte";

    const results = getResultsState();
    const handlers = nationalDistrictHandlers(results);
    let container: HTMLDivElement;

    onMount(() => {
        results.elements.hexMap = container;
    });

    const viewBox = viewBoxAround(results.hexBounds.national, HEXMAP_PADDING);
    const patterns = flipPatternsMarkup("hex", viewBox);
    const showing = $derived(
        results.showingDistricts && results.districtShapes === "hex",
    );
    const shapes = $derived(
        showing ? results.shapes.hex(results.year) : undefined,
    );
    const states = $derived(shapes ? STATE_CODES : []);
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
    class="hexmap half-map"
    class:west={results.mapHalf === "west"}
    data-hexmap
    role="img"
    aria-label="Map of results by congressional district"
    hidden={!showing}
    bind:this={container}
    {...handlers}
>
    {#if showing}
        {@const house = results.houseResults()}
        <!-- Drawn empty at its final size while the shapes load (the server render has none). -->
        <svg {viewBox} xmlns="http://www.w3.org/2000/svg">
            <defs>{@html patterns}</defs>
            {#each states as stateCode (stateCode)}
                <g data-hex-state={stateCode}>
                    {#each Object.entries(shapes?.[stateCode] ?? {}) as [number, shape] (number)}
                        <path
                            class="district"
                            data-district={districtKey(stateCode, number)}
                            d={shape.path}
                            fill={districtPaint(
                                houseRaceFor(house, stateCode, number),
                                "hex",
                            )}
                            stroke="var(--panel)"
                            stroke-width="1.2"
                            stroke-linejoin="round"
                        />
                    {/each}
                </g>
            {/each}
        </svg>
        <MapHalfToggle />
    {/if}
</div>

<style>
    .hexmap svg {
        width: 100%;
        height: auto;
        display: block;
    }
    .district {
        cursor: pointer;
    }
    .district:hover {
        filter: brightness(0.86);
    }
</style>
