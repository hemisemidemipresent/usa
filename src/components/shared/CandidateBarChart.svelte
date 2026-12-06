<!--
    Vote share bar chart: one row per candidate, most votes first. A grid of name, bar and share;
    the rows keep the ARIA roles of a table, so screen readers read it as one. Rows have one fixed
    height (long names are cut short with an ellipsis), and while collapsed the chart keeps room for
    its largest collapsed size, so switching years never changes its height and the map below
    stays in place.
-->
<script lang="ts">
    import { formatShare } from "../../lib/margins.ts";
    import type { Candidate } from "../../lib/types.ts";
    import { candidateSwatch } from "../../lib/summaries.ts";

    interface Props {
        candidates: Candidate[];
    }

    let { candidates }: Props = $props();

    /** Bars shown while collapsed; the row after them becomes "Show more". */
    const COLLAPSED_BARS = 2;
    let expanded = $state(false);

    const sortedCandidates = $derived(
        candidates.toSorted((a, b) => b.votes - a.votes),
    );
    const total = $derived(
        candidates.reduce((sum, candidate) => sum + candidate.votes, 0),
    );
    const bars = $derived(
        sortedCandidates.map((candidate) => {
            return {
                name: candidate.name,
                votes: candidate.votes,
                innerColor: candidateSwatch(candidate, 2),
                outerColor: candidateSwatch(candidate, 2) + "44"
            };
        }),
    );
    /** Collapse only when the button would hide two or more bars, not trade places with one. */
    const collapsible = $derived(bars.length > COLLAPSED_BARS + 1);
    const shownBars = $derived(
        collapsible && !expanded ? bars.slice(0, COLLAPSED_BARS) : bars,
    );
</script>

{#if total > 0}
    <div class="share-bars" role="table" aria-label="Vote share">
        {#each shownBars as bar (bar.name)}
            <div class="row" role="row">
                <span class="track" role="cell" style:background-color={bar.outerColor}>
                    <span
                        class="bar"
                        style:width="{(100 * bar.votes) / total}%"
                        style:background-color={bar.innerColor}
                    >
                        {bar.name}
                        <span class="votes">{Intl.NumberFormat().format(bar.votes)}</span>

                    </span>
                </span>
                <span class="share" role="cell" style:color={bar.innerColor}>
                    {formatShare(bar.votes, total)}%
                </span>
            </div>
        {/each}
        {#if collapsible}
            <div class="row" role="row">
                <span class="more" role="cell">
                    <button
                        type="button"
                        aria-expanded={expanded}
                        onclick={() => (expanded = !expanded)}
                    >
                        {expanded
                            ? "Show fewer"
                            : `Show ${bars.length - COLLAPSED_BARS} more`}
                    </button>
                </span>
            </div>
        {/if}
    </div>
{/if}

<style>
    .share-bars {
        --row-height: 22px;
        --row-gap: 4px;
        /* The most rows shown while collapsed: 2 bars and "Show more", or 3 bars. */
        --reserved-rows: 3;
        display: grid;
        /* Names take up to 40% and are cut short past that; the bar takes the rest; shares fit
           their text. */
        grid-template-columns: auto fit-content(40%);
        grid-auto-rows: var(--row-height);
        align-items: center;
        /* Rows start at the top; reserved room left over stays empty below them. */
        align-content: start;
        column-gap: 8px;
        row-gap: var(--row-gap);
        min-height: calc(
            var(--reserved-rows) * var(--row-height) +
                (var(--reserved-rows) - 1) * var(--row-gap)
        );
        margin-top: 6px;
        min-width: 200px;
        max-width: 480px;
    }
    /* The row wrapper drops out of layout, so its three cells are the grid's items. */
    .row {
        display: contents;
    }
    .bar,
    .votes,
    .share {
        font: 500 14px var(--mono);
        font-variant-numeric: tabular-nums;
    }
    .share {
        text-align: right;
        white-space: nowrap;
        font-size: 16px;
        font-weight: 700;
    }
    .track {
        display: flex;
        align-items: center;
        height: 100%;
        min-width: min(200px, 50vw);
        border-radius: 5px;
        background: var(--no-data);
        overflow: hidden;
    }
    .bar {
        box-sizing: border-box; /* so the padding doesn't push the bar past its % width */
        height: 100%;
        line-height: var(--row-height);
        border-radius: 5px;
        padding: 0 0.25em;
        white-space: nowrap;
    }
    /* In light mode the name gets a white outline, drawn under the fill so the letters keep
       their weight. */
    :global(:root:not([data-theme="dark"])) .bar {
        -webkit-text-stroke: 3px rgba(255, 255, 255, 0.75);
        paint-order: stroke fill;
    }
    .votes {
        margin-left: auto;
        margin-right: 0.25em;
    }
    /* "Show more" takes the place of a bar row, across all three columns. */
    .more {
        grid-column: 1 / -1;
    }
    .more button {
        background: none;
        border: 0;
        padding: 0;
        cursor: pointer;
        color: var(--muted);
        font: 500 12.5px var(--mono);
        text-decoration: underline;
        text-underline-offset: 2px;
    }
    .more button:hover {
        color: var(--ink);
    }
</style>
