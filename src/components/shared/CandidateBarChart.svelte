<!--
    Vote share bar chart: one row per candidate, most votes first. A grid of bar (name and vote
    count over the fill) and share; the rows keep the ARIA roles of a table, so screen readers
    read it as one. Rows have one fixed height (long names are cut short with an ellipsis), and
    while collapsed the chart keeps room for its largest collapsed size, so switching years never
    changes its height and the map below stays in place.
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
                outerColor: candidateSwatch(candidate, 2) + "44",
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
                <span
                    class="track"
                    role="cell"
                    style:background-color={bar.outerColor}
                >
                    <span
                        class="bar"
                        style:width="{(100 * bar.votes) / total}%"
                        style:background-color={bar.innerColor}
                    ></span>
                    <span class="name">{bar.name}</span>
                    <span class="votes">
                        {Intl.NumberFormat().format(bar.votes)}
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
        /* The track takes the room left over; shares fit their text. */
        grid-template-columns: auto fit-content(40%);
        /* Every row is exactly one row height and nothing in a cell can stretch it, so the gaps
           between bars stay the same whatever the names, numbers or fonts. */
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
    /* The row wrapper drops out of layout, so its cells are the grid's items. */
    .row {
        display: contents;
    }
    .track,
    .share,
    .more {
        box-sizing: border-box;
        height: var(--row-height);
        line-height: var(--row-height);
    }
    .track,
    .share {
        overflow: hidden;
    }
    .name,
    .votes,
    .share {
        font: 500 14px/var(--row-height) var(--mono);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
    }
    .share {
        text-align: right;
        font-size: 16px;
        font-weight: 700;
    }
    /* The fill sits behind the labels: the name on the left, cut short with an ellipsis when it
       would run into the vote count, which keeps the right end of the track. */
    .track {
        position: relative;
        display: flex;
        align-items: center;
        gap: 0.5em;
        padding: 0 0.25em;
        min-width: min(200px, 50vw);
        border-radius: 5px;
        background: var(--no-data);
    }
    .bar {
        position: absolute;
        inset: 0 auto 0 0;
        border-radius: 5px;
    }
    .name {
        position: relative;
        flex: 0 1 auto;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .votes {
        position: relative;
        flex: none;
        margin-left: auto;
    }
    /* In light mode the labels get a white outline, drawn under the fill so the letters keep
       their weight. */
    :global(:root:not([data-theme="dark"])) :is(.name, .votes) {
        -webkit-text-stroke: 3px rgba(255, 255, 255, 0.75);
        paint-order: stroke fill;
    }
    /* "Show more" takes the place of a bar row, across both columns. */
    .more {
        grid-column: 1 / -1;
    }
    .more button {
        background: none;
        border: 0;
        padding: 0;
        cursor: pointer;
        color: var(--muted);
        font: 500 12.5px/var(--row-height) var(--mono);
        text-decoration: underline;
        text-underline-offset: 2px;
    }
    .more button:hover {
        color: var(--ink);
    }
</style>
