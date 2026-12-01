<!-- Switch for the margins written on the national map's states. Remembered between visits. -->
<script lang="ts">
    import { onMount } from "svelte";
    import { getResultsState } from "../../lib/state.svelte.ts";
    import SwitchButton from "./SwitchButton.svelte";

    const storageKey = "results-show-margins";
    const results = getResultsState();

    // Runs before the national map has been fetched, so hidden margins never flash up.
    onMount(() => {
        try {
            results.showMargins = localStorage.getItem(storageKey) !== "off";
        } catch {
            // Storage disabled: margins start shown.
        }
    });

    function toggle() {
        results.showMargins = !results.showMargins;
        try {
            localStorage.setItem(
                storageKey,
                results.showMargins ? "on" : "off",
            );
        } catch {
            // Private browsing or storage disabled: the choice lasts for this page only.
        }
    }
</script>

<SwitchButton label="Show margin" on={results.showMargins} onToggle={toggle} />
