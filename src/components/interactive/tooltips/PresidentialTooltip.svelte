<!-- A state, DC, or a Maine or Nebraska district on the presidential map. -->
<script lang="ts">
    import {
        defaultCountyMap,
        localUnitName,
    } from "../../../lib/county-results.ts";
    import { topTwoCandidates } from "../../../lib/margins.ts";
    import { unitName } from "../../../lib/president.ts";
    import { getResultsState } from "../../../lib/state.svelte.ts";
    import type { ElectoralUnit } from "../../../lib/types.ts";
    import CandidateTable from "../../shared/CandidateTable.svelte";
    import MarginLine from "./MarginLine.svelte";

    interface Props {
        unit: ElectoralUnit;
    }

    let { unit }: Props = $props();
    const results = getResultsState();

    const contest = $derived(results.presidentialResults().contests[unit]);
    const topTwo = $derived(
        topTwoCandidates({ candidates: contest.candidates, called: true }),
    );
    const units = $derived(
        localUnitName(
            defaultCountyMap(contest.stateCode, results.year, "president"),
        ).plural,
    );
    const isDistrict = $derived(unit !== contest.stateCode);
</script>

<h3>{unitName(unit, results.stateNames)}</h3>
<div class="meta">
    {contest.electoralVotes} electoral vote{contest.electoralVotes === 1
        ? ""
        : "s"}{contest.flipped ? ", flipped" : ""}
</div>
{#if topTwo}
    <MarginLine margin={topTwo.margin} side={topTwo.side} />
{/if}
<CandidateTable candidates={contest.candidates} />
<div class="note">
    {#if contest.stateCode === "DC"}
        Click for more on the result.
    {:else if isDistrict}
        Click to see the state's {units}.
    {:else}
        Click to see the {units}.
    {/if}
</div>
