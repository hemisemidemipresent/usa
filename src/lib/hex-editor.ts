/**
 * Helpers for the hexmap editor (src/pages/tools/hexmap-editor.astro): colours for districts,
 * per-district summaries, export to the hex files' format and import back onto the cells.
 */
import { oklchToHex } from "./colors.ts";
import {
    cellCentre,
    districtShape,
    isContiguous,
    pathPolygons,
    polygonsArea,
    type HexCell,
    type HexLattice,
    type Point,
} from "./hex-lattice.ts";
import type { HexDistrictShape, HexMapShapes, StateCode } from "./types.ts";

/** What the editor starts from: a state's geographic map (north up), or a House hexmap. */
export type EditorBase = "geo" | "house";

/** Distinct colours for editing (not the results palette): hues spread evenly, lightness alternating. */
export function editorPalette(count: number): string[] {
    return Array.from({ length: count }, (_, i) =>
        oklchToHex([
            i % 2 ? 0.62 : 0.78,
            0.13,
            (i * 2 * Math.PI * 0.618) % (2 * Math.PI),
        ]),
    );
}

export interface DistrictSummary {
    district: string;
    cells: number;
    /** Area in whole hexagons (border cells count for the part inside the state). */
    hexagons: number;
    contiguous: boolean;
}

export function summarise(
    cells: HexCell[],
    districts: string[],
    hexArea: number,
): DistrictSummary[] {
    return districts.map((district) => {
        const own = cells.filter((cell) => cell.district === district);
        return {
            district,
            cells: own.length,
            hexagons:
                own.reduce(
                    (sum, cell) => sum + polygonsArea(cell.polygons),
                    0,
                ) / hexArea,
            contiguous: isContiguous(own),
        };
    });
}

/** The edited state's districts in the hex files' format, numbered in order. */
export function exportState(
    lattice: HexLattice,
    cells: HexCell[],
    districts: string[],
): Record<string, HexDistrictShape> {
    const shapes: Record<string, HexDistrictShape> = {};
    for (const district of districts) {
        const own = cells.filter((cell) => cell.district === district);
        if (own.length) shapes[district] = districtShape(lattice, own);
    }
    return shapes;
}

/** A whole hex file with one state's districts replaced. */
export function replaceState(
    file: HexMapShapes,
    stateCode: StateCode,
    districts: Record<string, HexDistrictShape>,
): HexMapShapes {
    return { ...file, [stateCode]: districts };
}

function insidePolygons(point: Point, polygons: Point[][]): boolean {
    let inside = false;
    for (const polygon of polygons) {
        for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
            const [xi, yi] = polygon[i] as Point;
            const [xj, yj] = polygon[j] as Point;
            if (
                yi > point[1] !== yj > point[1] &&
                point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi
            ) {
                inside = !inside;
            }
        }
    }
    return inside;
}

/** A point inside a cell: its centre, or for a border cell cut through its centre, a corner-side point. */
function pointInCell(lattice: HexLattice, cell: HexCell): Point {
    const centre = cellCentre(lattice, cell.q, cell.r);
    if (insidePolygons(centre, cell.polygons)) return centre;
    const polygon = cell.polygons[0] ?? [];
    const sum = polygon.reduce(
        (acc, p) => [acc[0] + p[0], acc[1] + p[1]],
        [0, 0],
    );
    return [sum[0] / polygon.length, sum[1] / polygon.length];
}

/** Assigns cells to the districts of an imported state (by which district holds each cell). */
export function importState(
    lattice: HexLattice,
    cells: HexCell[],
    districts: Record<string, HexDistrictShape>,
): HexCell[] {
    const shapes = Object.entries(districts).map(([district, shape]) => ({
        district,
        polygons: pathPolygons(shape.path),
    }));
    return cells.map((cell) => {
        const point = pointInCell(lattice, cell);
        const owner = shapes.find(({ polygons }) =>
            insidePolygons(point, polygons),
        );
        return { ...cell, district: owner?.district ?? null };
    });
}
