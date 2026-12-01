<!--
    Hexmap editor: draw a state's districts on hexagons, starting either from the state's
    geographic district map (north up, with a grid of any size and position) or from a House
    hexmap's cells. The choices are kept in the page's address (?state=PA&base=geo&year=2022, or
    ?state=PA&base=house&hex=2018&year=2016), so a link opens the same map.
-->
<script lang="ts">
    import type { EditorBase } from "../../lib/hex-editor.ts";
    import { parseStateCode, stateEntries } from "../../lib/state-codes.ts";
    import type { ElectionYear, StateCode } from "../../lib/types.ts";
    import HexmapWorkspace from "./HexmapWorkspace.svelte";

    interface Props {
        /** Years with House maps: geographic district maps and hexmaps. */
        years: ElectionYear[];
        stateNames: Record<StateCode, string>;
        /** The choices when the address gives none. */
        defaults: {
            base: EditorBase;
            stateCode: StateCode;
            year: ElectionYear;
            hexYear: ElectionYear;
        };
    }

    let { years, stateNames, defaults }: Props = $props();

    const query = new URLSearchParams(location.search);
    const yearParam = (name: string, fallback: ElectionYear) => {
        const value = Number(query.get(name));
        return years.includes(value) ? value : fallback;
    };

    let base: EditorBase = $state(
        query.get("base") === "house"
            ? "house"
            : query.get("base") === "geo"
              ? "geo"
              : defaults.base,
    );
    let stateCode: StateCode = $state(
        parseStateCode(query.get("state")) ?? defaults.stateCode,
    );
    let year: ElectionYear = $state(yearParam("year", defaults.year));
    let hexYear: ElectionYear = $state(yearParam("hex", defaults.hexYear));

    const states = $derived(
        stateEntries(stateNames).sort((a, b) => a[1].localeCompare(b[1])),
    );
    const stateName = $derived(stateNames[stateCode]);

    $effect(() => {
        const params = new URLSearchParams({ state: stateCode, base });
        if (base === "house") params.set("hex", String(hexYear));
        params.set("year", String(year));
        history.replaceState(null, "", `?${params}`);
    });
</script>

<main class="page">
    <header>
        <h1>Hexmap editor: {stateName} {year}</h1>
        <form class="setup" onsubmit={(event) => event.preventDefault()}>
            <label>
                State
                <select bind:value={stateCode}>
                    {#each states as [code, name] (code)}
                        <option value={code}>{name}</option>
                    {/each}
                </select>
            </label>
            <label>
                Start from
                <select bind:value={base}>
                    <option value="geo">Map, north up</option>
                    <option value="house">House hexmap</option>
                </select>
            </label>
            {#if base === "house"}
                <label>
                    Hexmap
                    <select bind:value={hexYear}>
                        {#each years as option (option)}
                            <option value={option}>{option}</option>
                        {/each}
                    </select>
                </label>
                <label>
                    Drawing districts for
                    <select bind:value={year}>
                        {#each years as option (option)}
                            <option value={option}>{option}</option>
                        {/each}
                    </select>
                </label>
            {:else}
                <label>
                    Districts of
                    <select bind:value={year}>
                        {#each years as option (option)}
                            <option value={option}>{option}</option>
                        {/each}
                    </select>
                </label>
            {/if}
        </form>
    </header>

    {#key `${base}/${stateCode}/${year}/${base === "house" ? hexYear : ""}`}
        <HexmapWorkspace {base} {stateCode} {stateName} {year} {hexYear} />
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
