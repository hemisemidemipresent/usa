import { describe, expect, it } from "vitest";
import {
    pathCentroid,
    boundsOfPaths,
    pathBounds,
    specialCirclePosition,
    stateMapFrame,
    viewBoxAround,
} from "./geometry.ts";

describe("pathBounds", () => {
    it("finds the extent of an absolute path", () => {
        expect(pathBounds("M10,20 L30.5,-4 L-2,8Z")).toEqual([
            -2, -4, 30.5, 20,
        ]);
    });

    it("combines several paths", () => {
        expect(boundsOfPaths(["M0,0 L1,1Z", "M5,-3 L2,2Z"])).toEqual([
            0, -3, 5, 2,
        ]);
    });
});

describe("map frames", () => {
    it("pads the viewBox on every side", () => {
        expect(viewBoxAround([10, 20, 110, 70], 20)).toBe("-10 0 140 90");
    });

    it("scales padding and label size with the state's size", () => {
        expect(stateMapFrame([0, 0, 100, 50])).toEqual({
            viewBox: "-10 -10 120 70",
            fontSize: 9,
        });
        const large = stateMapFrame([0, 0, 1000, 400]);
        expect(large.fontSize).toBe(15);
        expect(stateMapFrame([0, 0, 264, 100]).fontSize).toBe(12);
    });
});

describe("specialCirclePosition", () => {
    const box = { x: 0, y: 0, width: 100, height: 100 };

    it("insets from the bottom-right corner without hit testing", () => {
        expect(specialCirclePosition(box)).toEqual([85, 85]);
    });

    it("in a square, sits radius + gap in from the corner", () => {
        const inSquare = (x: number, y: number) =>
            x >= 0 && x <= 100 && y >= 0 && y <= 100;
        expect(specialCirclePosition(box, inSquare)).toEqual([84, 84]);
    });

    it("moves out of a notch cut from the corner", () => {
        // An L-shape: the bottom-right 50×50 quarter is missing.
        const inLShape = (x: number, y: number) =>
            x >= 0 && x <= 100 && y >= 0 && y <= 100 && !(x > 50 && y > 50);
        const [x, y] = specialCirclePosition(box, inLShape);
        expect(inLShape(x, y)).toBe(true);
        // The best spot hugs one of the notch's inner edges.
        expect((x === 84 && y === 34) || (x === 34 && y === 84)).toBe(true);
    });
});

describe("pathCentroid", () => {
    it("finds the centre of a ring", () => {
        expect(pathCentroid("M0,0L10,0L10,10L0,10Z")).toEqual([5, 5]);
    });

    it("uses the largest ring of a county with islands", () => {
        const [x, y] = pathCentroid(
            "M100,100L101,100L101,101Z M0,0L20,0L20,10L0,10Z",
        );
        expect(x).toBeCloseTo(10);
        expect(y).toBeCloseTo(5);
    });
});
