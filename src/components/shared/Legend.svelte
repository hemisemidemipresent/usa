<!-- Diverging margin ramp (Democratic left, unless given another axis), plus optional Independent, uncontested and flipped-seat keys. -->
<script lang="ts">
    import {
        FLIP_STRIPE_PALETTE,
        MARGIN_PALETTE,
        UNCONTESTED_COLORS,
    } from "../../lib/colors.ts";

    import {
        CONTINUOUS_MARGIN_MAX,
        PARTY_AXIS,
        type MarginAxis,
        type MarginScale,
    } from "../../lib/margins.ts";
    import { siteMarginScale } from "../../lib/site-margin-scale.ts";
    import type { Side } from "../../lib/colors.ts";

    interface Props {
        showIndependent?: boolean;
        showUncontested?: boolean;
        /** Show the stripes that mark flipped seats. */
        showFlipped?: boolean;
        /** What the stripes mark. */
        flippedLabel?: string;
        /** Show the continuous scale (palest at 0, heaviest at +60) instead of the four bands. */
        continuous?: boolean;
        /** The major party Independents ran against, which the continuous scale may colour them by. */
        opponent?: "D" | "R";
        /**
         * The continuous bar's ends, if not the two parties. One with an Independent end replaces
         * the separate Independent key.
         */
        axis?: MarginAxis | null;
        /** The margin the continuous bar's ends stand for, if not CONTINUOUS_MARGIN_MAX. */
        maxMargin?: number;
    }

    let {
        showIndependent = false,
        showUncontested = false,
        showFlipped = false,
        flippedLabel = "Flipped seat",
        continuous = false,
        opponent = "R",
        axis = null,
        maxMargin = CONTINUOUS_MARGIN_MAX,
    }: Props = $props();

    const ends = $derived(axis ?? PARTY_AXIS);
    const independentOnAxis = $derived(
        ends.left.side === "I" || ends.right.side === "I",
    );

    const ramp = [...MARGIN_PALETTE.D].reverse().concat(MARGIN_PALETTE.R);
    const ticks = ["D+15", "D+5", "D+1", "0", "R+1", "R+5", "R+15"];

    type Theme = Parameters<MarginScale>[2];
    /** Enough steps to follow a colormap's bends, not just the site's even ramp. */
    const STEPS = 60;
    /** Colours for one side, from margin 0 up to the scale's maximum, in one theme. */
    function sideStops(side: Side, theme: Theme): string[] {
        return Array.from({ length: STEPS + 1 }, (_, i) =>
            siteMarginScale(
                (CONTINUOUS_MARGIN_MAX * i) / STEPS,
                side,
                theme,
                opponent,
            ),
        );
    }
    /** The diverging gradient, from the left end's colours to the right's, for one theme. */
    function marginGradient(theme: Theme): string {
        return `linear-gradient(to right, ${[
            ...sideStops(ends.left.side, theme)
                .reverse()
                .map((c, i) => `${c} ${(i / STEPS) * 50}%`),
            ...sideStops(ends.right.side, theme).map(
                (c, i) => `${c} ${50 + (i / STEPS) * 50}%`,
            ),
        ].join(", ")})`;
    }
    function independentGradient(theme: Theme): string {
        return `linear-gradient(to right, ${sideStops("I", theme).join(", ")})`;
    }
    const continuousTicks = $derived([
        `${ends.left.letter}+${maxMargin}`,
        `${ends.left.letter}+${maxMargin / 2}`,
        "0",
        `${ends.right.letter}+${maxMargin / 2}`,
        `${ends.right.letter}+${maxMargin}`,
    ]);
</script>

