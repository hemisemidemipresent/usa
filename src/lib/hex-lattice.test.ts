import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { exportState, importState, summarise } from "./hex-editor.ts";
import {
    cellCorners,
    cellsInOutline,
    gridLattice,
    orientDistrict,
    simplifyRing,
    outlineRings,
    polygonsToPath,
    type GridSettings,
    type Point,
    isContiguous,
    mergeCells,
    pathPolygons,
    polygonsArea,
    signedArea,
    splitIntoCells,
    type HexLattice,
} from "./hex-lattice.ts";
import type { GeoStateShapes, HexMapShapes } from "./types.ts";

const upright: HexLattice = {
    origin: [0, 0],
    q: [10 * Math.sqrt(3), 0],
    r: [5 * Math.sqrt(3), 15],
};

describe("cells and merging", () => {
    it("draws regular hexagons on the lattice", () => {
        const corners = cellCorners(upright, 0, 0);
        expect(corners).toHaveLength(6);
        for (const corner of corners)
            expect(Math.hypot(...corner)).toBeCloseTo(10, 6);
    });

    it("merges two neighbouring cells into one ten-sided outline", () => {
        const cells = [
            { polygons: [cellCorners(upright, 0, 0)] },
            { polygons: [cellCorners(upright, 1, 0)] },
        ];
        const loops = mergeCells(cells);
        expect(loops).toHaveLength(1);
        expect(loops[0]).toHaveLength(10);
        expect(Math.abs(signedArea(loops[0] ?? []))).toBeCloseTo(
            2 * Math.abs(signedArea(cellCorners(upright, 0, 0))),
            0,
        );
    });

    it("merges neighbours whose shared side is rounded differently or has an extra point", () => {
        const left = cellCorners(upright, 0, 0);
        const right = cellCorners(upright, 1, 0).map(
            ([x, y]): [number, number] => [x + 0.1, y - 0.1],
        );
        // An extra point halfway along the side the two cells share.
        const shared = right.findIndex(
            ([x]) => Math.abs(x - 5 * Math.sqrt(3) - 0.1) < 1e-6,
        );
        const next = right[(shared + 1) % 6] as [number, number];
        const at = right[shared] as [number, number];
        right.splice(shared + 1, 0, [
            (at[0] + next[0]) / 2,
            (at[1] + next[1]) / 2,
        ]);
        const loops = mergeCells([{ polygons: [left] }, { polygons: [right] }]);
        expect(loops).toHaveLength(1);
        expect(loops[0]).toHaveLength(10);
    });

    it("keeps separate pieces separate", () => {
        const loops = mergeCells([
            { polygons: [cellCorners(upright, 0, 0)] },
            { polygons: [cellCorners(upright, 3, 0)] },
        ]);
        expect(loops).toHaveLength(2);
        expect(
            isContiguous([
                { q: 0, r: 0 },
                { q: 3, r: 0 },
            ]),
        ).toBe(false);
        expect(
            isContiguous([
                { q: 0, r: 0 },
                { q: 1, r: -1 },
            ]),
        ).toBe(true);
    });
});

