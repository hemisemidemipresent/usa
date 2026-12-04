<!-- One House district: margin, candidates, notes, and the calculation for estimated margins. -->
<script lang="ts">
    import {
        formatVotes,
        hasHouseResult,
        houseMargin,
    } from "../../../lib/margins.ts";
    import { getResultsState } from "../../../lib/state.svelte.ts";
    import { districtLabel, houseRaceFor } from "../../../lib/summaries.ts";
    import type { StateCode } from "../../../lib/types.ts";
    import CandidateTable from "../../shared/CandidateTable.svelte";
    import MarginText from "../../shared/MarginText.svelte";
    import FirstRoundNote from "./FirstRoundNote.svelte";
    import MarginLine from "./MarginLine.svelte";
    import RoundLabel from "./RoundLabel.svelte";
    import StatusNote from "./StatusNote.svelte";


    interface Props {
        stateCode: StateCode;
        districtNumber: number;
    }

    let { stateCode, districtNumber }: Props = $props();
    const results = getResultsState();

    const house = $derived(results.houseResults());
    const race = $derived(houseRaceFor(house, stateCode, districtNumber));
    const margin = $derived(houseMargin(race));
    const label = $derived(
        districtLabel(
            stateCode,
            districtNumber,
            house.states[stateCode].districtCount,
            results.stateNames[stateCode],
        ),
    );
</script>

<h3>{label}</h3>
{#if !hasHouseResult(race)}
    <StatusNote {race} />
    <CandidateTable candidates={race.candidates} />
{:else}
    <StatusNote {race} />
    <MarginLine {margin} estimated={race.estimated} />
    <RoundLabel {race} />
    <CandidateTable candidates={race.candidates} />
    <FirstRoundNote {race} />
    {#if race.sideNote}
        <div class="note">
            {race.sideNote}. Two-party margin used:
            <b><MarginText {margin} /></b>.
        </div>
    {/if}
    {#if race.flipped}
        <div class="note">
            Flipped seat: the {race.winningParty === "D" ? "Democrat" : "Republican"} took a seat the other party held.
        </div>
    {/if}
    {#if race.estimated && race.estimate}
        {@const estimate = race.estimate}
        <div class="calculation">
            <b class="calculation-title">
                {estimate.kind}
                <br />
                Calculations behind expected margin:
            </b>

            <table>
                <tbody>
                    <tr>
                        <td>Prior ({estimate.priorSource})</td>
                        <td class="number">
                            <b><MarginText margin={estimate.priorMargin} /></b>
                        </td>
                    </tr>
                    <tr>
                        <td>Average swing in the state¹</td><td class="number">
                            <b><MarginText margin={estimate.stateSwing} /></b>
                        </td>
                    </tr>
                    <tr>
                        <td>Expected margin</td><td class="number">
                            <b>
                                <MarginText margin={estimate.expectedMargin} />
                            </b>
                        </td>
                    </tr>
                    <tr>
                        <td>Average turnout in the state²</td>
                        <td class="number">
                            <b>{estimate.turnoutPercent.toFixed(1)}%</b>
                        </td>
                    </tr>
                    <tr>
                        <td>Expected votes</td>
                        <td class="number">
                            D {formatVotes(estimate.democraticVotes)} / R {formatVotes(estimate.republicanVotes)}
                        </td>
                    </tr>
                </tbody>
            </table>
            <div class="footnote">
                ¹Only counting {estimate.swingBasis}
                <br>
                ²Only counting contested districts, relative to {estimate.turnoutRelativeTo}.
                {estimate.turnoutNote}
            </div>
        </div>
    {/if}
{/if}
