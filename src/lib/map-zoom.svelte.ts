/**
 * Zooming and panning a map: pinch and drag on touch screens, Ctrl + wheel (or a trackpad pinch)
 * and click-and-drag with a mouse, and the buttons of ZoomControls. No rotation. The map is zoomed by rewriting its SVG's
 * viewBox, not by scaling it with CSS, so it is redrawn crisp on every frame and its strokes keep
 * their width. The geometry is in zoom-view.ts.
 *
 * One MapZoom per map: `use:zoom.action={{ … }}` on the element around the map's SVG, and
 * `<ZoomControls {zoom} />` beside it. The wheel alone scrolls the page as usual; one finger
 * scrolls it as usual until there is somewhere to pan to, and from then on pans the map.
 */
import { MediaQuery } from "svelte/reactivity";
import {
    clampView,
    fitSize,
    formatViewBox,
    initialView,
    mixViews,
    NARROW_MAP_FRACTION,
    panView,
    parseViewBox,
    pinchStep,
    rebaseView,
    scaleOf,
    type Box,
    type Size,
} from "./zoom-view.ts";

export interface MapZoomOptions {
    /** The view resets when this changes (a different map in the same place). */
    key?: unknown;
    /** False turns zooming and panning off and resets the view. Default true. */
    enabled?: boolean;
    /** How far in the map can be zoomed. Default 10×. */
    maxScale?: number;
    /** The share of the map's width that shows unzoomed (see NARROW_MAP_FRACTION). Default 1. */
    widthFraction?: number;
    /** Called as a pinch, pan or zoom begins: hide tooltips. */
    onGesture?: () => void;
    /** Called with the scale whenever it changes, for labels that keep their size on screen. */
    onZoom?: (scale: number) => void;
}

/**
 * Screens narrow enough that the national district maps show only part of their width at a
 * time (see NARROW_MAP_FRACTION).
 */
export const narrowScreen = new MediaQuery("max-width: 560px");

/** Screens wide enough that the national map is big enough not to need zooming. */
export const wideScreen = new MediaQuery("min-width: 821px");

/** The map's SVG, not the icons in its buttons. */
const MAP_SVG = "svg:not(.zoom-controls svg)";
/** Below this scale at the end of a pinch, the map springs back to unzoomed. */
const SNAP_SCALE = 1.02;
/** A pointer that moves further than this, in pixels, made a drag, not a tap or click. */
const TAP_SLOP = 8;
/** How fast Ctrl + wheel zooms: e^(rate × pixels scrolled), so one 100px wheel notch is about 1.2×. */
const WHEEL_ZOOM_RATE = 0.002;
/** Each press of + or −. */
const BUTTON_ZOOM = 1.6;
/**
 * How far ‹ or › moves, as a share of the view's width: from one end of a narrow-screen map to
 * the other in one press when unzoomed ((1 − 0.55) / 0.55 = 9/11). Zoomed in, the same share of the
 * view, keeping 2/11 of it in sight across the move.
 */
const BUTTON_PAN = (1 - NARROW_MAP_FRACTION) / NARROW_MAP_FRACTION;
const BUTTON_TIME = 250;
/** Leeway for comparing views, in map units. */
const EPSILON = 1e-6;

type Point = [number, number];

/** The box the SVG's viewBox is drawn in on screen (xMidYMid meet, as all the maps are). */
function drawnBox(svg: SVGSVGElement, view: Box): DOMRect {
    const rect = svg.getBoundingClientRect();
    const scale = Math.min(rect.width / view.width, rect.height / view.height);
    const width = view.width * scale;
    const height = view.height * scale;
    return new DOMRect(
        rect.left + (rect.width - width) / 2,
        rect.top + (rect.height - height) / 2,
        width,
        height,
    );
}

