/**
 * The geometry of a zoomed map: which part of the map's own frame (its base viewBox) the SVG
 * shows. Pure functions; map-zoom.svelte.ts drives them from the pointer, wheel and buttons.
 *
 * At the least zoom a map shows its "fit": its full height and, usually, its full width. The
 * national district maps on narrow screens fit only NARROW_MAP_FRACTION of their width, drawn
 * that much larger, and pan sideways across the rest; so does the national county map.
 */

export interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface Size {
    width: number;
    height: number;
}

/** How much of a national district map's width shows at once on a narrow screen. */
export const NARROW_MAP_FRACTION = 0.55;

/**
 * The CSS aspect ratio of a national district map on a narrow screen, where it shows
 * NARROW_MAP_FRACTION of its frame's width at its full height.
 */
export function narrowAspectRatio(base: Box): string {
    return `${base.width * NARROW_MAP_FRACTION} / ${base.height}`;
}

/** The view at the least zoom: the frame's full height and `widthFraction` of its width. */
export function fitSize(base: Box, widthFraction = 1): Size {
    return { width: base.width * widthFraction, height: base.height };
}

/** How far in the view is zoomed: 1 at the fit. */
export function scaleOf(fit: Size, view: Box): number {
    return fit.width / view.width;
}

/** Keeps the view inside the map's frame. */
export function clampView(base: Box, view: Box): Box {
    const clamp = (value: number, low: number, high: number) =>
        Math.min(Math.max(value, low), Math.max(low, high));
    return {
        ...view,
        x: clamp(view.x, base.x, base.x + base.width - view.width),
        y: clamp(view.y, base.y, base.y + base.height - view.height),
    };
}

/** The view a map starts at: the fit, at the frame's east (right) edge when narrower than it. */
export function initialView(base: Box, fit: Size): Box {
    return {
        x: base.x + base.width - fit.width,
        y: base.y,
        width: fit.width,
        height: fit.height,
    };
}

export interface PinchStep {
    /** The fingers' (or pointer's) position before and after, as fractions of the view. */
    from: [number, number];
    to: [number, number];
    /** How much to zoom in (above 1) or out (below 1); 1 for a pan. */
    factor: number;
    maxScale: number;
}

/**
 * One step of a pinch, pan or wheel zoom: the map point that was under `from` ends up under
 * `to`, and the view scales by `factor`, within 1× to maxScale.
 */
export function pinchStep(
    base: Box,
    fit: Size,
    view: Box,
    { from, to, factor, maxScale }: PinchStep,
): Box {
    const pointX = view.x + from[0] * view.width;
    const pointY = view.y + from[1] * view.height;
    const scale = Math.min(Math.max(scaleOf(fit, view) * factor, 1), maxScale);
    const width = fit.width / scale;
    const height = fit.height / scale;
    return clampView(base, {
        x: pointX - to[0] * width,
        y: pointY - to[1] * height,
        width,
        height,
    });
}

/** Moves the view sideways by `amount` of its own width (negative: west). */
export function panView(base: Box, view: Box, amount: number): Box {
    return clampView(base, { ...view, x: view.x + amount * view.width });
}

/** The same view on a new frame (a map whose frame changed between years). */
export function rebaseView(oldBase: Box, newBase: Box, view: Box): Box {
    const scaleX = newBase.width / oldBase.width;
    const scaleY = newBase.height / oldBase.height;
    return {
        x: newBase.x + (view.x - oldBase.x) * scaleX,
        y: newBase.y + (view.y - oldBase.y) * scaleY,
        width: view.width * scaleX,
        height: view.height * scaleY,
    };
}

/** Part way (t from 0 to 1) from one view to another, for animated button presses. */
export function mixViews(from: Box, to: Box, t: number): Box {
    const mix = (a: number, b: number) => a + (b - a) * t;
    return {
        x: mix(from.x, to.x),
        y: mix(from.y, to.y),
        width: mix(from.width, to.width),
        height: mix(from.height, to.height),
    };
}

export function parseViewBox(value: string | null): Box | null {
    const numbers = (value ?? "")
        .trim()
        .split(/[\s,]+/)
        .map(Number);
    if (numbers.length !== 4 || numbers.some((n) => !Number.isFinite(n))) {
        return null;
    }
    const [x, y, width, height] = numbers as [number, number, number, number];
    return width > 0 && height > 0 ? { x, y, width, height } : null;
}

export function formatViewBox(box: Box): string {
    return [box.x, box.y, box.width, box.height]
        .map((n) => Math.round(n * 1000) / 1000)
        .join(" ");
}
