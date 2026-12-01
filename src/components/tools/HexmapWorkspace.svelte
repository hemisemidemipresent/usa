<!--
    The hexmap editor's workspace for one state. Its cells come either from a House hexmap (that
    map's grid, turned as the state is turned there) or from the state's geographic district map,
    north up, with a grid whose size, position and orientation can be changed. Cells start in the
    district that holds most of them; paint them into other districts and export the result in
    the hex files' format. Work is saved in this browser as you go.
-->
<script lang="ts">
    import { onMount } from "svelte";
    import {
        editorPalette,
        type EditorBase,
        exportState,
        importState,
        replaceState,
        summarise,
    } from "../../lib/hex-editor.ts";
    import {
        cellCorners,
        cellsInOutline,
        gridLattice,
        orientDistrict,
        outlineRings,
        pathPolygons,
        polygonsArea,
        polygonsBounds,
        signedArea,
        simplifyRing,
        splitIntoCells,
        type GridSettings,
        type HexCell,
        type HexLattice,
        type Point,
    } from "../../lib/hex-lattice.ts";
    import {
        fetchGeoStateShapes,
        fetchHexShapes,
    } from "../../lib/results-client.ts";
    import type {
        ElectionYear,
        HexDistrictShape,
        HexMapShapes,
        StateCode,
    } from "../../lib/types.ts";
    import HexEditorMap from "./HexEditorMap.svelte";

    interface Props {
        /** Start from the state's geographic map (north up) or from a House hexmap. */
        base: EditorBase;
        stateCode: StateCode;
        stateName: string;
        /** The districts being drawn: the geographic map's year, or the year a hexmap is redrawn for. */
        year: ElectionYear;
        /** The House hexmap to start from (base "house" only). */
        hexYear: ElectionYear;
    }

    let { base, stateCode, stateName, year, hexYear }: Props = $props();

    const geo = base === "geo";
    /** What the cells start from, for the page's wording. */
    const sourceLabel = geo
        ? `the ${year} district map`
        : `the ${hexYear} House hexmap`;

    // House hexmap base: the whole file, so the edited state can be put back into it.
    let sourceFile: HexMapShapes | null = $state.raw(null);
    // Geographic base: the districts, their outer edge, and its bounding box.
    let geoDistricts: { district: string; polygons: Point[][] }[] = [];
    let rawOutline: Point[][] = [];
    let outlineBounds: [number, number, number, number] = [0, 0, 0, 0];

    /** The districts drawn dashed for reference: the starting map's. */
    let referenceShapes: Record<string, { path: string }> | null =
        $state.raw(null);
    let grid: GridSettings = $state.raw({
        spacing: 30,
        orientation: "pointy",
        shift: [0, 0],
        minCoverage: 0.1,
        clip: true,
        simplify: 0,
    });
    let lattice: HexLattice | null = $state.raw(null);
    let cells: HexCell[] = $state.raw([]);
    let assignment: (string | null)[] = $state.raw([]);
    let districtCount = $state(0);
    /** The number of districts in the starting map. */
    let sourceCount = $state(0);
    let brush: string | null = $state("1");
    let showReference = $state(true);
    let error: string | null = $state(null);
    /** Whether cells were painted since they were laid out: a new grid then keeps the painting. */
    let edited = false;
    /** Label positions moved by hand, by district; the others sit on the cell nearest the middle. */
    let labels: Record<string, Point> = $state.raw({});
    /** Labels typed in for districts, by district number; the others show their number. */
    let names: Record<string, string> = $state.raw({});

    interface Snapshot {
        assignment: (string | null)[];
        labels: Record<string, Point>;
        names: Record<string, string>;
        districtCount: number;
        grid: GridSettings;
        lattice: HexLattice | null;
        cells: HexCell[];
        edited: boolean;
    }
    let history: Snapshot[] = [];

    const storageKey = geo
        ? `hexmap-editor/geo/${stateCode}/${year}`
        : `hexmap-editor/${stateCode}/${hexYear}-to-${year}`;
    const districts = $derived(
        Array.from({ length: districtCount }, (_, i) => String(i + 1)),
    );
    const colours = $derived(
        Object.fromEntries(
            editorPalette(districts.length).map((colour, i) => [
                districts[i],
                colour,
            ]),
        ),
    );
    const editedCells = $derived(
        cells.map((cell, i) => ({ ...cell, district: assignment[i] ?? null })),
    );
    const merged = $derived.by(() => {
        if (!lattice) return {};
        const shapes = exportState(lattice, editedCells, districts);
        for (const [district, point] of Object.entries(labels)) {
            const shape = shapes[district];
            if (shape) shapes[district] = { ...shape, labelPoint: point };
        }
        return shapes;
    });
    const movedLabels = $derived(new Set(Object.keys(labels)));
    const nameOf = (district: string) => names[district] ?? district;
    /** Labels used by more than one district: the export's keys must differ. */
    const duplicateNames = $derived.by(() => {
        const seen = new Map<string, number>();
        for (const district of districts) {
            const name = nameOf(district);
            seen.set(name, (seen.get(name) ?? 0) + 1);
        }
        return new Set(
            [...seen].filter(([, count]) => count > 1).map(([name]) => name),
        );
    });
    /** The districts keyed by their labels, as they are exported. */
    const named = $derived(
        Object.fromEntries(
            Object.entries(merged).map(([district, shape]) => [
                nameOf(district),
                shape,
            ]),
        ),
    );
    const hexArea = $derived(
        lattice ? Math.abs(signedArea(cellCorners(lattice, 0, 0))) : 1,
    );
    const summaries = $derived(summarise(editedCells, districts, hexArea));
    /** The whole map's area in hexagons, for each district's share of it. */
    const totalHexagons = $derived(
        cells.reduce((sum, cell) => sum + polygonsArea(cell.polygons), 0) /
            hexArea,
    );
    const unassigned = $derived(assignment.filter((d) => d === null).length);
    const facts = $derived.by(() => {
        if (!lattice) return null;
        const total = cells.reduce((s, c) => s + polygonsArea(c.polygons), 0);
        const whole = cells.filter(
            (c) => polygonsArea(c.polygons) > hexArea * 0.99,
        ).length;
        // Neighbour steps of an upright (pointy-topped) grid point at 0°, 60°, 120°…
        const angle = (Math.atan2(lattice.q[1], lattice.q[0]) * 180) / Math.PI;
        const turn = (((((angle % 60) + 60) % 60) + 30) % 60) - 30;
        return {
            hexagons: total / hexArea,
            cells: cells.length,
            whole,
            // On screen y points down, so a negative turn is anticlockwise.
            tilt: -turn,
        };
    });
    const reference = $derived(showReference ? referenceShapes : null);

    function save() {
        try {
            localStorage.setItem(
                storageKey,
                JSON.stringify({
                    districtCount,
                    assignment,
                    labels,
                    names,
                    ...(geo ? { grid, edited } : {}),
                }),
            );
        } catch {
            // Storage full or disabled: the work stays on the page until it is closed.
        }
    }

    /** A grid spacing that gives each district about six hexagons. */
    function defaultSpacing(outline: Point[][], count: number): number {
        const area = polygonsArea(outline);
        const hexagons = Math.max(count, 1) * 6;
        return Math.round(Math.sqrt(area / hexagons / (Math.sqrt(3) / 2)));
    }

    /** The cells of a geographic map under a grid. */
    function layOut(settings: GridSettings) {
        const outline = rawOutline
            .map((ring) => simplifyRing(ring, settings.simplify))
            .filter((ring) => ring.length >= 3);
        const next = gridLattice(settings, [
            outlineBounds[0],
            outlineBounds[1],
        ]);
        return {
            lattice: next,
            cells: cellsInOutline(next, outline, geoDistricts, settings),
        };
    }

    onMount(async () => {
        try {
            let saved: {
                districtCount: number;
                assignment: (string | null)[];
                labels?: Record<string, Point>;
                names?: Record<string, string>;
                grid?: GridSettings;
                edited?: boolean;
            } | null = null;
            try {
                saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
            } catch {
                saved = null;
            }

            if (geo) {
                const file = await fetchGeoStateShapes(year, stateCode);
                geoDistricts = Object.entries(file.districts).map(
                    ([district, shape]) => ({
                        district,
                        polygons: orientDistrict(pathPolygons(shape.path)),
                    }),
                );
                if (!geoDistricts.length)
                    throw new Error(`No ${stateCode} districts in ${year}`);
                rawOutline = outlineRings(file.outline);
                outlineBounds = polygonsBounds(rawOutline);
                referenceShapes = file.districts;
                sourceCount = geoDistricts.length;
                grid = saved?.grid ?? {
                    ...grid,
                    spacing: defaultSpacing(rawOutline, sourceCount),
                };
                ({ lattice, cells } = layOut(grid));
            } else {
                sourceFile = await fetchHexShapes(hexYear);
                const source = sourceFile[stateCode];
                if (!source) throw new Error(`No ${stateCode} in ${hexYear}`);
                ({ lattice, cells } = splitIntoCells(source));
                referenceShapes = source;
                sourceCount = Object.keys(source).length;
            }

            if (saved && saved.assignment.length === cells.length) {
                districtCount = saved.districtCount;
                assignment = saved.assignment;
                labels = saved.labels ?? {};
                names = saved.names ?? {};
                edited = saved.edited ?? true;
            } else {
                districtCount = sourceCount;
                assignment = cells.map((cell) => cell.district);
            }
        } catch (caught) {
            error = (caught as Error).message;
        }
    });

    function snapshot(): Snapshot {
        return {
            assignment,
            labels,
            names,
            districtCount,
            grid,
            lattice,
            cells,
            edited,
        };
    }

    function remember() {
        history.push(snapshot());
        if (history.length > 200) history.shift();
    }

    function moveLabel(district: string, point: Point) {
        labels = { ...labels, [district]: point };
        save();
    }

    function resetLabel(district: string) {
        if (!(district in labels)) return;
        remember();
        labels = Object.fromEntries(
            Object.entries(labels).filter(([d]) => d !== district),
        );
        save();
    }

    /** Gives a district a label; an empty one (or its own number) goes back to the number. */
    function rename(district: string, value: string) {
        const name = value.trim();
        if (name === nameOf(district)) return;
        remember();
        const { [district]: _, ...rest } = names;
        names =
            name && name !== district ? { ...rest, [district]: name } : rest;
        save();
    }

    function resetLabels() {
        if (Object.keys(labels).length === 0) return;
        remember();
        labels = {};
        save();
    }

    function paint(index: number, erase: boolean) {
        const value = erase ? null : brush;
        if (assignment[index] === value) return;
        assignment = assignment.map((d, i) => (i === index ? value : d));
        edited = true;
        save();
    }

    function undo() {
        const previous = history.pop();
        if (previous) {
            ({
                assignment,
                labels,
                names,
                districtCount,
                grid,
                lattice,
                cells,
                edited,
            } = previous);
            gridChange = null;
            save();
        }
    }

    function resetToSource() {
        if (!confirmReset) {
            confirmReset = true;
            return;
        }
        confirmReset = false;
        remember();
        assignment = cells.map((cell) => cell.district);
        districtCount = sourceCount;
        labels = {};
        names = {};
        edited = false;
        save();
    }
    let confirmReset = $state(false);

    /**
     * The grid as it was when the current change to it began (a slider drag), and the districts
     * then: every step of the change re-lays the cells from these, so dragging back and forth
     * does not wear the painting down.
     */
    let gridChange: {
        shapes: Record<string, HexDistrictShape>;
        edited: boolean;
    } | null = null;

    /** Changes the grid; cells are laid out again and keep their districts. */
    function setGrid(patch: Partial<GridSettings>) {
        if (!geo || !lattice) return;
        if (!gridChange) {
            remember();
            gridChange = { shapes: merged, edited };
        }
        const next = { ...grid, ...patch };
        if (!(next.spacing >= 4)) return;
        grid = next;
        const laidOut = layOut(next);
        lattice = laidOut.lattice;
        cells = laidOut.cells;
        // Painted districts carry over to the new cells; unpainted ones (and cells beyond the
        // painted ones) follow the map.
        const painted = gridChange.edited
            ? importState(lattice, cells, gridChange.shapes)
            : cells;
        assignment = painted.map(
            (cell, i) => cell.district ?? cells[i]?.district ?? null,
        );
        save();
    }

    /** The end of a change to the grid (a slider let go). */
    function endGridChange() {
        gridChange = null;
    }

    function setDistrictCount(count: number) {
        const next = Math.max(1, Math.min(60, Math.round(count) || 1));
        remember();
        districtCount = next;
        // Cells of districts that no longer exist become unassigned.
        assignment = assignment.map((d) => (d && Number(d) > next ? null : d));
        if (brush && Number(brush) > next) brush = "1";
        names = Object.fromEntries(
            Object.entries(names).filter(([d]) => Number(d) <= next),
        );
        edited = true;
        save();
    }

    function download(name: string, value: unknown) {
        const blob = new Blob([JSON.stringify(value) + "\n"], {
            type: "application/json",
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = name;
        link.click();
        URL.revokeObjectURL(url);
    }

    function exportStateFile() {
        if (duplicateNames.size) return;
        download(
            geo
                ? `hexmap-${stateCode}-${year}.json`
                : `hex${year}-${stateCode}.json`,
            { [stateCode]: named },
        );
    }

    function exportWholeFile() {
        if (!sourceFile || duplicateNames.size) return;
        download(`hex${year}.json`, replaceState(sourceFile, stateCode, named));
    }

    async function importFile(event: Event) {
        const input = event.currentTarget as HTMLInputElement;
        const file = input.files?.[0];
        input.value = "";
        if (!file || !lattice) return;
        try {
            const parsed = JSON.parse(await file.text()) as Record<
                string,
                unknown
            >;
            const file = (parsed[stateCode] ?? parsed) as Record<
                string,
                HexDistrictShape
            >;
            // Numbered districts keep their numbers; others (named ones) take the free numbers
            // and keep their names as labels.
            const keys = Object.keys(file);
            const ids = new Map<string, string>();
            for (const key of keys)
                if (/^[1-9]\d*$/.test(key)) ids.set(key, key);
            const taken = new Set(ids.values());
            let free = 1;
            for (const key of keys) {
                if (ids.has(key)) continue;
                while (taken.has(String(free))) free++;
                ids.set(key, String(free));
                taken.add(String(free));
            }
            const shapes = Object.fromEntries(
                keys.map((key) => [ids.get(key) as string, file[key]]),
            ) as Record<string, HexDistrictShape>;
            remember();
            names = Object.fromEntries(
                keys
                    .filter((key) => ids.get(key) !== key)
                    .map((key) => [ids.get(key) as string, key]),
            );
            const imported = importState(lattice, cells, shapes);
            assignment = imported.map((cell) => cell.district);
            // Keep the file's label positions where they differ from the automatic ones.
            const automatic = exportState(
                lattice,
                imported,
                Object.keys(shapes),
            );
            labels = Object.fromEntries(
                Object.entries(shapes)
                    .filter(([district, shape]) => {
                        const auto = automatic[district]?.labelPoint;
                        return (
                            !auto ||
                            Math.hypot(
                                shape.labelPoint[0] - auto[0],
                                shape.labelPoint[1] - auto[1],
                            ) > 0.5
                        );
                    })
                    .map(([district, shape]) => [district, shape.labelPoint]),
            );
            districtCount = Math.max(
                ...Object.keys(shapes).map(Number).filter(Number.isFinite),
                1,
            );
            edited = true;
            save();
            error = null;
        } catch (caught) {
            error = `Could not import ${file.name}: ${(caught as Error).message}`;
        }
    }

    function onKey(event: KeyboardEvent) {
        // Inside a text box, Ctrl+Z undoes typing rather than painting.
        if (event.target instanceof HTMLInputElement) return;
        if (
            (event.ctrlKey || event.metaKey) &&
            event.key.toLowerCase() === "z"
        ) {
            event.preventDefault();
            undo();
        }
    }
</script>

<svelte:window onkeydown={onKey} onpointerup={endGridChange} />

<p class="lede">
    Starting from {sourceLabel}{geo ? ", north up" : ""}. Pick a district on the
    right, then press and drag across the hexagons to paint them (drag with the
    right button to unassign them). Drag a district's number to move its label
    (double-click it to put it back). Dashed lines show the districts of {sourceLabel}.
    Work is saved in this browser as you go.
</p>

{#if error}
    <p class="error">{error}</p>
{/if}

{#if facts}
    <dl class="facts">
        <div>
            <dt>Area</dt>
            <dd>{facts.hexagons.toFixed(1)} hexagons</dd>
        </div>
        <div>
            <dt>Cells</dt>
            <dd>
                {facts.cells} ({facts.whole} whole, {facts.cells - facts.whole}
                cut by the border)
            </dd>
        </div>
        <div>
            <dt>Per district</dt>
            <dd>
                {(facts.hexagons / Math.max(districtCount, 1)).toFixed(1)} hexagons
            </dd>
        </div>
        {#if !geo}
            <div>
                <dt>Grid tilt</dt>
                <dd>
                    {Math.abs(facts.tilt).toFixed(1)}° {facts.tilt >= 0
                        ? "anticlockwise"
                        : "clockwise"}
                </dd>
            </div>
        {/if}
        <div>
            <dt>Unassigned cells</dt>
            <dd>{unassigned}</dd>
        </div>
    </dl>
{/if}

<div class="workspace">
    <div class="map">
        {#if lattice}
            <HexEditorMap
                {cells}
                {assignment}
                {colours}
                districts={merged}
                {reference}
                {movedLabels}
                {names}
                onPaintStart={remember}
                onPaint={paint}
                onLabelMoveStart={remember}
                onLabelMove={moveLabel}
                onLabelReset={resetLabel}
            />
        {:else if !error}
            <p>Loading {sourceLabel}…</p>
        {/if}
    </div>

    <aside>
        {#if geo && lattice}
            <h2>Grid</h2>
            <div class="grid-controls">
                <label>
                    <span>Hexagon size</span>
                    <input
                        type="range"
                        min="6"
                        max="160"
                        step="0.5"
                        value={grid.spacing}
                        oninput={(event) =>
                            setGrid({
                                spacing: Number(event.currentTarget.value),
                            })}
                        onchange={endGridChange}
                    />
                    <input
                        class="number"
                        type="number"
                        min="4"
                        step="0.5"
                        value={grid.spacing}
                        onchange={(event) => {
                            setGrid({
                                spacing: Number(event.currentTarget.value),
                            });
                            endGridChange();
                        }}
                    />
                </label>
                <label>
                    <span>Shift right</span>
                    <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        value={grid.shift[0]}
                        oninput={(event) =>
                            setGrid({
                                shift: [
                                    Number(event.currentTarget.value),
                                    grid.shift[1],
                                ],
                            })}
                        onchange={endGridChange}
                    />
                    <output>{Math.round(grid.shift[0] * 100)}%</output>
                </label>
                <label>
                    <span>Shift down</span>
                    <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        value={grid.shift[1]}
                        oninput={(event) =>
                            setGrid({
                                shift: [
                                    grid.shift[0],
                                    Number(event.currentTarget.value),
                                ],
                            })}
                        onchange={endGridChange}
                    />
                    <output>{Math.round(grid.shift[1] * 100)}%</output>
                </label>
                <label>
                    <span>Smallest border cell</span>
                    <input
                        type="range"
                        min="0"
                        max="0.9"
                        step="0.01"
                        value={grid.minCoverage}
                        oninput={(event) =>
                            setGrid({
                                minCoverage: Number(event.currentTarget.value),
                            })}
                        onchange={endGridChange}
                    />
                    <output>{Math.round(grid.minCoverage * 100)}%</output>
                </label>
                <label>
                    <span>Smooth border</span>
                    <input
                        type="range"
                        min="0"
                        max="20"
                        step="0.5"
                        value={grid.simplify}
                        disabled={!grid.clip}
                        oninput={(event) =>
                            setGrid({
                                simplify: Number(event.currentTarget.value),
                            })}
                        onchange={endGridChange}
                    />
                    <output>{grid.simplify}</output>
                </label>
                <div class="choices">
                    <span>Hexagons</span>
                    <label class="toggle">
                        <input
                            type="radio"
                            name="orientation"
                            checked={grid.orientation === "pointy"}
                            onchange={() => {
                                setGrid({ orientation: "pointy" });
                                endGridChange();
                            }}
                        />
                        Pointy top
                    </label>
                    <label class="toggle">
                        <input
                            type="radio"
                            name="orientation"
                            checked={grid.orientation === "flat"}
                            onchange={() => {
                                setGrid({ orientation: "flat" });
                                endGridChange();
                            }}
                        />
                        Flat top
                    </label>
                </div>
                <label class="toggle">
                    <input
                        type="checkbox"
                        checked={grid.clip}
                        onchange={(event) => {
                            setGrid({ clip: event.currentTarget.checked });
                            endGridChange();
                        }}
                    />
                    Cut border cells to the state's outline
                </label>
            </div>
            <p class="hint">
                Size is the distance between neighbouring hexagons' centres, on
                a map
                {Math.round(outlineBounds[2] - outlineBounds[0])} × {Math.round(
                    outlineBounds[3] - outlineBounds[1],
                )} units. Shifts move the grid by part of the distance after which
                it repeats. Changing the grid keeps what you have painted.
            </p>
        {/if}

        <h2>Districts</h2>
        <label class="count">
            Number of districts
            <input
                type="number"
                min="1"
                max="60"
                value={districtCount}
                onchange={(event) =>
                    setDistrictCount(Number(event.currentTarget.value))}
            />
        </label>
        <ul class="brushes">
            {#each summaries as summary (summary.district)}
                <li class="brush">
                    <button
                        type="button"
                        aria-pressed={brush === summary.district}
                        aria-label="Paint district {summary.district}"
                        onclick={() => (brush = summary.district)}
                    >
                        <span
                            class="swatch"
                            style:background={colours[summary.district]}
                        ></span>
                        <span></span>
                        <span class="figures">
                            {summary.cells} cells · {summary.hexagons.toFixed(
                                1,
                            )} hex · {totalHexagons
                                ? (
                                      (summary.hexagons / totalHexagons) *
                                      100
                                  ).toFixed(1)
                                : "0.0"}%
                        </span>
                        {#if summary.cells && !summary.contiguous}
                            <span class="warning">in pieces</span>
                        {/if}
                    </button>
                    <input
                        class="name"
                        class:clash={duplicateNames.has(
                            nameOf(summary.district),
                        )}
                        type="text"
                        value={nameOf(summary.district)}
                        placeholder={summary.district}
                        aria-label="Label for district {summary.district}"
                        title="District {summary.district}'s label: type to rename it"
                        onfocus={() => (brush = summary.district)}
                        onchange={(event) => {
                            rename(summary.district, event.currentTarget.value);
                            event.currentTarget.value = nameOf(
                                summary.district,
                            );
                        }}
                        onkeydown={(event) => {
                            if (event.key === "Enter")
                                event.currentTarget.blur();
                        }}
                    />
                </li>
            {/each}
            <li>
                <button
                    type="button"
                    aria-pressed={brush === null}
                    onclick={() => (brush = null)}
                >
                    <span class="swatch erase"></span>
                    <span class="erase-name">Unassign</span>
                </button>
            </li>
        </ul>

        <div class="actions">
            <button type="button" onclick={undo}>Undo</button>
            <button type="button" onclick={resetToSource}>
                {confirmReset
                    ? `Really reset to ${geo ? "the map" : hexYear}?`
                    : `Reset to ${geo ? "the map" : hexYear}`}
            </button>
            <button
                type="button"
                onclick={resetLabels}
                disabled={movedLabels.size === 0}
            >
                Reset labels
            </button>
            <label class="toggle">
                <input type="checkbox" bind:checked={showReference} />
                Show {geo ? year : hexYear} districts
            </label>
        </div>

        <h2>Save</h2>
        {#if duplicateNames.size}
            <p class="error">
                More than one district is labelled {[...duplicateNames].join(
                    ", ",
                )}: give each its own label to download.
            </p>
        {/if}
        <div class="actions">
            <button
                type="button"
                onclick={exportStateFile}
                disabled={duplicateNames.size > 0}
            >
                Download {stateCode}{geo ? " hexmap" : " only"}
            </button>
            {#if !geo}
                <button
                    type="button"
                    onclick={exportWholeFile}
                    disabled={duplicateNames.size > 0}
                >
                    Download hex{year}.json
                </button>
            {/if}
            <label class="import">
                Import a {stateCode} file
                <input
                    type="file"
                    accept="application/json,.json"
                    onchange={importFile}
                />
            </label>
        </div>
        <p class="hint">
            {#if geo}
                “hexmap-{stateCode}-{year}.json” holds {stateName}'s districts
                in the hex files' format, in the coordinates of its own map.
            {:else}
                “hex{year}.json” is the {hexYear} hexmap with {stateName} replaced,
                in the same format as public/data/shapes/hex{hexYear}.json.
            {/if}
            {#if unassigned}<strong>
                    {unassigned} cells are still unassigned
                </strong> and would be left out.{/if}
        </p>
    </aside>
</div>

<style>
    .lede {
        margin: 12px 0 0;
        color: var(--muted);
        max-width: 70ch;
    }
    .error {
        color: var(--republican-text);
    }
    .facts {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 36px;
        margin: 14px 0;
        padding: 10px 0;
        border-bottom: 1px solid var(--hairline);
    }
    .facts div {
        display: flex;
        flex-direction: column;
    }
    dt {
        font-size: 13px;
        color: var(--muted);
    }
    dd {
        margin: 0;
        font: 500 18px var(--mono);
    }
    .workspace {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 300px;
        gap: 24px;
        align-items: start;
    }
    .map {
        background: var(--panel);
        padding: 12px;
    }
    aside h2 {
        font-size: 16px;
        margin: 0 0 8px;
    }
    .grid-controls {
        display: grid;
        gap: 6px;
        margin-bottom: 6px;
        font-size: 14px;
    }
    .grid-controls > label:not(.toggle) {
        display: grid;
        grid-template-columns: 9.5em minmax(0, 1fr) 4.2em;
        gap: 8px;
        align-items: center;
    }
    .grid-controls input[type="range"] {
        width: 100%;
    }
    .grid-controls output,
    .grid-controls .number {
        font: 500 13px var(--mono);
        text-align: right;
    }
    .grid-controls .number {
        width: 100%;
        padding: 2px 4px;
    }
    .choices {
        display: grid;
        grid-template-columns: 9.5em auto auto;
        gap: 8px;
        align-items: center;
        justify-content: start;
        white-space: nowrap;
    }
    .count {
        display: flex;
        gap: 8px;
        align-items: center;
        font-size: 14px;
        margin-bottom: 8px;
    }
    .count input {
        width: 4.5em;
        font: 500 15px var(--mono);
        padding: 4px 6px;
    }
    .brushes {
        list-style: none;
        margin: 0 0 14px;
        padding: 0;
        display: grid;
        gap: 2px;
        max-height: 50vh;
        overflow: auto;
    }
    .brush {
        display: grid;
    }
    .brush > * {
        grid-area: 1 / 1;
    }
    .brushes button {
        width: 100%;
        display: grid;
        grid-template-columns: 18px 5.5em 1fr;
        gap: 8px;
        align-items: center;
        text-align: left;
        background: none;
        border: 1px solid transparent;
        padding: 4px 6px;
        cursor: pointer;
        font-size: 14px;
    }
    .brushes button:hover {
        background: var(--hover);
    }
    .brushes button[aria-pressed="true"] {
        border-color: var(--ink);
    }
    .swatch {
        width: 18px;
        height: 14px;
        display: block;
    }
    .swatch.erase {
        background: var(--panel);
        outline: 1px dashed var(--muted);
        outline-offset: -1px;
    }
    .name {
        /* Sits over the button's second column. */
        align-self: start;
        margin: 3px 0 0 32px;
        width: 5.5em;
        height: 22px;
        box-sizing: border-box;
        padding: 0 4px;
        font: 600 14px var(--mono);
        background: transparent;
        color: inherit;
        border: 1px solid transparent;
    }
    .name:hover,
    .name:focus {
        border-color: var(--muted);
        background: var(--page);
    }
    .name.clash {
        border-color: var(--republican-text);
        color: var(--republican-text);
    }
    .erase-name {
        grid-column: 2 / -1;
        font: 600 14px var(--mono);
    }
    .figures {
        font: 400 12px var(--mono);
        color: var(--muted);
    }
    .warning {
        font: 500 11px var(--mono);
        color: var(--republican-text);
        grid-column: 3;
    }
    .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 14px;
    }
    .actions button,
    .import {
        background: none;
        border: 1px solid var(--ink);
        padding: 6px 10px;
        cursor: pointer;
        font: 500 13px var(--mono);
    }
    .actions button:disabled {
        opacity: 0.45;
        cursor: default;
    }
    .actions button:hover:not(:disabled),
    .import:hover {
        background: var(--hover);
    }
    .import input {
        display: block;
        margin-top: 4px;
        font-size: 12px;
    }
    .toggle {
        display: flex;
        gap: 6px;
        align-items: center;
        font-size: 14px;
    }
    .hint {
        font-size: 13px;
        color: var(--muted);
        margin-top: 0;
    }
    @media (max-width: 820px) {
        .workspace {
            grid-template-columns: 1fr;
        }
    }
</style>
