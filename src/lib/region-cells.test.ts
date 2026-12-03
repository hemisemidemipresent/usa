import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
    DEFAULT_PRIORITY,
    layOutRegionMap,
    layOutUnits,
    prepareUnits,
    regionVotes,
} from "./region-cells.ts";
import {
    autoDraw,
    bufferBorders,
    buildCellMap,
    cellMapShapes,
    cellNeighbours,
    cellThirds,
    countyRings,
    layOutCells,
    paintFromShapes,
    raceRegionVotes,
    regionKeys,
    shareStats,
    stateArea,
    type CellPaint,
} from "./region-editor.ts";
import { polygonsArea, polygonsToPath, type HexCell } from "./hex-lattice.ts";
import type {
    CountyResults,
    CountyShapes,
    RegionGridSettings,
    RegionMap,
} from "./types.ts";

const data = (...path: string[]) =>
    JSON.parse(
        readFileSync(join(process.cwd(), "public", "data", ...path), "utf8"),
    );

const grid: RegionGridSettings = {
    orientation: "pointy",
    shift: [0, 0],
    clip: true,
    splitBuffers: false,
};

/** A row of whole hexagons, 10 units apart, as paths. */
function row(count: number) {
    const h = 10 / Math.sqrt(3);
    return Array.from({ length: count }, (_, i) => {
        const x = i * 10;
        const corners: [number, number][] = [0, 1, 2, 3, 4, 5].map((k) => {
            const angle = (Math.PI / 3) * k + Math.PI / 6;
            return [x + h * Math.cos(angle), h * Math.sin(angle)];
        });
        return polygonsToPath([corners]);
    });
}

describe("layOutUnits", () => {
    it("hands buffer pieces out to reach the targets, keeping regions whole", () => {
        // a a ? ? ? ? b b: six buffer cells between two cores of two.
        const paths = row(10);
        const units = prepareUnits(
            paths.map((path, i) =>
                i < 2
                    ? { path, region: "a" }
                    : i >= 8
                      ? { path, region: "b" }
                      : { path, buffer: ["a", "b"] },
            ),
        );
        expect(units[0]?.neighbours).toEqual([1]);
        expect(units[4]?.neighbours).toEqual([3, 5]);
        // Neighbouring hexagons 10 apart share a side 10 / √3 long.
        for (const side of units[4]?.sides ?? [])
            expect(side).toBeCloseTo(10 / Math.sqrt(3), 0);
        const hex = units[0]!.area;
        const layout = layOutUnits(units, ["a", "b"], { a: 3, b: 7 }, hex);
        expect(layout.areas.a).toBeCloseTo(3);
        expect(layout.areas.b).toBeCloseTo(7);
        expect(layout.owner).toEqual([
            "a",
            "a",
            "a",
            "b",
            "b",
            "b",
            "b",
            "b",
            "b",
            "b",
        ]);
        expect(layout.contiguous).toEqual({ a: true, b: true });
    });

    it("passes cells along a chain through a region already at its target", () => {
        // a ? m ? b: m is on target, a has too much and b too little.
        const paths = row(7);
        const units = prepareUnits([
            { path: paths[0]!, region: "a" },
            { path: paths[1]!, region: "a" },
            { path: paths[2]!, buffer: ["a", "m"] },
            { path: paths[3]!, region: "m" },
            { path: paths[4]!, buffer: ["m", "b"] },
            { path: paths[5]!, region: "b" },
            { path: paths[6]!, region: "b" },
        ]);
        const hex = units[0]!.area;
        const layout = layOutUnits(
            units,
            ["a", "m", "b"],
            { a: 2, m: 2, b: 3 },
            hex,
        );
        expect(layout.areas).toEqual({
            a: expect.closeTo(2),
            m: expect.closeTo(2),
            b: expect.closeTo(3),
        });
    });
});

