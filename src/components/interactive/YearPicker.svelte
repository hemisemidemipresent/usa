<!--
    The election year: ‹ and › step to the previous and next year, and the year itself is a
    dropdown of every year. Stays the same width however many years there are. Used under the
    title and inside the state pop-up.
-->
<script lang="ts">
    import ChevronDown from "@lucide/svelte/icons/chevron-down";
    import ChevronLeft from "@lucide/svelte/icons/chevron-left";
    import ChevronRight from "@lucide/svelte/icons/chevron-right";
    import type { ElectionYear } from "../../lib/types.ts";

    interface Props {
        years: ElectionYear[];
        year: ElectionYear;
        onSelect: (year: ElectionYear) => void;
        labelledBy?: string;
        label?: string;
        /** Announce the ←/→ shortcut (the main year control only). */
        announceShortcut?: boolean;
        /**
         * The years ‹ and › step between, when not every year (a state pop-up skips the years
         * the state held no race); the dropdown still lists every year.
         */
        stepYears?: ElectionYear[];
    }

    let {
        years,
        year,
        onSelect,
        labelledBy,
        label,
        announceShortcut = false,
        stepYears,
    }: Props = $props();

    const steps = $derived(stepYears ?? years);
    const previous = $derived(steps.findLast((option) => option < year));
    const next = $derived(steps.find((option) => option > year));
    let select: HTMLSelectElement | undefined = $state();

    /** Steps to a year; a step button that reaches the first or last year is disabled, so focus moves to the dropdown. */
    function step(to: ElectionYear | undefined) {
        if (to === undefined) return;
        onSelect(to);
        if (to === steps[0] || to === steps[steps.length - 1]) select?.focus();
    }
</script>

<div
    class="segmented year-picker"
    role="group"
    aria-labelledby={labelledBy}
    aria-label={label}
    aria-keyshortcuts={announceShortcut ? "ArrowLeft ArrowRight" : undefined}
    title={announceShortcut
        ? "Use the left and right arrow keys to change the year"
        : undefined}
>
    <button
        type="button"
        class="step"
        data-step="previous"
        aria-label={previous ? `Previous year, ${previous}` : "Previous year"}
        disabled={previous === undefined}
        onclick={() => step(previous)}
    >
        <ChevronLeft size={16} aria-hidden="true" />
    </button><span class="select">
        <select
            bind:this={select}
            aria-label="Election year"
            value={year}
            onchange={(event) => onSelect(Number(event.currentTarget.value))}
        >
            {#each years as option (option)}
                <option value={option}>{option}</option>
            {/each}
        </select><ChevronDown class="caret" size={14} aria-hidden="true" />
    </span><button
        type="button"
        class="step"
        data-step="next"
        aria-label={next ? `Next year, ${next}` : "Next year"}
        disabled={next === undefined}
        onclick={() => step(next)}
    >
        <ChevronRight size={16} aria-hidden="true" />
    </button>
</div>

<style>
    /* A fixed height, so the step buttons can be exact squares. */
    .year-picker {
        height: 32px;
    }
    .step {
        display: grid;
        place-items: center;
        width: 30px;
        padding: 0;
    }
    .step:disabled {
        color: var(--muted);
        opacity: 0.45;
        cursor: default;
    }
    .step:disabled:hover {
        background: none;
    }
    .select {
        position: relative;
        display: inline-flex;
        border-left: 1px solid var(--ink);
    }
    select {
        appearance: none;
        background: none;
        border: 0;
        border-radius: 0;
        color: inherit;
        margin: 0;
        height: 100%;
        padding: 0 28px 0 12px;
        cursor: pointer;
        font: 600 14px var(--mono);
        font-variant-numeric: tabular-nums;
    }
    select:hover {
        background: var(--hover);
    }
    select option {
        background: var(--page);
        color: var(--ink);
    }
    /* The caret is Lucide's element, so the scoped class needs :global. */
    .select :global(.caret) {
        position: absolute;
        right: 8px;
        top: 50%;
        transform: translateY(-50%);
        pointer-events: none;
    }
</style>
