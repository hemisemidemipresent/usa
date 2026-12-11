<!-- One county (or Alaska house district) on the national Senate, governor or presidential county map. -->
<script lang="ts">
    import { countyCandidates } from "../../../lib/county-results.ts";
    import { topTwoCandidates } from "../../../lib/margins.ts";
    import { getResultsState } from "../../../lib/state.svelte.ts";
    import type { CountyCode, PlaceCode } from "../../../lib/types.ts";
    import CandidateBarChart from "../../shared/CandidateBarChart.svelte";
    import MarginLine from "./MarginLine.svelte";

    interface Props {
        stateCode: PlaceCode;
        county: CountyCode;
    }

    let { stateCode, county }: Props = $props();
    const results = getResultsState();

    const name = $derived(
        results.nationalCounties
            .areas(results.year)
            .find(
                (area) => area.code === county && area.stateCode === stateCode,
            )?.name ?? county,
    );
    const row = $derived(
        results.office === "house"
            ? undefined
            : results.nationalCounties.resultsFor(
                  results.year,
                  results.office,
                  stateCode,
                  county,
              ),
    );
    const candidates = $derived(
        row ? countyCandidates(row.results, row.code) : null,
    );
    const topTwo = $derived(
        candidates ? topTwoCandidates({ candidates, called: true }) : null,
    );
</script>

<h3>{name}</h3>
<div class="meta">
    {results.stateNames[stateCode]}{row?.special ? " · Special election" : ""}
</div>
{#if candidates && topTwo}
    <MarginLine margin={topTwo.margin} side={topTwo.side} />
    <CandidateBarChart {candidates} />
{:else}
    <div class="meta">No results by county.</div>
{/if}
