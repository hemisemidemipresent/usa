<!-- One county in the Senate, governor or presidential county pop-up: its margin and candidates. -->
<script lang="ts">
    import { countyCandidates } from "../../../lib/county-results.ts";
    import { topTwoCandidates } from "../../../lib/margins.ts";
    import { getResultsState } from "../../../lib/state.svelte.ts";
    import type { CountyCode, PlaceCode } from "../../../lib/types.ts";
    import CandidateBarChart from "../../shared/CandidateBarChart.svelte";
    import CandidateTable from "../../shared/CandidateTable.svelte";
    import MarginLine from "./MarginLine.svelte";

    interface Props {
        stateCode: PlaceCode;
        county: CountyCode;
    }

    let { stateCode, county }: Props = $props();
    const results = getResultsState();

    const name = $derived.by(() => {
        const open = results.counties.open;
        if (!open || results.office === "house") return county;
        return (
            results.counties.shapes(results.year, results.office, open)
                ?.counties[county]?.name ?? county
        );
    });
    const candidates = $derived.by(() => {
        const open = results.counties.open;
        if (!open || results.office === "house") return null;
        const countyResults = results.counties.results(
            results.year,
            results.office,
            open,
        );
        return countyResults ? countyCandidates(countyResults, county) : null;
    });
    const topTwo = $derived(
        candidates ? topTwoCandidates({ candidates, called: true }) : null,
    );
    /** The state's race this year: null with no election, "noResults" while results are missing. */
    const race = $derived.by(() => {
        if (results.office === "house") return null;
        const races = results.placeRaces(results.office, stateCode);
        return (
            races.find(
                (candidate) =>
                    candidate.special === results.counties.open?.special,
            ) ??
            races[0] ??
            null
        );
    });
</script>

<h3>{name}</h3>
{#if candidates && topTwo}
    <MarginLine margin={topTwo.margin} side={topTwo.side} />
    <CandidateBarChart {candidates} />
{:else if !race}
    <div class="meta">No election in {results.year}.</div>
{:else if race.status === "noResults"}
    <div class="meta">Election held; results not yet added.</div>
{:else}
    <div class="meta">No county results for this race.</div>
{/if}
