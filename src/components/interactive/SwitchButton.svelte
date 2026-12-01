<!-- An on/off setting: a small switch and its label. -->
<script lang="ts">
    interface Props {
        label: string;
        on: boolean;
        onToggle: () => void;
    }

    let { label, on, onToggle }: Props = $props();
</script>

<button
    class="switch-button"
    type="button"
    aria-pressed={on}
    onclick={onToggle}
>
    <span class="switch" aria-hidden="true"></span>{label}
</button>

<style>
    .switch-button {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        background: none;
        border: 0;
        padding: 6px 0;
        cursor: pointer;
        font: 500 13px var(--mono);
        color: var(--muted);
    }
    .switch-button:hover {
        color: var(--ink);
    }
    .switch {
        width: 34px;
        height: 18px;
        border: 1.5px solid currentColor;
        border-radius: 9px;
        position: relative;
        flex: none;
    }
    .switch::after {
        content: "";
        position: absolute;
        top: 2px;
        left: 2px;
        width: 11px;
        height: 11px;
        border-radius: 50%;
        background: currentColor;
        transition: transform 0.18s;
    }
    .switch-button[aria-pressed="true"] .switch::after {
        transform: translateX(16px);
    }
</style>