describe("Pennsylvania 2018", () => {
    const file = JSON.parse(
        readFileSync(
            join(process.cwd(), "public", "data", "shapes", "hex2018.json"),
            "utf8",
        ),
    ) as HexMapShapes;
    const districts = file.PA ?? {};
    const { lattice, cells } = splitIntoCells(districts);
    const hexArea = Math.abs(signedArea(cellCorners(lattice, 0, 0)));

    it("recovers the grid: about 90 hexagons of area in 113 cells, tilted about 13.6°", () => {
        const total = cells.reduce(
            (sum, cell) => sum + polygonsArea(cell.polygons),
            0,
        );
        expect(total / hexArea).toBeCloseTo(90.6, 0);
        expect(cells).toHaveLength(113);
        // Neighbour steps at 46.4° + n·60° on screen: the grid is turned 13.6° from upright.
        const angle = (Math.atan2(lattice.q[1], lattice.q[0]) * 180) / Math.PI;
        const offUpright = ((((angle % 60) + 60) % 60) - 60) % 60;
        expect(Math.abs(offUpright)).toBeCloseTo(13.6, 0);
    });

    it("re-merges every district to within 1% of its original area, in one piece", () => {
        const names = Object.keys(districts);
        const shapes = exportState(lattice, cells, names);
        for (const name of names) {
            const before = polygonsArea(
                pathPolygons(districts[name]?.path ?? ""),
            );
            const after = polygonsArea(pathPolygons(shapes[name]?.path ?? ""));
            expect(Math.abs(after - before) / before, name).toBeLessThan(0.01);
        }
        for (const summary of summarise(cells, names, hexArea)) {
            expect(summary.contiguous, summary.district).toBe(true);
        }
    });

    it("imports an exported state back onto the same cells", () => {
        const names = Object.keys(districts);
        const exported = exportState(lattice, cells, names);
        const cleared = cells.map((cell) => ({ ...cell, district: null }));
        const imported = importState(lattice, cleared, exported);
        expect(imported.map((cell) => cell.district)).toEqual(
            cells.map((cell) => cell.district),
        );
    });
});

describe("Pennsylvania 2016", () => {
    it("draws every district as one outline", () => {
        const shapes = JSON.parse(
            readFileSync(
                join(process.cwd(), "public", "data", "shapes", "hex2016.json"),
                "utf8",
            ),
        ) as HexMapShapes;
        for (const [district, shape] of Object.entries(shapes.PA ?? {}))
            expect(pathPolygons(shape.path), district).toHaveLength(1);
    });
});

