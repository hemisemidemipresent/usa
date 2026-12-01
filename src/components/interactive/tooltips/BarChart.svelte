<!-- Two-party House vote share for a state, as a pair of horizontal bars. -->
<script lang="ts">
    import { formatShare } from "../../../lib/margins.ts";
    import type { HouseStateSummary } from "../../../lib/types.ts";

    interface Props {
        summary: HouseStateSummary;
    }

    let { summary }: Props = $props();

    const total = $derived(summary.democraticVotes + summary.republicanVotes);
    const bars = $derived([
        { party: "D", votes: summary.democraticVotes, color: "var(--democratic-text)" },
        { party: "R", votes: summary.republicanVotes, color: "var(--republican-text)" },
    ]);
</script>

{#if total > 0}
    <div class="share-bars" role="img" aria-label="Two-party vote share">
        {#each bars as bar (bar.party)}
            <span class="party">{bar.party}</span>
            <span class="track">
                <span
                    class="bar"
                    style:width="{(100 * bar.votes) / total}%"
                    style:background-color={bar.color}
                ></span>
            </span>
            <span class="share">{formatShare(bar.votes, total)}%</span>
        {/each}
    </div>
{/if}

<style>
    .share-bars {
        display: grid;
        grid-template-columns: auto 1fr auto;
        align-items: center;
        column-gap: 8px;
        row-gap: 4px;
        margin-top: 6px;
        min-width: 200px;
    }
    .party,
    .share {
        font: 500 12.5px var(--mono);
        font-variant-numeric: tabular-nums;
    }
    .share {
        text-align: right;
    }
    .track {
        display: block;
        height: 10px;
        border-radius: 5px;
        background: var(--no-data);
        overflow: hidden;
    }
    .bar {
        display: block;
        height: 100%;
        border-radius: 5px;
    }
</style>
