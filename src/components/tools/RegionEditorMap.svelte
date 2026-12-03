<!--
    The region editor's map, in one of three views:
    - counties: the state's counties, filled by region; press and drag to give them to the
      selected region (drag with the right button to take them out of any region).
    - cells: the hexagons, core cells in their region's colour and buffer cells striped with the
      colours of the regions that may take them; press and drag to paint them.
    - preview: the regions as laid out for one race.
    County borders show faintly over the hexagons, and the hexagons faintly over the counties.
-->
<script lang="ts">
    import { boundsOfPaths, viewBoxAround } from "../../lib/geometry.ts";
    import { polygonsToPath, type HexCell } from "../../lib/hex-lattice.ts";
    import type { CellPaint } from "../../lib/region-editor.ts";
    import type { CountyShapes, RegionMap } from "../../lib/types.ts";

    interface Props {
        view: "counties" | "cells" | "preview";
        counties: CountyShapes["counties"];
        countyRegion: Record<string, string>;
        cells: HexCell[];
        paint: CellPaint[];
        /** Region names and colours, by id. */
        names: Record<string, string>;
        colours: Record<string, string>;
        /** The laid-out regions, keyed by region id (preview only). */
        preview: RegionMap | null;
        /** Each region's core cells as one path, by id, to highlight in the preview; null for none. */
        cores: Record<string, string> | null;
        /** Hexagons to outline (a region's core, when in pieces); `stray` ones apart from its main piece. */
        highlight: { key: string; path: string; stray: boolean }[] | null;
        onPaintStart: () => void;
        onPaintCounty: (county: string, erase: boolean) => void;
        onPaintCell: (index: number, erase: boolean) => void;
    }

    let {
        view,
        counties,
        countyRegion,
        cells,
        paint,
        names,
        colours,
        preview,
        cores,
        highlight,
        onPaintStart,
        onPaintCounty,
        onPaintCell,
    }: Props = $props();

    const cellPaths = $derived(
        cells.map((cell) => polygonsToPath(cell.polygons)),
    );
    const viewBox = $derived(
        viewBoxAround(
            boundsOfPaths(Object.values(counties).map((c) => c.path)),
            12,
        ),
    );
    /** Buffer stripes: one pattern per set of regions sharing buffer cells. */
    const patterns = $derived.by(() => {
        const sets = new Map<string, string[]>();
        for (const p of paint) {
            if (p.buffer.length < 2) continue;
            sets.set(patternId(p.buffer), p.buffer);
        }
        return [...sets];
    });
    function patternId(regions: string[]) {
        return `buffer-${[...regions].sort().join("-")}`;
    }
    function cellFill(p: CellPaint | undefined): string {
        if (!p) return "var(--panel)";
        if (p.core) return colours[p.core] ?? "#999";
        if (p.buffer.length === 1)
            return colours[p.buffer[0] as string] ?? "#999";
        if (p.buffer.length) return `url(#${patternId(p.buffer)})`;
        return "var(--panel)";
    }

    let painting: "brush" | "erase" | null = null;

    /** The county or cell under the pointer, looking through outlines and labels. */
    function targetAt(
        event: PointerEvent,
    ): { county: string } | { cell: number } | null {
        for (const element of document.elementsFromPoint(
            event.clientX,
            event.clientY,
        )) {
            if (!(element instanceof SVGElement)) continue;
            if (view === "counties" && element.dataset.county)
                return { county: element.dataset.county };
            if (view === "cells" && element.dataset.cell !== undefined)
                return { cell: Number(element.dataset.cell) };
        }
        return null;
    }

    function apply(event: PointerEvent) {
        const target = targetAt(event);
        if (!target) return;
        const erase = painting === "erase";
        if ("county" in target) onPaintCounty(target.county, erase);
        else onPaintCell(target.cell, erase);
    }

    function start(event: PointerEvent) {
        if (view === "preview" || !targetAt(event)) return;
        event.preventDefault();
        painting = event.button === 2 ? "erase" : "brush";
        onPaintStart();
        apply(event);
    }

    function move(event: PointerEvent) {
        if (painting) apply(event);
    }
</script>

<svelte:window onpointerup={() => (painting = null)} />

<svg
    {viewBox}
    xmlns="http://www.w3.org/2000/svg"
    role="application"
    aria-label={view === "counties"
        ? "Counties: press and drag to give them to the selected region"
        : view === "cells"
          ? "Hexagons: press and drag to paint them"
          : "Preview of the regions for the chosen race"}
    class:painting={view !== "preview"}
    onpointerdown={start}
    oncontextmenu={(event) => event.preventDefault()}
    onpointermove={move}
