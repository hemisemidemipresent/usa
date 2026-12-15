/**
 * The legend key a map is picking out: the one under the mouse, else the one last clicked. Seats
 * outside it are dimmed. A map and its legend share one instance.
 */
import {
    districtMatchesLegendKey,
    matchesLegendKey,
    type LegendKey,
} from "./legend-keys.ts";
import type { HouseRace } from "./types.ts";

export class LegendHighlight {
    hovered: LegendKey | null = $state(null);
    /** Clicked, so it stays until clicked again. */
    pinned: LegendKey | null = $state(null);

    get active(): LegendKey | null {
        return this.hovered ?? this.pinned;
    }

    toggle(key: LegendKey): void {
        if (this.pinned === key) {
            // The map returns to normal at once, though the mouse is still on the key.
            this.pinned = null;
            this.hovered = null;
        } else {
            this.pinned = key;
        }
    }

    clear(): void {
        this.hovered = null;
        this.pinned = null;
    }

    /** Lets go of keys the legend no longer shows, which could not be unpinned. */
    keepOnly(keys: readonly LegendKey[]): void {
        if (this.hovered && !keys.includes(this.hovered)) this.hovered = null;
        if (this.pinned && !keys.includes(this.pinned)) this.pinned = null;
    }

    /** Whether a state (or other place) is dimmed; null for one with no result. */
    dims(result: { fill: string; flipped: boolean } | null): boolean {
        return this.active !== null && !matchesLegendKey(this.active, result);
    }

    dimsDistrict(race: HouseRace): boolean {
        return (
            this.active !== null && !districtMatchesLegendKey(this.active, race)
        );
    }
}
