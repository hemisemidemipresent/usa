<!--
    The full-screen button floating in the national map's bottom-right corner on phones (see
    map-fullscreen.svelte.ts), and, while the map is full screen and the phone upright, a note asking
    to turn it sideways.
-->
<script lang="ts">
    import Maximize from "@lucide/svelte/icons/maximize";
    import RotateCw from "@lucide/svelte/icons/rotate-cw";
    import X from "@lucide/svelte/icons/x";
    import {
        mapFullscreen,
        phoneScreen,
        portraitScreen,
    } from "../../lib/map-fullscreen.svelte.ts";
</script>

{#if mapFullscreen.active}
    <button
        class="zoom-controls fullscreen-button"
        type="button"
        aria-label="Exit full screen"
        onclick={() => mapFullscreen.exit()}
    >
        <X size={16} strokeWidth={2.75} aria-hidden="true" />
    </button>
    {#if portraitScreen.current}
        <p class="zoom-controls rotate-hint">
            <RotateCw size={14} strokeWidth={2.5} aria-hidden="true" />
            Turn your phone sideways to see the whole map
        </p>
    {/if}
{:else if phoneScreen.current}
    <button
        class="zoom-controls fullscreen-button"
        type="button"
        aria-label="Show the map full screen"
        onclick={() => mapFullscreen.enter()}
    >
        <Maximize size={16} strokeWidth={2.75} aria-hidden="true" />
    </button>
{/if}

<style>
    .fullscreen-button {
        position: absolute;
        right: 8px;
        bottom: 8px;
        z-index: 3;
        display: grid;
        place-items: center;
        width: 32px;
        height: 32px;
        padding: 0;
        background: var(--map-button);
        border: 1px solid var(--ink);
        color: var(--ink);
        cursor: pointer;
    }
    .fullscreen-button:hover {
        background:
            linear-gradient(var(--hover), var(--hover)), var(--map-button);
    }
    .rotate-hint {
        position: absolute;
        top: 8px;
        left: 8px;
        right: 110px;
        z-index: 3;
        margin: 0;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 5px 9px;
        background: var(--map-button);
        border: 1px solid var(--ink);
        color: var(--ink);
        font: 500 12px/1.3 var(--mono);
        pointer-events: none;
    }
</style>
