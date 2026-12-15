<!--
    The comparison pages' hover box: it follows the pointer and stays on screen, its top border in
    the colour given.
-->
<script lang="ts">
    import type { Snippet } from "svelte";

    interface Props {
        /** Where the pointer is on screen; null hides the box. */
        point: { x: number; y: number } | null;
        /** The top border's colour. */
        accent: string;
        children: Snippet;
    }

    let { point, accent, children }: Props = $props();
    let box: HTMLDivElement;

    // Place the box after its content has rendered, so its size is known.
    $effect(() => {
        if (!point || !box) return;
        const padding = 14;
        let x = point.x + padding;
        let y = point.y + padding;
        const width = box.offsetWidth;
        const height = box.offsetHeight;
        if (x + width > innerWidth - 8)
            x = Math.max(8, point.x - width - padding);
        if (y + height > innerHeight - 8)
            y = Math.max(8, innerHeight - height - 8);
        box.style.left = `${x}px`;
        box.style.top = `${y}px`;
    });
</script>

<div
    class="tooltip"
    hidden={!point}
    bind:this={box}
    style:border-top-color={accent}
>
    {@render children()}
</div>

<style>
    /* The content comes from the page, so it is styled through :global(). */
    .tooltip {
        position: fixed;
        z-index: 40;
        pointer-events: none;
        background: var(--page);
        color: var(--ink);
        border: 1px solid var(--hairline);
        border-top: 4px solid var(--ink);
        box-shadow: var(--shadow);
        padding: 10px 12px 11px;
        width: max-content;
        max-width: min(370px, calc(100vw - 24px));
        font-size: 13.5px;
        line-height: 1.4;
    }
    .tooltip :global(h3) {
        font-weight: 800;
        font-size: 17px;
        letter-spacing: -0.01em;
        margin: 0;
    }
    .tooltip :global(.swing) {
        margin: 2px 0 6px;
        font: 500 18px var(--mono);
    }
    .tooltip :global(.swing small) {
        font: 400 12px var(--sans);
        color: var(--muted);
    }
    .tooltip :global(.meta) {
        color: var(--muted);
        font-size: 12.5px;
    }
    .tooltip :global(table) {
        border-collapse: collapse;
        width: 100%;
        font-variant-numeric: tabular-nums;
    }
    .tooltip :global(td) {
        padding: 4px 4px 4px 0;
        border-top: 1px solid var(--hairline);
    }
    .tooltip :global(td.number) {
        text-align: right;
        white-space: nowrap;
        font-family: var(--mono);
        font-size: 12.5px;
        padding-left: 10px;
    }
</style>
