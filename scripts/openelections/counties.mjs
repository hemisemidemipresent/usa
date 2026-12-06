// County name → map code matching, per state.
import fs from "fs";
import path from "path";

import { REPO } from "./paths.mjs";
export { REPO };

export function key(name) {
    return name
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/&/g, "and")
        .replace(/\s*\([^)]*\)\s*/g, " ")
        .replace(/^(city and county of|county of|city of)\s+/, "")
        .replace(/\s+continued$/, "")
        .replace(/^gd\.?\s/, "grand ")
        .replace(/'s\b/, "")
        .replace(/\bsaint\b/g, "st")
        .replace(/\bste\b/g, "st")
        .replace(
            /\b(county|parish|borough|census area|city and borough|municipality)\b/g,
            "",
        )
        .replace(/[^a-z0-9]/g, "");
}

// Names some files use that differ from the Census names; value is the Census-style name key.
const ALIASES = {
    AK: {},
    IL: {
        dewitt: "dewitt",
        jodaviess: "jodaviess",
        lasalle: "lasalle",
        dupage: "dupage",
        cityofchicago: "cook",
        chicago: "cook",
        suburbancook: "cook",
        cookcountysuburbs: "cook",
        cooksuburbs: "cook",
        cookexchicago: "cook",
        eaststlouis: "stclair",
        cityofeaststlouis: "stclair",
        bloomington: "mclean",
        cityofbloomington: "mclean",
        rockford: "winnebago",
        cityofrockford: "winnebago",
        galesburg: "knox",
        cityofgalesburg: "knox",
        danville: "vermilion",
        cityofdanville: "vermilion",
        peoria: "peoria",
        cityofpeoria: "peoria",
        aurora: "kane",
        cityofaurora: "kane",
    },
    MD: {
        baltimorecity: "baltimorecity",
        baltimorecounty: "baltimore",
        stmarys: "stmarys",
        queenannes: "queenannes",
        princegeorges: "princegeorges",
    },
    MO: {
        stlouiscity: "stlouiscity",
        kansascity: "jackson",
        kansascitycity: "jackson",
        kcmo: "jackson",
        stlouiscounty: "stlouis",
        stelouis: "stlouis",
    },
    NV: { carsoncity: "carsoncity", carson: "carsoncity" },
    VA: {
        bedfordcity: "bedford",
        cliftonforgecity: "alleghany",
        southbostoncity: "halifax",
        bedfordtown: "bedford",
    },
    SD: { shannon: "oglalalakota" },
    AK_: {},
    NM: { donaana: "donaana" },
    MN: { lacquiparle: "lacquiparle", stlouis: "stlouis" },
    LA: {
        lasalle: "lasalle",
        stjohn: "stjohnthebaptist",
        stjohnbaptist: "stjohnthebaptist",
    },
    TX: { dewitt: "dewitt", lasalle: "lasalle" },
    IN: { dekalb: "dekalb", laporte: "laporte", lagrange: "lagrange" },
    FL: {
        dade: "miamidade",
        desoto: "desoto",
        stjohns: "stjohns",
        stlucie: "stlucie",
    },
    GA: { dekalb: "dekalb", jeffdaivs: "jeffdavis" },
    MS: {
        desoto: "desoto",
        jeffdavis: "jeffersondavis",
        jeffersondav: "jeffersondavis",
    },
    WI: { stcroix: "stcroix" },
    NY: {
        brooklyn: "kings",
        manhattan: "newyork",
        statenisland: "richmond",
        newyorkcity: null,
    },
};

const cache = {};
export function shapesFor(st, year) {
    const name = st === "AK" && year >= 2022 ? "AK-2022" : st;
    if (!cache[name]) {
        const c = JSON.parse(
            fs.readFileSync(
                path.join(REPO, "public/data/shapes/counties", `${name}.json`),
                "utf8",
            ),
        ).counties;
        const byKey = {};
        for (const [code, v] of Object.entries(c)) {
            let k = key(v.name);
            // keep "city" for independent cities (VA, MD Baltimore city, MO St. Louis city, NV Carson City)
            byKey[k] = code;
            byKey[code] = code;
            if (/^\d{5}$/.test(code)) byKey[code.slice(2)] = code; // county FIPS without state
            if (/^\d{5}$/.test(code))
                byKey[String(Number(code.slice(2)))] = code;
        }
        cache[name] = { name, counties: c, byKey };
    }
    return cache[name];
}

/** Code for a county name in a state, or null. */
export function matchCounty(st, year, raw) {
    const s = shapesFor(st, year);
    let k = key(raw);
    const al = ALIASES[st]?.[k];
    if (al === null) return null;
    if (al) k = al;
    if (s.byKey[k]) return s.byKey[k];
    // "X City" vs "X city": key keeps "city"; try without city for non-independent
    if (
        k.endsWith("city") &&
        s.byKey[k.slice(0, -4)] &&
        !["VA", "MD", "MO", "NV"].includes(st)
    )
        return s.byKey[k.slice(0, -4)];
    if (["VA", "MD", "MO"].includes(st) && !k.endsWith("city") && s.byKey[k])
        return s.byKey[k];
    // unambiguous prefix or near-miss spelling
    const keys = Object.keys(s.byKey).filter((x) => !/^\d+$/.test(x));
    if (k.length >= 3) {
        const pre = [
            ...new Set(
                keys.filter((x) => x.startsWith(k)).map((x) => s.byKey[x]),
            ),
        ];
        if (pre.length === 1) return pre[0];
    }
    if (k.length >= 5) {
        const near = [
            ...new Set(
                keys.filter((x) => lev(x, k) <= 2).map((x) => s.byKey[x]),
            ),
        ];
        if (near.length === 1) return near[0];
    }
    return null;
}
function lev(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++)
        for (let j = 1; j <= b.length; j++)
            d[i][j] = Math.min(
                d[i - 1][j] + 1,
                d[i][j - 1] + 1,
                d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
            );
    return d[a.length][b.length];
}
