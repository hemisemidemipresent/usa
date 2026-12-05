<!-- Dark-mode button. The theme itself is set before first paint by the inline script in Base.astro. -->
<script lang="ts">
    import { onMount } from "svelte";
    import Moon from "@lucide/svelte/icons/moon";
    import Sun from "@lucide/svelte/icons/sun";

    const storageKey = "results-theme";
    /** Longer than --theme-time, so the maps' fades have started and finished. */
    const CHANGE_MS = 300;
    let dark = $state(false);
    let changeTimer: ReturnType<typeof setTimeout> | undefined;

    onMount(() => {
        dark = document.documentElement.getAttribute("data-theme") === "dark";
    });

    function toggle() {
        const theme = dark ? "light" : "dark";
        const root = document.documentElement;
        root.setAttribute("data-theme-changing", "");
        root.setAttribute("data-theme", theme);
        clearTimeout(changeTimer);
        changeTimer = setTimeout(
            () => root.removeAttribute("data-theme-changing"),
            CHANGE_MS,
        );
        try {
            localStorage.setItem(storageKey, theme);
        } catch {
            // Private browsing or storage disabled: the theme lasts for this page only.
        }
        dark = !dark;
    }

    const label = $derived(dark ? "Switch to light mode" : "Switch to dark mode");
</script>

<button
    class="theme-button"
    type="button"
    aria-label={label}
    title={label}
    onclick={toggle}
>
    {#if dark}
        <Sun size={20} aria-hidden="true" />
    {:else}
        <Moon size={20} aria-hidden="true" />
    {/if}
</button>

<style>
    .theme-button {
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
    .theme-button:hover {
        color: var(--ink);
    }
</style>
