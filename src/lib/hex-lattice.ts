/**
 * Hexagon cells of a state on the House hexmap, for editing. The hexmap templates clip a
 * hexagon grid to each state's outline (so cells along the border are partial hexagons) and
 * store each district as one merged outline. These functions recover the grid and the cells
 * from the districts, and merge cells back into districts in the same format.
 *
 * The grid is described by two neighbour vectors, so it may be rotated (each state's grid
 * follows its own north) or slightly stretched (the 2018 and 2020 maps were rescaled in x and y).
 */
import type { HexDistrictShape } from "./types.ts";

export type Point = [number, number];

export interface HexLattice {
    /** Centre of the cell at axial coordinates (0, 0). */
    origin: Point;
    /** Vectors from a cell's centre to its neighbours at (1, 0) and (0, 1). */
    q: Point;
    r: Point;
}

export interface HexCell {
    q: number;
    r: number;
    /** District number the cell belongs to, as a string ("7"), or null when unassigned. */
    district: string | null;
    /** The cell's shape: its hexagon, clipped to the state where it meets the border. */
    polygons: Point[][];
}

const add = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1]];
const subtract = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const scale = (a: Point, k: number): Point => [a[0] * k, a[1] * k];
const round1 = (value: number) => Math.round(value * 10) / 10;
const sixty = Math.PI / 3;

/** The six axial neighbour steps, in angular order around a cell. */
export const NEIGHBOUR_STEPS: [number, number][] = [
    [1, 0],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [0, -1],
    [1, -1],
];

export function cellCentre(lattice: HexLattice, q: number, r: number): Point {
    return add(add(lattice.origin, scale(lattice.q, q)), scale(lattice.r, r));
}

/** The six corners of a full cell: a third of the way along each pair of adjacent neighbour vectors. */
export function cellCorners(
    lattice: HexLattice,
    q: number,
    r: number,
): Point[] {
    const centre = cellCentre(lattice, q, r);
    const steps = NEIGHBOUR_STEPS.map(([dq, dr]) =>
        add(scale(lattice.q, dq), scale(lattice.r, dr)),
    );
    return steps.map((step, i) =>
        add(centre, scale(add(step, steps[(i + 1) % 6] as Point), 1 / 3)),
    );
}

/** Polygons of an SVG path made of absolute M/L/Z commands. */
export function pathPolygons(path: string): Point[][] {
    return path
        .split(/Z/i)
        .map((part) =>
            [...part.matchAll(/(-?\d+(?:\.\d+)?)[ ,](-?\d+(?:\.\d+)?)/g)].map(
                (match): Point => [Number(match[1]), Number(match[2])],
            ),
        )
        .filter((polygon) => polygon.length >= 3);
}

/** Signed area: positive for one winding direction, negative for the other. */
export function signedArea(polygon: Point[]): number {
    let sum = 0;
    polygon.forEach((a, i) => {
        const b = polygon[(i + 1) % polygon.length] as Point;
        sum += a[0] * b[1] - b[0] * a[1];
    });
    return sum / 2;
}

export const polygonsArea = (polygons: Point[][]) =>
    polygons.reduce((sum, polygon) => sum + Math.abs(signedArea(polygon)), 0);

