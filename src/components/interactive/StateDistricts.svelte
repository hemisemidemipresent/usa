<!--
    The pop-up for one state's House districts: seats, popular vote, a district map (hexagons or
    geographic) and legend, in the shared pop-up frame.
-->
<script lang="ts">
    import { DISTRICT_MAP_HINT } from "../../lib/copy.ts";
    import { boundsOfPaths, stateMapFrame } from "../../lib/geometry.ts";
    import { LegendHighlight } from "../../lib/legend-highlight.svelte.ts";
    import { getResultsState } from "../../lib/state.svelte.ts";
    import Legend from "../shared/Legend.svelte";
    import MarginText from "../shared/MarginText.svelte";
    import DistrictMapSvg, {
        type PopUpDistrict,
    } from "./DistrictMapSvg.svelte";
    import DistrictShapeToggle from "./DistrictShapeToggle.svelte";
    import PopUpShell from "./PopUpShell.svelte";
    import BarChart from "./tooltips/BarChart.svelte"

    /** A geographic district gets its number only if it is this many font sizes across. */
    const LABEL_ROOM_IN_FONT_SIZES = 1.6;

    const results = getResultsState();
    const highlight = new LegendHighlight();

    const stateCode = $derived(results.openState);
    const house = $derived(
        stateCode && results.office === "house"
            ? results.houseResults()
            : undefined,
    );
    const byNumber = (a: PopUpDistrict, b: PopUpDistrict) =>
        Number(a.number) - Number(b.number);

    /** The pop-up map: hexagons (framed to cover every year) or the detailed geographic map. */
    const districtMap = $derived.by(() => {
        if (!stateCode) return null;
        if (results.districtShapes === "hex") {
            const shapes = results.shapes.hex(results.year)?.[stateCode];
            if (!shapes) return null;
            const frame = stateMapFrame(
                results.hexBounds.states[stateCode],
            );
            const districts = Object.entries(shapes)
                .map(([number, shape]) => ({
                    number,
                    path: shape.path,
                    labelPoint: shape.labelPoint,
                    showLabel: true,
                }))
                .sort(byNumber);
            return { ...frame, districts, strokeWidth: 1.6 };
        }
        const shapes = results.shapes.geoState(results.year, stateCode);
        if (!shapes) return null;
        const entries = Object.entries(shapes.districts);
        const frame = stateMapFrame(
            boundsOfPaths(entries.map(([, shape]) => shape.path)),
        );
        const districts = entries
            .map(([number, shape]) => ({
                number,
                path: shape.path,
                labelPoint: shape.labelPoint,
                showLabel:
                    entries.length === 1 ||
                    shape.labelRoom >=
                        frame.fontSize * LABEL_ROOM_IN_FONT_SIZES,
            }))
            .sort(byNumber);
        return { ...frame, districts, strokeWidth: 1 };
    });
    const stateName = $derived(stateCode ? results.stateNames[stateCode] : "");

    function districtUnder(event: MouseEvent): number | null {
        const key = (event.target as Element).closest<SVGElement>(
            "[data-district]",
        )?.dataset.district;
        return key ? Number(key.split("-")[1]) : null;
    }

    function showDistrict(event: MouseEvent) {
        const districtNumber = districtUnder(event);
        if (districtNumber === null || !stateCode) {
            results.hideTooltip();
            return;
        }
        results.showTooltip(
            { kind: "district", stateCode, districtNumber },
            event,
        );
    }

    function showClickedDistrict(event: MouseEvent) {
        if (districtUnder(event) !== null) showDistrict(event);
    }
</script>

{#if stateCode && house && districtMap}
    {@const summary = house.states[stateCode]}
    {@const seats = summary.seats}
    <PopUpShell
        title="{stateName} House districts, {results.year}"
        hint={DISTRICT_MAP_HINT}
        onMapPointerMove={showDistrict}
        onMapClick={showClickedDistrict}
        zoomKey="{stateCode}-{results.districtShapes}"
    >
        {#snippet controls()}
            <DistrictShapeToggle
                value={results.districtShapes}
                onSelect={(districtShapes) =>
                    results.change({ districtShapes })}
                label="District map"
            />
        {/snippet}
        {#snippet stats()}
            <div>
                <span>Seats won</span><b>
                    <span style:color="var(--democratic-text)">
                        D {seats.democratic}
                    </span>
                    <span style:color="var(--republican-text)">
                        R {seats.republican}
                    </span>{#if seats.vacant}{" "}<span
                            style:color="var(--muted)"
                        >
                            {seats.vacant} vacant
                        </span>{/if}{#if seats.pendingRunoff}{" "}<span
                            style:color="var(--muted)"
                        >
                            {seats.pendingRunoff} awaiting runoff
                        </span>{/if}
                </b>
            </div>
            <div>
                <span>Popular vote margin (est.)</span>
                <b><MarginText margin={summary.margin} /></b>
            </div>
            <div>
                <span>Vote share (est.)</span>
                <BarChart {summary} />
            </div>
        {/snippet}
        {#snippet map()}
            <DistrictMapSvg
                {stateCode}
                {stateName}
                {house}
                districts={districtMap.districts}
                viewBox={districtMap.viewBox}
                fontSize={districtMap.fontSize}
                strokeWidth={districtMap.strokeWidth}
                {highlight}
            />
        {/snippet}
        {#snippet footer()}
            <Legend showUncontested showFlipped {highlight} />
        {/snippet}
    </PopUpShell>
{/if}
