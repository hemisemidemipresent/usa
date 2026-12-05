/**
 * Reader settings shared by every page (the masthead's settings menu), remembered between visits.
 * The theme is kept apart, by ThemeToggle and the inline script in Base.astro.
 */

export interface Settings {
    /** Whether the national map writes each state's margin under its abbreviation. */
    showMargins: boolean;
    /** Whether county maps draw borders between counties. */
    countyBorders: boolean;
    /** Whether county maps draw town names and roads. */
    showPlaces: boolean;
}

const storageKey = "results-settings";
/** Where showMargins was kept before the settings were gathered into one key. */
const oldMarginsKey = "results-show-margins";

export const settings: Settings = $state({
    showMargins: true,
    countyBorders: false,
    showPlaces: true,
});

let loaded = false;

/** Reads the saved settings; call on mount (storage is not there on the server). */
export function loadSettings() {
    if (loaded) return;
    loaded = true;
    try {
        const saved = localStorage.getItem(storageKey);
        if (saved) {
            const parsed = JSON.parse(saved) as Partial<Settings>;
            if (typeof parsed.showMargins === "boolean")
                settings.showMargins = parsed.showMargins;
            if (typeof parsed.countyBorders === "boolean")
                settings.countyBorders = parsed.countyBorders;
            if (typeof parsed.showPlaces === "boolean")
                settings.showPlaces = parsed.showPlaces;
        } else if (localStorage.getItem(oldMarginsKey) === "off") {
            settings.showMargins = false;
        }
    } catch {
        // Storage disabled or unreadable: the defaults stand.
    }
}

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
    settings[key] = value;
    try {
        localStorage.setItem(storageKey, JSON.stringify(settings));
        localStorage.removeItem(oldMarginsKey);
    } catch {
        // Private browsing or storage disabled: the choice lasts for this page only.
    }
}
