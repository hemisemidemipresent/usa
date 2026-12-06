<!--
    Year buttons, the House "By state / By district" toggle, the House "Hexagons / Geographic"
    district map toggle, and the presidential "States / Counties" map toggle.
-->
<script lang="ts">
    import { getResultsState } from "../../lib/state.svelte.ts";
    import DistrictShapeToggle from "./DistrictShapeToggle.svelte";
    import YearPicker from "./YearPicker.svelte";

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
                States
            </button><button
                type="button"
                aria-pressed={results.view === "district"}
                onclick={() => results.change({ view: "district" })}
            >
                Districts
            </button>
        </div>
    </div>
    <div class="control" hidden={results.office !== "president"}>
        <span class="control-label" id="president-map-label">Map</span>
        <div
            class="segmented"
            role="group"
            aria-labelledby="president-map-label"
        >
            <button
                type="button"
                aria-pressed={results.presidentShapes === "state"}
                onclick={() => results.change({ presidentShapes: "state" })}
            >
                States
            </button><button
                type="button"
                aria-pressed={results.presidentShapes === "county"}
                onclick={() => results.change({ presidentShapes: "county" })}
            >
                Counties
            </button>
        </div>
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
</style>
