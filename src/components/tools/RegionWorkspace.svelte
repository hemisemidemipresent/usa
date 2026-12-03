<!--
    The region editor's workspace for one state. The state is laid out as a set number of hexagons'
    worth of area over its county map. Each region picks its counties (which give its votes), its
    core hexagons (always its own) and buffer hexagons (shared with neighbouring regions, handed out
    race by race). The region list shows each region's smallest, average and largest share of the
    votes across the state's races, and whether its core and buffer can make every one of those
    sizes; the preview lays the map out for any race. Work is saved in this browser as you go.
-->
<script lang="ts">
    import ChevronLeft from "@lucide/svelte/icons/chevron-left";
    import ChevronRight from "@lucide/svelte/icons/chevron-right";
    import X from "@lucide/svelte/icons/x";
    import { onMount } from "svelte";
    import {
        defaultCountyMap,
        REGION_MAP_STATES,
    } from "../../lib/county-results.ts";
    import { editorPalette } from "../../lib/hex-editor.ts";
    import {
        cellCorners,
        mergeCells,
        polygonsArea,
        polygonsToPath,
        type HexCell,
        type HexLattice,
    } from "../../lib/hex-lattice.ts";
    import {
        DEFAULT_PRIORITY,
        layOutRegionMap,
        regionVotes,
        type RegionLayout,
    } from "../../lib/region-cells.ts";
    import {
        autoDraw,
        bufferBorders,
        buildCellMap,
        cellMapShapes,
        cellNeighbours,
        countyRings,
        layOutCells,
        paintFromShapes,
        raceRegionVotes,
        regionCapacity,
        regionKeys,
        shareStats,
        type CellPaint,
        type CountyRings,
        type EditorRegion,
    } from "../../lib/region-editor.ts";
    import {
        fetchCountyResults,
        fetchCountyResultsIndex,
        fetchCountyShapes,
        fetchRegionMap,
    } from "../../lib/results-client.ts";
    import type {
        CountyResults,
        CountyShapes,
        RegionCellMap,
        RegionGridSettings,
        RegionPriority,
        RegionMap,
        StateCode,
    } from "../../lib/types.ts";
    import RegionEditorMap from "./RegionEditorMap.svelte";

    interface Props {
        stateCode: StateCode;
        stateName: string;
    }

    let { stateCode, stateName }: Props = $props();

    const countyMap = defaultCountyMap(stateCode, 2026);
    const storageKey = `region-editor/${stateCode}`;
    const hasOldRegions = REGION_MAP_STATES.has(stateCode);

    let countyShapes: CountyShapes | null = $state.raw(null);
    let counties: CountyRings[] = [];
    let hexagons = $state(200);
    let grid: RegionGridSettings = $state.raw({
        orientation: "pointy",
        shift: [0, 0],
        clip: true,
        splitBuffers: false,
    });
    let lattice: HexLattice | null = $state.raw(null);
    let cells: HexCell[] = $state.raw([]);
    let paint: CellPaint[] = $state.raw([]);
    let regions: EditorRegion[] = $state.raw([]);
    let countyRegion: Record<string, string> = $state.raw({});
    let useBuffers = $state(true);
    let bufferDepth = $state(1);

    let view: "counties" | "cells" | "preview" = $state("counties");
    let brush: string | null = $state(null);
    let tool: "core" | "buffer" = $state("core");
    let error: string | null = $state(null);
    let notice: string | null = $state(null);

    /** The state's races with county results, oldest first. */
    let races: { key: string; label: string; results: CountyResults }[] =
        $state.raw([]);
    let racesLoaded = $state(false);
    /** The race the preview is laid out for: a key from `races`, or "" for the average. */
    let previewRace = $state("");
    /** How far, in hexagons, a region's area may stray from its share of the votes. */
    let tolerance = $state(1);
    /** How regions choose which buffer cells to take (saved in the file). */
    let priority: RegionPriority = $state.raw({ ...DEFAULT_PRIORITY });
    /** Whether the preview shows each region's core cells in full colour over the rest. */
    let showCores = $state(true);

    interface Snapshot {
        hexagons: number;
        grid: RegionGridSettings;
        lattice: HexLattice | null;
        cells: HexCell[];
        paint: CellPaint[];
        regions: EditorRegion[];
        countyRegion: Record<string, string>;
    }
    let history: Snapshot[] = [];

    const ids = $derived(regions.map((r) => r.id));
    const names = $derived(
        Object.fromEntries(regions.map((r) => [r.id, r.name])),
    );
    const colours = $derived(
        Object.fromEntries(
            editorPalette(Math.max(regions.length, 1)).map((colour, i) => [
                regions[i]?.id ?? "",
                colour,
            ]),
        ),
    );
    const adjacency = $derived(cellNeighbours(cells));
    const totalArea = $derived(
        cells.reduce((sum, cell) => sum + polygonsArea(cell.polygons), 0),
    );
    /** The area of one hexagon of the state's `hexagons`. */
    const hexArea = $derived(totalArea / Math.max(hexagons, 1));
    /** The painting as exported: without buffers, buffer cells go to their first region. */
    const effectivePaint = $derived(
        useBuffers
            ? paint
            : paint.map((p) =>
                  p.core || !p.buffer.length
                      ? p
                      : { core: p.buffer[0] as string, buffer: [] },
              ),
    );
    const raceVotes = $derived(
        races
            .filter((race) => race.results.shapes === countyMap)
            .map((race) => ({
                key: race.key,
                label: race.label,
                ...raceRegionVotes(race.results, countyRegion),
            })),
    );
    const stats = $derived(shareStats(raceVotes, ids));
    const baseShares = $derived(
        Object.fromEntries(ids.map((id) => [id, stats[id]?.mean ?? 0])),
    );
    const capacity = $derived(
        regionCapacity(cells, effectivePaint, ids, hexArea),
    );
    const countyCounts = $derived.by(() => {
        const counts: Record<string, number> = {};
        for (const region of Object.values(countyRegion))
            counts[region] = (counts[region] ?? 0) + 1;
        return counts;
    });
    const unassignedCounties = $derived(
        countyShapes
            ? Object.keys(countyShapes.counties).filter(
                  (code) => !countyRegion[code],
              )
            : [],
    );
    const unassignedCells = $derived(
        paint.filter((p) => !p.core && !p.buffer.length).length,
    );
    const bufferCells = $derived(
        paint.filter((p) => !p.core && p.buffer.length > 1).length,
    );
    /** Regions whose core cells are in more than one piece. */
    /** A region's core cells in connected pieces, largest first. */
    function corePieces(id: string): number[][] {
        const own = effectivePaint.flatMap((p, i) =>
            p.core === id ? [i] : [],
        );
        const mine = new Set(own);
        const seen = new Set<number>();
        const pieces: number[][] = [];
        for (const start of own) {
            if (seen.has(start)) continue;
            const piece = [start];
            seen.add(start);
            for (let k = 0; k < piece.length; k++) {
                for (const n of adjacency[piece[k] as number] ?? []) {
                    if (mine.has(n) && !seen.has(n)) {
                        seen.add(n);
                        piece.push(n);
                    }
                }
            }
            pieces.push(piece);
        }
        const area = (piece: number[]) =>
            piece.reduce(
                (sum, i) => sum + polygonsArea(cells[i]?.polygons ?? []),
                0,
            );
        return pieces.sort((a, b) => area(b) - area(a));
    }
    const brokenCores = $derived(
        new Set(ids.filter((id) => corePieces(id).length > 1)),
    );
    /**
     * The selected region's core hexagons, when its core is in pieces: each drawn as its whole grid
     * hexagon (a sliver is easier to find so), those apart from the largest piece marked as stray.
     */
    const coreHighlight = $derived.by(() => {
        if (!lattice || !brush || !brokenCores.has(brush)) return null;
        const grid = lattice;
        return corePieces(brush).flatMap((piece, p) =>
            piece.map((i) => {
                const cell = cells[i] as HexCell;
                return {
                    key: `${cell.q},${cell.r}`,
                    path: polygonsToPath([cellCorners(grid, cell.q, cell.r)]),
                    stray: p > 0,
                };
            }),
        );
    });

    const cellMap: RegionCellMap | null = $derived(
        lattice && regions.length
            ? buildCellMap({
                  countyMap,
                  hexagons,
                  grid,
                  lattice,
                  cells,
                  paint,
                  regions,
                  countyRegion,
                  useBuffers,
                  baseShares,
                  priority,
              })
            : null,
    );
    const keyOf = $derived(regionKeys(regions));
    const idOfKey = $derived(
        Object.fromEntries(Object.entries(keyOf).map(([id, k]) => [k, id])),
    );
    /** The preview's layout, keyed by region id. */
    const previewLayout = $derived.by(() => {
        if (view !== "preview" || !cellMap) return null;
        const race = races.find((r) => r.key === previewRace);
        const votes = race ? regionVotes(cellMap, race.results) : null;
        const { regionMap, layout } = layOutRegionMap(cellMap, votes);
        return {
            map: {
                regions: Object.fromEntries(
                    Object.entries(regionMap.regions).map(([k, region]) => [
                        idOfKey[k] ?? k,
                        region,
                    ]),
                ),
            } as RegionMap,
            layout,
        };
    });
    /** Each region's core cells merged into one outline, by region id, for the preview. */
    const corePaths = $derived.by(() => {
        if (view !== "preview" || !showCores) return null;
        const paths: Record<string, string> = {};
        for (const id of ids) {
            const own = cells.filter((_, i) => effectivePaint[i]?.core === id);
            if (own.length) paths[id] = polygonsToPath(mergeCells(own));
        }
        return paths;
    });
    /** The preview's choices in order: the average, then every race, oldest first. */
    const raceOrder = $derived(["", ...races.map((race) => race.key)]);
    /** Moves the preview to the previous or next race, wrapping round at the ends. */
    function stepRace(step: number) {
        const count = raceOrder.length;
        const at = Math.max(0, raceOrder.indexOf(previewRace));
        previewRace = raceOrder[(at + step + count) % count] ?? "";
    }
    const previewLabel = $derived(
        races.find((r) => r.key === previewRace)?.label ??
            "the average of all races",
    );
    /** Regions in the preview whose area strays from their share of the votes by more than allowed. */
    const strays = $derived.by(() => {
        if (!previewLayout) return [];
        const { areas, targets } = previewLayout.layout;
        return regions.flatMap((region) => {
            const k = keyOf[region.id] ?? "";
            const area = areas[k] ?? 0;
            const target = targets[k] ?? 0;
            return Math.abs(area - target) > tolerance
                ? [{ id: region.id, name: region.name, area, target }]
                : [];
        });
    });

    /** Every race laid out, for the check table (preview only). */
    const raceChecks = $derived.by(() => {
        if (view !== "preview" || !cellMap) return [];
        return raceVotes.map((race) => {
            const results = races.find((r) => r.key === race.key)?.results;
            const votes = results ? regionVotes(cellMap, results) : null;
            const { layout } = layOutRegionMap(cellMap, votes);
            return { label: race.label, key: race.key, ...worst(layout) };
        });
    });
    function worst(layout: RegionLayout) {
        let error = 0;
        let region = "";
        for (const [k, area] of Object.entries(layout.areas)) {
            const off = Math.abs(area - (layout.targets[k] ?? 0));
            if (off > error) {
                error = off;
                region = k;
            }
        }
        const pieces = Object.entries(layout.contiguous)
            .filter(([, whole]) => !whole)
            .map(([k]) => k);
        return { error, region, pieces };
    }

    function save() {
        try {
            localStorage.setItem(
                storageKey,
                JSON.stringify({
                    hexagons,
                    grid,
                    regions,
                    countyRegion,
                    paint,
                    // Each cell's grid position, so the painting finds its cells again even if
                    // the grid later keeps more or fewer border cells.
                    cellKeys: cells.map((cell) => `${cell.q},${cell.r}`),
                    useBuffers,
                    bufferDepth,
                    tolerance,
                    priority,
                }),
            );
        } catch {
            // Storage full or disabled: the work stays on the page until it is closed.
        }
    }

    function snapshot(): Snapshot {
        return {
            hexagons,
            grid,
            lattice,
            cells,
            paint,
            regions,
            countyRegion,
        };
    }

    function remember() {
        history.push(snapshot());
        if (history.length > 200) history.shift();
    }

    function undo() {
        const previous = history.pop();
        if (!previous) return;
        ({ hexagons, grid, lattice, cells, paint, regions, countyRegion } =
            previous);
        layoutChange = null;
        save();
    }

    /**
     * Saved painting put back on the cells, matched by grid position. Work saved before positions
     * were kept was made when every border cell was kept: those cells are laid out again to find
     * the positions. Cells with no saved painting (new border cells) follow their county.
     */
    function restorePaint(saved: CellPaint[], keys?: string[]): CellPaint[] {
        if (!keys) {
            const before = layOutCells(counties, hexagons, grid, 0).cells;
            if (before.length === saved.length)
                keys = before.map((cell) => `${cell.q},${cell.r}`);
            else if (saved.length === cells.length) return saved;
            else return paintByCounty(cells, countyRegion);
        }
        const byKey = new Map(keys.map((key, i) => [key, saved[i]]));
        const fallback = paintByCounty(cells, countyRegion);
        return cells.map(
            (cell, i) =>
                byKey.get(`${cell.q},${cell.r}`) ??
                fallback[i] ?? { core: null, buffer: [] },
        );
    }

    /** Cells start in the region holding most of their county's area. */
    function paintByCounty(
        laidOut: HexCell[],
        byCounty: Record<string, string>,
    ): CellPaint[] {
        return laidOut.map((cell) => ({
            core: (cell.district && byCounty[cell.district]) || null,
            buffer: [],
        }));
    }

    onMount(async () => {
        try {
            countyShapes = await fetchCountyShapes(countyMap);
            counties = countyRings(countyShapes);
            let saved: {
                hexagons: number;
                grid: RegionGridSettings;
                regions: EditorRegion[];
                countyRegion: Record<string, string>;
                paint: CellPaint[];
                useBuffers: boolean;
                bufferDepth: number;
                tolerance?: number;
                priority?: RegionPriority;
                cellKeys?: string[];
            } | null = null;
            try {
                saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
            } catch {
                saved = null;
            }
            if (saved) {
                hexagons = saved.hexagons;
                grid = saved.grid;
                regions = saved.regions;
                countyRegion = saved.countyRegion;
                useBuffers = saved.useBuffers;
                bufferDepth = saved.bufferDepth ?? 1;
                tolerance = saved.tolerance ?? 1;
                priority = { ...DEFAULT_PRIORITY, ...saved.priority };
            }
            ({ lattice, cells } = layOutCells(counties, hexagons, grid));
            paint = saved
                ? restorePaint(saved.paint, saved.cellKeys)
                : paintByCounty(cells, countyRegion);
            brush = regions[0]?.id ?? null;
            if (!saved && hasOldRegions) await loadOldRegions(false);
        } catch (caught) {
            error = (caught as Error).message;
        }
        loadRaces();
    });

    async function loadRaces() {
        try {
            const index = await fetchCountyResultsIndex();
            const pattern = new RegExp(
                `^(\\d{4})/(\\w+)-${stateCode}(-special)?$`,
            );
            const keys = index.races.filter((key) => pattern.test(key));
            const loaded = await Promise.all(
                keys.map(async (key) => {
                    const [, year, office, special] = key.match(
                        pattern,
                    ) as RegExpMatchArray;
                    return {
                        key,
                        label: `${year} ${office}${special ? " (special)" : ""}`,
                        results: await fetchCountyResults(key),
                    };
                }),
            );
            races = loaded.sort((a, b) => a.key.localeCompare(b.key));
        } catch (caught) {
            error = `Could not load the races: ${(caught as Error).message}`;
        }
        racesLoaded = true;
    }

    /** Regions and their counties from the state's current region hexmap; cells follow counties. */
    async function loadOldRegions(record = true) {
        try {
            const old = await fetchRegionMap(stateCode);
            if (record) remember();
            regions = Object.values(old.regions).map((region, i) => ({
                id: String(i + 1),
                name: region.name,
            }));
            const byCounty: Record<string, string> = {};
            Object.values(old.regions).forEach((region, i) => {
                for (const county of region.counties)
                    byCounty[county] = String(i + 1);
            });
            countyRegion = byCounty;
            paint = paintByCounty(cells, byCounty);
            brush = regions[0]?.id ?? null;
            notice = `Took ${regions.length} regions and their counties from the current ${stateCode} region map. Hexagons follow the counties for now: “Size cells by votes” draws them to the average shares.`;
            save();
        } catch (caught) {
            error = `Could not load the current regions: ${(caught as Error).message}`;
        }
    }

    function addRegion() {
        remember();
        const next = String(
            Math.max(0, ...regions.map((r) => Number(r.id) || 0)) + 1,
        );
        regions = [...regions, { id: next, name: `Region ${next}` }];
        brush = next;
        save();
    }

    let confirmRemove: string | null = $state(null);
    function removeRegion(id: string) {
        if (confirmRemove !== id) {
            confirmRemove = id;
            return;
        }
        confirmRemove = null;
        remember();
        regions = regions.filter((r) => r.id !== id);
        countyRegion = Object.fromEntries(
            Object.entries(countyRegion).filter(([, r]) => r !== id),
        );
        paint = paint.map((p) => dropRegion(p, id));
        if (brush === id) brush = regions[0]?.id ?? null;
        save();
    }

    function dropRegion(p: CellPaint, id: string): CellPaint {
        if (p.core === id) return { core: null, buffer: [] };
        if (!p.buffer.includes(id)) return p;
        const buffer = p.buffer.filter((r) => r !== id);
        return buffer.length === 1
            ? { core: buffer[0] as string, buffer: [] }
            : { core: null, buffer };
    }

    function rename(id: string, value: string) {
        const name = value.trim();
        if (!name || name === names[id]) return;
        remember();
        regions = regions.map((r) => (r.id === id ? { ...r, name } : r));
        save();
    }

    function paintCounty(county: string, erase: boolean) {
        const value = erase ? null : brush;
        if ((countyRegion[county] ?? null) === value) return;
        const { [county]: _, ...rest } = countyRegion;
        countyRegion = value ? { ...rest, [county]: value } : rest;
        save();
    }

    function paintCell(index: number, erase: boolean) {
        const current = paint[index];
        if (!current) return;
        let next: CellPaint = current;
        if (tool === "core") {
            if (erase) next = { core: null, buffer: [] };
            else if (brush) next = { core: brush, buffer: [] };
        } else if (brush) {
            if (erase) {
                next = dropRegion(current, brush);
                if (current.core === brush) next = current;
            } else {
                const has = [
                    ...(current.core ? [current.core] : []),
                    ...current.buffer,
                ];
                if (has.includes(brush)) return;
                const all = [...has, brush];
                next =
                    all.length === 1
                        ? { core: brush, buffer: [] }
                        : { core: null, buffer: all };
            }
        }
        if (next === current) return;
        paint = paint.map((p, i) => (i === index ? next : p));
        save();
    }

    let confirmDraw = $state(false);
    /** Hexagons drawn afresh: each region sized by its average share, grown from its counties' middle. */
    function drawByVotes() {
        if (!confirmDraw) {
            confirmDraw = true;
            return;
        }
        confirmDraw = false;
        remember();
        paint = autoDraw(
            cells,
            counties,
            countyRegion,
            baseShares,
            ids,
            priority,
        );
        save();
    }

    let confirmFollow = $state(false);
    function followCounties() {
        if (!confirmFollow) {
            confirmFollow = true;
            return;
        }
        confirmFollow = false;
        remember();
        paint = paintByCounty(cells, countyRegion);
        save();
    }

    function bufferTheBorders() {
        remember();
        paint = bufferBorders(cells, paint, bufferDepth, adjacency);
        save();
    }

    function clearBuffers() {
        remember();
        // Each buffer cell goes back to the region it borders most.
        paint = paint.map((p, i) => {
            if (p.core || !p.buffer.length) return p;
            const counts = new Map<string, number>();
            for (const n of adjacency[i] ?? []) {
                const core = paint[n]?.core;
                if (core && p.buffer.includes(core))
                    counts.set(core, (counts.get(core) ?? 0) + 1);
            }
            const best =
                [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ??
                (p.buffer[0] as string);
            return { core: best, buffer: [] };
        });
        save();
    }

    /**
     * The layout as it was when the current change to the grid began (a slider drag): every step
     * of the change re-lays the cells from it, so dragging back and forth does not wear it down.
     */
    let layoutChange: { shapes: ReturnType<typeof cellMapShapes> } | null =
        null;

    /** Lays the grid out again (another size or position); cells keep what lies under them. */
    function relay(patch: Partial<RegionGridSettings>, count = hexagons) {
        if (!lattice || !counties.length) return;
        if (!layoutChange) {
            remember();
            layoutChange = {
                shapes: cells.map((cell, i) => ({
                    polygons: cell.polygons,
                    paint: paint[i] ?? { core: null, buffer: [] },
                })),
            };
        }
        grid = { ...grid, ...patch };
        hexagons = Math.max(10, Math.min(2000, Math.round(count) || 200));
        const laidOut = layOutCells(counties, hexagons, grid);
        lattice = laidOut.lattice;
        cells = laidOut.cells;
        paint = paintFromShapes(lattice, cells, layoutChange.shapes);
        save();
    }

    function endRelay() {
        layoutChange = null;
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

    function exportFile() {
        if (cellMap) download(`${stateCode}.cells.json`, cellMap);
    }

    async function importFile(event: Event) {
        const input = event.currentTarget as HTMLInputElement;
        const file = input.files?.[0];
        input.value = "";
        if (!file || !counties.length) return;
        try {
            const parsed = JSON.parse(await file.text());
            remember();
            if (parsed && Array.isArray(parsed.cells) && parsed.grid) {
                const map = parsed as RegionCellMap;
                regions = Object.entries(map.regions).map(([, region], i) => ({
                    id: String(i + 1),
                    name: region.name,
                    ...(region.labelPoint
                        ? { labelPoint: region.labelPoint }
                        : {}),
                }));
                const idOf = Object.fromEntries(
                    Object.keys(map.regions).map((k, i) => [k, String(i + 1)]),
                );
                const byCounty: Record<string, string> = {};
                for (const [k, region] of Object.entries(map.regions))
                    for (const county of region.counties)
                        byCounty[county] = idOf[k] as string;
                countyRegion = byCounty;
                hexagons = map.hexagons;
                grid = map.grid;
                ({ lattice, cells } = layOutCells(counties, hexagons, grid));
                paint = paintFromShapes(
                    lattice,
                    cells,
                    cellMapShapes(map, idOf),
                );
                useBuffers = map.cells.some((c) => c.buffer);
                priority = { ...DEFAULT_PRIORITY, ...map.priority };
                notice = `Opened ${file.name}.`;
            } else if (parsed && parsed.regions) {
                // An old region hexmap (RegionMap): its regions and counties.
                const old = parsed as RegionMap;
                regions = Object.values(old.regions).map((region, i) => ({
                    id: String(i + 1),
                    name: region.name,
                }));
                const byCounty: Record<string, string> = {};
                Object.values(old.regions).forEach((region, i) => {
                    for (const county of region.counties)
                        byCounty[county] = String(i + 1);
                });
                countyRegion = byCounty;
                paint = paintByCounty(cells, byCounty);
                notice = `Took the regions and counties of ${file.name}.`;
            } else {
                throw new Error("not a region map");
            }
            brush = regions[0]?.id ?? null;
            error = null;
            save();
        } catch (caught) {
            error = `Could not open ${file.name}: ${(caught as Error).message}`;
        }
    }

    function onKey(event: KeyboardEvent) {
        if (event.target instanceof HTMLInputElement) return;
        // Left and right arrows step through the races in the preview (a focused dropdown
        // keeps its own arrow keys).
        if (
            view === "preview" &&
            !(event.target instanceof HTMLSelectElement) &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey &&
            (event.key === "ArrowLeft" || event.key === "ArrowRight")
        ) {
            event.preventDefault();
            stepRace(event.key === "ArrowLeft" ? -1 : 1);
            return;
        }
        if (
            (event.ctrlKey || event.metaKey) &&
            event.key.toLowerCase() === "z"
        ) {
            event.preventDefault();
            undo();
        }
    }

    const pct = (share: number) => `${(share * 100).toFixed(1)}%`;
    const hex = (value: number) => value.toFixed(1);
    /** What keeps a region from taking every race's size, if anything. */
    function problems(id: string): string[] {
        const found: string[] = [];
        const s = stats[id];
        const c = capacity[id];
        if (!countyCounts[id]) found.push("no counties");
        if (brokenCores.has(id))
            found.push(
                brush === id
                    ? `core in ${corePieces(id).length} pieces: stray hexagons outlined in red`
                    : "core in pieces (select to show where)",
            );
        if (s && c && raceVotes.length) {
            const least = s.min * hexagons;
            const most = s.max * hexagons;
            if (c.core > least + 0.5)
                found.push(
                    `core ${hex(c.core)} > ${hex(least)} needed in ${s.minRace}`,
                );
            if (c.reach < most - 0.5)
                found.push(
                    `reaches ${hex(c.reach)} < ${hex(most)} needed in ${s.maxRace}`,
                );
        }
        return found;
    }

    const ready = $derived(lattice !== null && countyShapes !== null);
    const totalHexagons = $derived(totalArea / Math.max(hexArea, 1e-9));
    const wholeCells = $derived(
        cells.filter((cell) => polygonsArea(cell.polygons) > hexArea * 0.99)
            .length,
    );
</script>

<svelte:window onkeydown={onKey} onpointerup={endRelay} />

<p class="lede">
    The state is {hexagons} hexagons' worth of area. Give each region its counties
    (they give its votes), then its hexagons: <strong>core</strong> hexagons are
    always the region's own; <strong>buffer</strong> hexagons (striped) go, race by
    race, to whichever of their regions needs them, so that every region's area follows
    its share of the votes. Right-drag to take counties or hexagons away. Work is
    saved in this browser as you go.
</p>

{#if error}
    <p class="error">{error}</p>
{/if}
{#if notice}
    <p class="notice">{notice}</p>
{/if}

{#if ready}
    <dl class="facts">
        <div>
            <dt>Hexagons</dt>
            <dd>{hexagons} ({hex(totalHexagons)} in cells)</dd>
        </div>
        <div>
            <dt>Cells</dt>
            <dd>
                {cells.length} ({wholeCells} whole, {cells.length - wholeCells} cut)
            </dd>
        </div>
        <div>
            <dt>Buffer cells</dt>
            <dd>{bufferCells}</dd>
        </div>
        <div>
            <dt>Unassigned</dt>
            <dd>
                {unassignedCells} cells · {unassignedCounties.length} counties
            </dd>
        </div>
        <div>
            <dt>Races</dt>
            <dd>{racesLoaded ? raceVotes.length : "loading…"}</dd>
        </div>
    </dl>
{/if}

<div class="workspace">
    <div class="map">
        <div class="views" role="tablist">
            {#each [["counties", "Counties"], ["cells", "Hexagons"], ["preview", "Preview"]] as [value, label] (value)}
                <button
                    type="button"
                    role="tab"
                    aria-selected={view === value}
                    onclick={() => (view = value as typeof view)}
                >
                    {label}
                </button>
            {/each}
            {#if view === "cells"}
                <span class="tools">
                    <label class="toggle">
                        <input type="radio" bind:group={tool} value="core" />
                        Core
                    </label>
                    <label class="toggle">
                        <input
                            type="radio"
                            bind:group={tool}
                            value="buffer"
                            disabled={!useBuffers}
                        />
                        Buffer
                    </label>
                </span>
            {:else if view === "preview"}
                <span class="race">
                    <label for="preview-race">Race</label>
                    <button
                        type="button"
                        class="step"
                        aria-label="Previous race"
                        title="Previous race (←)"
                        onclick={() => stepRace(-1)}
                    >
                        <ChevronLeft size={16} aria-hidden="true" />
                    </button>
                    <select id="preview-race" bind:value={previewRace}>
                        <option value="">Average of all races</option>
                        {#each races as race (race.key)}
                            <option value={race.key}>{race.label}</option>
                        {/each}
                    </select>
                    <button
                        type="button"
                        class="step"
                        aria-label="Next race"
                        title="Next race (→)"
                        onclick={() => stepRace(1)}
                    >
                        <ChevronRight size={16} aria-hidden="true" />
                    </button>
                </span>
                <label class="race">
                    Allowed error
                    <input
                        class="tolerance"
                        type="number"
                        min="0"
                        step="0.1"
                        bind:value={tolerance}
                        onchange={save}
                    />
                    hexagons
                </label>
                <label class="race">
                    <input type="checkbox" bind:checked={showCores} />
                    Highlight cores
                </label>
            {/if}
        </div>
        {#if view === "preview" && strays.length}
            <div class="stray" role="alert">
                <strong>
                    {strays.length === 1
                        ? "1 region strays"
                        : `${strays.length} regions stray`}
                    more than {tolerance} hexagon{tolerance === 1 ? "" : "s"} from
                    {strays.length === 1 ? "its" : "their"} share of the votes in
                    {previewLabel}:
                </strong>
                <ul>
                    {#each strays as stray (stray.id)}
                        <li>
                            {stray.name}: {pct(stray.area / hexagons)} of the area,
                            {pct(stray.target / hexagons)} of the votes ({hex(
                                Math.abs(stray.area - stray.target),
                            )} hexagons {stray.area > stray.target
                                ? "too big"
                                : "too small"})
                        </li>
                    {/each}
                </ul>
            </div>
        {/if}
        {#if ready && countyShapes}
            <RegionEditorMap
                {view}
                counties={countyShapes.counties}
                {countyRegion}
                {cells}
                paint={effectivePaint}
                {names}
                {colours}
                preview={previewLayout?.map ?? null}
                cores={corePaths}
                highlight={view === "preview" ? null : coreHighlight}
                onPaintStart={remember}
                onPaintCounty={paintCounty}
                onPaintCell={paintCell}
            />
        {:else if !error}
            <p>Loading {stateName}'s counties…</p>
        {/if}
        <p class="hint">
            {#if view === "counties"}
                Press and drag across counties to give them to the selected
                region. Faint lines are the hexagons.
            {:else if view === "cells"}
                {#if tool === "core"}
                    Core: paint hexagons as the selected region's own.
                {:else}
                    Buffer: add the selected region to the hexagons it may take
                    (right-drag removes it). A core hexagon painted this way is
                    shared between its region and the selected one.
                {/if}
            {:else}
                The regions as laid out for the chosen race, as the site will
                draw them.{#if showCores}
                    Cores are solid with dashed outlines; the paler part of each
                    region is the buffer it took for this race.{/if}
            {/if}
        </p>

        {#if view === "preview" && previewLayout}
            <table class="checks">
                <caption>Regions in this layout, in hexagons</caption>
                <thead>
                    <tr>
                        <th>Region</th>
                        <th>Target</th>
                        <th>Area</th>
                        <th>Off by</th>
                    </tr>
                </thead>
                <tbody>
                    {#each regions as region (region.id)}
                        {@const k = keyOf[region.id] ?? ""}
                        {@const area = previewLayout.layout.areas[k] ?? 0}
                        {@const target = previewLayout.layout.targets[k] ?? 0}
                        <tr>
                            <td>
                                <span
                                    class="swatch"
                                    style:background={colours[region.id]}
                                ></span>
                                {region.name}
                                {#if previewLayout.layout.contiguous[k] === false}
                                    <span class="warning">in pieces</span>
                                {/if}
                            </td>
                            <td>{hex(target)}</td>
                            <td>{hex(area)}</td>
                            <td class:bad={Math.abs(area - target) > tolerance}>
                                {(area - target >= 0 ? "+" : "") +
                                    hex(area - target)}
                            </td>
                        </tr>
                    {/each}
                </tbody>
            </table>
            {@const failing = raceChecks.filter(
                (check) => check.error > tolerance,
            )}
            {#if failing.length}
                <p class="error">
                    {failing.length} of {raceChecks.length} races have a region more
                    than {tolerance} hexagon{tolerance === 1 ? "" : "s"} off: {failing
                        .map((check) => check.label)
                        .join(", ")}.
                </p>
            {/if}
            <table class="checks">
                <caption>
                    Every race: the region furthest from its target
                </caption>
                <thead>
                    <tr>
                        <th>Race</th>
                        <th>Off by</th>
                        <th>Region</th>
                    </tr>
                </thead>
                <tbody>
                    {#each raceChecks as check (check.key)}
                        <tr class:current={check.key === previewRace}>
                            <td>
                                <button
                                    type="button"
                                    class="link"
                                    onclick={() => (previewRace = check.key)}
                                >
                                    {check.label}
                                </button>
                            </td>
                            <td class:bad={check.error > tolerance}>
                                {hex(check.error)}
                            </td>
                            <td>
                                {names[idOfKey[check.region] ?? ""] ??
                                    check.region}
                                {#if check.pieces.length}
                                    <span class="warning">
                                        {check.pieces.length} in pieces
                                    </span>
                                {/if}
                            </td>
                        </tr>
                    {/each}
                </tbody>
            </table>
        {/if}
    </div>

    <aside>
        <h2>Regions</h2>
        <ul class="regions">
            {#each regions as region (region.id)}
                {@const s = stats[region.id]}
                {@const c = capacity[region.id]}
                {@const issues = problems(region.id)}
                <li class:selected={brush === region.id}>
                    <div class="row">
                        <button
                            type="button"
                            class="pick"
                            aria-pressed={brush === region.id}
                            aria-label="Paint with {region.name}"
                            onclick={() => (brush = region.id)}
                        >
                            <span
                                class="swatch"
                                style:background={colours[region.id]}
                            ></span>
                        </button>
                        <input
                            class="name"
                            type="text"
                            value={region.name}
                            aria-label="Name of region {region.id}"
                            onfocus={() => (brush = region.id)}
                            onchange={(event) => {
                                rename(region.id, event.currentTarget.value);
                                event.currentTarget.value =
                                    names[region.id] ?? "";
                            }}
                            onkeydown={(event) => {
                                if (event.key === "Enter")
                                    event.currentTarget.blur();
                            }}
                        />
                        <button
                            type="button"
                            class="remove"
                            onclick={() => removeRegion(region.id)}
                            title="Remove this region"
                            aria-label={confirmRemove === region.id
                                ? undefined
                                : "Remove this region"}
                        >
                            {#if confirmRemove === region.id}
                                Remove?
                            {:else}
                                <X size={14} aria-hidden="true" />
                            {/if}
                        </button>
                    </div>
                    <dl class="figures">
                        <dt>Counties</dt>
                        <dd>{countyCounts[region.id] ?? 0}</dd>
                        {#if s && raceVotes.length}
                            <dt>Votes</dt>
                            <dd
                                title="Smallest share in {s.minRace}, largest in {s.maxRace}"
                            >
                                {pct(s.min)} · <strong>{pct(s.mean)}</strong> ·
                                {pct(s.max)}
                            </dd>
                            <dt>Needs</dt>
                            <dd>
                                {hex(s.min * hexagons)} ·
                                <strong>{hex(s.mean * hexagons)}</strong>
                                · {hex(s.max * hexagons)} hex
                            </dd>
                        {/if}
                        {#if c}
                            <dt>Has</dt>
                            <dd>
                                {hex(c.core)} core{useBuffers
                                    ? ` · up to ${hex(c.reach)}`
                                    : ""} hex
                            </dd>
                        {/if}
                    </dl>
                    {#if issues.length}
                        <ul class="issues">
                            {#each issues as issue (issue)}
                                <li>{issue}</li>
                            {/each}
                        </ul>
                    {/if}
                </li>
            {/each}
        </ul>
        <div class="actions">
            <button type="button" onclick={addRegion}>Add region</button>
            {#if hasOldRegions}
                <button type="button" onclick={() => loadOldRegions()}>
                    Load current {stateCode} regions
                </button>
            {/if}
        </div>
        <p class="hint">
            Votes and needs: smallest · <strong>average</strong> · largest across
            the state's races (hover for which). A region's core must not be larger
            than its smallest need, and core plus buffer must reach its largest.
        </p>

        <h2>Hexagons</h2>
        <div class="actions">
            <button
                type="button"
                onclick={drawByVotes}
                disabled={!raceVotes.length || !regions.length}
            >
                {confirmDraw
                    ? "Really redraw every hexagon?"
                    : "Size cells by votes"}
            </button>
            <button type="button" onclick={followCounties}>
                {confirmFollow
                    ? "Really redraw every hexagon?"
                    : "Follow counties"}
            </button>
        </div>
        <p class="hint">
            “Size cells by votes” draws every region at its average share, grown
            from the middle of its counties. “Follow counties” gives each
            hexagon to the region of the county under most of it.
        </p>

        <h2>Buffer</h2>
        <label class="toggle">
            <input
                type="checkbox"
                checked={useBuffers}
                onchange={(event) => {
                    remember();
                    useBuffers = event.currentTarget.checked;
                    if (!useBuffers) tool = "core";
                    save();
                }}
            />
            Use buffer cells (without them, regions never change size)
        </label>
        <label class="toggle">
            <input
                type="checkbox"
                checked={grid.splitBuffers}
                disabled={!useBuffers}
                onchange={(event) => {
                    remember();
                    grid = {
                        ...grid,
                        splitBuffers: event.currentTarget.checked,
                    };
                    save();
                }}
            />
            Split buffer hexagons into thirds (finer sizes)
        </label>
        <div class="actions">
            <label class="depth">
                Depth
                <input
                    type="number"
                    min="1"
                    max="6"
                    bind:value={bufferDepth}
                    onchange={save}
                />
            </label>
            <button
                type="button"
                onclick={bufferTheBorders}
                disabled={!useBuffers}
            >
                Buffer the borders
            </button>
            <button
                type="button"
                onclick={clearBuffers}
                disabled={!bufferCells}
            >
                Clear buffers
            </button>
        </div>
        <p class="hint">
            “Buffer the borders” shares the core hexagons along every border
            between regions with the region across it, this many hexagons deep,
            keeping each core in one piece.
        </p>

        <h2>Buffer order</h2>
        <div class="weights">
            {#each [["edge", "Distance from core's edge"], ["centre", "Distance from core's centre"], ["border", "Border length added"]] as [key, label] (key)}
                <label>
                    <span>{label}</span>
                    <input
                        type="number"
                        min="0"
                        step="0.1"
                        value={priority[key as keyof RegionPriority]}
                        onchange={(event) => {
                            const value = Number(event.currentTarget.value);
                            if (!(value >= 0)) {
                                event.currentTarget.value = String(
                                    priority[key as keyof RegionPriority],
                                );
                                return;
                            }
                            priority = { ...priority, [key]: value };
                            save();
                        }}
                    />
                </label>
            {/each}
        </div>
        <p class="hint">
            Each region takes the buffer hexagons it touches in order of these
            measures added up, each times its weight (0 leaves it out). Border
            length counts only borders between hexagons, not the state's
            outline: a high weight keeps regions compact. How close regions come
            to their vote shares does not depend on these. Saved in the file;
            try them in the Preview.
        </p>

        {#if ready}
            <h2>Grid</h2>
            <div class="grid-controls">
                <label>
                    <span>Hexagons</span>
                    <input
                        type="range"
                        min="50"
                        max="600"
                        step="10"
                        value={hexagons}
                        oninput={(event) =>
                            relay({}, Number(event.currentTarget.value))}
                        onchange={endRelay}
                    />
                    <input
                        class="number"
                        type="number"
                        min="10"
                        max="2000"
                        value={hexagons}
                        onchange={(event) => {
                            relay({}, Number(event.currentTarget.value));
                            endRelay();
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
                            relay({
                                shift: [
                                    Number(event.currentTarget.value),
                                    grid.shift[1],
                                ],
                            })}
                        onchange={endRelay}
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
                            relay({
                                shift: [
                                    grid.shift[0],
                                    Number(event.currentTarget.value),
                                ],
                            })}
                        onchange={endRelay}
                    />
                    <output>{Math.round(grid.shift[1] * 100)}%</output>
                </label>
                <div class="choices">
                    <span>Hexagons</span>
                    <label class="toggle">
                        <input
                            type="radio"
                            name="orientation"
                            checked={grid.orientation === "pointy"}
                            onchange={() => {
                                relay({ orientation: "pointy" });
                                endRelay();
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
                                relay({ orientation: "flat" });
                                endRelay();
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
                            relay({ clip: event.currentTarget.checked });
                            endRelay();
                        }}
                    />
                    Cut border cells to the state's outline
                </label>
            </div>
            <p class="hint">
                The hexagons' size follows from the count: the state's area
                divided by {hexagons}. Changing the grid keeps what you have
                painted.
            </p>
        {/if}

        <h2>Save</h2>
        <div class="actions">
            <button type="button" onclick={undo}>Undo</button>
            <button type="button" onclick={exportFile} disabled={!cellMap}>
                Download {stateCode}.cells.json
            </button>
            <label class="import">
                Open a file
                <input
                    type="file"
                    accept="application/json,.json"
                    onchange={importFile}
                />
            </label>
        </div>
        <p class="hint">
            “{stateCode}.cells.json” goes in public/data/shapes/regions/. Open
            one again to keep editing it, or open an old region map (regions/{stateCode}.json)
            to take its regions and counties.
            {#if unassignedCells}<strong>
                    {unassignedCells} hexagons are unassigned
                </strong> and would be left out.{/if}
            {#if unassignedCounties.length}<strong>
                    {unassignedCounties.length} counties are in no region
                </strong> and their votes are not counted.{/if}
        </p>
    </aside>
</div>

<style>
    .lede {
        margin: 12px 0 0;
        color: var(--muted);
        max-width: 75ch;
    }
    .error {
        color: var(--republican-text);
    }
    .notice {
        font-size: 14px;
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
    .facts dt {
        font-size: 13px;
        color: var(--muted);
    }
    .facts dd {
        margin: 0;
        font: 500 18px var(--mono);
    }
    .workspace {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 340px;
        gap: 24px;
        align-items: start;
    }
    .map {
        background: var(--panel);
        padding: 12px;
    }
    .views {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 10px;
        align-items: center;
        margin-bottom: 8px;
    }
    .views button {
        background: none;
        border: 1px solid var(--muted);
        padding: 4px 10px;
        cursor: pointer;
        font: 500 13px var(--mono);
    }
    .views button[aria-selected="true"] {
        border-color: var(--ink);
        background: var(--page);
        font-weight: 700;
    }
    .tools {
        display: flex;
        gap: 12px;
        margin-left: 8px;
    }
    .race {
        display: flex;
        gap: 6px;
        align-items: center;
        font-size: 14px;
        margin-left: 8px;
    }
    .race select {
        font: 500 14px var(--mono);
    }
    .step {
        background: none;
        border: 1px solid var(--muted);
        display: inline-grid;
        place-items: center;
        width: 26px;
        height: 26px;
        padding: 0;
        cursor: pointer;
        color: inherit;
    }
    .step:hover {
        background: var(--hover);
        border-color: var(--ink);
    }
    .tolerance {
        width: 4.5em;
        font: 500 14px var(--mono);
    }
    .stray {
        border: 2px solid var(--republican-text);
        color: var(--republican-text);
        padding: 6px 10px;
        margin-bottom: 8px;
        font-size: 14px;
    }
    .stray ul {
        margin: 4px 0 0;
        padding-left: 18px;
        font: 400 13px var(--mono);
    }
    .checks tr.current td {
        background: var(--hover);
    }
    aside h2 {
        font-size: 16px;
        margin: 16px 0 8px;
    }
    aside h2:first-child {
        margin-top: 0;
    }
    .regions {
        list-style: none;
        margin: 0 0 10px;
        padding: 0;
        display: grid;
        gap: 4px;
        max-height: 60vh;
        overflow: auto;
    }
    .regions > li {
        border: 1px solid transparent;
        padding: 4px 6px;
    }
    .regions > li.selected {
        border-color: var(--ink);
    }
    .row {
        display: grid;
        grid-template-columns: 26px 1fr auto;
        gap: 6px;
        align-items: center;
    }
    .pick,
    .remove {
        display: inline-grid;
        place-items: center;
        background: none;
        border: none;
        padding: 2px;
        cursor: pointer;
    }
    .remove {
        font: 500 13px var(--mono);
        color: var(--muted);
    }
    .swatch {
        width: 18px;
        height: 14px;
        display: inline-block;
        vertical-align: middle;
    }
    .name {
        font: 600 14px var(--mono);
        padding: 2px 4px;
        background: transparent;
        color: inherit;
        border: 1px solid transparent;
        min-width: 0;
    }
    .name:hover,
    .name:focus {
        border-color: var(--muted);
        background: var(--page);
    }
    .figures {
        display: grid;
        grid-template-columns: 4.5em 1fr;
        gap: 0 6px;
        margin: 2px 0 0 32px;
        font: 400 12px var(--mono);
    }
    .figures dt {
        color: var(--muted);
    }
    .figures dd {
        margin: 0;
    }
    .issues {
        margin: 2px 0 0 32px;
        padding: 0;
        list-style: none;
        font: 500 11px var(--mono);
        color: var(--republican-text);
    }
    .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 8px;
        align-items: center;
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
    .depth {
        display: flex;
        gap: 6px;
        align-items: center;
        font-size: 14px;
    }
    .depth input {
        width: 3.5em;
        font: 500 14px var(--mono);
    }
    .toggle {
        display: flex;
        gap: 6px;
        align-items: center;
        font-size: 14px;
        margin-bottom: 4px;
    }
    .weights {
        display: grid;
        gap: 4px;
        margin-bottom: 6px;
        font-size: 14px;
    }
    .weights label {
        display: grid;
        grid-template-columns: 1fr 4.5em;
        gap: 8px;
        align-items: center;
    }
    .weights input {
        font: 500 14px var(--mono);
        padding: 2px 4px;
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
    .hint {
        font-size: 13px;
        color: var(--muted);
        margin-top: 0;
    }
    .checks {
        border-collapse: collapse;
        margin-top: 12px;
        font: 400 13px var(--mono);
        width: 100%;
        max-width: 560px;
    }
    .checks caption {
        text-align: left;
        font: 600 14px var(--sans, inherit);
        margin-bottom: 4px;
    }
    .checks th,
    .checks td {
        text-align: left;
        padding: 2px 8px 2px 0;
        border-bottom: 1px solid var(--hairline);
    }
    .checks .bad {
        color: var(--republican-text);
        font-weight: 600;
    }
    .warning {
        font: 500 11px var(--mono);
        color: var(--republican-text);
    }
    .link {
        background: none;
        border: none;
        padding: 0;
        font: inherit;
        color: inherit;
        text-decoration: underline;
        cursor: pointer;
    }
    @media (max-width: 900px) {
        .workspace {
            grid-template-columns: 1fr;
        }
    }
</style>
