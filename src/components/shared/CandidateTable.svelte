<!-- One race's candidates: swatch, name and party, share and votes. Styled by its container. -->
<script lang="ts">
    import {
        CAUCUSES_WITH_DEMOCRATS,
        formatVotes,
        partyAbbreviation,
    } from "../../lib/margins.ts";
    import { candidateSwatch } from "../../lib/summaries.ts";
    import type { Candidate } from "../../lib/types.ts";

    interface Props {
        candidates: Candidate[];
    }

    let { candidates }: Props = $props();

    const totalVotes = $derived(
        candidates.reduce((sum, candidate) => sum + candidate.votes, 0),
    );

    function partySuffix(candidate: Candidate): string {
        if (candidate.name === "Others") return "";
        const caucus = CAUCUSES_WITH_DEMOCRATS.has(candidate.name)
            ? ", caucuses with D"
            : "";
        return ` (${partyAbbreviation(candidate.party)})`;
    }
</script>

<table>
    <tbody>
        {#each candidates as candidate, i (i)}
            <tr class={candidate.won ? "winner" : ""}>
                <td>
                    <span
                        class="swatch"
                        style:background={candidateSwatch(candidate)}
                    ></span>
                    {candidate.name === "Others"
                        ? "Others / write-ins"
                        : candidate.name}{partySuffix(candidate)}{candidate.won
                        ? " ✓"
                        : ""}
                </td>
                <td class="number">
                    {totalVotes ? candidate.percent.toFixed(1) : "–"}%
                </td>
                <td class="number">{formatVotes(candidate.votes)}</td>
            </tr>
        {/each}
    </tbody>
</table>
