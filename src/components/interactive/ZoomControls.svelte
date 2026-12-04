<!--
    The buttons floating over a map (see MapZoom): + and − in the bottom-left corner, with ‹ and ›
    under them on the national district maps, which pan sideways; and "Reset zoom" top right while
    the map is zoomed in. Placed in the map's positioned panel, beside the zoomed element.
-->
<script lang="ts">
    import ChevronLeft from "@lucide/svelte/icons/chevron-left";
    import ChevronRight from "@lucide/svelte/icons/chevron-right";
    import Minus from "@lucide/svelte/icons/minus";
    import Plus from "@lucide/svelte/icons/plus";
    import type { MapZoom } from "../../lib/map-zoom.svelte.ts";

    interface Props {
        zoom: MapZoom;
        /** Show ‹ and › to pan sideways. */
        pan?: boolean;
    }

    let { zoom, pan = false }: Props = $props();
</script>

{#if zoom.canZoomOut}
    <button
        class="zoom-controls reset"
        type="button"
        onclick={() => zoom.reset()}
    >
        Reset zoom
    </button>
{/if}
<div class="zoom-controls corner">
    <div class="stack" role="group" aria-label="Zoom">
        <button
            type="button"
            aria-label="Zoom in"
            disabled={!zoom.canZoomIn}
            onclick={() => zoom.zoomIn()}
        >
            <Plus size={16} strokeWidth={2.75} aria-hidden="true" />
        </button>
        <button
            type="button"
            aria-label="Zoom out"
            disabled={!zoom.canZoomOut}
            onclick={() => zoom.zoomOut()}
        >
            <Minus size={16} strokeWidth={2.75} aria-hidden="true" />
        </button>
    </div>
    {#if pan}
        <div class="row" role="group" aria-label="Pan">
            <button
                type="button"
                aria-label="Pan west"
                disabled={!zoom.canPanLeft}
                onclick={() => zoom.panLeft()}
            >
                <ChevronLeft size={16} strokeWidth={2.75} aria-hidden="true" />
            </button>
            <button
                type="button"
                aria-label="Pan east"
                disabled={!zoom.canPanRight}
                onclick={() => zoom.panRight()}
            >
                <ChevronRight size={16} strokeWidth={2.75} aria-hidden="true" />
            </button>
        </div>
    {/if}
</div>

<style>
    .corner {
        position: absolute;
        left: 8px;
        bottom: 8px;
        z-index: 3;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 6px;
    }
    .stack,
    .row {
        display: flex;
    }
    .stack {
        flex-direction: column;
    }
    button {
        display: grid;
        place-items: center;
        background: var(--map-button);
        border: 1px solid var(--ink);
        color: var(--ink);
        cursor: pointer;
    }
    .corner button {
        width: 32px;
        height: 32px;
        padding: 0;
    }
    /* Each pair shares the border between its buttons. */
    .stack button + button {
        border-top: none;
    }
    .row button + button {
        border-left: none;
    }
    button:hover:not(:disabled) {
        background:
            linear-gradient(var(--hover), var(--hover)), var(--map-button);
    }
    button:disabled {
        color: var(--muted);
        cursor: default;
    }
    .reset {
        position: absolute;
        top: 8px;
        right: 8px;
        z-index: 3;
        padding: 5px 9px;
        font: 500 12px var(--mono);
    }
</style>
