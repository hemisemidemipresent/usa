<!-- Dark-mode switch. The theme itself is set before first paint by the inline script in Base.astro. -->
<script lang="ts">
    import { onMount } from "svelte";
    import SwitchButton from "./SwitchButton.svelte";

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
</script>

<SwitchButton label="Dark mode" on={dark} onToggle={toggle} />
