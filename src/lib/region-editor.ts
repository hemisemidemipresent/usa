/**
 * Helpers for the region editor (src/pages/tools/region-editor.astro): a hexagon grid laid over a
 * state's county map so the state is a set number of hexagons, each region's share of the votes
 * across the state's races, and export to the region cell format (RegionCellMap) and back.
 */
import {
    cellCentre,
    cellCorners,
    cellsInOutline,
    clipToConvex,
    gridLattice,
    mergeCells,
    orientDistrict,
    pathPolygons,
    polygonsArea,
    polygonsBounds,
    polygonsToPath,
    positive,
    signedArea,
    type HexCell,
    type HexLattice,
    type Point,
} from "./hex-lattice.ts";
import { layOutUnits, prepareUnits, type LayoutUnit } from "./region-cells.ts";
import type {
    CountyCode,
    CountyResults,
    CountyShapes,
    RegionCellMap,
    RegionGridSettings,
    RegionPriority,
} from "./types.ts";

/** Border cells with less than this share of a hexagon inside the state (0–1) are left out. */
export const MIN_SLIVER = 0.01;

/** A state's counties as rings, outer rings wound positively and holes negatively. */
export interface CountyRings {
    county: CountyCode;
    polygons: Point[][];
}

export function countyRings(shapes: CountyShapes): CountyRings[] {
    return Object.entries(shapes.counties).map(([county, shape]) => ({
        county,
        polygons: orientDistrict(pathPolygons(shape.path)),
    }));
}

/** The area of the state: its counties' areas, holes taken away. */
export function stateArea(counties: CountyRings[]): number {
    return counties.reduce(
        (sum, { polygons }) =>
            sum + polygons.reduce((s, ring) => s + signedArea(ring), 0),
        0,
    );
}

/** The distance between neighbouring hexagons' centres that makes the state `hexagons` hexagons. */
export function spacingFor(area: number, hexagons: number): number {
    return Math.sqrt(area / Math.max(hexagons, 1) / (Math.sqrt(3) / 2));
}

/**
 * The grid's cells over the state, every border cell kept unless it is a sliver (under
 * MIN_SLIVER of a hexagon inside the state), each given (as `district`) the county holding most of it.
 * Border cells cut to the state's outline are merged into one shape from their counties' pieces.
 */
export function layOutCells(
    counties: CountyRings[],
    hexagons: number,
    grid: RegionGridSettings,
    /** The smallest border cell kept; only to rebuild cells saved under an older threshold. */
    minSliver = MIN_SLIVER,
): { lattice: HexLattice; cells: HexCell[] } {
    const outline = counties.flatMap(({ polygons }) => polygons);
    const bounds = polygonsBounds(outline);
    const lattice = gridLattice(
        {
            spacing: spacingFor(stateArea(counties), hexagons),
            orientation: grid.orientation,
            shift: grid.shift,
            minCoverage: minSliver,
            clip: grid.clip,
            simplify: 0,
        },
        [bounds[0], bounds[1]],
    );
    const cells = cellsInOutline(
        lattice,
        outline,
        counties.map(({ county, polygons }) => ({
            district: county,
            polygons,
        })),
        { minCoverage: minSliver, clip: grid.clip },
    ).map((cell) => {
        if (!grid.clip || cell.polygons.length < 2) return cell;
        const merged = mergeCells([{ polygons: cell.polygons }]);
        return merged.length ? { ...cell, polygons: merged } : cell;
    });
    return { lattice, cells };
}

/** Whether a point is inside polygons (even–odd). */
export function insidePolygons(point: Point, polygons: Point[][]): boolean {
    let inside = false;
    for (const polygon of polygons) {
        for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
            const [xi, yi] = polygon[i] as Point;
            const [xj, yj] = polygon[j] as Point;
            if (
                yi > point[1] !== yj > point[1] &&
                point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi
            )
                inside = !inside;
        }
    }
    return inside;
}

