/**
 * One timing for everything that changes on the county maps (the national map by county, the
 * county pop-ups and the comparison map): county colours, roads (fading in and out, and turning
 * light or dark) and town labels all take as long, eased alike, so they move together.
 *
 * Kept in step with --county-fade-time and --county-fade-ease in tokens.css, which the maps drawn
 * in SVG use.
 */
import { quadInOut } from "svelte/easing";
import type { FadeParams } from "svelte/transition";

/** How long a change takes, in ms. */
export const COUNTY_FADE_TIME = 400;

/** The easing: slow in, slow out (cubic-bezier(0.45, 0, 0.55, 1) in CSS). */
export const countyFadeEase = quadInOut;

/** Whether the reader asked for less motion: changes then happen at once. */
export function prefersReducedMotion(): boolean {
    return (
        typeof matchMedia === "function" &&
        matchMedia("(prefers-reduced-motion: reduce)").matches
    );
}

/** The fade for roads and town labels drawn in SVG (none with reduced motion). */
export function countyFade(): FadeParams {
    return {
        duration: prefersReducedMotion() ? 0 : COUNTY_FADE_TIME,
        easing: countyFadeEase,
    };
}
