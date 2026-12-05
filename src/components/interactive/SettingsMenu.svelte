<!-- The masthead's settings: a menu button opening a small panel of switches. -->
<script lang="ts">
    import { onMount } from "svelte";
    import { loadSettings, setSetting, settings } from "../../lib/settings.svelte.ts";
    import SwitchButton from "./SwitchButton.svelte";
    import Menu from "@lucide/svelte/icons/menu";
    import X from "@lucide/svelte/icons/x";

    let open = $state(false);
    let root: HTMLElement | undefined = $state();
    let button: HTMLButtonElement | undefined = $state();

    // Runs before the national map has been fetched, so hidden margins never flash up.
    onMount(loadSettings);

    function close(refocus: boolean) {
        open = false;
        if (refocus) button?.focus();
    }

    function onWindowClick(event: MouseEvent) {
        // composedPath, not target.contains: the click that opens the menu swaps the Menu icon
        // for the X, so by now its target may already have left the page.
        if (open && root && !event.composedPath().includes(root)) close(false);
    }

    function onWindowKey(event: KeyboardEvent) {
        if (open && event.key === "Escape") close(true);
    }
</script>

<svelte:window onclick={onWindowClick} onkeydown={onWindowKey} />

<div class="settings-menu" bind:this={root}>
    <button
        bind:this={button}
        class="icon-button"
        type="button"
        aria-label="Settings"
        title="Settings"
        aria-haspopup="true"
        aria-expanded={open}
        onclick={() => (open = !open)}
    >
        {#if open}
            <X size={20} aria-hidden="true" />
        {:else}
            <Menu size={20} aria-hidden="true" />
        {/if}
    </button>
    {#if open}
        <div class="panel" role="group" aria-label="Settings">
            <SwitchButton
                label="Show margin"
                on={settings.showMargins}
                onToggle={() => setSetting("showMargins", !settings.showMargins)}
            />
            <SwitchButton
                label="County borders"
                on={settings.countyBorders}
                onToggle={() =>
                    setSetting("countyBorders", !settings.countyBorders)}
            />
            <SwitchButton
                label="Town labels and roads"
                on={settings.showPlaces}
                onToggle={() => setSetting("showPlaces", !settings.showPlaces)}
            />
        </div>
    {/if}
</div>

<style>
    .settings-menu {
        position: relative;
        display: flex;
    }
    .icon-button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 34px;
        height: 34px;
        padding: 0;
        background: none;
        border: 0;
        cursor: pointer;
        color: var(--muted);
    }
    .icon-button:hover,
    .icon-button[aria-expanded="true"] {
        color: var(--ink);
    }
    .panel {
        position: absolute;
        top: calc(100% + 6px);
        right: 0;
        z-index: 50;
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 190px;
        padding: 8px 14px;
        background: var(--page);
        border: 1px solid var(--hairline);
        box-shadow: var(--shadow);
    }
</style>
