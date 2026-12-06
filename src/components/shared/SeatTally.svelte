<!-- Big seat counts for each party and the seat bar. -->
<script lang="ts">
    import type { SeatTally } from "../../lib/summaries.ts";

    interface Props {
        tally: SeatTally;
        /** What the seats are called in the bar's description: "seats", "governors", "electoral votes". */
        seatNoun: string;
    }

    let { tally, seatNoun }: Props = $props();
</script>

<section class="seat-tally" aria-live="polite">
    <div class="tally-numbers">
        <div class="party-count democratic">
            <span class="party-label">
                {tally.labels?.democratic ?? "Democrats"}
            </span><b>{tally.democratic}</b>
        </div>
        <div class="tally-caption">
            <div>{tally.caption}</div>
            <!-- barNote is trusted HTML built in summaries.ts, never from data -->
            {#if tally.barNote}<div class="bar-note">{@html tally.barNote}</div>{/if}
            <div>{tally.threshold}</div>
        </div>
        <div class="party-count republican">
            <span class="party-label">
                {tally.labels?.republican ?? "Republicans"}
            </span><b>
                {tally.republican}
            </b>
        </div>
    </div>
    <div
        class="seat-bar"
        role="img"
        aria-label={tally.independent
            ? `${tally.democratic} Democratic, ${tally.independent} independent and ${tally.republican} Republican ${seatNoun}`
            : `${tally.democratic} Democratic and ${tally.republican} Republican ${seatNoun}`}
    >
        {#each tally.segments as segment, i (i)}
            <i
                style:width="{(100 * segment.seats) / tally.total}%"
                style:background={segment.color}
            ></i>
        {/each}
        {#if tally.showsMajority}<span class="majority-marker"></span>{/if}
    </div>
</section>

<style>
    /* the one loud element */
    .seat-tally {
        padding: 22px 0 26px;
        border-top: 1px solid var(--hairline);
    }
    .tally-numbers {
        display: grid;
        grid-template-columns: 1fr auto 1fr;
        align-items: end;
        gap: 12px;
    }
    .party-count {
        display: flex;
        flex-direction: column;
    }
    .party-count.republican {
        align-items: flex-end;
        text-align: right;
    }
    .party-label {
        font-weight: 700;
        font-size: 15px;

    }
    @media (max-width: 560px) {
        .party-label {
            font-variation-settings: "wdth" 80;
        }
    }
    .party-count b {
        font-weight: 800;
        font-size: clamp(38px, 5vw, 56px);
        line-height: 0.95;
        letter-spacing: -0.03em;
        font-variant-numeric: tabular-nums;
        font-variation-settings: "wdth" 80;
    }
    .democratic b,
    .democratic .party-label {
        color: var(--democratic-text);
    }
    .republican b,
    .republican .party-label {
        color: var(--republican-text);
    }
    .tally-caption {
        font: 500 13px var(--mono);
        color: var(--muted);
        text-align: center;
        text-wrap: balance;
        padding-bottom: 6px;
    }
    /* barNote is {@html}, so its elements need :global to be reached */
    /* An empty inline-block's baseline is its bottom edge, so each box sits on the text's baseline.
       The swatches are joined without whitespace in summaries.ts, so margin alone sets the gap. */
    .bar-note :global(.swatch) {
        display: inline-block;
        /* cap height, so the boxes span baseline to top of capitals; 0.73em is JetBrains Mono's */
        width: 0.73em;
        height: 0.73em;
        width: 1cap;
        height: 1cap;
        vertical-align: baseline;
    }
    .bar-note :global(.swatch + .swatch) {
        margin-left: 2px;
    }
    .seat-bar {
        position: relative;
        display: flex;
        height: 30px;
        margin-top: 12px;
        background: var(--no-data);
    }
    .seat-bar i {
        display: block;
        height: 100%;
    }
    .majority-marker {
        position: absolute;
        left: 50%;
        top: -8px;
        bottom: -8px;
        width: 2px;
        margin-left: -1px;
        background: var(--ink);
    }
    @media (max-width: 560px) {
        .tally-caption {
            font-size: 11px;
        }
    }
</style>
