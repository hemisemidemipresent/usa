import { describe, expect, it } from "vitest";
import {
    FLIP_STRIPE_PALETTE,
    MARGIN_PALETTE,
    UNCONTESTED_COLORS,
    UNCONTESTED_STRIPE_COLORS,
} from "./colors.ts";
import {
    flipPaint,
    flipPatternsMarkup,
    stripePeriod,
} from "./flip-patterns.ts";

describe("flip patterns", () => {
    it("defines the pattern each paint refers to, with the plain fill as fallback", () => {
        const markup = flipPatternsMarkup("hex", "0 0 1000 600");
        for (const fill of Object.values(MARGIN_PALETTE).flat()) {
            const [, id, fallback] =
                /^url\(#(.+)\) (#.+)$/.exec(flipPaint("hex", fill)) ?? [];
            expect(markup).toContain(`id="${id}"`);
            expect(fallback).toBe(fill);
        }
    });

    it("scales the stripes with the map", () => {
        expect(stripePeriod("hex", "0 0 1000 600")).toBe(7);
        expect(stripePeriod("hex", "-5 -5 500 300")).toBe(3.5);
        expect(stripePeriod("hex", "0 0 100 1200")).toBe(14);
    });

    it("draws wider stripes on whole states than on districts", () => {
        const viewBox = "0 0 1000 600";
        expect(stripePeriod("states", viewBox)).toBeGreaterThan(
            stripePeriod("geo", viewBox),
        );
    });

    it("stripes each fill with its own stripe colour", () => {
        const markup = flipPatternsMarkup("hex", "0 0 1000 600");
        const pairs = [...markup.matchAll(/<pattern.*?<\/pattern>/g)].map(
            ([pattern]) =>
                [...pattern.matchAll(/fill:(#\w+)/g)].map((match) => match[1]),
        );
        expect(pairs).toHaveLength(14);
        expect(pairs).toContainEqual([
            MARGIN_PALETTE.R[1],
            FLIP_STRIPE_PALETTE.R[1],
        ]);
        expect(pairs).toContainEqual([
            UNCONTESTED_COLORS.D,
            UNCONTESTED_STRIPE_COLORS.D,
        ]);
    });
});