/**
 * Points inside a cell to look it up by in another layout of the map: one in each third of it (a
 * split buffer cell's pieces meet at the centre), or, for a cell cut by the border, any of them that
 * fall inside it.
 */
export function samplePoints(lattice: HexLattice, cell: HexCell): Point[] {
    const centre = cellCentre(lattice, cell.q, cell.r);
    const corners = cellCorners(lattice, cell.q, cell.r);
    const points = [1, 3, 5].map((k): Point => {
        const corner = corners[k] as Point;
        return [
            centre[0] + (corner[0] - centre[0]) * 0.45,
            centre[1] + (corner[1] - centre[1]) * 0.45,
        ];
    });
    const inside = points.filter((p) => insidePolygons(p, cell.polygons));
    if (inside.length) return inside;
    const ring = cell.polygons[0] ?? [];
    return ring.length
        ? [
              [
                  ring.reduce((s, p) => s + p[0], 0) / ring.length,
                  ring.reduce((s, p) => s + p[1], 0) / ring.length,
              ],
          ]
        : [centre];
}

/** What a cell holds in the editor: a core region, and the regions that may take it as buffer. */
export interface CellPaint {
    core: string | null;
    buffer: string[];
}

/**
 * Carries painting from shapes onto cells: each cell takes what lies under its sample points.
 * When they disagree, or any is buffer, it becomes buffer for all of them.
 */
export function paintFromShapes(
    lattice: HexLattice,
    cells: HexCell[],
    shapes: { polygons: Point[][]; paint: CellPaint }[],
): CellPaint[] {
    const boxed = shapes.map((shape) => ({
        ...shape,
        bounds: polygonsBounds(shape.polygons),
    }));
    return cells.map((cell) => {
        const found: CellPaint[] = [];
        for (const point of samplePoints(lattice, cell)) {
            const hit = boxed.find(
                ({ bounds, polygons }) =>
                    point[0] >= bounds[0] &&
                    point[0] <= bounds[2] &&
                    point[1] >= bounds[1] &&
                    point[1] <= bounds[3] &&
                    insidePolygons(point, polygons),
            );
            if (hit) found.push(hit.paint);
        }
        const cores = new Set(found.map((p) => p.core).filter((c) => c));
        const buffers = found.flatMap((p) => p.buffer);
        if (!buffers.length && cores.size <= 1)
            return { core: [...cores][0] ?? null, buffer: [] };
        const all = [...new Set([...cores, ...buffers])] as string[];
        return all.length === 1
            ? { core: all[0] as string, buffer: [] }
            : { core: null, buffer: all };
    });
}

/** A cell cut into thirds: rhombi from its centre to every other corner, cut to its shape. */
export function cellThirds(lattice: HexLattice, cell: HexCell): Point[][][] {
    const centre = cellCentre(lattice, cell.q, cell.r);
    const corners = cellCorners(lattice, cell.q, cell.r);
    const hexArea = Math.abs(signedArea(corners));
    return [0, 1, 2]
        .map((i) => {
            const rhombus = positive([
                centre,
                corners[2 * i] as Point,
                corners[2 * i + 1] as Point,
                corners[(2 * i + 2) % 6] as Point,
            ]);
            return cell.polygons
                .map((polygon) => clipToConvex(positive(polygon), rhombus))
                .filter(
                    (piece) =>
                        piece.length >= 3 &&
                        Math.abs(signedArea(piece)) > hexArea * 0.002,
                );
        })
        .filter((pieces) => pieces.length > 0);
}

/** A region as the editor keeps it. */
export interface EditorRegion {
    /** Fixed while editing ("1", "2", …); the file's keys come from the names. */
    id: string;
    name: string;
    labelPoint?: [number, number];
}

/** A key for a region in the file: its name in lowercase words joined by hyphens. */
export function regionKey(name: string): string {
    return (
        name
            .normalize("NFKD")
            .replace(/[̀-ͯ]/g, "")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "") || "region"
    );
}