/** Clips a polygon to a convex one (Sutherland–Hodgman); the convex polygon winds positively. */
export function clipToConvex(subject: Point[], convex: Point[]): Point[] {
    let output = subject;
    for (let i = 0; i < convex.length && output.length; i++) {
        const a = convex[i] as Point;
        const b = convex[(i + 1) % convex.length] as Point;
        const side = (p: Point) =>
            (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
        const crossing = (p: Point, q: Point): Point => {
            const t = side(p) / (side(p) - side(q));
            return [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
        };
        const input = output;
        output = [];
        input.forEach((current, j) => {
            const previous = input[
                (j + input.length - 1) % input.length
            ] as Point;
            const currentIn = side(current) >= 0;
            const previousIn = side(previous) >= 0;
            if (currentIn) {
                if (!previousIn) output.push(crossing(previous, current));
                output.push(current);
            } else if (previousIn) {
                output.push(crossing(previous, current));
            }
        });
    }
    return output;
}

/** Turns every polygon to the same winding, so merged neighbours share edges in opposite directions. */
export function positive(polygon: Point[]): Point[] {
    return signedArea(polygon) < 0 ? [...polygon].reverse() : polygon;
}

const mean = (points: Point[]): Point => [
    points.reduce((sum, p) => sum + p[0], 0) / points.length,
    points.reduce((sum, p) => sum + p[1], 0) / points.length,
];

/** The most common edge length among a state's district outlines (the grid's edge). */
function gridEdge(edges: { a: Point; b: Point; length: number }[]): number {
    const counts = new Map<number, number>();
    for (const { length } of edges) {
        if (length < 3) continue;
        const bucket = Math.round(length * 2) / 2;
        counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 1;
}

/**
 * Recovers the hexagon grid and the cells of a state from its districts. Full-length edges on
 * the grid's three directions lie between two hexagons whose centres sit ½·√3·edge on either
 * side; those centres fix the lattice. Every lattice hexagon is then clipped to each district,
 * and the cell goes to the district holding most of it.
 */
export function splitIntoCells(
    districts: Record<string, HexDistrictShape>,
    /** The grid, when known (a map redrawn from another year's grid); otherwise it is found. */
    knownLattice?: HexLattice,
): {
    lattice: HexLattice;
    cells: HexCell[];
} {
    const shapes = Object.entries(districts).map(([district, shape]) => ({
        district,
        polygons: pathPolygons(shape.path).map(positive),
    }));
    const lattice = knownLattice ?? findLattice(shapes);

    // Every lattice cell over the state, clipped to each district.
    const determinant =
        lattice.q[0] * lattice.r[1] - lattice.q[1] * lattice.r[0];
    const toAxial = (point: Point): [number, number] => {
        const [dx, dy] = subtract(point, lattice.origin);
        return [
            Math.round((dx * lattice.r[1] - dy * lattice.r[0]) / determinant),
            Math.round((lattice.q[0] * dy - lattice.q[1] * dx) / determinant),
        ];
    };
    const corners = shapes
        .flatMap(({ polygons }) => polygons.flat())
        .map(toAxial);

    const qs = corners.map(([q]) => q);
    const rs = corners.map(([, r]) => r);
    const hexArea = Math.abs(signedArea(cellCorners(lattice, 0, 0)));
    const cells: HexCell[] = [];
    for (let q = Math.min(...qs) - 1; q <= Math.max(...qs) + 1; q++) {
        for (let r = Math.min(...rs) - 1; r <= Math.max(...rs) + 1; r++) {
            const hexagon = positive(cellCorners(lattice, q, r));
            let best: {
                district: string;
                polygons: Point[][];
                area: number;
            } | null = null;
            for (const { district, polygons } of shapes) {
                const pieces = polygons
                    .map((polygon) => clipToConvex(polygon, hexagon))
                    .filter(
                        (piece) =>
                            piece.length >= 3 &&
                            Math.abs(signedArea(piece)) > hexArea * 0.001,
                    );
                const area = polygonsArea(pieces);
                if (area > (best?.area ?? hexArea * 0.02))
                    best = { district, polygons: pieces, area };
            }
            if (best) {
                cells.push({
                    q,
                    r,
                    district: best.district,
                    polygons: best.polygons.map((polygon) =>
                        polygon.map((p): Point => [round1(p[0]), round1(p[1])]),
                    ),
                });
            }
        }
    }
    return { lattice, cells };
}

/** The hexagon grid under districts' outlines, from the edges of full-length hexagon sides. */
function findLattice(shapes: { polygons: Point[][] }[]): HexLattice {
    const edges = shapes.flatMap(({ polygons }) =>
        polygons.flatMap((polygon) =>
            polygon.map((a, i) => {
                const b = polygon[(i + 1) % polygon.length] as Point;
                return { a, b, length: Math.hypot(b[0] - a[0], b[1] - a[1]) };
            }),
        ),
    );
    const edgeLength = gridEdge(edges);
    const gridEdges = edges.filter(
        ({ length }) => Math.abs(length - edgeLength) < edgeLength * 0.08,
    );

    // Centres on both sides of every full-length edge, merged where they coincide.
    const centres: { sum: Point; count: number }[] = [];
    for (const { a, b, length } of gridEdges) {
        const middle = scale(add(a, b), 0.5);
        const normal: Point = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
        for (const sign of [1, -1]) {
            const point = add(
                middle,
                scale(normal, (sign * length * Math.sqrt(3)) / 2),
            );
            const near = centres.find(
                (c) =>
                    Math.hypot(
                        c.sum[0] / c.count - point[0],
                        c.sum[1] / c.count - point[1],
                    ) <
                    edgeLength / 2,
            );
            if (near) {
                near.sum = add(near.sum, point);
                near.count++;
            } else centres.push({ sum: point, count: 1 });
        }
    }
    const points = centres.map((c) => scale(c.sum, 1 / c.count));
    if (points.length < 2) throw new Error("Could not find the hexagon grid");

    // Neighbour vectors: centre-to-centre steps about √3 edges long, in three direction groups.
    const spacing = edgeLength * Math.sqrt(3);
    const steps: Point[] = [];
    for (const a of points) {
        for (const b of points) {
            const step = subtract(b, a);
            if (Math.abs(Math.hypot(...step) - spacing) < spacing * 0.15)
                steps.push(step);
        }
    }
    const reference = Math.atan2(steps[0]?.[1] ?? 0, steps[0]?.[0] ?? 1);
    const groups: Point[][] = [[], [], [], [], [], []];
    for (const step of steps) {
        const turn = Math.atan2(step[1], step[0]) - reference;
        const index = ((Math.round(turn / sixty) % 6) + 6) % 6;
        (groups[index] as Point[]).push(step);
    }
    // Opposite steps are the same vector reversed: average each with its opposite.
    const direction = (index: number): Point => {
        const forward = groups[index] as Point[];
        const backward = (groups[(index + 3) % 6] as Point[]).map((p) =>
            scale(p, -1),
        );
        const all = [...forward, ...backward];
        return all.length
            ? mean(all)
            : [
                  spacing * Math.cos(reference + index * sixty),
                  spacing * Math.sin(reference + index * sixty),
              ];
    };
    const qStep = direction(0);
    const rStep = direction(1);

    // Axial coordinates of the found centres, and the lattice origin fitted to them.
    const determinant = qStep[0] * rStep[1] - qStep[1] * rStep[0];
    const base = points[0] as Point;
    const toAxial = (point: Point): [number, number] => {
        const [dx, dy] = subtract(point, base);
        return [
            Math.round((dx * rStep[1] - dy * rStep[0]) / determinant),
            Math.round((qStep[0] * dy - qStep[1] * dx) / determinant),
        ];
    };
    // Refine origin and both neighbour vectors together by least squares over every centre:
    // x = ox + q·qx + r·rx, and likewise for y.
    const axial = points.map((point) => ({ point, at: toAxial(point) }));
    const fit = (coordinate: 0 | 1): [number, number, number] => {
        const m = [
            [0, 0, 0],
            [0, 0, 0],
            [0, 0, 0],
        ];
        const v = [0, 0, 0];
        for (const { point, at } of axial) {
            const row = [1, at[0], at[1]];
            for (let i = 0; i < 3; i++) {
                v[i] =
                    (v[i] as number) + (row[i] as number) * point[coordinate];
                for (let j = 0; j < 3; j++) {
                    (m[i] as number[])[j] =
                        ((m[i] as number[])[j] as number) +
                        (row[i] as number) * (row[j] as number);
                }
            }
        }
        // Solve the 3×3 system by Cramer's rule.
        const det = (a: number[][]) =>
            a[0]![0]! * (a[1]![1]! * a[2]![2]! - a[1]![2]! * a[2]![1]!) -
            a[0]![1]! * (a[1]![0]! * a[2]![2]! - a[1]![2]! * a[2]![0]!) +
            a[0]![2]! * (a[1]![0]! * a[2]![1]! - a[1]![1]! * a[2]![0]!);
        const d = det(m);
        const solve = (column: number) =>
            det(
                m.map((row, i) =>
                    row.map((value, j) =>
                        j === column ? (v[i] as number) : value,
                    ),
                ),
            ) / d;
        return [solve(0), solve(1), solve(2)];
    };
    const [ox, qx, rx] = fit(0);
    const [oy, qy, ry] = fit(1);
    return axial.length >= 3 && Number.isFinite(ox) && Number.isFinite(oy)
        ? { origin: [ox, oy], q: [qx, qy], r: [rx, ry] }
        : { origin: base, q: qStep, r: rStep };
}

/** Corners closer than this (in map units) are the same corner: cells' shared corners can differ by a rounding step. */
const SNAP = 0.35;
/** Side of the square buckets corners are filed in, in map units. */
const BUCKET = 4;

/**
 * Cells merged into one outline per connected piece. An edge two cells share cancels out even
 * when their corners differ by rounding or one cell's side has an extra point along it (a clipped
 * border cell); points left in a straight line are dropped.
 */
export function mergeCells(cells: { polygons: Point[][] }[]): Point[][] {
    // One shared point for every group of corners within SNAP of each other, filed in buckets
    // so that nearby corners are found without looking at all of them.
    const corners: Point[] = [];
    const id = new Map<Point, number>();
    const buckets = new Map<string, Point[]>();
    const cornersIn = (
        left: number,
        top: number,
        right: number,
        bottom: number,
    ): Point[] => {
        const found: Point[] = [];
        for (let x = Math.floor(left / BUCKET); x <= right / BUCKET; x++) {
            for (let y = Math.floor(top / BUCKET); y <= bottom / BUCKET; y++) {
                const list = buckets.get(`${x},${y}`);
                if (list) found.push(...list);
            }
        }
        return found;
    };
    const snap = (p: Point): Point => {
        // The earliest corner within reach, as a plain scan in order would find.
        let near: Point | undefined;
        for (const c of cornersIn(
            p[0] - SNAP,
            p[1] - SNAP,
            p[0] + SNAP,
            p[1] + SNAP,
        )) {
            if (
                Math.abs(c[0] - p[0]) <= SNAP &&
                Math.abs(c[1] - p[1]) <= SNAP &&
                (!near || (id.get(c) as number) < (id.get(near) as number))
            )
                near = c;
        }
        if (near) return near;
        id.set(p, corners.length);
        corners.push(p);
        const key = `${Math.floor(p[0] / BUCKET)},${Math.floor(p[1] / BUCKET)}`;
        const list = buckets.get(key);
        if (list) list.push(p);
        else buckets.set(key, [p]);
        return p;
    };
    const rings = cells.flatMap(({ polygons }) =>
        polygons.map(positive).map((polygon) => {
            const ring: Point[] = [];
            for (const point of polygon.map(snap)) {
                if (ring[ring.length - 1] !== point) ring.push(point);
            }
            if (ring.length > 1 && ring[0] === ring[ring.length - 1])
                ring.pop();
            return ring;
        }),
    );
    // Split each side at any corner lying on it, so both cells' versions of a side match.
    const onSegment = (p: Point, a: Point, b: Point) => {
        const [dx, dy] = subtract(b, a);
        const length2 = dx * dx + dy * dy;
        if (length2 === 0) return null;
        const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2;
        if (t <= 0 || t >= 1) return null;
        const distance = Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]);
        return distance <= SNAP ? t : null;
    };
    // Directed edges, counted: two pieces can trace the same side the same way (where a
    // clipped border cell runs along its own hexagon), and both copies must survive.
    const edges = new Map<string, { edge: [Point, Point]; count: number }>();
    const addEdge = (from: Point, to: Point) => {
        if (from === to) return;
        const reverse = edges.get(`${id.get(to)}>${id.get(from)}`);
        if (reverse) {
            if (--reverse.count === 0)
                edges.delete(`${id.get(to)}>${id.get(from)}`);
            return;
        }
        const key = `${id.get(from)}>${id.get(to)}`;
        const existing = edges.get(key);
        if (existing) existing.count++;
        else edges.set(key, { edge: [from, to], count: 1 });
    };
    for (const ring of rings) {
        if (ring.length < 3) continue;
        ring.forEach((from, i) => {
            const to = ring[(i + 1) % ring.length] as Point;
            const between = cornersIn(
                Math.min(from[0], to[0]) - SNAP,
                Math.min(from[1], to[1]) - SNAP,
                Math.max(from[0], to[0]) + SNAP,
                Math.max(from[1], to[1]) + SNAP,
            )
                .filter((c) => c !== from && c !== to)
                .map((c) => ({ c, t: onSegment(c, from, to) }))
                .filter((x): x is { c: Point; t: number } => x.t !== null)
                .sort((a, b) => a.t - b.t)
                .map((x) => x.c);
            [from, ...between, to].forEach((point, j, list) => {
                if (j > 0) addEdge(list[j - 1] as Point, point);
            });
        });
    }
    // Chain the remaining edges into loops.
    const byStart = new Map<Point, [Point, Point][]>();
    const all: [Point, Point][] = [];
    for (const { edge, count } of edges.values()) {
        const list = byStart.get(edge[0]) ?? [];
        for (let i = 0; i < count; i++) {
            list.push(edge);
            all.push(edge);
        }
        byStart.set(edge[0], list);
    }
    const loops: Point[][] = [];
    for (const start of all) {
        if (!byStart.get(start[0])?.includes(start)) continue;
        const loop: Point[] = [];
        let edge: [Point, Point] | undefined = start;
        while (edge) {
            const list = byStart.get(edge[0]) as [Point, Point][];
            list.splice(list.indexOf(edge), 1);
            loop.push(edge[0]);
            // A loop ends where it began, even when more edges leave that corner.
            edge = edge[1] === start[0] ? undefined : byStart.get(edge[1])?.[0];
        }
        const simplified = dropStraightPoints(loop);
        if (simplified.length >= 3 && Math.abs(signedArea(simplified)) > 0.5)
            loops.push(simplified);
    }
    return loops;
}

/**
 * A loop without the points that lie on a straight line between their neighbours, nor the tips
 * of needle-thin spikes (a sharp point enclosing almost no area: a side traced out and back where
 * two cells' corners sit slightly apart).
 */
function dropStraightPoints(loop: Point[]): Point[] {
    let points = loop;
    for (let changed = true; changed && points.length > 3;) {
        changed = false;
        for (let i = 0; i < points.length; i++) {
            const before = points[
                (i - 1 + points.length) % points.length
            ] as Point;
            const point = points[i] as Point;
            const after = points[(i + 1) % points.length] as Point;
            const [dx, dy] = subtract(after, before);
            const length = Math.hypot(dx, dy);
            const offLine =
                length === 0
                    ? 0
                    : Math.abs(
                          dx * (point[1] - before[1]) -
                              dy * (point[0] - before[0]),
                      ) / length;
            const toBefore = subtract(before, point);
            const toAfter = subtract(after, point);
            const angle = Math.abs(
                Math.atan2(
                    toBefore[0] * toAfter[1] - toBefore[1] * toAfter[0],
                    toBefore[0] * toAfter[0] + toBefore[1] * toAfter[1],
                ),
            );
            const spike =
                angle < (15 * Math.PI) / 180 &&
                Math.abs(signedArea([before, point, after])) < 8;
            if (offLine <= 0.15 || spike) {
                points = points.filter((_, j) => j !== i);
                changed = true;
                break;
            }
        }
    }
    return points;
}

/** SVG path data in the hex files' format: "M x,y L x,y … Z". */
export function polygonsToPath(polygons: Point[][]): string {
    return polygons
        .map(
            (polygon) =>
                "M" +
                polygon
                    .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
                    .join(" L") +
                "Z",
        )
        .join(" ");
}

/** A district in the hex files' format: merged outline, and a label on the cell nearest its middle. */
export function districtShape(
    lattice: HexLattice,
    cells: HexCell[],
): HexDistrictShape {
    const centres = cells.map(({ q, r }) => cellCentre(lattice, q, r));
    const middle = mean(centres);
    const distance = (p: Point) =>
        Math.hypot(p[0] - middle[0], p[1] - middle[1]);
    const label = centres.reduce((best, p) =>
        distance(p) < distance(best) ? p : best,
    );
    return {
        path: polygonsToPath(mergeCells(cells)),
        labelPoint: [round1(label[0]), round1(label[1])],
    };
}

/** Whether cells form one connected piece (neighbours across hexagon edges). */
export function isContiguous(cells: { q: number; r: number }[]): boolean {
    if (cells.length <= 1) return true;
    const remaining = new Set(cells.map(({ q, r }) => `${q},${r}`));
    const start = cells[0] as { q: number; r: number };
    const queue = [start];
    remaining.delete(`${start.q},${start.r}`);
    while (queue.length) {
        const { q, r } = queue.pop() as { q: number; r: number };
        for (const [dq, dr] of NEIGHBOUR_STEPS) {
            if (remaining.delete(`${q + dq},${r + dr}`))
                queue.push({ q: q + dq, r: r + dr });
        }
    }
    return remaining.size === 0;
}

/** How a hexagon grid is laid over a geographic (north-up) state map. */
export interface GridSettings {
    /** Distance between neighbouring hexagons' centres, in map units. */
    spacing: number;
    /** Pointy-topped hexagons sit in rows; flat-topped ones in columns. */
    orientation: "pointy" | "flat";
    /** The grid moved right and down, as fractions (0–1) of the distance after which it repeats. */
    shift: Point;
    /** Border cells covering less than this share of a hexagon (0–1) are left out. */
    minCoverage: number;
    /** Whether border cells follow the border, or stay whole hexagons. */
    clip: boolean;
    /** How far the border may be straightened before clipping, in map units; 0 keeps it as drawn. */
    simplify: number;
}

/** The distances, right and down, after which an unrotated grid repeats itself. */
export function gridPeriod(
    spacing: number,
    orientation: GridSettings["orientation"],
): Point {
    return orientation === "pointy"
        ? [spacing, spacing * Math.sqrt(3)]
        : [spacing * Math.sqrt(3), spacing];
}

/** An unrotated grid (north stays up), anchored at a point and moved by the settings' shift. */
export function gridLattice(settings: GridSettings, anchor: Point): HexLattice {
    const s = settings.spacing;
    const h = (s * Math.sqrt(3)) / 2;
    const [px, py] = gridPeriod(s, settings.orientation);
    return {
        origin: [
            anchor[0] + settings.shift[0] * px,
            anchor[1] + settings.shift[1] * py,
        ],
        // Neighbour steps 60° apart, turning clockwise on screen (y points down).
        ...(settings.orientation === "pointy"
            ? { q: [s, 0] as Point, r: [s / 2, h] as Point }
            : { q: [h, s / 2] as Point, r: [0, s] as Point }),
    };
}

type Box = [number, number, number, number];

/** [left, top, right, bottom] of polygons. */
export function polygonsBounds(polygons: Point[][]): Box {
    const bounds: Box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const polygon of polygons) {
        for (const [x, y] of polygon) {
            if (x < bounds[0]) bounds[0] = x;
            if (y < bounds[1]) bounds[1] = y;
            if (x > bounds[2]) bounds[2] = x;
            if (y > bounds[3]) bounds[3] = y;
        }
    }
    return bounds;
}

