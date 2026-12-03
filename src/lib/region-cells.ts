/**
 * Region hexmaps whose regions' areas follow each race's votes. A state's map (RegionCellMap, made
 * with the region editor) is a set of cells: a region's core cells are always its own, and each
 * buffer cell goes to one of the regions listed on it. For a race, every region gets a target area
 * (its share of the votes times the map's area); buffer cells are handed out so that the regions
 * come as close to their targets as they can while each stays in one piece.
 *
 * Runs in the browser, or anywhere else (a server or a build step): it needs no DOM.
 */
import {
    mergeCells,
    pathPolygons,
    polygonsArea,
    polygonsToPath,
    signedArea,
    type Point,
} from "./hex-lattice.ts";
import type {
    CountyResults,
    RegionCellMap,
    RegionMap,
    RegionPriority,
} from "./types.ts";

/** One piece of the map the layout hands out: a cell, or a third of a split buffer cell. */
export interface LayoutUnit {
    polygons: Point[][];
    area: number;
    centre: Point;
    /** The region the piece always belongs to, or null for a buffer piece. */
    core: string | null;
    /** For a buffer piece, the regions that may take it. */
    candidates: string[];
    /** Pieces sharing a side with this one, by index. */
    neighbours: number[];
    /** The length of the side shared with each neighbour, in the same order. */
    sides: number[];
}

export interface RegionLayout {
    /** The region each piece went to, by index; null only for a piece no region may take. */
    owner: (string | null)[];
    /** Each region's area and target, in hexagons. */
    areas: Record<string, number>;
    targets: Record<string, number>;
    /** Whether each region came out in one piece. */
    contiguous: Record<string, boolean>;
}

/**
 * How regions choose which buffer pieces to take, when a map does not say: a piece's distance from
 * the core's edge, its distance from the core's centre, and how much the region's border along
 * other cells grows, each counted this many times (see RegionPriority).
 */
export const DEFAULT_PRIORITY: RegionPriority = {
    edge: 1,
    centre: 1,
    border: 1,
};

/** Corners closer than this (in map units) are the same corner: shapes are rounded to 0.1. */
const SNAP = 0.35;

/** The middle of a piece: the mean of its largest ring's corners. */
function polygonsCentre(polygons: Point[][]): Point {
    const largest = polygons.reduce<Point[]>(
        (best, polygon) =>
            Math.abs(signedArea(polygon)) > Math.abs(signedArea(best))
                ? polygon
                : best,
        polygons[0] ?? [],
    );
    if (!largest.length) return [0, 0];
    return [
        largest.reduce((sum, p) => sum + p[0], 0) / largest.length,
        largest.reduce((sum, p) => sum + p[1], 0) / largest.length,
    ];
}

/** Links pieces that share a side: two or more corners in common (one is only a touching point). */
function linkNeighbours(units: LayoutUnit[]): void {
    const buckets = new Map<string, { point: Point; unit: number }[]>();
    const bucketKey = (x: number, y: number) => `${x},${y}`;
    units.forEach((unit, index) => {
        for (const polygon of unit.polygons) {
            for (const point of polygon) {
                const key = bucketKey(
                    Math.floor(point[0]),
                    Math.floor(point[1]),
                );
                const list = buckets.get(key);
                if (list) list.push({ point, unit: index });
                else buckets.set(key, [{ point, unit: index }]);
            }
        }
    });
    units.forEach((unit, index) => {
        /** The corners this piece shares with each other piece. */
        const shared = new Map<number, Point[]>();
        const seen = new Set<string>();
        for (const polygon of unit.polygons) {
            for (const point of polygon) {
                const own = `${point[0].toFixed(1)},${point[1].toFixed(1)}`;
                if (seen.has(own)) continue;
                seen.add(own);
                const touching = new Set<number>();
                const bx = Math.floor(point[0]);
                const by = Math.floor(point[1]);
                for (let x = bx - 1; x <= bx + 1; x++) {
                    for (let y = by - 1; y <= by + 1; y++) {
                        for (const other of buckets.get(bucketKey(x, y)) ??
                            []) {
                            if (
                                other.unit !== index &&
                                Math.abs(other.point[0] - point[0]) <= SNAP &&
                                Math.abs(other.point[1] - point[1]) <= SNAP
                            )
                                touching.add(other.unit);
                        }
                    }
                }
                for (const other of touching) {
                    const list = shared.get(other);
                    if (list) list.push(point);
                    else shared.set(other, [point]);
                }
            }
        }
        const linked = [...shared]
            .filter(([, points]) => points.length >= 2)
            .sort((a, b) => a[0] - b[0]);
        unit.neighbours = linked.map(([other]) => other);
        // A shared side runs between the two shared corners furthest apart (a cut cell's side may
        // have a point part-way along it).
        unit.sides = linked.map(([, points]) => {
            let longest = 0;
            for (const a of points)
                for (const b of points)
                    longest = Math.max(
                        longest,
                        Math.hypot(a[0] - b[0], a[1] - b[1]),
                    );
            return longest;
        });
    });
}