/** File keys for regions, by id: from their names, numbered where two names give the same key. */
export function regionKeys(regions: EditorRegion[]): Record<string, string> {
    const keys: Record<string, string> = {};
    const taken = new Set<string>();
    for (const region of regions) {
        const base = regionKey(region.name);
        let key = base;
        for (let n = 2; taken.has(key); n++) key = `${base}-${n}`;
        taken.add(key);
        keys[region.id] = key;
    }
    return keys;
}

/** Everything the editor exports a state from. */
export interface EditorState {
    countyMap: string;
    hexagons: number;
    grid: RegionGridSettings;
    lattice: HexLattice;
    cells: HexCell[];
    paint: CellPaint[];
    regions: EditorRegion[];
    countyRegion: Record<CountyCode, string>;
    /** Whether buffer cells are used; without them every cell is core and nothing moves. */
    useBuffers: boolean;
    /** Each region's average vote share, by id (0–1). */
    baseShares: Record<string, number>;
    priority: RegionPriority;
}

/**
 * The state in the region cell format. Unassigned cells are left out; with buffers turned off,
 * buffer cells go to their first region.
 */
export function buildCellMap(state: EditorState): RegionCellMap {
    const keys = regionKeys(state.regions);
    const key = (id: string) => keys[id] as string;
    const known = new Set(state.regions.map((r) => r.id));
    const regions: RegionCellMap["regions"] = {};
    for (const region of state.regions) {
        regions[key(region.id)] = {
            name: region.name,
            counties: Object.entries(state.countyRegion)
                .filter(([, id]) => id === region.id)
                .map(([county]) => county)
                .sort(),
            ...(region.labelPoint ? { labelPoint: region.labelPoint } : {}),
        };
    }
    const cells: RegionCellMap["cells"] = [];
    state.cells.forEach((cell, index) => {
        const paint = state.paint[index] ?? { core: null, buffer: [] };
        const buffer = paint.buffer.filter((id) => known.has(id));
        const core =
            paint.core && known.has(paint.core)
                ? paint.core
                : !state.useBuffers && buffer.length
                  ? (buffer[0] as string)
                  : null;
        if (core) {
            cells.push({
                path: polygonsToPath(cell.polygons),
                region: key(core),
            });
            return;
        }
        if (!buffer.length) return;
        const names = buffer.map(key);
        const pieces = state.grid.splitBuffers
            ? cellThirds(state.lattice, cell)
            : [cell.polygons];
        for (const polygons of pieces) {
            cells.push({
                path: polygonsToPath(polygons),
                ...(names.length === 1
                    ? { region: names[0] as string }
                    : { buffer: names }),
            });
        }
    });
    const baseShares: Record<string, number> = {};
    for (const region of state.regions)
        baseShares[key(region.id)] =
            Math.round((state.baseShares[region.id] ?? 0) * 1e5) / 1e5;
    return {
        countyMap: state.countyMap,
        hexagons: state.hexagons,
        regions,
        baseShares,
        cells,
        grid: state.grid,
        priority: state.priority,
    };
}

/** A cell file's painting as shapes, by editor region id, for paintFromShapes. */
export function cellMapShapes(
    file: RegionCellMap,
    idOf: Record<string, string>,
): { polygons: Point[][]; paint: CellPaint }[] {
    return file.cells.map((cell) => ({
        polygons: pathPolygons(cell.path),
        paint: cell.region
            ? { core: idOf[cell.region] ?? null, buffer: [] }
            : {
                  core: null,
                  buffer: (cell.buffer ?? [])
                      .map((name) => idOf[name])
                      .filter((id): id is string => !!id),
              },
    }));
}

