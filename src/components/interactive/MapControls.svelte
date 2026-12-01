<!--
    Year buttons, the House "By state / By district" toggle with the auto-switch notice, and the
    House "Hexagons / Geographic" district map toggle.
-->
<script lang="ts">
    import { getResultsState } from "../../lib/state.svelte.ts";
    import DistrictShapeToggle from "./DistrictShapeToggle.svelte";
    import YearPicker from "./YearPicker.svelte";

    interface Props {
        /** The map is switching views by itself every 3 seconds. */
        cycling: boolean;
        onStopCycling: () => void;
    }

    let { cycling, onStopCycling }: Props = $props();
    const results = getResultsState();
</script>

<div class="controls">
    <div class="control">
        <span class="control-label" id="year-label">Year</span>
        <YearPicker
            years={results.years}
            year={results.year}
            onSelect={(year) => results.change({ year })}
            labelledBy="year-label"
            announceShortcut
        />
    </div>
    <div class="control" hidden={results.office !== "house"}>
        <span class="control-label" id="view-label">Map</span>
        <div class="segmented" role="group" aria-labelledby="view-label">
            <button
                type="button"
                aria-pressed={results.view === "state"}
                onclick={() => results.change({ view: "state" })}
            >
                By state
            </button><button
                type="button"
                aria-pressed={results.view === "district"}
                onclick={() => results.change({ view: "district" })}
            >
                By district
            </button>
        </div>
        <span class="cycle-notice" hidden={!cycling}>
            Switching every 3 seconds
            <button type="button" onclick={onStopCycling}>Stop</button>
        </span>
    </div>
    <div class="control" hidden={results.office !== "house"}>
        <span class="control-label" id="district-shape-label">Districts</span>
        <DistrictShapeToggle
            value={results.districtShapes}
            onSelect={(districtShapes) =>
                results.change({ districtShapes, view: "district" })}
            labelledBy="district-shape-label"
        />
    </div>
</div>

<style>
    .controls {
        display: flex;
        flex-wrap: wrap;
        gap: 14px 32px;
        align-items: center;
        padding: 18px 0 16px;
    }
    .control {
        display: flex;
        align-items: center;
        gap: 10px;
    }
    .control > span {
        font: 500 13px var(--mono);
        color: var(--muted);
    }
    .cycle-notice button {
        background: none;
        border: 0;
        padding: 0 0 0 6px;
        cursor: pointer;
        font: inherit;
        color: var(--ink);
        text-decoration: underline;
        text-underline-offset: 3px;
    }
</style>
