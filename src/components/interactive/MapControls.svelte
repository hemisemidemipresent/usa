<!--
    Year buttons, the House "By state / By district" toggle, the House "Hexagons / Geographic"
    district map toggle, and the Senate, governor and presidential "States / Counties" map toggle
    with a link to compare the election with another.
-->
<script lang="ts">
    import GitCompareArrows from "@lucide/svelte/icons/git-compare-arrows";
    import { compareElectionsPath } from "../../lib/national-compare.ts";
    import { getResultsState } from "../../lib/state.svelte.ts";
    import DistrictShapeToggle from "./DistrictShapeToggle.svelte";
    import YearPicker from "./YearPicker.svelte";

    const results = getResultsState();

    const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
    /** The national comparison page, opened on this election; the House has no county results. */
    const compareHref = $derived(
        results.office === "house"
            ? null
            : `${BASE}/${compareElectionsPath({ year: results.year, office: results.office })}`,
    );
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
    <div class="control" hidden={results.office === "house"}>
        <span class="control-label" id="county-map-label">Map</span>
        <div class="segmented" role="group" aria-labelledby="county-map-label">
            <button
                type="button"
                aria-pressed={results.mapShapes === "state"}
                onclick={() => results.change({ mapShapes: "state" })}
            >
                States
            </button><button
                type="button"
                aria-pressed={results.mapShapes === "county"}
                onclick={() => results.change({ mapShapes: "county" })}
            >
                Counties
            </button>
        </div>
        {#if compareHref}
            <a class="compare-button" href={compareHref}>
                <GitCompareArrows size={16} aria-hidden="true" />
                Compare
            </a>
        {/if}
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
    .compare-button {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 6px 11px;
        border: 1px solid var(--ink);
        color: inherit;
        text-decoration: none;
        font: 500 14px var(--mono);
    }
    .compare-button:hover {
        background: var(--hover);
    }
</style>
