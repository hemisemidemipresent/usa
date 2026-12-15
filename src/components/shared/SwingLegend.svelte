<!--
    The comparison pages' colour scale, with a button to switch between fitting it to the map and
    the usual ±SWING_MAX, where the two differ.
-->
<script lang="ts">
    import Expand from "@lucide/svelte/icons/expand";
    import Shrink from "@lucide/svelte/icons/shrink";
    import { SWING_MAX } from "../../lib/compare.ts";
    import type { MarginAxis } from "../../lib/margins.ts";
    import Legend from "./Legend.svelte";

    interface Props {
        axis: MarginAxis;
        /** The swing at the scale's ends now. */
        max: number;
        /** The swing at its ends when fitted to the map; SWING_MAX where it cannot be. */
        fittedMax: number;
        /** The major party that Independents ran against. */
        opponent: "D" | "R";
        showIndependent?: boolean;
        /** Whether the scale is fitted to the map. */
        fit: boolean;
    }

    let {
        axis,
        max,
        fittedMax,
        opponent,
        showIndependent = false,
        fit = $bindable(),
    }: Props = $props();

    const range = (swing: number) =>
        `${axis.left.letter}+${swing} to ${axis.right.letter}+${swing}`;
</script>

<div class="legend-row">
    <Legend continuous {axis} maxMargin={max} {opponent} {showIndependent} />
    {#if fittedMax < SWING_MAX}
        <button type="button" class="scale-button" onclick={() => (fit = !fit)}>
            {#if fit}
                <Expand size={14} aria-hidden="true" />
                Use the usual scale ({range(SWING_MAX)})
            {:else}
                <Shrink size={14} aria-hidden="true" />
                Fit the scale to this map ({range(fittedMax)})
            {/if}
        </button>
    {/if}
</div>

<style>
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
</style>
