<!--
    Key for the "Size of lead" county map: which colour is which party's lead, and circles for round
    vote counts drawn at the map's current scale.
-->
<script lang="ts">
    import { MARGIN_PALETTE, type Side } from "../../lib/colors.ts";
    import { formatVotes } from "../../lib/margins.ts";

    interface Props {
        /** Sides with a circle on the map. */
        sides: Side[];
        /** Round vote counts and their circle radius on screen, in pixels. */
        sizes: { votes: number; radius: number }[];
        /** Colour keys in place of one per side (the comparison page's gains and losses). */
        keys?: { color: string; label: string }[];
        /** What the size key's vote counts are. */
        sizeLabel?: string;
    }

    let { sides, sizes, keys, sizeLabel = "votes ahead" }: Props = $props();

    const names: Record<Side, string> = {
        D: "Democratic lead",
        R: "Republican lead",
        I: "Independent lead",
    };
</script>

<div class="legend">
    {#each keys ?? sides.map( (side) => ({ color: MARGIN_PALETTE[side][2], label: names[side] }) ) as key (key.label)}
        <div class="key">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <circle
                    cx="8"
                    cy="8"
                    r="7"
                    fill={key.color}
                    fill-opacity="0.28"
                    stroke={key.color}
                    stroke-width="1.5"
                />
            </svg>{key.label}
        </div>
    {/each}
    {#if sizes.length}
        {@const big = Math.max(sizes[0]?.radius ?? 0, 4)}
        <div class="key">
            <svg
                width={2 * big + 70}
                height={2 * big + 8}
                viewBox="0 -6 {2 * big + 70} {2 * big + 8}"
                aria-hidden="true"
            >
                {#each sizes as size (size.votes)}
                    {@const r = Math.max(size.radius, 1)}
                    {@const top = 2 * big + 1 - 2 * r}
                    <circle
                        cx={big + 1}
                        cy={top + r}
                        {r}
                        fill="none"
                        stroke="var(--muted)"
                        stroke-width="1"
                    />
                    <line
                        x1={big + 1}
                        x2={2 * big + 8}
                        y1={top}
                        y2={top}
                        stroke="var(--muted)"
                        stroke-width="0.5"
                        stroke-dasharray="2 2"
                    />
                    <text x={2 * big + 11} y={top + 4}>
                        {formatVotes(size.votes)}
                    </text>
                {/each}
            </svg>
            <span>{sizeLabel}</span>
        </div>
    {/if}
</div>

<style>
    .legend {
        display: flex;
        flex-wrap: wrap;
        gap: 12px 28px;
        align-items: center;
        padding: 16px 0 4px;
        font-size: 13px;
        color: var(--muted);
    }
    .key {
        display: flex;
        align-items: center;
        gap: 8px;
    }
    text {
        font: 400 11px var(--mono);
        fill: var(--muted);
    }
    svg {
        display: block;
        flex: none;
    }
</style>