/** The pieces of a map's cells, with their areas and neighbours. */
export function prepareUnits(cells: RegionCellMap["cells"]): LayoutUnit[] {
    const units = cells.map((cell): LayoutUnit => {
        const polygons = pathPolygons(cell.path);
        const buffer = cell.buffer ?? [];
        return {
            polygons,
            area: polygonsArea(polygons),
            centre: polygonsCentre(polygons),
            core: cell.region ?? (buffer.length === 1 ? buffer[0]! : null),
            candidates: buffer.length > 1 ? buffer : [],
            neighbours: [],
            sides: [],
        };
    });
    linkNeighbours(units);
    return units;
}

/** The number of separate pieces a region's units form, leaving out one unit. */
function components(
    units: LayoutUnit[],
    owner: (string | null)[],
    region: string,
    without = -1,
): number {
    const seen = new Set<number>();
    let count = 0;
    owner.forEach((o, start) => {
        if (o !== region || start === without || seen.has(start)) return;
        count++;
        seen.add(start);
        const queue = [start];
        while (queue.length) {
            const at = queue.pop() as number;
            for (const next of units[at]!.neighbours) {
                if (
                    next !== without &&
                    owner[next] === region &&
                    !seen.has(next)
                ) {
                    seen.add(next);
                    queue.push(next);
                }
            }
        }
    });
    return count;
}

/**
 * Hands out the buffer pieces. Regions grow from their cores one piece at a time, the region
 * furthest short of its target (as a share of it) first, taking the piece it touches that scores
 * lowest by `priority`: distance from its core's edge, distance from its core's centre, and how
 * much its border along other cells grows.
 * Then pieces on borders move to the neighbouring region wherever that brings both closer to their
 * targets without breaking the region giving it up into pieces.
 *
 * `shares` need not add up to 1; regions missing from it get none of the buffer.
 */
