<!--
    Region editor: draw a state's region hexmap, whose regions' areas follow each race's votes.
    The state is kept in the page's address (?state=WI), so a link opens the same state.
-->
<script lang="ts">
    import { REGION_MAP_STATES } from "../../lib/county-results.ts";
    import { parseStateCode, stateEntries } from "../../lib/state-codes.ts";
    import type { StateCode } from "../../lib/types.ts";
    import RegionWorkspace from "./RegionWorkspace.svelte";

    interface Props {
        stateNames: Record<StateCode, string>;
        /** The state when the address gives none. */
        defaultState: StateCode;
    }

    let { stateNames, defaultState }: Props = $props();

    const query = new URLSearchParams(location.search);
    let stateCode: StateCode = $state(
        parseStateCode(query.get("state")) ?? defaultState,
    );
    const states = $derived(
        stateEntries(stateNames).sort((a, b) => a[1].localeCompare(b[1])),
    );

    $effect(() => {
        history.replaceState(null, "", `?state=${stateCode}`);
    });
</script>

<main class="page">
    <header>
        <h1>Region editor: {stateNames[stateCode]}</h1>
        <form class="setup" onsubmit={(event) => event.preventDefault()}>
            <label>
                State
                <select bind:value={stateCode}>
                    {#each states as [code, name] (code)}
                        <option value={code}>
                            {name}{REGION_MAP_STATES.has(code)
                                ? " (has regions)"
                                : ""}
                        </option>
                    {/each}
                </select>
            </label>
        </form>
    </header>

    {#key stateCode}
        <RegionWorkspace {stateCode} stateName={stateNames[stateCode]} />
    {/key}
</main>

<style>
    header {
        padding: 26px 0 12px;
        border-bottom: 4px solid var(--rule);
    }
    h1 {
        font-weight: 800;
        font-size: clamp(26px, 3.6vw, 36px);
        line-height: 1.08;
        margin: 0 0 10px;
    }
    .setup {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 20px;
        align-items: end;
    }
    .setup label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 13px;
        color: var(--muted);
    }
    .setup select {
        font: 500 15px var(--mono);
        padding: 4px 6px;
        color: var(--ink);
    }
</style>
