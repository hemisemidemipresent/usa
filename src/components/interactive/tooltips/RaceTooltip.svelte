<!-- A state's Senate or governor race (the regular one, or the special one under its circle). -->
<script lang="ts">
    import { localUnitName } from "../../../lib/county-results.ts";
    import { statewideRaces, topTwoCandidates } from "../../../lib/margins.ts";
    import { getResultsState } from "../../../lib/state.svelte.ts";
    import type { StateCode, StatewideRace } from "../../../lib/types.ts";
    import CandidateTable from "../../shared/CandidateTable.svelte";
    import FirstRoundNote from "./FirstRoundNote.svelte";
    import MarginLine from "./MarginLine.svelte";
    import RoundLabel from "./RoundLabel.svelte";
    import StatusNote from "./StatusNote.svelte";

    interface Props {
        stateCode: StateCode;
        part: "regular" | "special";
    }

    let { stateCode, part }: Props = $props();
    const results = getResultsState();

    /** As on the original page: with two races, the state shows the regular one and the circle the special. */
    const races = $derived.by((): StatewideRace[] => {
        if (results.office !== "senate" && results.office !== "governor") {
            return [];
        }
        const all = statewideRaces(
            results.statewideResults(results.office),
            stateCode,
        );
        if (part === "regular" && all.length > 1) {
            return all.filter((race) => !race.special);
        }
        if (part === "special") return all.filter((race) => race.special);
        return all;
    });

    function meta(race: StatewideRace): string {
        return [
            race.special ? "Special election" : "",
            race.flipped ? "Flipped seat" : "",
        ]
            .filter(Boolean)
            .join(", ");
    }

    function hasResult(race: StatewideRace): boolean {
        return (
            race.status !== "pendingRunoff" &&
            race.status !== "vacant" &&
            race.status !== "noResults"
        );
    }
</script>

<h3>{results.stateNames[stateCode]}</h3>
{#if races.length === 0}
    <div class="meta">
        No {results.office === "senate" ? "Senate" : "governor"} race in {results.year}.
    </div>
{/if}
{#each races as race (race.special)}
    {@const topTwo = topTwoCandidates(race)}
    {#if meta(race)}<div class="meta">{meta(race)}</div>{/if}
    <StatusNote {race} />
    {#if topTwo && hasResult(race)}<MarginLine
            margin={topTwo.margin}
            side={topTwo.side}
        />{/if}
    <RoundLabel {race} />
    {#if race.candidates.length}<CandidateTable
            candidates={race.candidates}
        />{/if}
    <FirstRoundNote {race} />
{/each}
{#if races.length > 0}
    <div class="note">
        Click to see the {localUnitName(stateCode).plural}.
    </div>
{/if}
