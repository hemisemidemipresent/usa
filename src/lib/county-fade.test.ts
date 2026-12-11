import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COUNTY_FADE_TIME, countyFadeEase } from "./county-fade.ts";

const tokens = readFileSync(
    new URL("../styles/tokens.css", import.meta.url),
    "utf8",
);

describe("county fade timing", () => {
    it("is the same in CSS as in script", () => {
        const time = tokens.match(/--county-fade-time:\s*min\(([\d.]+)s,/);
        expect(time).not.toBeNull();
        expect(Number(time![1]) * 1000).toBe(COUNTY_FADE_TIME);
    });

    it("eases alike in CSS and in script", () => {
        const ease = tokens.match(
            /--county-fade-ease:\s*cubic-bezier\(([^)]*)\)/,
        );
        expect(ease?.[1]?.replace(/\s/g, "")).toBe("0.45,0,0.55,1");
        // Slow in, slow out, symmetric about the middle.
        expect(countyFadeEase(0)).toBe(0);
        expect(countyFadeEase(0.5)).toBeCloseTo(0.5);
        expect(countyFadeEase(1)).toBe(1);
        expect(countyFadeEase(0.25)).toBeCloseTo(1 - countyFadeEase(0.75));
    });
});