export function layOutUnits(
    units: LayoutUnit[],
    regions: string[],
    shares: Record<string, number>,
    /** The area of one hexagon: areas and targets come out in hexagons. */
    hexArea: number,
    priority: RegionPriority = DEFAULT_PRIORITY,
): RegionLayout {
    const totalArea = units.reduce((sum, unit) => sum + unit.area, 0);
    const shareSum = regions.reduce(
        (sum, region) => sum + Math.max(0, shares[region] ?? 0),
        0,
    );
    const owner = units.map((unit) => unit.core);
    const area: Record<string, number> = {};
    const target: Record<string, number> = {};
    for (const region of regions) {
        area[region] = 0;
        target[region] =
            shareSum > 0
                ? (Math.max(0, shares[region] ?? 0) / shareSum) * totalArea
                : 0;
    }
    units.forEach((unit, i) => {
        const o = owner[i];
        if (o && o in area) area[o]! += unit.area;
    });
    // With no shares at all, every region aims for the area it would have from its core plus an
    // even part of the buffer.
    if (shareSum <= 0) {
        const coreSum = regions.reduce((sum, r) => sum + area[r]!, 0);
        for (const region of regions)
            target[region] =
                area[region]! +
                (totalArea - coreSum) / Math.max(regions.length, 1);
    }

    // Each region's middle, from its core (or, with no core, from the pieces it may take).
    const middle: Record<string, Point> = {};
    for (const region of regions) {
        const own = units.filter((unit) => unit.core === region);
        const from = own.length
            ? own
            : units.filter((unit) => unit.candidates.includes(region));
        const weight = from.reduce((sum, unit) => sum + unit.area, 0) || 1;
        middle[region] = [
            from.reduce((sum, u) => sum + u.centre[0] * u.area, 0) / weight,
            from.reduce((sum, u) => sum + u.centre[1] * u.area, 0) / weight,
        ];
    }
    // How close each piece is to each region's core, by two measures weighted and added together:
    // from its centre to the edge of the core (the nearest core piece's centre), and to the core's
    // centre. A region with no core measures only from the middle of the pieces it may take.
    const coreDistance = new Map<string, Float64Array>();
    for (const region of regions) {
        const cores = units.filter((unit) => unit.core === region);
        const distances = new Float64Array(units.length).fill(Infinity);
        units.forEach((unit, index) => {
            if (!unit.candidates.includes(region)) return;
            if (!cores.length) {
                distances[index] =
                    (priority.edge + priority.centre) *
                    Math.hypot(
                        unit.centre[0] - middle[region]![0],
                        unit.centre[1] - middle[region]![1],
                    );
                return;
            }
            let nearest = Infinity;
            for (const core of cores) {
                const d = Math.hypot(
                    unit.centre[0] - core.centre[0],
                    unit.centre[1] - core.centre[1],
                );
                if (d < nearest) nearest = d;
            }
            const centre = Math.hypot(
                unit.centre[0] - middle[region]![0],
                unit.centre[1] - middle[region]![1],
            );
            distances[index] =
                priority.edge * nearest + priority.centre * centre;
        });
        coreDistance.set(region, distances);
    }
    const distance = (index: number, region: string) =>
        coreDistance.get(region)?.[index] ?? Infinity;
    const touches = (index: number, region: string) =>
        units[index]!.neighbours.some((n) => owner[n] === region);
    /**
     * How much a region's border grows if it holds a piece: the piece's sides along cells of other
     * regions (or none yet) are added, its sides along the region's own cells are taken away. Only
     * sides between cells count, not the state's outline. Negative when the region gives it up.
     */
    const borderGrowth = (index: number, region: string) => {
        const unit = units[index]!;
        let growth = 0;
        unit.neighbours.forEach((n, k) => {
            const side = unit.sides[k] ?? 0;
            growth += owner[n] === region ? -side : side;
        });
        return growth;
    };
    /** A piece's score for a region taking it: lower is taken first. */
    const score = (index: number, region: string) =>
        distance(index, region) + priority.border * borderGrowth(index, region);

    const pending = new Set<number>();
    units.forEach((unit, i) => {
        if (owner[i] === null && unit.candidates.length) pending.add(i);
    });

    // Growth: the region furthest short of its target takes, of the pieces it touches, the one
    // scoring lowest. A region without a core starts from its nearest piece anywhere.
    while (pending.size) {
        const reachable = new Map<string, number[]>();
        for (const index of pending) {
            for (const region of units[index]!.candidates) {
                if (!(region in area)) continue;
                const hasAny = owner.includes(region);
                if (hasAny && !touches(index, region)) continue;
                const list = reachable.get(region);
                if (list) list.push(index);
                else reachable.set(region, [index]);
            }
        }
        if (!reachable.size) break;
        let region = "";
        let shortfall = -Infinity;
        for (const r of reachable.keys()) {
            // Shortfall as a share of the target: every region fills up at the same pace, so a big
            // region cannot wrap around a small one before it has grown.
            const short = (target[r]! - area[r]!) / Math.max(target[r]!, 1e-9);
            if (short > shortfall) {
                shortfall = short;
                region = r;
            }
        }
        const choices = reachable.get(region) as number[];
        let pick = choices[0] as number;
        let best = score(pick, region);
        for (const index of choices) {
            const s = score(index, region);
            if (s < best) {
                best = s;
                pick = index;
            }
        }
        owner[pick] = region;
        area[region]! += units[pick]!.area;
        pending.delete(pick);
    }
    // Pieces no region could reach (cut off by other buffer): the one furthest short takes them.
    for (const index of pending) {
        const candidates = units[index]!.candidates.filter((r) => r in area);
        const region = candidates.reduce((best, r) =>
            target[r]! - area[r]! > target[best]! - area[best]! ? r : best,
        );
        owner[index] = region;
        area[region]! += units[index]!.area;
    }

    // Refinement: pass pieces along chains of neighbouring regions, from one over its target to
    // one short of it (through regions that give a piece for each they take), while that helps.
    const deviation = (region: string) => area[region]! - target[region]!;
    const canGive = (index: number, from: string) =>
        owner.some((o, i) => o === from && i !== index) &&
        components(units, owner, from, index) <= components(units, owner, from);
    const move = (index: number, to: string) => {
        const from = owner[index] as string;
        owner[index] = to;
        area[from]! -= units[index]!.area;
        area[to]! += units[index]!.area;
    };
    /**
     * Pieces a region could hand to each neighbouring region, best first: scoring lowest for the
     * region taking it, counting also how the giving region's border changes.
     */
    const handOvers = (from: string) => {
        const hops = new Map<string, number[]>();
        owner.forEach((o, index) => {
            if (o !== from) return;
            for (const to of units[index]!.candidates) {
                if (to === from || !(to in area) || !touches(index, to))
                    continue;
                const list = hops.get(to);
                if (list) list.push(index);
                else hops.set(to, [index]);
            }
        });
        // Giving a piece away changes the giver's border by the opposite of what holding it
        // would: borderGrowth(i, from) counts it as if taking it.
        const handScore = (index: number, to: string) =>
            score(index, to) - priority.border * borderGrowth(index, from);
        for (const [to, list] of hops) {
            const scores = new Map(list.map((i) => [i, handScore(i, to)]));
            list.sort(
                (a, b) =>
                    scores.get(a)! - scores.get(b)! ||
                    distance(b, from) - distance(a, from),
            );
        }
        return hops;
    };
    /** Makes the moves of a chain, unless one is no longer possible; then undoes them all. */
    const runChain = (hops: { unit: number; from: string; to: string }[]) => {
        const done: { unit: number; from: string }[] = [];
        for (const hop of hops) {
            if (
                owner[hop.unit] !== hop.from ||
                !touches(hop.unit, hop.to) ||
                !canGive(hop.unit, hop.from)
            ) {
                for (const undo of done.reverse()) move(undo.unit, undo.from);
                return false;
            }
            move(hop.unit, hop.to);
            done.push({ unit: hop.unit, from: hop.from });
        }
        return true;
    };
    const improve = () => {
        const over = regions
            .filter((r) => deviation(r) > 1e-9)
            .sort((a, b) => deviation(b) - deviation(a));
        for (const start of over) {
            const via = new Map<string, { from: string; unit: number } | null>([
                [start, null],
            ]);
            const queue = [start];
            while (queue.length) {
                const from = queue.shift() as string;
                for (const [to, list] of handOvers(from)) {
                    if (via.has(to)) continue;
                    const unit = list.find((i) => canGive(i, from));
                    if (unit === undefined) continue;
                    via.set(to, { from, unit });
                    queue.push(to);
                    if (deviation(to) >= 0) continue;
                    // The chain from start to here, and whether it brings the regions closer.
                    const hops: { unit: number; from: string; to: string }[] =
                        [];
                    for (let at = to; ;) {
                        const step = via.get(at);
                        if (!step) break;
                        hops.unshift({
                            unit: step.unit,
                            from: step.from,
                            to: at,
                        });
                        at = step.from;
                    }
                    const change = new Map<string, number>();
                    for (const hop of hops) {
                        const a = units[hop.unit]!.area;
                        change.set(hop.from, (change.get(hop.from) ?? 0) - a);
                        change.set(hop.to, (change.get(hop.to) ?? 0) + a);
                    }
                    let gain = 0;
                    for (const [region, delta] of change)
                        gain +=
                            Math.abs(deviation(region)) -
                            Math.abs(deviation(region) + delta);
                    if (gain > 1e-6 && runChain(hops)) return true;
                }
            }
        }
        return false;
    };
    for (let step = 0; step < units.length * 2 && improve(); step++);

    const areas: Record<string, number> = {};
    const targets: Record<string, number> = {};
    const contiguous: Record<string, boolean> = {};
    for (const region of regions) {
        areas[region] = area[region]! / hexArea;
        targets[region] = target[region]! / hexArea;
        contiguous[region] = components(units, owner, region) <= 1;
    }
    return { owner, areas, targets, contiguous };
}

