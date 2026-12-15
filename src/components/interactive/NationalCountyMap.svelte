<!--
    The Senate, governor and presidential maps by county: every county in the country (Alaska by
    state house district), coloured on the same continuous scale as the county pop-ups, D+60 to
    R+60 (see CountyMap). Clicking a county opens its state's county pop-up. For Senate and
    governor, only the states that held a race show their counties.
-->
<script lang="ts">
    import { onMount } from "svelte";
    import type { NationalCounty } from "../../lib/national-counties.svelte.ts";
    import { countyColors } from "../../lib/county-results.ts";
    import { AWAITING_FILL, NO_DATA_FILL } from "../../lib/colors.ts";
    import { getResultsState } from "../../lib/state.svelte.ts";
    import type { CountyOffice, PlaceCode } from "../../lib/types.ts";
    import CountyMap from "./CountyMap.svelte";

    const results = getResultsState();
    const counties = results.nationalCounties;

    let container: HTMLDivElement | undefined = $state();
    let loadError: string | null = $state(null);

    const shown = $derived(results.showingCounties);
    /** The office the map is of, while shown. */
    const office = $derived(
        results.office === "house" ? null : (results.office as CountyOffice),
    );
    const OFFICE_NOUNS: Record<CountyOffice, string> = {
        president: "presidential",
        senate: "Senate",
        governor: "governor",
    };
    /**
     * For Senate and governor, the states that held a race this year, and whether its results
     * are still to be added; null for president, where every state voted.
     */
    const raceStates = $derived.by(() => {
        if (!shown || !office || office === "president") return null;
        if (!results.isLoaded(results.year, office)) return null;
        const states = new Map<PlaceCode, { awaiting: boolean }>();
        for (const race of results.statewideResults(office).races) {
            const awaiting = race.status === "noResults";
            const seen = states.get(race.stateCode);
            // A state with a regular and a special race is awaiting only if both are.
            states.set(race.stateCode, {
                awaiting: awaiting && (seen?.awaiting ?? true),
            });
        }
        return states;
    });
    /** Whether a state's counties are drawn: it voted for the office this year. */
    const hasRace = (stateCode: PlaceCode) =>
        !raceStates || raceStates.has(stateCode);
    /** How each area is coloured, once the year's results are in. */
    const paint = $derived.by(() => {
        const year = results.year;
        const race = office;
        const byState = race ? counties.results(year, race) : undefined;
        if (!race || !byState) return null;
        return (area: NationalCounty) => {
            const row = counties.resultsFor(
                year,
                race,
                area.stateCode,
                area.code,
            );
            const fill = row
                ? countyColors(row.results, row.code).fill
                : raceStates?.get(area.stateCode)?.awaiting
                  ? AWAITING_FILL
                  : NO_DATA_FILL;
            return { fill, grey: !byState[area.stateCode] };
        };
    });

    $effect(() => {
        if (!shown || !office) return;
        loadError = null;
        counties.load(results.year, office).catch((error: Error) => {
            loadError = error.message;
        });
    });

    onMount(() => {
        results.elements.countyMap = container;
    });

    function onHover(area: NationalCounty | null, event?: MouseEvent) {
        counties.hovered = area
            ? { stateCode: area.stateCode, county: area.code }
            : null;
        if (counties.hovered && event)
            results.showTooltip(
                { kind: "nationalCounty", ...counties.hovered },
                event,
            );
        else results.hideTooltip();
    }

    function onSelect(area: NationalCounty) {
        if (!office) return;
        results.hideTooltip();
        // The race the map shows: the regular one, unless the state held only a special.
        const special =
            counties.resultsFor(results.year, office, area.stateCode, area.code)
                ?.special ?? false;
        results.openCounties({ stateCode: area.stateCode, special });
    }
</script>

<CountyMap
    {counties}
    year={results.year}
    {paint}
    includes={hasRace}
    {shown}
    label="Map of the {office
        ? OFFICE_NOUNS[office]
        : ''} vote by county, {results.year}"
    error={loadError}
    {onHover}
    {onSelect}
    bind:container
/>
