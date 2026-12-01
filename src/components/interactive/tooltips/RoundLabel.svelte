<!-- Says which round the candidate table below shows, when a first round didn't decide the race. -->
<script lang="ts">
    import type { DecidingRound } from "../../../lib/types.ts";

    interface Props {
        race: DecidingRound;
    }

    let { race }: Props = $props();
</script>

{#if race.rankedChoice}
    <div class="round-label">Ranked-choice final round</div>
{:else if race.runoff}
    <div class="round-label">Runoff result</div>
{/if}