/** The label point of a region: on the piece nearest its middle, core pieces first. */
function autoLabel(units: LayoutUnit[], owned: number[]): [number, number] {
    const core = owned.filter((i) => units[i]!.core !== null);
    const from = core.length ? core : owned;
    const weight = owned.reduce((sum, i) => sum + units[i]!.area, 0) || 1;
    const mid: Point = [
        owned.reduce((s, i) => s + units[i]!.centre[0] * units[i]!.area, 0) /
            weight,
        owned.reduce((s, i) => s + units[i]!.centre[1] * units[i]!.area, 0) /
            weight,
    ];
    const away = (i: number) =>
        Math.hypot(units[i]!.centre[0] - mid[0], units[i]!.centre[1] - mid[1]);
    const best = from.reduce((b, i) => (away(i) < away(b) ? i : b), from[0]!);
    const centre = units[best]?.centre ?? mid;
    return [Math.round(centre[0] * 10) / 10, Math.round(centre[1] * 10) / 10];
}

/** Regions drawn from a layout, in the region hexmap's format (RegionMap). */
export function layoutToRegionMap(
    map: Pick<RegionCellMap, "regions">,
    units: LayoutUnit[],
    owner: (string | null)[],
): RegionMap {
    const regions: RegionMap["regions"] = {};
    for (const [id, region] of Object.entries(map.regions)) {
        const owned = owner.flatMap((o, i) => (o === id ? [i] : []));
        if (!owned.length) continue;
        regions[id] = {
            name: region.name,
            path: polygonsToPath(
                mergeCells(
                    owned.map((i) => ({ polygons: units[i]!.polygons })),
                ),
            ),
            labelPoint: region.labelPoint ?? autoLabel(units, owned),
            counties: region.counties,
        };
    }
    return { regions };
}

