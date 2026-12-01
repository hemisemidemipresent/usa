/**
 * The 50 state codes at runtime, and checks that turn a string (a data attribute, a URL
 * parameter, an object key) into a StateCode. The StateCode type itself is in types.ts.
 */
import type { PlaceCode, StateCode } from "./types.ts";

/** Written as a record so the compiler insists every StateCode is here, and nothing else. */
const STATE_CODE_SET: Record<StateCode, true> = {
    AK: true, AL: true, AR: true, AZ: true, CA: true, CO: true, CT: true, DE: true, FL: true, GA: true,
    HI: true, IA: true, ID: true, IL: true, IN: true, KS: true, KY: true, LA: true, MA: true, MD: true,
    ME: true, MI: true, MN: true, MO: true, MS: true, MT: true, NC: true, ND: true, NE: true, NH: true,
    NJ: true, NM: true, NV: true, NY: true, OH: true, OK: true, OR: true, PA: true, RI: true, SC: true,
    SD: true, TN: true, TX: true, UT: true, VA: true, VT: true, WA: true, WI: true, WV: true, WY: true,
};

/** Every state code, in alphabetical order of code. */
export const STATE_CODES = Object.keys(STATE_CODE_SET).sort() as StateCode[];

export function isStateCode(value: string): value is StateCode {
    return Object.hasOwn(STATE_CODE_SET, value);
}

/** The state code a string names, in either case, or null if it names none. */
export function parseStateCode(value: string | null | undefined): StateCode | null {
    const code = value?.toUpperCase();
    return code && isStateCode(code) ? code : null;
}

/** The state or DC a string names, in either case, or null if it names neither. */
export function parsePlaceCode(value: string | null | undefined): PlaceCode | null {
    return value?.toUpperCase() === "DC" ? "DC" : parseStateCode(value);
}

/** A record with an entry for every state, from a function of its code. */
export function byState<T>(value: (code: StateCode) => T): Record<StateCode, T> {
    return Object.fromEntries(
        STATE_CODES.map((code) => [code, value(code)]),
    ) as Record<StateCode, T>;
}

/** `Object.entries` for a record keyed by every state, keeping the keys typed. */
export function stateEntries<T>(record: Record<StateCode, T>): [StateCode, T][] {
    return STATE_CODES.map((code) => [code, record[code]]);
}
