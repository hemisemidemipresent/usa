import { describe, expect, it } from "vitest";
import {
    clampView,
    fitSize,
    formatViewBox,
    initialView,
    mixViews,
    narrowAspectRatio,
    panView,
    parseViewBox,
    pinchStep,
    rebaseView,
    scaleOf,
} from "./zoom-view.ts";

const base = { x: 0, y: 0, width: 1000, height: 500 };
const fit = fitSize(base);
/** A national district map on a narrow screen: 55% of its width at a time. */
const narrowFit = fitSize(base, 0.55);

describe("pinchStep", () => {
    it("zooms about the fingers' midpoint", () => {
        const view = pinchStep(base, fit, base, {
            from: [0.25, 0.5],
            to: [0.25, 0.5],
            factor: 2,
            maxScale: 10,
        });
        expect(scaleOf(fit, view)).toBe(2);
        // The map point under the fingers (250, 250) stays at the same place on screen.
        expect(view.x + 0.25 * view.width).toBeCloseTo(250);
        expect(view.y + 0.5 * view.height).toBeCloseTo(250);
    });

    it("pans with the fingers", () => {
        const zoomed = { x: 200, y: 100, width: 500, height: 250 };
        const view = pinchStep(base, fit, zoomed, {
            from: [0.5, 0.5],
            to: [0.4, 0.5],
            factor: 1,
            maxScale: 10,
        });
        // Fingers moving left by a tenth of the view move it right by a tenth of its width.
        expect(view.x).toBeCloseTo(250);
        expect(view.y).toBeCloseTo(100);
    });

    it("keeps the scale between 1 and maxScale", () => {
        const step: { from: [number, number]; to: [number, number] } = {
            from: [0.5, 0.5],
            to: [0.5, 0.5],
        };
        const out = pinchStep(base, fit, base, {
            ...step,
            factor: 0.5,
            maxScale: 4,
        });
        expect(out).toEqual(base);
        const deep = pinchStep(base, fit, base, {
            ...step,
            factor: 50,
            maxScale: 4,
        });
        expect(scaleOf(fit, deep)).toBe(4);
    });

    it("pans a narrow map sideways without zooming it", () => {
        const start = initialView(base, narrowFit);
        const view = pinchStep(base, narrowFit, start, {
            from: [0.5, 0.5],
            to: [0.9, 0.5],
            factor: 1,
            maxScale: 10,
        });
        expect(scaleOf(narrowFit, view)).toBe(1);
        expect(view.x).toBeCloseTo(450 - 0.4 * 550);
        expect(view.y).toBe(0);
    });
});

describe("initialView", () => {
    it("is the whole frame for a map that fits", () => {
        expect(initialView(base, fit)).toEqual(base);
    });

    it("starts a narrow map at its east edge", () => {
        expect(initialView(base, narrowFit)).toEqual({
            x: 450,
            y: 0,
            width: 550,
            height: 500,
        });
    });
});

describe("clampView", () => {
    it("keeps the view inside the frame", () => {
        const view = clampView(base, {
            x: -100,
            y: 400,
            width: 500,
            height: 250,
        });
        expect(view.x).toBe(0);
        expect(view.y).toBe(250);
    });
});

describe("panView", () => {
    it("moves by a share of the view's width and stops at the edge", () => {
        const start = initialView(base, narrowFit);
        expect(panView(base, start, -0.5).x).toBeCloseTo(175);
        expect(panView(base, start, -5).x).toBe(0);
        expect(panView(base, start, 0.5).x).toBe(450);
    });
});

describe("rebaseView", () => {
    it("keeps the same view on a new frame", () => {
        const view = rebaseView(
            base,
            { x: 100, y: 100, width: 2000, height: 1000 },
            { x: 500, y: 250, width: 250, height: 125 },
        );
        expect(view).toEqual({ x: 1100, y: 600, width: 500, height: 250 });
    });
});

describe("mixViews", () => {
    it("goes part way", () => {
        expect(
            mixViews(base, { x: 100, y: 50, width: 500, height: 250 }, 0.5),
        ).toEqual({ x: 50, y: 25, width: 750, height: 375 });
    });
});

describe("narrowAspectRatio", () => {
    it("is the narrow fit's shape", () => {
        expect(narrowAspectRatio(base)).toBe("550 / 500");
    });
});

describe("parseViewBox / formatViewBox", () => {
    it("round-trips", () => {
        expect(parseViewBox("0 0 959 593")).toEqual({
            x: 0,
            y: 0,
            width: 959,
            height: 593,
        });
        expect(parseViewBox("-6,-6 100 50")).toEqual({
            x: -6,
            y: -6,
            width: 100,
            height: 50,
        });
        expect(parseViewBox(null)).toBeNull();
        expect(parseViewBox("0 0 0 10")).toBeNull();
        expect(formatViewBox({ x: 1 / 3, y: 0, width: 10, height: 5 })).toBe(
            "0.333 0 10 5",
        );
    });
});
