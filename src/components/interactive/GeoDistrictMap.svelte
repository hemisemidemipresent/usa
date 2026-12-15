<!--
    The national House map of districts as they really are on the ground (Albers USA, Alaska and
    Hawaii as insets), with state borders drawn over them. Hover for a district's tooltip; click
    to open its state's pop-up. Shapes: The Downballot's districts clipped to the shoreline.
    On narrow screens a little over half its width shows at once, drawn larger, and it pans
    sideways across the rest.
-->
<script lang="ts">
    import { onMount } from "svelte";
    import { nationalDistrictHandlers } from "../../lib/district-pointer.ts";
    import { districtPaint, flipPatternsMarkup } from "../../lib/flip-patterns.ts";
    import { STATE_CODES } from "../../lib/state-codes.ts";
    import { getResultsState } from "../../lib/state.svelte.ts";
    import { districtKey, houseRaceFor } from "../../lib/summaries.ts";
    import { MapZoom } from "../../lib/map-zoom.svelte.ts";
    import { mapFullscreen } from "../../lib/map-fullscreen.svelte.ts";
    import {
        NARROW_MAP_FRACTION,
        narrowAspectRatio,
    } from "../../lib/zoom-view.ts";
    import ZoomControls from "./ZoomControls.svelte";

    /** Room around the map, in map units, so border strokes are not clipped. */
    const padding = 6;

    const results = getResultsState();
    const handlers = nationalDistrictHandlers(results);
    let container: HTMLDivElement;
    const zoom = new MapZoom();

    onMount(() => {
        results.elements.geoMap = container;
    });

    const showing = $derived(
        results.showingDistricts && results.districtShapes === "geo",
    );
    const shapes = $derived(
        showing ? results.shapes.geoNational(results.year) : undefined,
    );
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
    class="geo-map"
    data-geomap
    role="img"
    aria-label="Geographic map of results by congressional district"
    hidden={!showing}
    bind:this={container}
    use:zoom.action={{
        widthFraction: mapFullscreen.narrowMap ? NARROW_MAP_FRACTION : 1,
        maxScale: 20,
        onGesture: () => results.hideTooltip(),
    }}
    {...handlers}
>
    {#if shapes}
        {@const house = results.houseResults()}
        {@const viewBox = `${-padding} ${-padding} ${shapes.width + 2 * padding} ${shapes.height + 2 * padding}`}
        <svg
            {viewBox}
            xmlns="http://www.w3.org/2000/svg"
            style:aspect-ratio={mapFullscreen.narrowMap
                ? narrowAspectRatio({
                      x: 0,
                      y: 0,
                      width: shapes.width + 2 * padding,
                      height: shapes.height + 2 * padding,
                  })
                : undefined}
        >
            <defs>{@html flipPatternsMarkup("geo", viewBox)}</defs>
            {#each STATE_CODES as stateCode (stateCode)}
                <g data-geo-state={stateCode}>
                    {#each Object.entries(shapes.states[stateCode].districts) as [number, shape] (number)}
                        {@const race = houseRaceFor(house, stateCode, number)}
                        <path
                            class="district"
                            class:dimmed={results.legendHighlight.dimsDistrict(
                                race,
                            )}
                            data-district={districtKey(stateCode, number)}
                            d={shape.path}
                            fill={districtPaint(race, "geo")}
                            fill-rule="evenodd"
                            stroke="var(--panel)"
                            stroke-width="0.35"
                            stroke-linejoin="round"
                        />
                    {/each}
                </g>
            {/each}
            <g class="state-borders" aria-hidden="true">
                {#each STATE_CODES as stateCode (stateCode)}
                    <path d={shapes.states[stateCode].outline} />
                {/each}
            </g>
        </svg>
    {/if}
</div>
{#if showing}
    <ZoomControls {zoom} pan={!mapFullscreen.active} />
{/if}

<style>
    .geo-map svg {
        width: 100%;
        height: auto;
        display: block;
    }
    .district {
        cursor: pointer;
        transition: opacity 0.2s ease;
    }
    .district:hover {
        filter: brightness(0.86);
    }
    .state-borders path {
        fill: none;
        stroke: var(--panel);
        stroke-width: 1.2;
        stroke-linejoin: round;
        pointer-events: none;
    }
</style>
