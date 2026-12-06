// Resolve an OpenElections place (county and/or town) to a code on the site's county map.
import fs from "fs";
import path from "path";
import { key, matchCounty, shapesFor } from "./counties.mjs";
import { WORK } from "./paths.mjs";

const CENSUS = path.join(WORK, "census");
const FILES = {
    MA: "25_ma",
    ME: "23_me",
    NH: "33_nh",
    VT: "50_vt",
    RI: "44_ri",
    CT: "09_ct",
};
export const TOWN_STATES = new Set(Object.keys(FILES));
/** States whose map is their towns (ten-digit Census town codes) rather than their counties. */
const TOWN_MAPS = new Set(["CT", "RI"]);

const townCache = {};
function towns(st) {
    if (townCache[st]) return townCache[st];
    const map = {};
    const lines = fs
        .readFileSync(`${CENSUS}/${FILES[st]}.txt`, "utf8")
        .split("\n")
        .slice(1);
    for (const l of lines) {
        const f = l.split("|");
        if (f.length < 7 || f[4] === "00000") continue;
        const county = `${f[1]}${f[2]}`;
        const ct = `${f[1]}${f[2]}${f[4]}`;
        const name = f[6].replace(
            /\s+(town|city|plantation|township|gore|grant|location|purchase|unorganized territory|UT)$/i,
            "",
        );
        const val = TOWN_MAPS.has(st) ? ct : county;
        for (const k of new Set([
            key(name),
            key(name.replace(/\s+town$/i, "")),
            key(f[6]),
        ]))
            map[k] ??= val;
    }
    // common spellings in the files
    const alias = {
        MA: { manchesterbythesea: "manchester", boston: "boston" },
    };
    for (const [a, b] of Object.entries(alias[st] ?? {}))
        if (map[key(b)]) map[a] ??= map[key(b)];
    return (townCache[st] = map);
}

function townCode(st, raw) {
    if (!raw) return null;
    const t = towns(st);
    raw = raw
        .replace(/^N\.?\s+/i, "North ")
        .replace(/^S\.?\s+/i, "South ")
        .replace(/^E\.?\s+/i, "East ")
        .replace(/^W\.?\s+/i, "West ")
        .replace(/^Mt\.?\s+/i, "Mount ");
    const cleaned = raw
        .replace(/\s+(ward|precinct|pct|district|dist)\b.*$/i, "")
        .replace(/\s*\d+[a-z]?\s*$/i, "")
        .replace(/^(town|city) of\s+/i, "")
        // Rhode Island's federal-only ballots for voters who moved: "Cranston Limited"
        .replace(/\s+(limited|federal|presidential)( ballots?)?$/i, "");
    for (const s of [raw, cleaned]) {
        const k = key(s);
        if (t[k]) return t[k];
    }
    return null;
}

/** Map code for a place, or null. `town` may be empty. */
export function resolvePlace(st, year, county, town) {
    if (TOWN_MAPS.has(st)) {
        // These maps are the towns.
        return (
            townCode(st, town) ??
            townCode(st, county) ??
            (() => {
                const c = matchCounty(st, year, town || county);
                return c;
            })()
        );
    }
    if (TOWN_STATES.has(st)) {
        if (town) {
            const c = townCode(st, town);
            if (c) return c;
        }
        const asCounty = matchCounty(st, year, county);
        if (asCounty) return asCounty;
        return townCode(st, county);
    }
    return matchCounty(st, year, county);
}

export { shapesFor };
