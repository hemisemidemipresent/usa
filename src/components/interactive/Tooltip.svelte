<!--
    The hover box. It follows the pointer, stays on screen, and its top border takes the winner's
    colour. Its content is rendered from the current results, so it updates with the map.
-->
<script lang="ts">
    import { PARTY_TEXT_COLORS } from "../../lib/colors.ts";
    import {
        hasHouseResult,
        marginSide,
        statewideRaces,
        topTwoCandidates,
        houseMargin,
    } from "../../lib/margins.ts";
    import {
        getResultsState,
        type TooltipTarget,
    } from "../../lib/state.svelte.ts";
    import { houseRaceFor } from "../../lib/summaries.ts";
    import { countyCandidates } from "../../lib/county-results.ts";
    import CountyTooltip from "./tooltips/CountyTooltip.svelte";
    import HouseDistrictTooltip from "./tooltips/HouseDistrictTooltip.svelte";
    import HouseStateTooltip from "./tooltips/HouseStateTooltip.svelte";
    import NationalCountyTooltip from "./tooltips/NationalCountyTooltip.svelte";
    import PresidentialTooltip from "./tooltips/PresidentialTooltip.svelte";
    import RaceTooltip from "./tooltips/RaceTooltip.svelte";

    const results = getResultsState();
    const noResultAccent = "var(--no-data)";
    let element: HTMLDivElement;

    const tooltip = $derived(results.tooltip);

    function accentColor(target: TooltipTarget): string {
        if (target.kind === "county") {
            const open = results.counties.open;
            if (!open || results.office === "house") return noResultAccent;
            const countyResults = results.counties.results(
                results.year,
                results.office,
                open,
            );
            const candidates = countyResults
                ? countyCandidates(countyResults, target.county)
                : null;
            const topTwo = candidates
                ? topTwoCandidates({ candidates, called: true })
                : null;
            return topTwo ? PARTY_TEXT_COLORS[topTwo.side] : noResultAccent;
        }
        if (target.kind === "nationalCounty") {
            if (results.office === "house") return noResultAccent;
            const row = results.nationalCounties.resultsFor(
                results.year,
                results.office,
                target.stateCode,
                target.county,
            );
            const candidates = row
                ? countyCandidates(row.results, row.code)
                : null;
            const topTwo = candidates
                ? topTwoCandidates({ candidates, called: true })
                : null;
            return topTwo ? PARTY_TEXT_COLORS[topTwo.side] : noResultAccent;
        }
        if (target.kind === "presidential") {
            const { candidates } =
                results.presidentialResults().contests[target.unit];
            const topTwo = topTwoCandidates({ candidates, called: true });
            return topTwo ? PARTY_TEXT_COLORS[topTwo.side] : noResultAccent;
        }
        if (target.kind === "houseState") {
            const summary = results.houseResults().states[target.stateCode];
            return PARTY_TEXT_COLORS[marginSide(summary.margin)];
        }
        if (target.kind === "district") {
            const race = houseRaceFor(
                results.houseResults(),
                target.stateCode,
                target.districtNumber,
            );
            if (!hasHouseResult(race)) return noResultAccent;
            return PARTY_TEXT_COLORS[
                race.winningParty ?? marginSide(houseMargin(race))
            ];
        }
        if (results.office !== "senate" && results.office !== "governor") {
            return noResultAccent;
        }
        const races = statewideRaces(
            results.statewideResults(results.office),
            target.stateCode,
        );
        const shown =
            target.part === "special"
                ? races.find((race) => race.special)
                : races.length > 1
                  ? races.find((race) => !race.special)
                  : races[0];
        if (
            !shown ||
            shown.status === "pendingRunoff" ||
            shown.status === "vacant" ||
            shown.status === "noResults"
        ) {
            return noResultAccent;
        }
        const topTwo = topTwoCandidates(shown);
        return topTwo ? PARTY_TEXT_COLORS[topTwo.side] : noResultAccent;
    }

    // Place the box after its content has rendered, so its size is known.
    $effect(() => {
        if (!tooltip || !element) return;
        const padding = 14;
        const { clientX, clientY } = tooltip.pointer;
        const width = element.offsetWidth;
        const height = element.offsetHeight;
        let x = clientX + padding;
        let y = clientY + padding;
        if (x + width > innerWidth - 8) {
            x = Math.max(8, clientX - width - padding);
        }
        if (y + height > innerHeight - 8) {
            y = Math.max(8, innerHeight - height - 8);
        }
        element.style.left = `${x}px`;
        element.style.top = `${y}px`;
    });
