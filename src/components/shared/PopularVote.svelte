<!-- The national popular vote in a presidential election, under the electoral vote bar. -->
<script lang="ts">
    import { formatVotes } from "../../lib/margins.ts";
    import { nominee, popularVoteMargin } from "../../lib/president.ts";
    import type { PresidentialResults } from "../../lib/types.ts";
    import MarginText from "./MarginText.svelte";

    interface Props {
        results: PresidentialResults;
    }

    let { results }: Props = $props();

    const democrat = $derived(nominee(results, "Dem"));
    const republican = $derived(nominee(results, "GOP"));
    const margin = $derived(popularVoteMargin(results));
</script>

<section class="popular-vote" aria-label="National popular vote">
    <div class="share democratic">
        <b>{democrat.percent.toFixed(1)}%</b>
        <span>{formatVotes(democrat.votes)} votes</span>
    </div>
    <div class="middle">
        <span>National popular vote</span>
        <b><MarginText margin={margin.margin} side={margin.side} /></b>
    </div>
    <div class="share republican">
        <b>{republican.percent.toFixed(1)}%</b>
        <span>{formatVotes(republican.votes)} votes</span>
    </div>
</section>

<style>
    .popular-vote {
        display: grid;
        grid-template-columns: 1fr auto 1fr;
        align-items: end;
        gap: 12px;
        padding: 14px 0 22px;
        border-top: 1px solid var(--hairline);
    }
    .share,
    .middle {
        display: flex;
        flex-direction: column;
    }
    .middle {
        align-items: center;
        text-align: center;
    }
    .republican {
        align-items: flex-end;
        text-align: right;
    }
    b {
        font: 500 22px var(--mono);
        letter-spacing: -0.02em;
        font-variant-numeric: tabular-nums;
    }
    .democratic b {
        color: var(--democratic-text);
    }
    .republican b {
        color: var(--republican-text);
    }
    span {
        font: 500 13px var(--mono);
        color: var(--muted);
    }
    @media (max-width: 560px) {
        span {
            font-size: 11px;
        }
        b {
            font-size: 18px;
        }
    }
</style>