/** Each region's votes in a race, by id, from its counties. Counties of no region are left out. */
export function raceRegionVotes(
    results: CountyResults,
    countyRegion: Record<CountyCode, string>,
): { votes: Record<string, number>; unassigned: number } {
    const votes: Record<string, number> = {};
    let unassigned = 0;
    for (const [county, row] of Object.entries(results.counties)) {
        const region = countyRegion[county];
        const total = Math.max(0, row.total);
        if (region) votes[region] = (votes[region] ?? 0) + total;
        else unassigned += total;
    }
    return { votes, unassigned };
}

export interface ShareStats {
    min: number;
    mean: number;
    max: number;
    /** The races giving the smallest and largest shares. */
    minRace: string;
    maxRace: string;
}

/** Each region's smallest, average and largest share of the votes (0–1) across races. */
export function shareStats(
    races: { label: string; votes: Record<string, number> }[],
    regionIds: string[],
): Record<string, ShareStats> {
    const stats: Record<string, ShareStats> = {};
    for (const id of regionIds) {
        let min = Infinity;
        let max = -Infinity;
        let sum = 0;
        let count = 0;
        let minRace = "";
        let maxRace = "";
        for (const race of races) {
            const total = regionIds.reduce(
                (s, r) => s + (race.votes[r] ?? 0),
                0,
            );
            if (total <= 0) continue;
            const share = (race.votes[id] ?? 0) / total;
            sum += share;
            count++;
            if (share < min) {
                min = share;
                minRace = race.label;
            }
            if (share > max) {
                max = share;
                maxRace = race.label;
            }
        }
        stats[id] = count
            ? { min, mean: sum / count, max, minRace, maxRace }
            : { min: 0, mean: 0, max: 0, minRace: "", maxRace: "" };
    }
    return stats;
}

/** Each region's area in hexagons, from the cells it holds as core, and core plus buffer. */
export function regionCapacity(
    cells: HexCell[],
    paint: CellPaint[],
    regionIds: string[],
    hexArea: number,
): Record<string, { core: number; reach: number }> {
    const capacity: Record<string, { core: number; reach: number }> = {};
    for (const id of regionIds) capacity[id] = { core: 0, reach: 0 };
    cells.forEach((cell, i) => {
        const p = paint[i];
        if (!p) return;
        const area = polygonsArea(cell.polygons) / hexArea;
        if (p.core && capacity[p.core]) {
            capacity[p.core]!.core += area;
            capacity[p.core]!.reach += area;
        }
        for (const id of p.buffer)
            if (capacity[id]) capacity[id]!.reach += area;
    });
    return capacity;
}

/** Each cell's neighbours: the cells it shares a side with (not just a corner). */
export function cellNeighbours(cells: HexCell[]): number[][] {
    return prepareUnits(
        cells.map((cell) => ({ path: polygonsToPath(cell.polygons) })),
    ).map((unit) => unit.neighbours);
}

/**
 * Turns the core cells along borders between regions into buffer cells for both sides, `depth`
 * cells deep on each side.
 */