function fingers(touches: TouchList) {
    const a = touches[0]!;
    const b = touches[1];
    const mid: Point = b
        ? [(a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2]
        : [a.clientX, a.clientY];
    const distance = b
        ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
        : 0;
    return { mid, distance };
}

function onControls(event: Event): boolean {
    return (
        event.target instanceof Element &&
        !!event.target.closest(".zoom-controls")
    );
}

export class MapZoom {
    /** 1 unzoomed. */
    scale = $state(1);
    canPanLeft = $state(false);
    canPanRight = $state(false);

    #node: HTMLElement | null = null;
    #options: MapZoomOptions = {};
    #svg: SVGSVGElement | null = null;
    #base: Box | null = null;
    #fit: Size | null = null;
    #view: Box | null = null;
    /** The viewBox last written here, to tell it from one the map's own code sets. */
    #written: string | null = null;
    #frame = 0;
    #animation: { frame: number; target: Box } | null = null;
    #observer: MutationObserver | null = null;

    // The gesture in progress.
    #touching = false;
    #mouse: { id: number; last: Point } | null = null;
    #drawn: DOMRect | null = null;
    #last: { mid: Point; distance: number } | null = null;
    #start: Point = [0, 0];
    #dragged = false;

    get maxScale(): number {
        return this.#options.maxScale ?? 10;
    }
    get enabled(): boolean {
        return this.#options.enabled ?? true;
    }
    get canZoomIn(): boolean {
        return this.scale < this.maxScale - EPSILON;
    }
    get canZoomOut(): boolean {
        return this.scale > 1 + EPSILON;
    }

    /** Svelte action for the element around the map's SVG. */
    action = (node: HTMLElement, options: MapZoomOptions = {}) => {
        this.#node = node;
        this.#options = options;
        const listeners: [string, EventListener, AddEventListenerOptions?][] = [
            [
                "touchstart",
                this.#onTouchStart as EventListener,
                { passive: true },
            ],
            [
                "touchmove",
                this.#onTouchMove as EventListener,
                { passive: false },
            ],
            ["touchend", this.#onTouchEnd as EventListener],
            ["touchcancel", this.#onTouchEnd as EventListener],
            ["wheel", this.#onWheel as EventListener, { passive: false }],
            ["pointerdown", this.#onPointerDown as EventListener],
            ["pointermove", this.#onPointerMove as EventListener],
            ["pointerup", this.#onPointerUp as EventListener],
            ["pointercancel", this.#onPointerUp as EventListener],
            // No tooltips chase the pointer while the map is dragged.
            [
                "mousemove",
                ((event: MouseEvent) => {
                    if (this.#mouse && this.#dragged) event.stopPropagation();
                }) as EventListener,
                { capture: true },
            ],
        ];
        for (const [type, listener, opts] of listeners) {
            node.addEventListener(type, listener, opts);
        }
        // Some maps put in or replace their SVG later; the map's own code may change its frame.
        this.#observer = new MutationObserver((records) => {
            for (const record of records) {
                if (
                    record.type === "attributes" &&
                    record.target === this.#svg
                ) {
                    this.#rebase();
                }
            }
            if (node.querySelector(MAP_SVG) !== this.#svg) this.#adopt();
        });
        this.#observer.observe(node, {
            childList: true,
            subtree: true,
            attributeFilter: ["viewBox"],
        });
        this.#adopt();
        const screenChange = matchMedia("(max-width: 560px)");
        const onScreenChange = () => this.#publish();
        screenChange.addEventListener("change", onScreenChange);
        return {
            update: (next: MapZoomOptions) => {
                const changed =
                    next.key !== this.#options.key ||
                    (next.enabled ?? true) !== this.enabled ||
                    (next.widthFraction ?? 1) !==
                        (this.#options.widthFraction ?? 1);
                this.#options = next;
                if (changed) this.#adopt();
            },
            destroy: () => {
                this.#stopAnimation();
                cancelAnimationFrame(this.#frame);
                this.#observer?.disconnect();
                screenChange.removeEventListener("change", onScreenChange);
                for (const [type, listener, opts] of listeners) {
                    node.removeEventListener(type, listener, opts);
                }
                if (this.#svg && this.#base) {
                    this.#svg.setAttribute(
                        "viewBox",
                        formatViewBox(this.#base),
                    );
                }
                node.style.touchAction = "";
                this.#node = this.#svg = null;
            },
        };
    };

    zoomIn(): void {
        this.#zoomByButton(BUTTON_ZOOM);
    }
    zoomOut(): void {
        this.#zoomByButton(1 / BUTTON_ZOOM);
    }
    panLeft(): void {
        this.#panByButton(-BUTTON_PAN);
    }
    panRight(): void {
        this.#panByButton(BUTTON_PAN);
    }
    /** Back to the view the map started at. */
    reset(): void {
        if (!this.#base || !this.#fit) return;
        this.#animateTo(initialView(this.#base, this.#fit));
    }

    /** Takes up the map's current SVG at its starting view. */
    #adopt() {
        this.#stopAnimation();
        this.#touching = false;
        this.#mouse = null;
        const svg = this.#node?.querySelector<SVGSVGElement>(MAP_SVG) ?? null;
        // A different map in the same SVG starts from the frame its own code gave it. The same
        // SVG keeps its frame only while its viewBox is still the one written here: if the map's
        // code has since set a new one (hexagons → geographic in the pop-up), that is the frame.
        const current = svg?.getAttribute("viewBox") ?? null;
        const base =
            svg === this.#svg && this.#base && current === this.#written
                ? this.#base
                : parseViewBox(current);
        this.#svg = svg;
        this.#written = null;
        if (!svg || !base) {
            this.#base = this.#fit = this.#view = null;
            this.#publish();
            return;
        }
        this.#base = base;
        this.#fit = fitSize(base, this.#options.widthFraction ?? 1);
        this.#view = initialView(base, this.#fit);
        this.#write();
    }

    /** The map's own code set a new frame: keep the same view of it. */
    #rebase() {
        if (!this.#svg || !this.#base || !this.#view) return;
        const value = this.#svg.getAttribute("viewBox");
        if (value === this.#written) return;
        const base = parseViewBox(value);
        if (!base) return;
        const target = this.#animation?.target;
        this.#stopAnimation();
        const fraction = this.#options.widthFraction ?? 1;
        this.#view = clampView(
            base,
            rebaseView(this.#base, base, target ?? this.#view),
        );
        this.#base = base;
        this.#fit = fitSize(base, fraction);
        this.#write();
    }

    #write() {
        cancelAnimationFrame(this.#frame);
        this.#frame = 0;
        if (this.#svg && this.#view) {
            this.#written = formatViewBox(this.#view);
            this.#svg.setAttribute("viewBox", this.#written);
        }
        this.#publish();
    }

    #scheduleWrite() {
        if (this.#frame) return;
        this.#frame = requestAnimationFrame(() => {
            this.#frame = 0;
            this.#write();
        });
    }

    /** Updates the controls, the page's touch handling and onZoom to the current view. */
    #publish() {
        const base = this.#base;
        const view = this.#view;
        const scale = this.#fit && view ? scaleOf(this.#fit, view) : 1;
        this.scale = scale;
        this.canPanLeft = !!base && !!view && view.x > base.x + EPSILON;
        this.canPanRight =
            !!base &&
            !!view &&
            view.x + view.width < base.x + base.width - EPSILON;
        if (this.#node && !this.enabled) {
            this.#node.style.touchAction = "";
        } else if (this.#node) {
            // Zoomed, one finger pans every way and never scrolls the page; with only sideways
            // room, it pans sideways and scrolls the page up and down; otherwise it scrolls the
            // page. Two fingers zoom the map, never the page.
            this.#node.style.touchAction = !this.#oneFingerPans()
                ? "pan-x pan-y"
                : scale > 1 + EPSILON
                  ? "none"
                  : "pan-y";
        }
        this.#options.onZoom?.(scale);
    }

    #zoomed(): boolean {
        return (
            !!this.#fit &&
            !!this.#view &&
            scaleOf(this.#fit, this.#view) > 1 + EPSILON
        );
    }

    /** Whether one finger pans the map rather than scrolling the page: once there is somewhere to pan to. */
    #oneFingerPans(): boolean {
        return this.#zoomed() || this.#canPanSideways();
    }

    #canPanSideways(): boolean {
        return (
            !!this.#base &&
            !!this.#view &&
            this.#view.width < this.#base.width - EPSILON
        );
    }

    /** Measures where the map is drawn, for a gesture about to start. */
    #measure(): boolean {
        if (this.#node?.querySelector(MAP_SVG) !== this.#svg) this.#adopt();
        if (!this.#svg || !this.#view) return false;
        this.#stopAnimation();
        const drawn = drawnBox(this.#svg, this.#view);
        this.#drawn = drawn.width > 0 && drawn.height > 0 ? drawn : null;
        return !!this.#drawn;
    }

    #toFraction([x, y]: Point): Point {
        const drawn = this.#drawn!;
        return [(x - drawn.left) / drawn.width, (y - drawn.top) / drawn.height];
    }

    #step(from: Point, to: Point, factor: number) {
        if (!this.#base || !this.#fit || !this.#view) return;
        this.#view = pinchStep(this.#base, this.#fit, this.#view, {
            from: this.#toFraction(from),
            to: this.#toFraction(to),
            factor,
            maxScale: this.maxScale,
        });
        this.#scheduleWrite();
    }

    // Touch: two fingers pinch and pan; one finger pans too where #oneFingerPans says.

    #begin(touches: TouchList) {
        this.#last = fingers(touches);
        if (this.#touching) return;
        if (!this.#measure()) return;
        this.#touching = true;
        this.#start = this.#last.mid;
        this.#options.onGesture?.();
    }

    #onTouchStart = (event: TouchEvent) => {
        if (!this.enabled || onControls(event)) return;
        if (event.touches.length >= 2) {
            this.#dragged = true;
            this.#begin(event.touches);
        } else if (event.touches.length === 1) {
            this.#dragged = false;
            if (this.#oneFingerPans()) this.#begin(event.touches);
        }
    };

    #onTouchMove = (event: TouchEvent) => {
        if (!this.#touching || !this.#last) return;
        if (!event.cancelable) {
            // The page took the gesture (it was already scrolling).
            this.#touching = false;
            return;
        }
        const now = fingers(event.touches);
        const factor =
            event.touches.length >= 2 && this.#last.distance > 0
                ? now.distance / this.#last.distance
                : 1;
        this.#step(this.#last.mid, now.mid, factor);
        event.preventDefault();
        this.#last = now;
        const [startX, startY] = this.#start;
        if (Math.hypot(now.mid[0] - startX, now.mid[1] - startY) > TAP_SLOP) {
            this.#dragged = true;
        }
    };

    #onTouchEnd = (event: TouchEvent) => {
        const left = event.touches.length;
        if (left >= 2 || (left === 1 && this.#oneFingerPans())) {
            // A finger lifted mid-pinch: carry on from the fingers left, without a jump.
            if (this.#touching) this.#last = fingers(event.touches);
            return;
        }
        if (!this.#touching) return;
        this.#touching = false;
        this.#last = null;
        if (this.#dragged) this.#swallowNextClick();
        // Pinched back almost to the start: spring to exactly unzoomed, about the same centre.
        if (
            this.#base &&
            this.#fit &&
            this.#view &&
            scaleOf(this.#fit, this.#view) < SNAP_SCALE
        ) {
            const view = this.#view;
            this.#view = clampView(this.#base, {
                x: view.x + (view.width - this.#fit.width) / 2,
                y: view.y + (view.height - this.#fit.height) / 2,
                ...this.#fit,
            });
            this.#write();
        }
    };

    // Mouse and pen: Ctrl + wheel zooms about the pointer; click and drag pans.

    #onWheel = (event: WheelEvent) => {
        // The wheel alone scrolls the page. Ctrl + wheel zooms the map (a trackpad pinch arrives
        // as one too) and never zooms the page, even past the map's limits.
        if (!event.ctrlKey || !this.#svg || !this.enabled) return;
        event.preventDefault();
        if (onControls(event) || this.#touching || this.#mouse) return;
        if (event.deltaY === 0) return;
        const zoomingIn = event.deltaY < 0;
        if (zoomingIn ? !this.canZoomIn : !this.canZoomOut) return;
        if (!this.#measure()) return;
        // The tooltip would be left pointing at where the map was; the next mouse move brings it back.
        this.#options.onGesture?.();
        // Lines and pages to pixels, then a step that feels the same on wheels and trackpads.
        const pixels =
            event.deltaY *
            (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 800 : 1);
        const at: Point = [event.clientX, event.clientY];
        this.#step(at, at, Math.exp(-pixels * WHEEL_ZOOM_RATE));
    };

    #onPointerDown = (event: PointerEvent) => {
        if (!this.enabled) return;
        if (event.pointerType === "touch" || event.button !== 0) return;
        if (onControls(event) || this.#touching) return;
        if (!this.#zoomed() && !this.#canPanSideways()) return;
        if (!this.#measure()) return;
        // No text selection or native image drag while panning.
        event.preventDefault();
        this.#mouse = {
            id: event.pointerId,
            last: [event.clientX, event.clientY],
        };
        this.#start = this.#mouse.last;
        this.#dragged = false;
    };

    #onPointerMove = (event: PointerEvent) => {
        const mouse = this.#mouse;
        if (!mouse || event.pointerId !== mouse.id) return;
        const now: Point = [event.clientX, event.clientY];
        if (!this.#dragged) {
            const [startX, startY] = this.#start;
            if (Math.hypot(now[0] - startX, now[1] - startY) <= TAP_SLOP)
                return;
            // Captured only once it is a drag: capturing on press would aim the click at the map
            // itself rather than the state under the pointer.
            this.#dragged = true;
            this.#node?.setPointerCapture(event.pointerId);
            this.#node?.classList.add("zoom-dragging");
            this.#options.onGesture?.();
        }
        this.#step(mouse.last, now, 1);
        mouse.last = now;
    };

    #onPointerUp = (event: PointerEvent) => {
        if (!this.#mouse || event.pointerId !== this.#mouse.id) return;
        this.#mouse = null;
        this.#node?.classList.remove("zoom-dragging");
        if (this.#dragged) this.#swallowNextClick();
    };

    /** A drag that ends over a state must not open it as a tap or click would. */
    #swallowNextClick() {
        const node = this.#node;
        if (!node) return;
        const swallow = (event: MouseEvent) => {
            event.stopPropagation();
            event.preventDefault();
        };
        node.addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(
            () => node.removeEventListener("click", swallow, { capture: true }),
            400,
        );
    }

    // Buttons: each press eases to its new view, starting from where the last press was going.

    #zoomByButton(factor: number) {
        const from = this.#animation?.target ?? this.#view;
        if (!this.#base || !this.#fit || !from) return;
        this.#animateTo(
            pinchStep(this.#base, this.#fit, from, {
                from: [0.5, 0.5],
                to: [0.5, 0.5],
                factor,
                maxScale: this.maxScale,
            }),
        );
    }

    #panByButton(amount: number) {
        const from = this.#animation?.target ?? this.#view;
        if (!this.#base || !from) return;
        this.#animateTo(panView(this.#base, from, amount));
    }

    #animateTo(target: Box) {
        if (!this.#view) return;
        this.#options.onGesture?.();
        this.#stopAnimation();
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
            this.#view = target;
            this.#write();
            return;
        }
        const from = this.#view;
        const started = performance.now();
        const tick = (now: number) => {
            const t = Math.min((now - started) / BUTTON_TIME, 1);
            const eased = 1 - (1 - t) ** 3;
            this.#view = mixViews(from, target, eased);
            if (t < 1) {
                this.#animation = {
                    frame: requestAnimationFrame(tick),
                    target,
                };
            } else {
                this.#view = target;
                this.#animation = null;
            }
            this.#write();
        };
        this.#animation = { frame: requestAnimationFrame(tick), target };
    }

    #stopAnimation() {
        if (!this.#animation) return;
        cancelAnimationFrame(this.#animation.frame);
        this.#animation = null;
    }
}