<div class="legend">
    {#if continuous}
        <div class="continuous">
            <div
                class="continuous-bar"
                style:--ramp-light={marginGradient("light")}
                style:--ramp-dark={marginGradient("dark")}
            ></div>
            <div class="continuous-ticks">
                {#each continuousTicks as tick, i (i)}<span>{tick}</span>{/each}
            </div>
            <div class="continuous-captions">
                <span>{ends.left.label}</span><span>{ends.right.label}</span>
            </div>
        </div>
        {#if showIndependent && !independentOnAxis}
            <div class="legend-key">
                <span
                    class="independent-ramp"
                    style:--ramp-light={independentGradient("light")}
                    style:--ramp-dark={independentGradient("dark")}
                ></span>Independent
            </div>
        {/if}
    {:else}
        <div>
            <div class="ramp">
                {#each ramp as color, i (i)}<i style:background={color}
                    ></i>{/each}
                {#each ticks as tick, i (tick)}<span
                        class="ramp-tick"
                        style:grid-column={i + 2}
                    >
                        {tick}
                    </span>{/each}
                <span class="ramp-caption" style:grid-column="1/5">
                    Democratic
                </span><span
                    class="ramp-caption"
                    style:grid-column="5/9"
                    style:text-align="right"
                >
                    Republican
                </span>
            </div>
        </div>
        {#if showIndependent}
            <div class="legend-key">
                <span class="swatches">
                    {#each MARGIN_PALETTE.I as color (color)}<i
                            style:background={color}
                        ></i>{/each}
                </span>Independent
            </div>
        {/if}
    {/if}
    {#if showUncontested}
        <div class="legend-key">
            <span class="swatches">
                <i style:background={UNCONTESTED_COLORS.D}></i><i
                    style:background={UNCONTESTED_COLORS.R}
                ></i>
            </span>Uncontested by other party
        </div>
    {/if}
    {#if showFlipped}
        <div class="legend-key">
            <span class="swatches">
                {#each ["D", "R"] as const as side (side)}<i
                        class="striped"
                        style:--fill={MARGIN_PALETTE[side][2]}
                        style:--stripe={FLIP_STRIPE_PALETTE[side][2]}
                    ></i>{/each}
            </span>{flippedLabel}
        </div>
    {/if}
</div>

<style>
    .legend {
        display: flex;
        flex-wrap: wrap;
        gap: 18px 34px;
        align-items: flex-start;
        padding: 16px 0 4px;
        font-size: 13px;
        color: var(--muted);
    }
    .ramp {
        display: grid;
        grid-template-columns: repeat(8, 34px);
        row-gap: 4px;
    }
    .ramp i {
        height: 14px;
        display: block;
    }
    .ramp-tick {
        grid-row: 2;
        font: 400 11px var(--thin-mono);
        text-align: center;
        white-space: nowrap;
        transform: translateX(-50%);
    }
    .ramp-caption {
        grid-row: 3;
        font-size: 12px;
    }
    .continuous {
        width: 272px;
    }
    .continuous-bar {
        height: 14px;
    }
    .continuous-bar,
    .independent-ramp {
        background: var(--ramp-light);
    }
    :global(:root[data-theme="dark"]) .continuous-bar,
    :global(:root[data-theme="dark"]) .independent-ramp {
        background: var(--ramp-dark);
    }
    .continuous-ticks {
        display: flex;
        justify-content: space-between;
        margin-top: 4px;
        font: 400 11px var(--thin-mono);
    }
    .continuous-ticks span {
        width: 0;
        display: flex;
        justify-content: center;
        white-space: nowrap;
    }
    .continuous-captions {
        display: flex;
        justify-content: space-between;
        margin-top: 4px;
        font-size: 12px;
    }
    .independent-ramp {
        width: 72px;
        height: 14px;
        display: block;
    }
    .legend-key {
        display: flex;
        align-items: center;
        gap: 8px;
    }
    .swatches {
        display: inline-flex;
    }
    .swatches i {
        width: 18px;
        height: 14px;
        display: block;
    }
    .swatches .striped {
        width: 24px;
        background: repeating-linear-gradient(
            -45deg,
            var(--stripe) 0 3.5px,
            var(--fill) 3.5px 7px
        );
    }
    @media (max-width: 560px) {
        .ramp {
            grid-template-columns: repeat(8, 30px);
        }
        .continuous {
            width: 240px;
        }
    }
</style>