export function bufferBorders(
    cells: HexCell[],
    paint: CellPaint[],
    depth: number,
    adjacency: number[][] = cellNeighbours(cells),
): CellPaint[] {
    const neighbours = (i: number) => adjacency[i] ?? [];
    // Each cell's distance from the nearest border, and the regions across it.
    const reach = new Map<number, { distance: number; regions: Set<string> }>();
    let frontier: number[] = [];
    paint.forEach((p, i) => {
        if (!p.core) return;
        const across = new Set<string>();
        for (const n of neighbours(i)) {
            const other = paint[n];
            if (other?.core && other.core !== p.core) across.add(other.core);
            for (const b of other?.buffer ?? [])
                if (b !== p.core) across.add(b);
        }
        if (across.size) {
            reach.set(i, { distance: 1, regions: across });
            frontier.push(i);
        }
    });
    for (let d = 2; d <= depth; d++) {
        const next: number[] = [];
        for (const i of frontier) {
            const from = reach.get(i)!;
            for (const n of neighbours(i)) {
                if (paint[n]?.core !== paint[i]?.core || reach.has(n)) continue;
                reach.set(n, { distance: d, regions: new Set(from.regions) });
                next.push(n);
            }
        }
        frontier = next;
    }
    // Border cells become buffer nearest the border first, except where that would leave a
    // region's core in pieces, or with no core at all.
    const next = [...paint];
    const coreCount = new Map<string, number>();
    for (const p of paint)
        if (p.core) coreCount.set(p.core, (coreCount.get(p.core) ?? 0) + 1);
    const corePieces = (region: string, without: number) => {
        const seen = new Set<number>([without]);
        let count = 0;
        next.forEach((p, start) => {
            if (p.core !== region || seen.has(start)) return;
            count++;
            seen.add(start);
            const queue = [start];
            while (queue.length) {
                for (const n of neighbours(queue.pop() as number)) {
                    if (next[n]?.core === region && !seen.has(n)) {
                        seen.add(n);
                        queue.push(n);
                    }
                }
            }
        });
        return count;
    };
    const order = [...reach].sort((a, b) => a[1].distance - b[1].distance);
    for (const [i, r] of order) {
        const core = next[i]?.core;
        if (!core || (coreCount.get(core) ?? 0) <= 1) continue;
        if (corePieces(core, i) > corePieces(core, -1)) continue;
        next[i] = { core: null, buffer: [core, ...r.regions] };
        coreCount.set(core, (coreCount.get(core) ?? 0) - 1);
    }
    return next;
}

/**
 * A first drawing with every region's area in proportion to its share: each region starts on the
 * cell nearest the middle of its counties and grows from there (see layOutUnits), so regions keep
 * roughly their places in the state while taking the sizes the votes give them.
 */
export function autoDraw(
    cells: HexCell[],
    counties: CountyRings[],
    countyRegion: Record<CountyCode, string>,
    shares: Record<string, number>,
    regionIds: string[],
    priority?: RegionPriority,
): CellPaint[] {
    // The middle of each region's counties, weighted by area.
    const sums: Record<string, [number, number, number]> = {};
    for (const { county, polygons } of counties) {
        const region = countyRegion[county];
        if (!region) continue;
        for (const ring of polygons) {
            const area = signedArea(ring);
            const mx = ring.reduce((s, p) => s + p[0], 0) / ring.length;
            const my = ring.reduce((s, p) => s + p[1], 0) / ring.length;
            const sum = (sums[region] ??= [0, 0, 0]);
            sum[0] += mx * area;
            sum[1] += my * area;
            sum[2] += area;
        }
    }
    const units: LayoutUnit[] = prepareUnits(
        cells.map((cell) => ({
            path: polygonsToPath(cell.polygons),
            buffer: regionIds,
        })),
    );
    // Regions start on whole cells (or nearly), never on a sliver at the border: a sliver touches
    // few cells, and a region starting there can be shut in before it grows.
    const largest = Math.max(...units.map((unit) => unit.area));
    const taken = new Set<number>();
    for (const id of regionIds) {
        const sum = sums[id];
        if (!sum || sum[2] === 0) continue;
        const middle: Point = [sum[0] / sum[2], sum[1] / sum[2]];
        let best = -1;
        units.forEach((unit, i) => {
            if (taken.has(i) || unit.area < largest * 0.9) return;
            const d = Math.hypot(
                unit.centre[0] - middle[0],
                unit.centre[1] - middle[1],
            );
            const b = units[best];
            if (
                !b ||
                d < Math.hypot(b.centre[0] - middle[0], b.centre[1] - middle[1])
            )
                best = i;
        });
        if (best < 0) continue;
        taken.add(best);
        units[best]!.core = id;
        units[best]!.candidates = [];
    }
    const { owner } = layOutUnits(units, regionIds, shares, 1, priority);
    return owner.map((region) => ({ core: region, buffer: [] }));
}