>
    <defs>
        {#each patterns as [id, regions] (id)}
            <pattern
                {id}
                width={5 * regions.length}
                height="10"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
            >
                {#each regions as region, i (region)}
                    <rect
                        x={5 * i}
                        y="0"
                        width="5"
                        height="10"
                        fill={colours[region] ?? "#999"}
                    />
                {/each}
            </pattern>
        {/each}
    </defs>

    {#if view === "counties"}
        {#each Object.entries(counties) as [code, county] (code)}
            {@const region = countyRegion[code]}
            <path
                data-county={code}
                d={county.path}
                fill={region ? (colours[region] ?? "#999") : "var(--panel)"}
                class="county"
                class:unassigned={!region}
            >
                <title>
                    {county.name}{region
                        ? ` · ${names[region] ?? region}`
                        : " · no region"}
                </title>
            </path>
        {/each}
        {#each cellPaths as path, index (index)}
            <path class="grid-line" d={path} />
        {/each}
    {:else if view === "cells"}
        {#each cells as cell, index (`${cell.q},${cell.r}`)}
            {@const p = paint[index]}
            <path
                data-cell={index}
                d={cellPaths[index]}
                fill={cellFill(p)}
                class="cell"
                class:unassigned={!p?.core && !p?.buffer.length}
            >
                <title>
                    {p?.core
                        ? `Core: ${names[p.core] ?? p.core}`
                        : p?.buffer.length
                          ? `Buffer: ${p.buffer.map((r) => names[r] ?? r).join(", ")}`
                          : "Unassigned"}
                </title>
            </path>
        {/each}
        {#each Object.entries(counties) as [code, county] (code)}
            <path class="county-line" d={county.path} />
        {/each}
    {:else if preview}
        {#each Object.entries(preview.regions) as [id, region] (id)}
            <path
                d={region.path}
                fill={colours[id] ?? "#999"}
                class="region"
                class:faded={cores}
            />
        {/each}
        {#if cores}
            {#each Object.entries(cores) as [id, path] (id)}
                <path d={path} fill={colours[id] ?? "#999"} class="core" />
            {/each}
        {/if}
        {#each Object.entries(preview.regions) as [id, region] (id)}
            <text x={region.labelPoint[0]} y={region.labelPoint[1]}>
                {region.name}
            </text>
        {/each}
    {/if}
    {#if highlight}
        <!-- Strays last, so their outline shows over the main piece's. -->
        {#each [...highlight].sort((a, b) => Number(a.stray) - Number(b.stray)) as cell (cell.key)}
            <path d={cell.path} class="highlight" class:stray={cell.stray} />
        {/each}
    {/if}
</svg>

<style>
    svg {
        width: 100%;
        height: auto;
        display: block;
        touch-action: none;
        user-select: none;
    }
    svg.painting {
        cursor: crosshair;
    }
    .county {
        stroke: var(--page);
        stroke-width: 0.8;
        stroke-linejoin: round;
    }
    .cell {
        stroke: var(--page);
        stroke-width: 0.8;
        stroke-linejoin: round;
    }
    .unassigned {
        stroke: var(--muted);
        stroke-dasharray: 2 2;
    }
    .grid-line {
        fill: none;
        stroke: var(--ink);
        stroke-width: 0.5;
        opacity: 0.25;
        pointer-events: none;
    }
    .county-line {
        fill: none;
        stroke: var(--ink);
        stroke-width: 0.6;
        opacity: 0.3;
        pointer-events: none;
    }
    .region {
        stroke: var(--page);
        stroke-width: 2;
        stroke-linejoin: round;
    }
    .region.faded {
        fill-opacity: 0.4;
    }
    .highlight {
        fill: none;
        stroke: var(--ink);
        stroke-width: 1.4;
        stroke-linejoin: round;
        pointer-events: none;
    }
    .highlight.stray {
        stroke: var(--republican-text);
        stroke-width: 3;
        fill: var(--republican-text);
        fill-opacity: 0.25;
    }
    .core {
        stroke: var(--ink);
        stroke-width: 1.2;
        stroke-dasharray: 4 3;
        stroke-linejoin: round;
        pointer-events: none;
    }
    text {
        font: 600 13px var(--mono);
        text-anchor: middle;
        dominant-baseline: central;
        fill: #111;
        paint-order: stroke;
        stroke: #fff;
        stroke-width: 3px;
        pointer-events: none;
    }
</style>
