/**
 * Geometry for the hand-built SVG maps: path bounds, map frames and the placement of the
 * special-election circle.
 */

/** [minX, minY, maxX, maxY]. */
export type Bounds = [number, number, number, number];

export const EMPTY_BOUNDS: Bounds = [1e9, 1e9, -1e9, -1e9];

/** Radius of the circle marking a special Senate election held alongside a regular one. */
export const SPECIAL_CIRCLE_RADIUS = 9;
/** Space between that circle and the state's border. */
export const SPECIAL_CIRCLE_GAP = 6;
/**
 * Nudges, in map units, for circles the automatic placement puts over the state's label:
 * New York's would cover its margin line.
 */
export const SPECIAL_CIRCLE_OFFSETS: Partial<Record<string, [number, number]>> =
    {
        NY: [5, 8],
        SC: [-33, -23],
    };

/** Padding around the national district hexmap, in hexmap units. */
export const HEXMAP_PADDING = 20;

/**
 * Bounds of an SVG path made only of absolute coordinate pairs (M x,y L x,y … Z), as in the
 * hexmap shape files.
 */
export function pathBounds(pathData: string): Bounds {
    const numbers = (pathData.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    let [minX, minY, maxX, maxY] = EMPTY_BOUNDS;
    for (let i = 0; i + 1 < numbers.length; i += 2) {
        const x = numbers[i] as number;
        const y = numbers[i + 1] as number;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
    }
    return [minX, minY, maxX, maxY];
}

export function unionBounds(first: Bounds, second: Bounds): Bounds {
    return [
        Math.min(first[0], second[0]),
        Math.min(first[1], second[1]),
        Math.max(first[2], second[2]),
        Math.max(first[3], second[3]),
    ];
}

/** Bounds of many paths together. */
export function boundsOfPaths(paths: Iterable<string>): Bounds {
    let bounds = EMPTY_BOUNDS;
    for (const path of paths) bounds = unionBounds(bounds, pathBounds(path));
    return bounds;
}

/**
 * The centre of an SVG path made of absolute coordinate pairs in rings (M x,y L x,y … Z): the area
 * centroid of its largest ring, so a county with islands is marked on its main part. Falls back to
 * the middle of the path's bounds when no ring has any area.
 */
export function pathCentroid(pathData: string): [number, number] {
    let best: [number, number] | null = null;
    let bestArea = 0;
    for (const ring of pathData.split(/[Mm]/)) {
        const numbers = (ring.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
        const points: [number, number][] = [];
        for (let i = 0; i + 1 < numbers.length; i += 2) {
            points.push([numbers[i] as number, numbers[i + 1] as number]);
        }
        let area = 0;
        let x = 0;
        let y = 0;
        points.forEach(([x0, y0], i) => {
            const [x1, y1] = points[(i + 1) % points.length] as [
                number,
                number,
            ];
            const cross = x0 * y1 - x1 * y0;
            area += cross;
            x += (x0 + x1) * cross;
            y += (y0 + y1) * cross;
        });
        if (Math.abs(area) > bestArea) {
            bestArea = Math.abs(area);
            best = [x / (3 * area), y / (3 * area)];
        }
    }
    if (best) return best;
    const [minX, minY, maxX, maxY] = pathBounds(pathData);
    return [(minX + maxX) / 2, (minY + maxY) / 2];
}

/** An SVG viewBox string for bounds plus padding on every side. */
export function viewBoxAround(bounds: Bounds, padding: number): string {
    const [minX, minY, maxX, maxY] = bounds;
    return `${minX - padding} ${minY - padding} ${maxX - minX + 2 * padding} ${maxY - minY + 2 * padding}`;
}

/** How a single state's district map is framed: padding and label font size scale with its size. */
export function stateMapFrame(bounds: Bounds): {
    viewBox: string;
    fontSize: number;
} {
    const width = bounds[2] - bounds[0];
    const height = bounds[3] - bounds[1];
    const longestSide = Math.max(width, height);
    const padding = longestSide * 0.04 + 6;
    return {
        viewBox: viewBoxAround(bounds, padding),
        fontSize: Math.max(9, Math.min(15, longestSide / 22)),
    };
}

export interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

/**
 * Where to put the special-election circle in a state: the point inside the state, with room for
 * the circle and a gap all round it, closest to the bottom-right corner of the state's bounding
 * box. Searches a 2-unit grid; each candidate point must have 16 points on a ring of radius
 * `radius + gap` inside the state too. Without `isInside` (no hit testing available), falls back
 * to the corner inset by the radius and gap.
 */
export function specialCirclePosition(
    box: Box,
    isInside?: (x: number, y: number) => boolean,
    radius = SPECIAL_CIRCLE_RADIUS,
    gap = SPECIAL_CIRCLE_GAP,
): [number, number] {
    const cornerX = box.x + box.width;
    const cornerY = box.y + box.height;
    let best: [number, number] = [
        cornerX - radius - gap,
        cornerY - radius - gap,
    ];
    if (!isInside) return best;
    const clearance = radius + gap;
    let bestDistance = Infinity;
    for (let x = box.x; x <= box.x + box.width; x += 2) {
        for (let y = box.y; y <= box.y + box.height; y += 2) {
            const distance = (x - cornerX) ** 2 + (y - cornerY) ** 2;
            if (distance >= bestDistance || !isInside(x, y)) continue;
            let fits = true;
            for (let step = 0; step < 16 && fits; step++) {
                const angle = (step * Math.PI) / 8;
                fits = isInside(
                    x + clearance * Math.cos(angle),
                    y + clearance * Math.sin(angle),
                );
            }
            if (fits) {
                best = [x, y];
                bestDistance = distance;
            }
        }
    }
    return best;
}
