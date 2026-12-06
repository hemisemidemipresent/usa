/**
 * The national map shown full screen on a phone. The map panel covers the whole window. Where the
 * browser allows it (Android), the page also goes truly full screen and locks to landscape.
 * Elsewhere (iPhones, which allow neither for a web page), the panel fills the window and asks to
 * turn the phone sideways while it is upright. Nothing is rotated with CSS, so zooming, panning and
 * tooltips work as they do on the page.
 *
 * The whole document goes full screen, not just the panel, so the pop-ups and the tooltip, which
 * live outside it, still show over it.
 */
import { MediaQuery } from "svelte/reactivity";
import { narrowScreen } from "./map-zoom.svelte.ts";

/** Phones: narrow upright, or short when turned sideways. */
export const phoneScreen = new MediaQuery(
    "(max-width: 560px), (pointer: coarse) and (max-height: 560px)",
);

/** Upright screens, where the full-screen map asks to be turned sideways. */
export const portraitScreen = new MediaQuery("(orientation: portrait)");

class MapFullscreen {
    active = $state(false);

    /** Whether the national maps show part of their width at a time (NARROW_MAP_FRACTION). */
    get narrowMap(): boolean {
        return narrowScreen.current && !this.active;
    }

    async enter(): Promise<void> {
        if (this.active) return;
        this.active = true;
        document.documentElement.classList.add("map-fullscreen");
        addEventListener("fullscreenchange", this.#onFullscreenChange);
        const root = document.documentElement;
        if (!document.fullscreenElement && root.requestFullscreen) {
            try {
                await root.requestFullscreen({ navigationUI: "hide" });
            } catch {
                // Refused (iPhone, or no user gesture): the panel still fills the window.
                return;
            }
        }
        // The lock is only allowed in full screen, and not at all on some browsers.
        const orientation = screen.orientation as ScreenOrientation & {
            lock?: (orientation: string) => Promise<void>;
        };
        await orientation?.lock?.("landscape").catch(() => {});
    }

    exit(): void {
        if (!this.active) return;
        this.active = false;
        document.documentElement.classList.remove("map-fullscreen");
        removeEventListener("fullscreenchange", this.#onFullscreenChange);
        try {
            screen.orientation?.unlock?.();
        } catch {
            // Not locked, or not supported.
        }
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }

    toggle(): void {
        if (this.active) this.exit();
        else this.enter();
    }

    /** Leaving the browser's full screen (back gesture, Esc) closes the full-screen map too. */
    #onFullscreenChange = () => {
        if (!document.fullscreenElement) this.exit();
    };
}

export const mapFullscreen = new MapFullscreen();
