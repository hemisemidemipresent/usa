<!--
    The key under a region hexmap: a small county map of the state, each county shaded by its
    region, beside the regions' names. The region under the pointer, on the hexmap or here, stands
    out on both the small map and the list.
-->
<script lang="ts">
    import { oklchToHex } from "../../lib/colors.ts";
    import { boundsOfPaths, viewBoxAround } from "../../lib/geometry.ts";
    import type { CountyShapes, RegionMap } from "../../lib/types.ts";

    interface Props {
        counties: CountyShapes;
        map: RegionMap;
        /** The region under the pointer on the hexmap, if any. */
        highlighted: string | null;
    }

    let { counties, map, highlighted }: Props = $props();

    /** The region under the pointer on this key. */
    let hovered: string | null = $state(null);
    const active = $derived(hovered ?? highlighted);

    const regions = $derived(Object.entries(map.regions));
    /**
     * Muted colours a step apart around the hue circle, so they read as places, not as the
     * parties' reds and blues, and stand out on light and dark pages alike.
     */
    const colours = $derived(
        Object.fromEntries(
            regions.map(([id], i) => [
                id,
                oklchToHex([
                    i % 2 ? 0.62 : 0.74,
                    0.075,
                    (i * 2 * Math.PI * 0.618 + 1.2) % (2 * Math.PI),
                ]),
            ]),
        ),
    );
    const regionOf = $derived(
        new Map(
            regions.flatMap(([id, region]) =>
                region.counties.map((code) => [code, id] as const),
            ),
        ),
    );
    const viewBox = $derived(
        viewBoxAround(
            boundsOfPaths(Object.values(counties.counties).map((c) => c.path)),
            4,
        ),
    );
</script>

<figure class="region-key">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <svg
        {viewBox}
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="Which counties make up each region"
        onpointerleave={() => (hovered = null)}
    >
        <g data-county-shapes>
            {#each Object.entries(counties.counties) as [code, county] (code)}
                {@const region = regionOf.get(code) ?? null}
                {@const fill = region ? colours[region] : "var(--no-data)"}
                <path
                    data-code={code}
                    d={county.path}
                    {fill}
                    stroke={fill}
                    stroke-width="0.8"
                    stroke-linejoin="round"
                    opacity={active && region !== active ? 0.28 : 1}
                    onpointerenter={() => (hovered = region)}
                />
            {/each}
        </g>
    </svg>
    <figcaption>
        <ul>
            {#each regions as [id, region] (id)}
                <li
                    class:active={active === id}
                    class:dimmed={active !== null && active !== id}
                    onpointerenter={() => (hovered = id)}
                    onpointerleave={() => (hovered = null)}
                >
                    <span class="swatch" style:background={colours[id]}></span>
                    {region.name}
                    <span class="count">{region.counties.length}</span>
                </li>
            {/each}
        </ul>
    </figcaption>
</figure>

<style>
    .region-key {
        display: flex;
        flex-direction: column;
        gap: 8px;
        margin: 0;
    }
    svg {
        width: 150px;
        height: auto;
        display: block;
        flex: none;
    }
    path {
        transition: opacity 0.12s;
    }
    ul {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 1px;
        /* Monospace, so a name turning bold does not push the rest of its line along. */
        font: 400 12px var(--mono);
    }
    li {
        display: flex;
        align-items: center;
        gap: 7px;
        transition: opacity 0.12s;
    }
    li.active {
        font-weight: 700;
    }
    li.dimmed {
        opacity: 0.45;
    }
    .swatch {
        width: 12px;
        height: 12px;
        flex: none;
    }
    .count {
        font-weight: 400;
        color: var(--muted);
    }
    .count::before {
        content: "· ";
    }
    .count::after {
        content: " counties";
    }
</style>