describe("north-up grids", () => {
    const settings: GridSettings = {
        spacing: 20,
        orientation: "pointy",
        shift: [0, 0],
        minCoverage: 0,
        clip: true,
        simplify: 0,
    };
    const square = (x: number, y: number, size: number): Point[] => [
        [x, y],
        [x + size, y],
        [x + size, y + size],
        [x, y + size],
    ];

    it("points pointy-topped hexagons up and lays flat-topped ones flat", () => {
        for (const orientation of ["pointy", "flat"] as const) {
            const lattice = gridLattice({ ...settings, orientation }, [0, 0]);
            const corners = cellCorners(lattice, 0, 0);
            for (const corner of corners)
                expect(Math.hypot(...corner)).toBeCloseTo(20 / Math.sqrt(3), 6);
            const top = Math.min(...corners.map(([, y]) => y));
            const atTop = corners.filter(([, y]) => Math.abs(y - top) < 1e-6);
            expect(atTop, orientation).toHaveLength(
                orientation === "pointy" ? 1 : 2,
            );
        }
    });

    it("shifts the grid by part of its repeat", () => {
        const lattice = gridLattice(
            { ...settings, shift: [0.5, 0.25] },
            [100, 200],
        );
        expect(lattice.origin[0]).toBeCloseTo(110, 6);
        expect(lattice.origin[1]).toBeCloseTo(
            200 + 0.25 * 20 * Math.sqrt(3),
            6,
        );
    });

    it("reads a state's outline as positive rings, filling in holes", () => {
        const outer = [...square(0, 0, 90)].reverse();
        const hole = square(30, 30, 30);
        const rings = outlineRings(polygonsToPath([outer, hole]));
        expect(rings).toHaveLength(1);
        expect(signedArea(rings[0] ?? [])).toBeCloseTo(90 * 90, 0);
    });

    it("cuts cells to the outline and gives each to the district holding most of it", () => {
        const left = orientDistrict([square(0, 0, 100)]);
        const right = orientDistrict([square(100, 0, 100)]);
        const outline = [
            [...square(0, 0, 200)].map(([x, y]): Point => [x, y / 2]),
        ];
        const lattice = gridLattice(settings, [0, 0]);
        const cells = cellsInOutline(
            lattice,
            outline,
            [
                { district: "1", polygons: left },
                { district: "2", polygons: right },
            ],
            settings,
        );
        const total = cells.reduce((s, c) => s + polygonsArea(c.polygons), 0);
        expect(total).toBeCloseTo(200 * 100, -1);
        for (const cell of cells) {
            const [x] = cellCorners(lattice, cell.q, cell.r).reduce(
                (a, p): Point => [a[0] + p[0] / 6, a[1] + p[1] / 6],
                [0, 0] as Point,
            );
            if (Math.abs(x - 100) > 1)
                expect(cell.district).toBe(x < 100 ? "1" : "2");
        }
        // Whole hexagons, leaving out those mostly outside.
        const whole = cellsInOutline(
            lattice,
            outline,
            [{ district: "1", polygons: outline }],
            { minCoverage: 0.5, clip: false },
        );
        const hexArea = Math.abs(signedArea(cellCorners(lattice, 0, 0)));
        for (const cell of whole)
            expect(polygonsArea(cell.polygons) / hexArea).toBeCloseTo(1, 2);
        expect(whole.length).toBeLessThan(cells.length);
    });

    it("straightens a border only where it strays less than the tolerance", () => {
        const ring: Point[] = [
            [0, 0],
            [50, 0.4],
            [100, 0],
            [100, 100],
            [50, 104],
            [0, 100],
        ];
        expect(simplifyRing(ring, 1)).toHaveLength(5);
        expect(simplifyRing(ring, 0)).toHaveLength(6);
    });

    // Clipped border cells can trace the same side twice: this once lost half a district.
    it.each([
        [2016, "CO"],
        [2016, "TX"],
        [2026, "TX"],
        [2022, "FL"],
        [2022, "PA"],
        [2026, "MI"],
    ])(
        "lays a grid over %i %s and merges each district back whole",
        (year, state) => {
            const file = JSON.parse(
                readFileSync(
                    join(
                        process.cwd(),
                        "public",
                        "data",
                        "shapes",
                        `geo${year}`,
                        `${state}.json`,
                    ),
                    "utf8",
                ),
            ) as GeoStateShapes;
            const districts = Object.entries(file.districts).map(
                ([district, shape]) => ({
                    district,
                    polygons: orientDistrict(pathPolygons(shape.path)),
                }),
            );
            const outline = outlineRings(file.outline);
            const districtArea = districts.reduce(
                (sum, { polygons }) =>
                    sum + polygons.reduce((s, p) => s + signedArea(p), 0),
                0,
            );
            expect(
                Math.abs(polygonsArea(outline) - districtArea) / districtArea,
            ).toBeLessThan(0.002);
            const spacing = Math.sqrt(
                polygonsArea(outline) /
                    (districts.length * 6) /
                    (Math.sqrt(3) / 2),
            );
            const lattice = gridLattice(
                { ...settings, spacing, shift: [0.3, 0.6] },
                [0, 0],
            );
            const cells = cellsInOutline(lattice, outline, districts, {
                ...settings,
                minCoverage: 0.1,
            });
            expect(cells.every((cell) => cell.district !== null)).toBe(true);
            const hexArea = Math.abs(signedArea(cellCorners(lattice, 0, 0)));
            const shapes = exportState(
                lattice,
                cells,
                Object.keys(file.districts),
            );
            for (const { district } of districts) {
                const own = cells.filter((cell) => cell.district === district);
                const before = polygonsArea(
                    own.flatMap((cell) => cell.polygons),
                );
                const after = pathPolygons(shapes[district]?.path ?? "").reduce(
                    (s, p) => s + signedArea(p),
                    0,
                );
                // Within 1%, or a twentieth of a hexagon for the smallest districts.
                expect(Math.abs(after - before), district).toBeLessThan(
                    Math.max(before * 0.01, hexArea * 0.05),
                );
            }
        },
    );
});
