<!--
    The frame shared by the state pop-ups (House districts, Senate and governor counties): backdrop,
    title with Close top right, hint and controls with the year buttons, a row of figures, the map panel and
    whatever goes under it. Esc, Close or the backdrop close it. The year buttons change the year
    for the whole page.
-->
<script lang="ts">
    import type { Snippet } from "svelte";
    import { getResultsState } from "../../lib/state.svelte.ts";
    import type { ElectionYear } from "../../lib/types.ts";
    import X from "@lucide/svelte/icons/x";
    import { MapZoom } from "../../lib/map-zoom.svelte.ts";
    import ZoomControls from "./ZoomControls.svelte";
    import YearPicker from "./YearPicker.svelte";

    interface Props {
        title: string;
        hint: string;
        /** Extra controls before the year buttons. */
        controls?: Snippet;
        /** The row of figures under the head. */
        stats: Snippet;
        /** The map, drawn inside the panel. */
        map: Snippet;
        /** Under the map: legend, source. */
        footer?: Snippet;
        onMapPointerMove: (event: MouseEvent) => void;
        onMapClick: (event: MouseEvent) => void;
        /** The years ‹ and › step between, when not every year (see YearPicker). */
        stepYears?: ElectionYear[];
        /** The map's pinch zoom resets when this changes (another state or kind of map). */
        zoomKey?: unknown;
        /** Called with the map's zoom scale, for labels that keep their size on screen. */
        onZoom?: (scale: number) => void;
    }

    let {
        title,
        hint,
        controls,
        stats,
        map,
        footer,
        onMapPointerMove,
        onMapClick,
        stepYears,
        zoomKey,
        onZoom,
    }: Props = $props();

    const results = getResultsState();
    const zoom = new MapZoom();
    let closeButton: HTMLButtonElement | undefined = $state();
    let mapPanel: HTMLDivElement | undefined = $state();
    let mapElement: HTMLDivElement | undefined = $state();

    // The shared state focuses Close on opening and crossfades the map when it is redrawn.
    $effect(() => {
        results.elements.closeButton = closeButton;
        results.elements.popUpPanel = mapPanel;
        results.elements.popUpMap = mapElement;
    });

    function closeOnBackdrop(event: MouseEvent) {
        if (event.target === event.currentTarget) results.closePopUps();
    }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="backdrop" onclick={closeOnBackdrop}>
    <div
        class="pop-up"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pop-up-title"
    >
        <div class="title-row">
            <h2 id="pop-up-title">{title}</h2>
            <button
                class="close-button"
                type="button"
                bind:this={closeButton}
                onclick={() => results.closePopUps()}
                aria-label="Close"
            >
                <X size={18} aria-hidden="true" />
            </button>
        </div>
        <div class="head">
            <p class="hint">{hint}</p>
            <div class="controls">
                {@render controls?.()}
                <YearPicker
                    years={results.years}
                    year={results.year}
                    onSelect={(year) => results.change({ year })}
                    label="Year"
                    {stepYears}
                />
            </div>
        </div>
        <div class="stats">{@render stats()}</div>
        <div class="map-panel" bind:this={mapPanel}>
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
            <div
                data-pop-up-map
                bind:this={mapElement}
                use:zoom.action={{
                    key: zoomKey,
                    onGesture: () => results.hideTooltip(),
                    onZoom,
                }}
                onmousemove={onMapPointerMove}
                onmouseleave={() => results.hideTooltip()}
                onclick={onMapClick}
            >
                {@render map()}
            </div>
            <ZoomControls {zoom} />
        </div>
        {@render footer?.()}
    </div>
</div>

<style>
    .backdrop {
        position: fixed;
        inset: 0;
        z-index: 30;
        background: var(--scrim);
        display: flex;
        /* Pinned to the top, not centred: when the figures change height between years, the
           title and controls stay put instead of the whole pop-up shifting by half the change. */
        align-items: flex-start;
        justify-content: center;
        padding: 16px;
    }
    .pop-up {
        background: var(--page);
        box-shadow: var(--shadow);
        width: min(980px, 100%);
        max-height: 100%;
        overflow: auto;
        padding: 18px 22px 20px;
        animation: drop-in 0.3s ease;
    }
    @keyframes drop-in {
        from {
            opacity: 0;
            transform: translateY(12px);
        }
    }
    /* Close stays top right, beside the title. */
    .title-row {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 24px;
    }
    /* The hint, then the controls, which wrap freely beside or under it. The hint keeps room for
       its longest wording, so swapping it (Margin / Size of lead) leaves the map panel in place. */
    .head {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: flex-end;
        gap: 10px 24px;
        margin-top: 6px;
    }
    h2 {
        font-weight: 800;
        font-size: 30px;
        letter-spacing: -0.02em;
        line-height: 1.05;
        margin: 0;
        font-variation-settings: "wdth" 85;
    }
    .hint {
        --lines: 2;
        flex: 1 1 34ch;
        max-width: 60ch;
        min-height: calc(var(--lines) * 1.4em);
        color: var(--muted);
        margin: 0;
        font-size: 15px;
        line-height: 1.4;
    }
    .controls {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: 8px 12px;
        align-items: center;
    }
    /* Square, the same height as the year picker. */
    .close-button {
        flex: none;
        display: grid;
        place-items: center;
        width: 32px;
        height: 32px;
        padding: 0;
        background: none;
        border: 1px solid var(--ink);
        color: inherit;
        cursor: pointer;
    }
    .close-button:hover {
        background: var(--hover);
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
    .stats > :global(div) {
        display: flex;
        flex-direction: column;
    }
    .stats > :global(div > span) {
        font-size: 13px;
        color: var(--muted);
    }
    .stats :global(b) {
        font: 500 22px var(--mono);
        letter-spacing: -0.02em;
    }
    .map-panel {
        background: var(--panel);
        padding: 14px;
        position: relative;
        overflow: hidden;
    }
    @media (max-width: 560px) {
        .backdrop {
            padding: 0;
            box-shadow: none;
        }
        .pop-up {
            padding: 14px;
        }
        .map-panel {
            padding: 0;
        }
        /* The longest hint runs to three lines on a phone. */
        .hint {
            --lines: 3;
        }
        .controls {
            justify-content: flex-start;
        }
    }
</style>
