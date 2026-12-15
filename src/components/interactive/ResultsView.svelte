<!--
    The results page's single island: masthead tabs, controls, seat tally, maps, closest races,
    the state pop-up and the tooltip, all driven by one ResultsState. The static notes and credits
    come in as Astro slots.
-->
<script lang="ts">
    import { onMount, tick, type Snippet } from "svelte";
    import {
        documentTitle,
        mapHint,
        mapTitle,
        PAGE_TITLES,
        sourceNote,
    } from "../../lib/copy.ts";
    import {
        closestContests,
        electoralVoteTally,
    } from "../../lib/president.ts";
    import {
        mapQuery,
        pagePath,
        parseMapQuery,
        parsePagePath,
        type MapOptions,
        type OpenPlace,
    } from "../../lib/routes.ts";
    import { mapFullscreen } from "../../lib/map-fullscreen.svelte.ts";
    import { parseStateCode } from "../../lib/state-codes.ts";
    import {
        ResultsState,
        setResultsState,
        type ResultsInit,
    } from "../../lib/state.svelte.ts";
    import {
        closestHouseRaces,
        closestStatewideRaces,
        hasIndependentState,
        houseSeatTally,
        statewideSeatTally,
        type CloseRace,
    } from "../../lib/summaries.ts";
    import type { ElectionYear, Office } from "../../lib/types.ts";
    import ClosestRaces from "../shared/ClosestRaces.svelte";
    import Legend from "../shared/Legend.svelte";
    import MarginText from "../shared/MarginText.svelte";
    import PopularVote from "../shared/PopularVote.svelte";
    import SeatTally from "../shared/SeatTally.svelte";
    import GeoDistrictMap from "./GeoDistrictMap.svelte";
    import HexMap from "./HexMap.svelte";
    import MapControls from "./MapControls.svelte";
    import MapFullscreenButton from "./MapFullscreenButton.svelte";
    import Masthead from "./Masthead.svelte";
    import NationalMap from "./NationalMap.svelte";
    import PresidentialMap from "./PresidentialMap.svelte";
    import NationalCountyMap from "./NationalCountyMap.svelte";
    import StateCounties from "./StateCounties.svelte";
    import StateDistricts from "./StateDistricts.svelte";
    import Tooltip from "./Tooltip.svelte";

    interface Props {
        init: ResultsInit;
        notes?: Snippet;
        credits?: Snippet;
        /** Unused. Declared so Astro's types accept the named slots above as element children. */
        children?: Snippet;
    }

    let { init, notes, credits }: Props = $props();
    // The island is created once per page; later prop changes are not expected.
    // svelte-ignore state_referenced_locally
    const results = setResultsState(new ResultsState(init));

    const current = $derived(results.current);
    const tally = $derived(
        current.office === "house"
            ? houseSeatTally(current)
            : current.office === "president"
              ? electoralVoteTally(current)
              : statewideSeatTally(current),
    );
    /** Races held this year whose results are not in the data yet (2016 Senate and governor). */
    const awaitingResults = $derived(
        (current.office === "senate" || current.office === "governor") &&
            current.races.some((race) => race.status === "noResults"),
    );
    const closest = $derived(
        current.office === "house"
            ? closestHouseRaces(current)
            : current.office === "president"
              ? closestContests(current, results.stateNames)
              : closestStatewideRaces(current, results.stateNames),
    );
    const SEAT_NOUNS: Record<Office, string> = {
        house: "seats",
        senate: "seats",
        governor: "governors",
        president: "electoral votes",
    };

    function openRace({ stateCode, special }: CloseRace) {
        if (results.office !== "house") {
            results.openCounties({ stateCode, special });
            return;
        }
        const state = parseStateCode(stateCode);
        if (state) results.openDistricts(state);
    }

    let panel: HTMLDivElement;

    function selectOffice(office: Office) {
        results.change({ office }).then(() => results.prefetchYears(office));
    }

    /**
     * ←/→ step through the years anywhere except the office tabs and text fields. With a county
     * pop-up open, they skip the years in which that state held no such race.
     */
    async function stepYear(event: KeyboardEvent) {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
            return;
        }
        const active = document.activeElement as HTMLElement | null;
        if (
            active &&
            (active.closest(".office-tabs") ||
                /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) ||
                active.isContentEditable)
        ) {
            return;
        }
        const step = event.key === "ArrowRight" ? 1 : -1;
        const index = results.years.indexOf(results.year) + step;
        let year: ElectionYear | undefined = results.years[index];
        if (year === undefined) return;
        event.preventDefault();
        const picker = active?.closest(".year-picker");
        const openRace = results.counties.open;
        if (openRace && results.office !== "house") {
            const office = results.office;
            year = await results
                .adjacentRaceYear(office, openRace.stateCode, step)
                .catch(() => undefined);
            // The pop-up closed or the office changed while years were loading.
            if (
                year === undefined ||
                results.office !== office ||
                results.counties.open?.stateCode !== openRace.stateCode
            ) {
                return;
            }
        }
        await results.change({ year });
        await tick();
        // A step button that just reached the first or last year is disabled: keep focus in the picker.
        if (picker && active instanceof HTMLButtonElement && active.disabled) {
            picker.querySelector<HTMLElement>("select")?.focus();
        }
    }

    function onKeyDown(event: KeyboardEvent) {
        if (event.key === "Escape" && results.drawerOpen) {
            results.closePopUps();
            return;
        }
        if (event.key === "Escape" && mapFullscreen.active) {
            mapFullscreen.exit();
            return;
        }
        stepYear(event);
    }

    onMount(() => {
        results.elements.panel = panel;
        const rememberPointer = (event: PointerEvent) => {
            results.lastPointer = {
                clientX: event.clientX,
                clientY: event.clientY,
            };
        };
        const forgetPointer = (event: MouseEvent) => {
            if (!event.relatedTarget) results.lastPointer = null;
        };
        const hideTooltip = () => results.hideTooltip();
        addEventListener("pointermove", rememberPointer, { passive: true });
        document.addEventListener("mouseout", forgetPointer);
        addEventListener("scroll", hideTooltip, { passive: true });
        addEventListener("keydown", onKeyDown);

        results.prefetchYears(results.office);

        // Back and forward return to the year, office, pop-up and map options each history
        // entry was pushed for.
        const initialPage: Page = {
            year: init.year,
            office: init.office,
            place: init.place,
            options: parseMapQuery(init.office, location.search),
        };
        historyKey = pageKey(initialPage);
        history.replaceState(historyKey, "");
        const restoreSelection = (event: PopStateEvent) => {
            const page =
                typeof event.state === "string"
                    ? parsePageKey(event.state)
                    : null;
            restore(
                page ?? {
                    ...initialPage,
                    options: parseMapQuery(init.office, location.search),
                },
            ).then(() => results.prefetchYears(results.office));
        };
        addEventListener("popstate", restoreSelection);
        if (init.place || location.search) restore(initialPage);

        return () => {
            removeEventListener("popstate", restoreSelection);
            removeEventListener("pointermove", rememberPointer);
            document.removeEventListener("mouseout", forgetPointer);
            removeEventListener("scroll", hideTooltip);
            removeEventListener("keydown", onKeyDown);
        };
    });

    const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

    /** What a URL shows: a page, the pop-up open on it and the office's map options. */
    interface Page {
        year: ElectionYear;
        office: Office;
        place: OpenPlace | null;
        /** The office's map options; the others' are left as they are. */
        options: Partial<MapOptions>;
    }

    /**
     * A history entry's key: pagePath's path, then the map options' query, e.g.
     * "2024/house/CA?districts=geo".
     */
    function pageKey({ year, office, place, options }: Page): string {
        return (
            pagePath(year, office, place) +
            mapQuery(office, { ...results.mapOptions, ...options })
        );
    }

    /** The page a key made by pageKey names; null if it names none. */
    function parsePageKey(key: string): Page | null {
        const [path = "", query = ""] = key.split("?");
        const page = parsePagePath(path);
        return page && { ...page, options: parseMapQuery(page.office, query) };
    }

    /** A key's URL: its path below the site's base, with a slash before the query. */
    function keyUrl(key: string): string {
        const [path, query] = key.split("?");
        return `${BASE}/${path}/${query ? `?${query}` : ""}`;
    }

    /** The key of the page now shown. */
    function shownKey(): string {
        return pageKey({
            year: results.year,
            office: results.office,
            place: results.openPlace,
            options: results.mapOptions,
        });
    }

    /** The key of the current history entry. Set on mount, once the URL's query can be read. */
    let historyKey = "";
    /** Set while the page follows a URL, so the steps on the way push no history entries. */
    let restoring = false;

    /**
     * Shows the year, office, pop-up and map options a URL names, then makes the URL match what
     * is shown.
     */
    async function restore(page: Page): Promise<void> {
        restoring = true;
        historyKey = pageKey(page);
        try {
            await results.change({
                year: page.year,
                office: page.office,
                ...page.options,
            });
            await results.openPlaceFromUrl(page.place);
        } finally {
            restoring = false;
            // A pop-up the year has no race for, say, may be shown under another URL, and an
            // unrecognised query is dropped.
            historyKey = shownKey();
            history.replaceState(historyKey, "", keyUrl(historyKey));
        }
    }

    // Each year and office has its own page (e.g. /2026/senate/), and each state's pop-up within
    // it (e.g. /2026/senate/MT/): moving to another pushes its URL. The map toggles only change
    // the query of the current one (e.g. /2026/house/?map=states).
    $effect(() => {
        const key = shownKey();
        if (restoring || !historyKey || key === historyKey) return;
        const samePage = key.split("?")[0] === historyKey.split("?")[0];
        historyKey = key;
        if (samePage) history.replaceState(key, "", keyUrl(key));
        else history.pushState(key, "", keyUrl(key));
    });

    $effect(() => {
        const place = results.openPlace;
        document.title = documentTitle(
            results.office,
            results.year,
            place && {
                name: results.stateNames[place.stateCode],
                special: place.special,
            },
        );
    });
