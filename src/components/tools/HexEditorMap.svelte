<!--
    The editor's map: one path per hexagon cell, filled by its district, with each district's
    merged outline and number on top, and optionally the source year's districts as dashed lines.
    Press and drag (mouse, pen or touch) to paint cells with the current brush; drag with the
    right button to unassign them. Drag a district's
    number to move its label; double-click a number to put it back in its automatic place.
-->
<script lang="ts">
    import { boundsOfPaths, viewBoxAround } from "../../lib/geometry.ts";
    import {
        polygonsToPath,
        type HexCell,
        type Point,
    } from "../../lib/hex-lattice.ts";
    import type { HexDistrictShape } from "../../lib/types.ts";

    interface Props {
        cells: HexCell[];
        assignment: (string | null)[];
        colours: Record<string, string>;
        /** The edited districts, merged, for outlines and labels. */
        districts: Record<string, HexDistrictShape>;
        /** The source year's districts, drawn dashed for reference, or null to hide them. */
        reference: Record<string, { path: string }> | null;
        /** Districts whose labels were moved by hand. */
        movedLabels: Set<string>;
        /** Labels typed in for districts; the others show their number. */
        names: Record<string, string>;
        onPaintStart: () => void;
        /** Paint a cell with the brush, or unassign it (a right-button drag). */
        onPaint: (index: number, erase: boolean) => void;
        onLabelMoveStart: () => void;
        onLabelMove: (district: string, point: Point) => void;
        onLabelReset: (district: string) => void;
    }

    let {
        cells,
        assignment,
        colours,
        districts,
        reference,
        movedLabels,
        names,
        onPaintStart,
        onPaint,
        onLabelMoveStart,
        onLabelMove,
        onLabelReset,
    }: Props = $props();

    const cellPaths = $derived(
        cells.map((cell) => polygonsToPath(cell.polygons)),
    );
    const viewBox = $derived(viewBoxAround(boundsOfPaths(cellPaths), 12));
    /** Whether a paint stroke is under way, and whether it unassigns (right button). */
    let painting: "brush" | "erase" | null = null;
    let svg: SVGSVGElement | undefined = $state();
    /** The label being dragged, and where in it the pointer took hold. */
    let dragging: { district: string; offset: Point } | null = null;

    /** The cell under the pointer, looking through labels and outlines. */
    function cellAt(event: PointerEvent): number | null {
        const element = document
            .elementsFromPoint(event.clientX, event.clientY)
            .find(
                (e) => e instanceof SVGElement && e.dataset.cell !== undefined,
            );
        return element instanceof SVGElement
            ? Number(element.dataset.cell)
            : null;
    }

    /** A pointer position in the map's own coordinates. */
    function mapPoint(event: PointerEvent): Point | null {
        const matrix = svg?.getScreenCTM();
        if (!svg || !matrix) return null;
        const point = new DOMPoint(
            event.clientX,
            event.clientY,
        ).matrixTransform(matrix.inverse());
        return [point.x, point.y];
    }

    function startLabel(event: PointerEvent, district: string) {
        // A right-button press on a label unassigns the cell beneath it instead.
        if (event.button === 2) return;
        const at = mapPoint(event);
        const label = districts[district]?.labelPoint;
        if (!at || !label) return;
        event.preventDefault();
        event.stopPropagation();
        (event.currentTarget as Element).setPointerCapture(event.pointerId);
        dragging = { district, offset: [label[0] - at[0], label[1] - at[1]] };
        onLabelMoveStart();
    }

    function moveLabel(event: PointerEvent) {
        if (!dragging) return;
        const at = mapPoint(event);
        if (!at) return;
        onLabelMove(dragging.district, [
            Math.round((at[0] + dragging.offset[0]) * 10) / 10,
            Math.round((at[1] + dragging.offset[1]) * 10) / 10,
        ]);
    }

    function start(event: PointerEvent) {
        const index = cellAt(event);
        if (index === null) return;
        event.preventDefault();
        painting = event.button === 2 ? "erase" : "brush";
        onPaintStart();
        onPaint(index, painting === "erase");
    }

    function move(event: PointerEvent) {
        if (!painting) return;
        const index = cellAt(event);
        if (index !== null) onPaint(index, painting === "erase");
    }
</script>

<svelte:window
    onpointerup={() => {
        painting = null;
        dragging = null;
    }}
/>

<svg
    bind:this={svg}
    {viewBox}
    xmlns="http://www.w3.org/2000/svg"
    role="application"
    aria-label="Hexagon cells: press and drag to paint them with the selected district"
    onpointerdown={start}
    oncontextmenu={(event) => event.preventDefault()}
    onpointermove={move}
>
    {#each cells as cell, index (`${cell.q},${cell.r}`)}
        {@const district = assignment[index]}
        <path
            data-cell={index}
            d={cellPaths[index]}
            fill={district ? (colours[district] ?? "#999") : "var(--panel)"}
            stroke="var(--page)"
            stroke-width="0.6"
            class:unassigned={!district}
        />
    {/each}
    {#if reference}
        {#each Object.entries(reference) as [name, shape] (name)}
            <path class="reference" d={shape.path} />
        {/each}
    {/if}
    {#each Object.entries(districts) as [name, shape] (name)}
        <path class="outline" d={shape.path} />
    {/each}
    {#each Object.entries(districts) as [name, shape] (name)}
        <text
            x={shape.labelPoint[0]}
            y={shape.labelPoint[1]}
            class:moved={movedLabels.has(name)}
            role="button"
            tabindex="-1"
            aria-label="District {name} label: drag to move, double-click to reset"
            onpointerdown={(event) => startLabel(event, name)}
            onpointermove={moveLabel}
            onpointerup={() => (dragging = null)}
            ondblclick={() => onLabelReset(name)}
        >
            {names[name] ?? name}
        </text>
    {/each}
</svg>

<style>
    svg {
        width: 100%;
        height: auto;
        display: block;
        touch-action: none;
        user-select: none;
        cursor: crosshair;
    }
    .unassigned {
        stroke: var(--muted);
        stroke-dasharray: 2 2;
    }
    .reference {
        fill: none;
        stroke: var(--ink);
        stroke-width: 1;
        stroke-dasharray: 4 3;
        opacity: 0.55;
        pointer-events: none;
    }
    .outline {
        fill: none;
        stroke: var(--ink);
        stroke-width: 1.8;
        stroke-linejoin: round;
        pointer-events: none;
    }
    text {
        font: 600 11px var(--mono);
        text-anchor: middle;
        dominant-baseline: central;
        fill: #111;
        paint-order: stroke;
        stroke: #fff;
        stroke-width: 3px;
        cursor: grab;
    }
    text:active {
        cursor: grabbing;
    }
    text.moved {
        text-decoration: underline;
    }
</style>