/** Each region's votes in a race: the totals of its counties. Null when a region has none of them. */
export function regionVotes(
    map: Pick<RegionCellMap, "regions">,
    results: CountyResults,
): Record<string, number> | null {
    const votes: Record<string, number> = {};
    for (const [id, region] of Object.entries(map.regions)) {
        const rows = region.counties.map((code) => results.counties[code]);
        if (rows.every((row) => !row)) return null;
        votes[id] = rows.reduce(
            (sum, row) => sum + Math.max(0, row?.total ?? 0),
            0,
        );
    }
    return votes;
}

const preparedUnits = new WeakMap<RegionCellMap, LayoutUnit[]>();

/** The area of one hexagon in a map: the whole map is `hexagons` of them. */
export function hexagonArea(map: RegionCellMap, units: LayoutUnit[]): number {
    const total = units.reduce((sum, unit) => sum + unit.area, 0);
    return total / Math.max(map.hexagons, 1);
}

/**
 * A race's region hexmap: regions sized by `votes` (each region's votes, or any shares), or by the
 * map's average shares when null.
 */
export function layOutRegionMap(
    map: RegionCellMap,
    votes: Record<string, number> | null,
): { regionMap: RegionMap; layout: RegionLayout } {
    let units = preparedUnits.get(map);
    if (!units) {
        units = prepareUnits(map.cells);
        preparedUnits.set(map, units);
    }
    const layout = layOutUnits(
        units,
        Object.keys(map.regions),
        votes ?? map.baseShares,
        hexagonArea(map, units),
        map.priority ?? DEFAULT_PRIORITY,
    );
    return {
        regionMap: layoutToRegionMap(map, units, layout.owner),
        layout,
    };
}
