<!-- Diverging margin ramp (Democratic left, unless given another axis), plus optional Independent, uncontested and flipped-seat keys. The four bands and the keys beside them pick out their seats on the map. -->
<script lang="ts">
    import { onMount } from "svelte";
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
    import type { LegendHighlight } from "../../lib/legend-highlight.svelte.ts";
    import type { LegendKey } from "../../lib/legend-keys.ts";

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
        /** What the legend picks out on its map; needed with the four bands. */
        highlight?: LegendHighlight;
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
        highlight,
    }: Props = $props();

    const ends = $derived(axis ?? PARTY_AXIS);
    const independentOnAxis = $derived(
        ends.left.side === "I" || ends.right.side === "I",
    );

    /** A side's four bands, narrowest first, with what each is called. */
    function bands(side: Side): { key: LegendKey; label: string }[] {
        const names = [
            `${side} by under 1`,
            `${side}+1 to ${side}+5`,
            `${side}+5 to ${side}+15`,
            `${side}+15 or more`,
        ];
        return MARGIN_PALETTE[side].map((key, i) => ({
            key,
            label: names[i]!,
        }));
    }
    const ramp = [...bands("D").reverse(), ...bands("R")];
    const independentBands = bands("I");

    /** The keys that can be picked out. */
    const keys = $derived<LegendKey[]>([
        ...(continuous ? [] : ramp.map(({ key }) => key)),
        ...(!continuous && showIndependent
            ? independentBands.map(({ key }) => key)
            : []),
        ...(showUncontested ? (["uncontested"] as const) : []),
        ...(showFlipped ? (["flipped"] as const) : []),
    ]);
    $effect(() => highlight?.keepOnly(keys));
    onMount(() => () => highlight?.clear());

    /** What makes a button pick out a key: the mouse over it, or a click, which holds it. */
    function keyButton(key: LegendKey) {
        return {
            type: "button",
            "aria-pressed": highlight?.pinned === key,
            onpointerenter(event: PointerEvent) {
                // A tap is only a click: it would leave the key hovered.
                if (highlight && event.pointerType !== "touch") {
                    highlight.hovered = key;
                }
            },
            onpointerleave() {
                if (highlight) highlight.hovered = null;
            },
            onclick() {
                highlight?.toggle(key);
            },
        } as const;
    }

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
                {#each ramp as { key, label } (key)}
                    <button
                        {...keyButton(key)}
                        class="band"
                        class:active={highlight?.active === key}
                        style:background={key}
                        aria-label={label}
                    ></button>
                {/each}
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
                    {#each independentBands as { key, label } (key)}
                        <button
                            {...keyButton(key)}
                            class="band"
                            class:active={highlight?.active === key}
                            style:background={key}
                            aria-label={label}
                        ></button>
                    {/each}
                </span>Independent
            </div>
        {/if}
    {/if}
    {#if showUncontested}
        <button
            {...keyButton("uncontested")}
            class="legend-key"
            class:active={highlight?.active === "uncontested"}
        >
            <span class="swatches">
                <i style:background={UNCONTESTED_COLORS.D}></i><i
                    style:background={UNCONTESTED_COLORS.R}
                ></i>
            </span>Uncontested by other party
        </button>
    {/if}
    {#if showFlipped}
        <button
            {...keyButton("flipped")}
            class="legend-key"
            class:active={highlight?.active === "flipped"}
        >
            <span class="swatches">
                {#each ["D", "R"] as const as side (side)}<i
                        class="striped"
                        style:--fill={MARGIN_PALETTE[side][2]}
                        style:--stripe={FLIP_STRIPE_PALETTE[side][2]}
                    ></i>{/each}
            </span>{flippedLabel}
        </button>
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
    button {
        padding: 0;
        border: 0;
        background: none;
        font: inherit;
        color: inherit;
        text-align: left;
        cursor: pointer;
    }
    .band {
        position: relative;
        height: 14px;
        display: block;
    }
    /* Reaches above and below the band, which is thin for a fingertip. */
    .band::after {
        content: "";
        position: absolute;
        inset: -10px 0;
    }
    button.active {
        outline: 2px solid var(--ink);
    }
    .band.active {
        z-index: 1;
    }
    .legend-key.active {
        outline-offset: 4px;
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
    .swatches .band {
        width: 18px;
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
