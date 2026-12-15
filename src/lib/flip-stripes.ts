/**
 * Stripes on the national maps whose SVG is recoloured in place (NationalMap, PresidentialMap):
 * a striped copy of a flipped shape, laid over it, which fades in and out. Browser only.
 */
import { flipPaint, type FlipPatternMap } from "./flip-patterns.ts";

/** Attributes that identify a shape, which its striped copy must not share. */
const IDENTIFYING = ["data-st", "data-special", "data-unit", "region"];

/** Stripes a shape if its seat flipped, with a copy placed right after it. */
export function paintStripes(
    shape: SVGElement,
    result: { fill: string; flipped: boolean } | null,
    map: FlipPatternMap,
): void {
    const next = shape.nextElementSibling;
    let stripes = next?.classList.contains("flip-stripes")
        ? (next as SVGElement)
        : null;
    if (!result?.flipped) {
        // Keeps its paint while it fades out.
        if (stripes) stripes.style.opacity = "0";
        return;
    }
    if (!stripes) {
        stripes = shape.cloneNode(true) as SVGElement;
        // Only the shape itself is looked up by these.
        for (const name of IDENTIFYING) stripes.removeAttribute(name);
        stripes.classList.remove("hovered", "dimmed");
        stripes.classList.add("flip-stripes");
        stripes.setAttribute("aria-hidden", "true");
        stripes.style.opacity = "0";
        shape.after(stripes);
        // Settles the starting opacity, so the first fade-in runs too.
        void getComputedStyle(stripes).opacity;
    }
    stripes.style.fill = flipPaint(map, result.fill);
    stripes.style.opacity = "1";
}
