<!--
    The < > buttons under a national district map on narrow screens, which show its west or east
    half (see .half-map in global.css). Hidden on wider screens, where the whole map shows.
-->
<script lang="ts">
    import { getResultsState } from "../../lib/state.svelte.ts";

    const results = getResultsState();
</script>

<div class="segmented halves" role="group" aria-label="Part of the map shown">
    <button
        type="button"
        aria-label="West"
        aria-pressed={results.mapHalf === "west"}
        onclick={() => (results.mapHalf = "west")}
    >
        &lt;
    </button>
    <button
        type="button"
        aria-label="East"
        aria-pressed={results.mapHalf === "east"}
        onclick={() => (results.mapHalf = "east")}
    >
        &gt;
    </button>
</div>

<style>
    .halves {
        display: none;
    }
    @media (max-width: 560px) {
        .halves {
            display: inline-flex;
            margin-top: 8px;
        }
    }
</style>
