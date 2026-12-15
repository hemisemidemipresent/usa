<!--
    The national comparison page's island: two years' statewide elections (2026 Senate against 2024
    President, say) compared county by county, in the states that voted in both. Counties are
    shaded by how far their margin swung; clicking one opens its state's comparison page. The
    choices are kept in the page's URL.
-->
<script lang="ts">
    import { onMount } from "svelte";
    import { NO_DATA_FILL, PARTY_TEXT_COLORS } from "../../lib/colors.ts";
    import {
        SWING_MAX,
        comparePath,
        swingFill,
        swingSide,
    } from "../../lib/compare.ts";
    import { candidateSide } from "../../lib/margins.ts";
    import type { MarginAxis } from "../../lib/margins.ts";
    import {
        defaultPreviousElection,
        fittedSwingMax,
        nationalSwing,
        sharedStates,
        type CompareElection,
        type RaceEnds,
    } from "../../lib/national-compare.ts";
    import {
        COUNTED_WITH,
        NationalCounties,
        alaskaPlan,
        type NationalCounty,
    } from "../../lib/national-counties.svelte.ts";
    import {
        DEFAULT_MAP_OPTIONS,
        mapQuery,
        pagePath,
    } from "../../lib/routes.ts";
    import type { ElectionYear, Office, PlaceCode } from "../../lib/types.ts";
    import HoverBox from "../shared/HoverBox.svelte";
    import MarginText from "../shared/MarginText.svelte";
    import RaceSelect from "../shared/RaceSelect.svelte";
    import SwingLegend from "../shared/SwingLegend.svelte";
    import CountyMap from "./CountyMap.svelte";
    import Masthead from "./Masthead.svelte";
    import ArrowLeft from "@lucide/svelte/icons/arrow-left";

    interface Props {
        /** Newest first. */
        elections: CompareElection[];
        stateNames: Record<PlaceCode, string>;
        officeYears: Record<Office, ElectionYear[]>;
    }

    let { elections, stateNames, officeYears }: Props = $props();

    const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
    const AXIS: MarginAxis = {
        left: { side: "D", letter: "D", label: "Democratic swing" },
        right: { side: "R", letter: "R", label: "Republican swing" },
    };

    interface Choice {
        current: CompareElection;
        previous: CompareElection | undefined;
    }

    const shared = (a: CompareElection, b: CompareElection) =>
        sharedStates(a, b, alaskaPlan);
    const canCompare = (a: CompareElection, b: CompareElection | undefined) =>
        b !== undefined && a !== b && shared(a, b).length > 0;

    /** An election against `previous`, if they share a state, or else the default. */
    function choiceFor(
        current: CompareElection,
        previous?: CompareElection,
    ): Choice {
        return {
            current,
            previous: canCompare(current, previous)
                ? previous
                : defaultPreviousElection(elections, current, (election) =>
                      canCompare(current, election),
                  ),
        };
    }

    // svelte-ignore state_referenced_locally
    let choice: Choice = $state.raw(choiceFor(elections[0]!));
    /** Set once the choices have been read from the URL, which is only then written to. */
    let ready = $state(false);
    /** Fit the scale to the map's swings, rather than always running from D+30 to R+30. */
    let fitScale = $state(true);

    const bySlug = (slug: string | null) =>
        elections.find((election) => election.slug === slug);

    onMount(() => {
        const params = new URLSearchParams(location.search);
        choice = choiceFor(
            bySlug(params.get("current")) ?? elections[0]!,
            bySlug(params.get("previous")),
        );
        fitScale = params.get("scale") !== "full";
        ready = true;
    });

    // Keep the URL in step, so the comparison can be shared or reloaded.
    $effect(() => {
        if (!ready) return;
        const params = new URLSearchParams();
        params.set("current", choice.current.slug);
        if (choice.previous) params.set("previous", choice.previous.slug);
        if (!fitScale) params.set("scale", "full");
        history.replaceState(history.state, "", `?${params}`);
    });

    function selectCurrent(slug: string) {
        const election = bySlug(slug);
        if (election) choice = choiceFor(election, choice.previous);
    }
    function selectPrevious(slug: string) {
        const previous = bySlug(slug);
        if (previous) choice = { ...choice, previous };
    }

    function stateCount(states: PlaceCode[]): string {
        const count = states.filter((state) => state !== "DC").length;
        const text = `${count} ${count === 1 ? "state" : "states"}`;
        return states.includes("DC") ? `${text} + DC` : text;
    }

    const counties = new NationalCounties();
    let loadError: string | null = $state(null);
    /** The elections on the map: the chosen ones, once both have loaded. */
    let drawn: { current: CompareElection; previous: CompareElection } | null =
        $state.raw(null);

    $effect(() => {
        if (!ready) return;
        const { current, previous } = choice;
        loadError = null;
        if (!previous) {
            drawn = null;
            return;
        }
        let superseded = false;
        Promise.all([
            counties.load(current.year, current.office),
            counties.load(previous.year, previous.office),
        ])
            .then(() => {
                if (!superseded) drawn = { current, previous };
            })
            .catch((error: Error) => {
                if (!superseded) loadError = error.message;
            });
        return () => (superseded = true);
    });

    const comparison = $derived.by(() => {
        if (!drawn) return null;
        const { current, previous } = drawn;
        const now = counties.results(current.year, current.office);
        const before = counties.results(previous.year, previous.office);
        if (!now || !before) return null;
        const sameAlaska =
            alaskaPlan(current.year) === alaskaPlan(previous.year);
        const inBoth = (Object.keys(now) as PlaceCode[]).filter(
            (state) => before[state],
        );
        /** The states whose counties are drawn: those with results in both elections. */
        const states = inBoth.filter((state) => state !== "AK" || sameAlaska);
        const swing = nationalSwing(now, before, states);
        return {
            current,
            previous,
            now,
            before,
            swing,
            states: new Set(states),
            alaskaRedrawn: inBoth.includes("AK") && !sameAlaska,
            /** States drawn grey: a race without two opposing sides. */
            oneSided: states.filter((state) => !swing.states.has(state)),
        };
    });

    const fittedMax = $derived(
        comparison ? fittedSwingMax(comparison.swing) : SWING_MAX,
    );
    const scaleMax = $derived(fitScale ? fittedMax : SWING_MAX);
    /** The sides of a state whose current race had an Independent in the top two, if any did. */
    const independentSides = $derived(
        [...(comparison?.swing.states.values() ?? [])].find(
            ({ sides }) => sides.gain === "I" || sides.loss === "I",
        )?.sides,
    );

    function swingIn(area: NationalCounty) {
        const state = comparison?.swing.states.get(area.stateCode);
        const county = state?.counties.get(
            COUNTED_WITH[area.code] ?? area.code,
        );
        return state && county ? { state, county } : null;
    }

    const paint = $derived.by(() => {
        if (!comparison) return null;
        const max = scaleMax;
        return (area: NationalCounty) => {
            const found = swingIn(area);
            return found
                ? {
                      fill: swingFill(
                          found.county.swing,
                          found.state.sides,
                          max,
                      ),
                      grey: false,
                  }
                : { fill: NO_DATA_FILL, grey: true };
        };
    });
    const includes = (stateCode: PlaceCode) =>
        !comparison || comparison.states.has(stateCode);

    let hovered: { area: NationalCounty; x: number; y: number } | null =
        $state.raw(null);
    const hoveredSwing = $derived(hovered ? swingIn(hovered.area) : null);
    const accent = $derived(
        hoveredSwing
            ? PARTY_TEXT_COLORS[
                  swingSide(hoveredSwing.county.swing, hoveredSwing.state.sides)
              ]
            : "var(--no-data)",
    );

    /** A margin's side in one race: its candidate on the left for zero or more, else the other. */
    const sideIn = (margin: number, ends: RaceEnds) =>
        candidateSide(margin >= 0 ? ends.left : ends.right);

    /** The hovered state's race in an election: whether it was a special one. */
    const specialNote = (state: PlaceCode) => {
        if (!comparison) return "";
        const { now, before, current, previous } = comparison;
        const specials = [
            before[state]?.special && previous.label,
            now[state]?.special && current.label,
        ].filter(Boolean);
        return specials.length > 0
            ? ` · Special election: ${specials.join(", ")}`
            : "";
    };

    function openState({ stateCode }: NationalCounty) {
        // DC is a single area, without a page of its own.
        if (!comparison || stateCode === "DC") return;
        const { now, before, current, previous } = comparison;
        const race = (
            { year, office }: CompareElection,
            special: boolean | undefined,
        ) => ({ year, office, special: special ?? false });
        location.assign(
            `${BASE}/${comparePath(
                stateCode,
                race(current, now[stateCode]?.special),
                race(previous, before[stateCode]?.special),
            )}`,
        );
    }

    /** The office's results for the year nearest the current election's. */
    function openOffice(office: Office) {
        const year = officeYears[office].reduce((best, candidate) =>
            Math.abs(candidate - choice.current.year) <
            Math.abs(best - choice.current.year)
                ? candidate
                : best,
        );
        location.assign(`${BASE}/${pagePath(year, office)}/`);
    }

    const backHref = $derived(
        `${BASE}/${pagePath(choice.current.year, choice.current.office)}/${mapQuery(
            choice.current.office,
            { ...DEFAULT_MAP_OPTIONS, mapShapes: "county" },
        )}`,
    );
    const namesOf = (states: PlaceCode[]) =>
        states
            .map((state) => stateNames[state])
            .sort()
            .join(", ");