describe("region editor on Wisconsin", () => {
    const shapes = data("shapes", "counties", "WI.json") as CountyShapes;
    const counties = countyRings(shapes);
    const old = data("shapes", "regions", "WI.json") as RegionMap;
    const regions = Object.values(old.regions).map((region, i) => ({
        id: String(i + 1),
        name: region.name,
    }));
    const ids = regions.map((r) => r.id);
    const countyRegion: Record<string, string> = {};
    Object.values(old.regions).forEach((region, i) => {
        for (const county of region.counties)
            countyRegion[county] = String(i + 1);
    });
    const results = ["2016/president", "2020/president", "2024/president"].map(
        (key) => data("counties", `${key}-WI.json`) as CountyResults,
    );
    const races = results.map((r, i) => ({
        label: String(i),
        ...raceRegionVotes(r, countyRegion),
    }));
    const stats = shareStats(races, ids);
    const shares = Object.fromEntries(ids.map((id) => [id, stats[id]!.mean]));
    const { lattice, cells } = layOutCells(counties, 200, grid);

    it("lays out the state as about 200 hexagons", () => {
        const hexArea = stateArea(counties) / 200;
        const area =
            cells.reduce((sum, cell) => sum + polygonsArea(cell.polygons), 0) /
            hexArea;
        expect(area).toBeGreaterThan(195);
        expect(area).toBeLessThan(202);
    });

    it("works out each region's share of the votes", () => {
        for (const id of ids) {
            const s = stats[id]!;
            expect(s.min).toBeLessThanOrEqual(s.mean);
            expect(s.mean).toBeLessThanOrEqual(s.max);
        }
        const sum = ids.reduce((total, id) => total + stats[id]!.mean, 0);
        expect(sum).toBeCloseTo(1);
    });

    it("lays out every race with every cell handed out", () => {
        const adjacency = cellNeighbours(cells);
        let paint = autoDraw(cells, counties, countyRegion, shares, ids);
        paint = bufferBorders(cells, paint, 1, adjacency);
        const map = buildCellMap({
            countyMap: "WI",
            hexagons: 200,
            grid,
            lattice,
            cells,
            paint,
            regions,
            countyRegion,
            useBuffers: true,
            baseShares: shares,
            priority: DEFAULT_PRIORITY,
        });
        expect(Object.keys(map.regions)).toContain("milwaukee");
        for (const race of results) {
            const { layout, regionMap } = layOutRegionMap(
                map,
                regionVotes(map, race),
            );
            expect(layout.owner.every((owner) => owner !== null)).toBe(true);
            const sum = (values: Record<string, number>) =>
                Object.values(values).reduce((total, v) => total + v, 0);
            expect(sum(layout.areas)).toBeCloseTo(200, 1);
            expect(sum(layout.targets)).toBeCloseTo(200, 1);
            expect(Object.keys(regionMap.regions)).toHaveLength(ids.length);
        }
    });

    it("opens an exported file onto the same grid", () => {
        const paint: CellPaint[] = bufferBorders(
            cells,
            autoDraw(cells, counties, countyRegion, shares, ids),
            1,
        );
        const map = buildCellMap({
            countyMap: "WI",
            hexagons: 200,
            grid: { ...grid, splitBuffers: true },
            lattice,
            cells,
            paint,
            regions,
            countyRegion,
            useBuffers: true,
            baseShares: shares,
            priority: DEFAULT_PRIORITY,
        });
        const keys = regionKeys(regions);
        const idOf = Object.fromEntries(
            Object.entries(keys).map(([id, key]) => [key, id]),
        );
        const reopened = paintFromShapes(
            lattice,
            cells,
            cellMapShapes(map, idOf),
        );
        const same = (a: CellPaint, b: CellPaint) =>
            a.core === b.core &&
            [...a.buffer].sort().join() === [...b.buffer].sort().join();
        const matching = reopened.filter((p, i) => same(p, paint[i]!)).length;
        expect(matching / cells.length).toBeGreaterThan(0.97);
    });
});

describe("cellThirds", () => {
    it("cuts a whole hexagon into three equal thirds", () => {
        const { lattice, cells } = layOutCells(
            countyRings({
                counties: {
                    "1": {
                        name: "Square",
                        path: "M0,0 L300,0 L300,300 L0,300 Z",
                    },
                },
            }),
            50,
            grid,
        );
        const whole = cells.find(
            (cell: HexCell) => cell.polygons[0]?.length === 6,
        ) as HexCell;
        const thirds = cellThirds(lattice, whole);
        expect(thirds).toHaveLength(3);
        const area = polygonsArea(whole.polygons);
        for (const third of thirds)
            expect(polygonsArea(third) / area).toBeCloseTo(1 / 3, 2);
    });
});