/** A district's rings wound so its outer rings have positive area and its holes negative. */
export function orientDistrict(polygons: Point[][]): Point[][] {
    const largest = polygons.reduce<Point[] | undefined>(
        (best, polygon) =>
            !best || Math.abs(signedArea(polygon)) > Math.abs(signedArea(best))
                ? polygon
                : best,
        undefined,
    );
    return largest && signedArea(largest) < 0
        ? polygons.map((polygon) => [...polygon].reverse())
        : polygons;
}

/** The outer rings of a state's outline (an SVG path), wound positively; holes are filled in. */
export function outlineRings(path: string): Point[][] {
    return orientDistrict(pathPolygons(path)).filter(
        (ring) => signedArea(ring) > 0,
    );
}

/** A closed ring straightened (Douglas–Peucker) wherever it strays less than `tolerance`. */
export function simplifyRing(ring: Point[], tolerance: number): Point[] {
    if (tolerance <= 0 || ring.length <= 4) return ring;
    const at = (i: number) => ring[i % ring.length] as Point;
    const offLine = (p: Point, a: Point, b: Point) => {
        const [dx, dy] = subtract(b, a);
        const length = Math.hypot(dx, dy);
        return length === 0
            ? Math.hypot(p[0] - a[0], p[1] - a[1])
            : Math.abs(dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / length;
    };
    const keep = new Array<boolean>(ring.length).fill(false);
    const simplify = (first: number, last: number) => {
        let farthest = -1;
        let distance = tolerance;
        for (let i = first + 1; i < last; i++) {
            const d = offLine(at(i), at(first), at(last));
            if (d > distance) {
                distance = d;
                farthest = i;
            }
        }
        if (farthest < 0) return;
        keep[farthest] = true;
        simplify(first, farthest);
        simplify(farthest, last);
    };
    // Split the ring at its first point and the point farthest from it, and simplify each half.
    const start = at(0);
    const reach = (p: Point) => Math.hypot(p[0] - start[0], p[1] - start[1]);
    let opposite = 1;
    ring.forEach((p, i) => {
        if (reach(p) > reach(at(opposite))) opposite = i;
    });
    keep[0] = true;
    keep[opposite] = true;
    simplify(0, opposite);
    simplify(opposite, ring.length);
    const result = ring.filter((_, i) => keep[i]);
    return result.length >= 3 ? result : ring;
}

const boxesMeet = (a: Box, b: Box) =>
    a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/**
 * The cells of a grid laid over a state: every hexagon covering enough of the state, clipped to
 * its outline (or kept whole), given to the district that holds most of it.
 */
export function cellsInOutline(
    lattice: HexLattice,
    outline: Point[][],
    /** Each district's rings, holes wound the other way round (see orientDistrict). */
    districts: { district: string; polygons: Point[][] }[],
    { minCoverage, clip }: Pick<GridSettings, "minCoverage" | "clip">,
): HexCell[] {
    const hexArea = Math.abs(signedArea(cellCorners(lattice, 0, 0)));
    const withBounds = (polygons: Point[][]) =>
        polygons.map((polygon) => ({
            polygon,
            bounds: polygonsBounds([polygon]),
        }));
    const stateRings = withBounds(outline);
    const districtRings = districts.map(({ district, polygons }) => ({
        district,
        rings: withBounds(polygons),
    }));
    /** The pieces of rings inside a hexagon, and their total signed area. */
    const clipRings = (
        rings: { polygon: Point[]; bounds: Box }[],
        hexagon: Point[],
        hexBounds: Box,
    ) => {
        const pieces: Point[][] = [];
        let area = 0;
        for (const { polygon, bounds } of rings) {
            if (!boxesMeet(bounds, hexBounds)) continue;
            const piece = clipToConvex(polygon, hexagon);
            const pieceArea = piece.length >= 3 ? signedArea(piece) : 0;
            if (Math.abs(pieceArea) <= hexArea * 0.001) continue;
            pieces.push(piece);
            area += pieceArea;
        }
        return { pieces, area };
    };

    // The axial coordinates of the outline's bounding box corners bound the cells to try.
    const determinant =
        lattice.q[0] * lattice.r[1] - lattice.q[1] * lattice.r[0];
    const toAxial = ([x, y]: Point): Point => {
        const dx = x - lattice.origin[0];
        const dy = y - lattice.origin[1];
        return [
            (dx * lattice.r[1] - dy * lattice.r[0]) / determinant,
            (lattice.q[0] * dy - lattice.q[1] * dx) / determinant,
        ];
    };
    const [left, top, right, bottom] = polygonsBounds(outline);
    const corners = (
        [
            [left, top],
            [right, top],
            [left, bottom],
            [right, bottom],
        ] as Point[]
    ).map(toAxial);
    const qs = corners.map(([q]) => q);
    const rs = corners.map(([, r]) => r);

    const cells: HexCell[] = [];
    for (
        let q = Math.floor(Math.min(...qs)) - 1;
        q <= Math.max(...qs) + 1;
        q++
    ) {
        for (
            let r = Math.floor(Math.min(...rs)) - 1;
            r <= Math.max(...rs) + 1;
            r++
        ) {
            const hexagon = positive(cellCorners(lattice, q, r));
            const hexBounds = polygonsBounds([hexagon]);
            const inside = clipRings(stateRings, hexagon, hexBounds);
            if (inside.area < hexArea * Math.max(minCoverage, 0.002)) continue;
            let best: { district: string; area: number } | null = null;
            for (const { district, rings } of districtRings) {
                const { area } = clipRings(rings, hexagon, hexBounds);
                if (area > (best?.area ?? 0)) best = { district, area };
            }
            cells.push({
                q,
                r,
                district: best?.district ?? null,
                polygons: (clip ? inside.pieces : [hexagon]).map((polygon) =>
                    polygon.map((p): Point => [round1(p[0]), round1(p[1])]),
                ),
            });
        }
    }
    // A cell over water inside the state (a lake the districts leave out) joins the district
    // of the nearest cell that has one.
    const centre = (cell: HexCell) => cellCentre(lattice, cell.q, cell.r);
    const placed = cells.filter((cell) => cell.district !== null);
    for (const cell of cells) {
        if (cell.district !== null || !placed.length) continue;
        const [x, y] = centre(cell);
        const nearest = placed.reduce((best, other) => {
            const [bx, by] = centre(best);
            const [ox, oy] = centre(other);
            return Math.hypot(ox - x, oy - y) < Math.hypot(bx - x, by - y)
                ? other
                : best;
        });
        cell.district = nearest.district;
    }
    return cells;
}