</script>

<svelte:window onscroll={() => (hovered = null)} />

<Masthead onSelectOffice={openOffice} />

<main class="page">
    <div class="headline-block">
        <a class="back" href={backHref}>
            <ArrowLeft size={14} aria-hidden="true" />{choice.current.label} results
        </a>
        <h1>Comparing elections by county</h1>
    </div>

    <section class="choices" aria-label="Elections to compare">
        <RaceSelect
            label="Current election"
            options={elections.map(({ slug, label }) => ({
                value: slug,
                label,
            }))}
            value={choice.current.slug}
            onSelect={selectCurrent}
        />
        <RaceSelect
            label="Previous election"
            options={elections.map((election) => {
                const states = shared(choice.current, election);
                const same = election === choice.current;
                return {
                    value: election.slug,
                    label: same
                        ? election.label
                        : `${election.label} (${states.length > 0 ? stateCount(states) : "no states in common"})`,
                    disabled: same || states.length === 0,
                };
            })}
            value={choice.previous?.slug ?? ""}
            onSelect={selectPrevious}
        />
    </section>

    <p class="hint">
        {#if choice.previous}
            Each county is shaded by its swing: how far its margin moved from {choice
                .previous.label} to {choice.current.label}. Only counties with
            results in both are compared. Click one to compare its state's
            races.
        {:else}
            No other election shares a state with this one.
        {/if}
    </p>

    {#if comparison}
        {@const { current, previous, swing } = comparison}
        <div class="stats">
            <div>
                <span>{current.label}, these counties</span>
                <b><MarginText margin={swing.overall.current} /></b>
            </div>
            <div>
                <span>{previous.label}, these counties</span>
                <b><MarginText margin={swing.overall.previous} /></b>
            </div>
            <div>
                <span>Swing</span>
                <b><MarginText margin={swing.overall.swing} /></b>
            </div>
            <div>
                <span>Counties compared</span>
                <b>
                    {swing.countyCount.toLocaleString("en-US")}
                    <small>in {stateCount([...swing.states.keys()])}</small>
                </b>
            </div>
        </div>
    {/if}

    <div class="map-panel">
        <CountyMap
            {counties}
            year={(drawn ?? choice).current.year}
            {paint}
            {includes}
            label={comparison
                ? `Map of each county's swing from ${comparison.previous.label} to ${comparison.current.label}`
                : "Map of each county's swing"}
            error={loadError}
            onHover={(area, event) =>
                (hovered =
                    area && event && comparison
                        ? { area, x: event.clientX, y: event.clientY }
                        : null)}
            onSelect={openState}
        />
    </div>

    <SwingLegend
        axis={AXIS}
        max={scaleMax}
        {fittedMax}
        opponent={independentSides?.independentOpponent ?? "R"}
        showIndependent={independentSides !== undefined}
        bind:fit={fitScale}
    />

    <p class="note">
        Margins are between each race's top two candidates statewide, as shares
        of all votes cast. Where one of them was neither a Democrat nor a
        Republican, they stand in for the party missing from the top two.
        Figures are added up from the results by county, which in ranked-choice
        races count first choices. Alaska is compared by state house district.
        Where a state held a regular and a special election together, the
        regular one is used.
        {#if comparison && comparison.oneSided.length > 0}
            Grey, as the top two were on the same side or there was only one
            candidate: {namesOf(comparison.oneSided)}.
        {/if}
        {#if comparison?.alaskaRedrawn}
            Alaska is left out, as its districts were redrawn for 2022.
        {/if}
    </p>
</main>

<HoverBox point={hovered} {accent}>
    {#if hovered && comparison}
        {@const { current, previous } = comparison}
        <h3>{hovered.area.name}</h3>
        <div class="meta">
            {stateNames[hovered.area.stateCode]}{specialNote(
                hovered.area.stateCode,
            )}
        </div>
        {#if hoveredSwing}
            {@const { state, county } = hoveredSwing}
            <div class="swing">
                <MarginText
                    margin={county.swing}
                    side={swingSide(county.swing, state.sides)}
                />
                <small>swing</small>
            </div>
            <table>
                <tbody>
                    {#each [{ election: previous, ends: state.previous, margin: county.previous }, { election: current, ends: state.current, margin: county.current }] as row (row.election.slug)}
                        <tr>
                            <td>
                                {row.election.label}
                                <div class="meta">
                                    {row.ends.left.name} v. {row.ends.right
                                        .name}
                                </div>
                            </td>
                            <td class="number">
                                <MarginText
                                    margin={row.margin}
                                    side={sideIn(row.margin, row.ends)}
                                />
                            </td>
                        </tr>
                    {/each}
                </tbody>
            </table>
        {:else}
            <div class="meta">
                {comparison.swing.states.has(hovered.area.stateCode)
                    ? "No results in both elections."
                    : "Not compared: one race's top two candidates were on the same side, or it had only one."}
            </div>
        {/if}
    {/if}
</HoverBox>

<style>
    .headline-block {
        padding: 22px 0 16px;
        border-bottom: 4px solid var(--rule);
    }
    .back {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font: 500 13px var(--mono);
        color: var(--muted);
        text-decoration: none;
    }
    .back:hover {
        color: var(--ink);
    }
    h1 {
        font-weight: 800;
        font-size: clamp(26px, 3.6vw, 38px);
        line-height: 1.08;
        letter-spacing: -0.02em;
        margin: 6px 0 0;
        font-variation-settings: "wdth" 85;
        text-wrap: balance;
    }
    .choices {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 14px 32px;
        margin-top: 18px;
    }
    .hint {
        color: var(--muted);
        margin: 14px 0 0;
        font-size: 15px;
        line-height: 1.4;
    }
    .stats {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 36px;
        margin: 14px 0;
        padding: 10px 0;
        border-top: 1px solid var(--hairline);
        border-bottom: 1px solid var(--hairline);
    }
    .stats > div {
        display: flex;
        flex-direction: column;
    }
    .stats > div > span {
        font-size: 13px;
        color: var(--muted);
    }
    .stats b {
        font: 500 22px var(--mono);
        letter-spacing: -0.02em;
    }
    .stats small {
        font: 400 13px var(--sans);
        letter-spacing: 0;
        color: var(--muted);
    }
    .map-panel {
        position: relative;
        overflow: hidden;
        background: var(--panel);
        padding: 18px 18px 12px;
        margin-top: 14px;
    }
    .note {
        font-size: 13px;
        color: var(--muted);
        margin: 10px 0 0;
        max-width: 75ch;
    }
    @media (max-width: 560px) {
        .map-panel {
            padding: 10px 8px 8px;
        }
    }
</style>
