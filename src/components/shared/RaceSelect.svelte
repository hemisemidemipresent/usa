<!-- A labelled native select, restyled: a ballot icon before the text and a chevron after it. -->
<script lang="ts">
    import ChevronDown from "@lucide/svelte/icons/chevron-down";
    import Vote from "@lucide/svelte/icons/vote";

    interface Props {
        label: string;
        options: { value: string; label: string; disabled?: boolean }[];
        /** The chosen option; "" when there is none. */
        value: string;
        onSelect: (value: string) => void;
    }

    let { label, options, value, onSelect }: Props = $props();
</script>

<label>
    <span>{label}</span>
    <span class="select">
        <Vote class="select-icon" size={16} aria-hidden="true" />
        <select {value} onchange={(e) => onSelect(e.currentTarget.value)}>
            {#if !value}
                <option value="" disabled>None to compare</option>
            {/if}
            {#each options as option (option.value)}
                <option value={option.value} disabled={option.disabled}>
                    {option.label}
                </option>
            {/each}
        </select>
        <ChevronDown class="select-chevron" size={16} aria-hidden="true" />
    </span>
</label>

<style>
    label {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 13px;
        color: var(--muted);
    }
    .select {
        position: relative;
        display: inline-flex;
        align-items: center;
        color: var(--ink);
    }
    select {
        appearance: none;
        font: 500 14px var(--mono);
        color: var(--ink);
        background: var(--page);
        border: 1px solid var(--ink);
        border-radius: 0;
        padding: 6px 32px 6px 32px;
        min-width: 13ch;
        cursor: pointer;
    }
    select:hover {
        background: var(--hover);
    }
    select:disabled {
        cursor: default;
        color: var(--muted);
        border-color: var(--hairline);
    }
    select option {
        background: var(--page);
        color: var(--ink);
    }
    .select :global(.select-icon),
    .select :global(.select-chevron) {
        position: absolute;
        pointer-events: none;
    }
    .select :global(.select-icon) {
        left: 9px;
        color: var(--muted);
    }
    .select :global(.select-chevron) {
        right: 9px;
    }
    .select:has(select:disabled) :global(.select-chevron) {
        color: var(--muted);
    }
</style>
