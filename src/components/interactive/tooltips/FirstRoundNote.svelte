<!-- The first round's top two, under the result of a runoff or a ranked-choice final round. -->
<script lang="ts">
    import type { DecidingRound } from "../../../lib/types.ts";

    interface Props {
        race: DecidingRound;
    }

    let { race }: Props = $props();

    const leaders = $derived(
        (race.firstRound ?? [])
            .filter((candidate) => candidate.name !== "Others")
            .sort((a, b) => b.votes - a.votes)
            .slice(0, 2)
            .map(
                (candidate) =>
                    `${candidate.name} ${candidate.percent.toFixed(1)}%`,
            )
            .join(", "),
    );
</script>

{#if leaders && (race.runoff || race.rankedChoice)}
    <div class="note">First round: {leaders}; no one passed 50%.</div>
{/if}