</script>

<div
    class="tooltip"
    hidden={!tooltip}
    bind:this={element}
    style:border-top-color={tooltip
        ? accentColor(tooltip.target)
        : "var(--ink)"}
>
    {#if tooltip}
        {@const target = tooltip.target}
        {#if target.kind === "houseState"}
            <HouseStateTooltip stateCode={target.stateCode} />
        {:else if target.kind === "county"}
            <CountyTooltip
                stateCode={target.stateCode}
                county={target.county}
            />
        {:else if target.kind === "nationalCounty"}
            <NationalCountyTooltip
                stateCode={target.stateCode}
                county={target.county}
            />
        {:else if target.kind === "presidential"}
            <PresidentialTooltip unit={target.unit} />
        {:else if target.kind === "statewide"}
            <RaceTooltip stateCode={target.stateCode} part={target.part} />
        {:else}
            <HouseDistrictTooltip
                stateCode={target.stateCode}
                districtNumber={target.districtNumber}
            />
        {/if}
    {/if}
</div>

<style>
    /* content comes from child components, so it is styled through :global() */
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
    .tooltip :global(.meta) {
        color: var(--muted);
        font-size: 12.5px;
        margin: 2px 0 4px;
    }
    .tooltip :global(.margin-line) {
        display: block;
        margin: 2px 0 6px;
        font: 500 18px var(--mono);
        font-variant-numeric: tabular-nums;
    }
    .tooltip :global(.margin-line small) {
        font: 400 12px var(--sans);
        color: var(--muted);
    }
    .tooltip :global(table) {
        border-collapse: collapse;
        width: 100%;
        font-variant-numeric: tabular-nums;
    }
    .tooltip :global(td) {
        padding: 4px 4px 4px 0;
        border-top: 1px solid var(--hairline);
        vertical-align: top;
    }
    .tooltip :global(td.number) {
        text-align: right;
        white-space: nowrap;
        font-family: var(--mono);
        font-size: 12.5px;
        padding-left: 8px;
        padding-right: 0;
    }
    .tooltip :global(.swatch) {
        display: inline-block;
        width: 9px;
        height: 9px;
        margin-right: 6px;
        vertical-align: 0;
    }
    .tooltip :global(.winner) {
        font-weight: 700;
    }
    /* which round the candidate table shows: a runoff or a ranked-choice final round */
    .tooltip :global(.round-label) {
        width: fit-content;
        border: 1px solid currentColor;
        padding: 1px 5px;
        margin: 4px 0 6px;
        font: 500 11.5px var(--mono);
    }
    .tooltip :global(.note) {
        color: var(--muted);
        font-size: 12.5px;
        margin-top: 6px;
    }
    .tooltip :global(.calculation) {
        margin: 8px 0 0;
        padding: 8px 0 0;
        border-top: 1px dashed var(--hairline);
    }
    .tooltip :global(.calculation-title) {
        display: block;
        margin-bottom: 3px;
    }
    .tooltip :global(.calculation td) {
        border-top: 0;
        padding: 2px 4px 2px 0;
    }
    .tooltip :global(.footnote) {
        color: var(--muted);
        font-size: 11.5px;
        margin-top: 4px;
    }
    .tooltip :global(.district-squares) {
        display: flex;
        flex-wrap: wrap;
        gap: 2px;
        margin: 6px 0 6px;
        max-width: 330px;
    }
    .tooltip :global(.district-squares span) {
        width: 24px;
        height: 24px;
        display: flex;
        align-items: center;
        justify-content: center;
        font: 500 10.5px var(--mono);
    }
    .tooltip :global(.district-squares span.vacant) {
        outline: 1.5px dashed var(--muted);
        outline-offset: -2px;
    }
</style>