</script>

<Masthead office={results.office} onSelectOffice={selectOffice} />

<main class="page">
    <div class="headline-block">
        <h1>{PAGE_TITLES[results.office]}</h1>
    </div>

    <MapControls />

    <SeatTally {tally} seatNoun={SEAT_NOUNS[results.office]} />
    {#if current.office === "president"}
        <PopularVote results={current} />
    {/if}

    <section class="section" aria-labelledby="map-title">
        <div class="section-head">
            <h2 id="map-title">
                {mapTitle(
                    results.office,
                    results.showingDistricts,
                    results.year,
                    results.showingCounties,
                )}
            </h2>
            {#if current.office === "house"}
                <p class="section-stat">
                    Popular vote margin (est.)
                    <b><MarginText margin={current.national.margin} /></b>
                </p>
            {/if}
        </div>
        <p class="section-subtitle">
            {mapHint(
                results.office,
                results.showingDistricts,
                results.districtShapes,
                awaitingResults,
                results.showingCounties,
            )}
        </p>
        <div
            class="map-panel"
            class:fullscreen={mapFullscreen.active}
            bind:this={panel}
        >
            <NationalMap />
            <PresidentialMap />
            <NationalCountyMap />
            <HexMap />
            <GeoDistrictMap />
            <MapFullscreenButton />
        </div>
        <Legend
            showIndependent={(current.office === "senate" ||
                current.office === "governor") &&
                hasIndependentState(current)}
            showUncontested={results.showingDistricts}
            showFlipped={!results.showingCounties &&
                (results.office !== "house" || results.showingDistricts)}
            continuous={results.showingCounties}
            flippedLabel={results.office === "president"
                ? "Flipped since the last election"
                : undefined}
            highlight={results.legendHighlight}
        />
        <div class="source-line">
            {#if awaitingResults}
                <span>Results for {results.year} not yet added</span>
            {:else}
                <span>
                    {sourceNote(results.year, current.resultsAsOf)}
                </span>
            {/if}
        </div>
        {#if current.office === "president" && current.electorsNote}
            <p class="electors-note">{current.electorsNote}</p>
        {/if}
    </section>

    <div class="lower-sections">
        <ClosestRaces
            rows={closest}
            office={results.office}
            year={results.year}
            onOpenRace={openRace}
        />
        {@render notes?.()}
    </div>

    {@render credits?.()}
</main>

<StateDistricts />
<StateCounties />
<Tooltip />

<style>
    .headline-block {
        padding: 26px 0 16px;
        border-bottom: 4px solid var(--rule);
    }
    h1 {
        font-weight: 800;
        font-size: clamp(20px, 3.6vw, 38px);
        line-height: 1.08;
        letter-spacing: -0.02em;
        margin: 0;
        font-variation-settings: "wdth" 85;
        text-wrap: balance;
    }
    @media (max-width: 560px) {
        .headline-block {
            padding: 16px 0 16px;
            border-bottom: 1.5px solid var(--rule);
        }
        h2 {
            /*font-size: clamp(18px, 3vw, 38px);*/
            font-variation-settings: "wdth" 85;
        }
    }
    .section-head {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: baseline;
        gap: 4px 24px;
    }
    .section-stat {
        margin: 0;
        font-size: 14px;
        color: var(--muted);
    }
    .section-stat b {
        font: 500 22px var(--mono);
        letter-spacing: -0.02em;
        margin-left: 8px;
    }
    .map-panel {
        background: var(--panel);
        padding: 18px 18px 12px;
        position: relative;
        overflow: hidden;
    }
    /* Full screen (see map-fullscreen.svelte.ts): the panel covers the window, under the pop-ups
       and tooltip, and the map shown fits it whole, its SVG drawn centred (xMidYMid meet). */
    .map-panel.fullscreen {
        position: fixed;
        inset: 0;
        z-index: 20;
        display: flex;
        flex-direction: column;
        justify-content: center;
        padding: max(8px, env(safe-area-inset-top))
            max(8px, env(safe-area-inset-right))
            max(8px, env(safe-area-inset-bottom))
            max(8px, env(safe-area-inset-left));
    }
    .map-panel.fullscreen > :global(div:not([hidden], .fading-map)) {
        flex: 1 1 auto;
        min-height: 0;
        width: 100%;
    }
    .map-panel.fullscreen > :global(div:not([hidden], .fading-map) > svg) {
        width: 100%;
        height: 100%;
    }
    .source-line {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: 8px;
        font: 400 12px var(--mono);
        color: var(--muted);
        text-transform: uppercase;
        letter-spacing: 0.03em;
        padding: 10px 0 0;
    }
    .electors-note {
        font: 400 12px/1.5 var(--mono);
        color: var(--muted);
        margin: 8px 0 0;
    }
    .lower-sections {
        display: grid;
        grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
        gap: 40px;
        margin-top: 40px;
    }
    @media (max-width: 820px) {
        .lower-sections {
            grid-template-columns: 1fr;
            gap: 32px;
        }
    }
    @media (max-width: 560px) {
        .map-panel {
            padding: 10px 8px 8px;
        }
    }
</style>
