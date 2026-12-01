<!-- A state on the House map: estimated popular vote, seats won and a square per district. -->
<script lang="ts">
    import {
        districtFill,
        districtTextColor
    } from "../../../lib/margins.ts";
    import { getResultsState } from "../../../lib/state.svelte.ts";
    import { houseRaceFor } from "../../../lib/summaries.ts";
    import type { StateCode } from "../../../lib/types.ts";
    import MarginLine from "./MarginLine.svelte";
    import BarChart from "./BarChart.svelte"

    interface Props {
        stateCode: StateCode;
    }

    let { stateCode }: Props = $props();
    const results = getResultsState();

    const house = $derived(results.houseResults());
    const summary = $derived(house.states[stateCode]);
    const seats = $derived(summary.seats);
    const districtNumbers = $derived(
        Array.from({ length: summary.districtCount }, (_, i) => i + 1),
    );
</script>

<h3>{results.stateNames[stateCode]}</h3>
<!-- <div class="meta">Estimated House popular vote</div> -->
<MarginLine margin={summary.margin} estimated={summary.estimatedDistricts > 0}/>
<div>
    <b>Seats won:</b>
        D {seats.democratic},
        R {seats.republican}
        {seats.vacant ? `, ${seats.vacant} vacant` : ""}
        {seats.pendingRunoff ? `, ${seats.pendingRunoff} awaiting runoff` : ""}
</div>
<div class="district-squares">
    {#each districtNumbers as number (number)}
        {@const race = houseRaceFor(house, stateCode, number)}
        <span
            class={race.status === "vacant" ? "vacant" : ""}
            style:background-color={districtFill(race)}
            style:color={districtTextColor(race)}
            title="{stateCode}-{number}"
        >
            {summary.districtCount === 1 ? "AL" : number}
        </span>
    {/each}
</div>

<BarChart {summary} />
<div class="note">
    {#if summary.estimatedDistricts}
        {summary.estimatedDistricts}
        district{summary.estimatedDistricts > 1 ? "s" : ""} with estimated vote share.
        <br />
    {/if}
    Click to see the districts.
</div>
