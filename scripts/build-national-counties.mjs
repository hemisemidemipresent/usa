/**
 * Builds the national county map and its roads and town labels:
 *
 * - public/data/shapes/national-counties.json: a topology, already projected (Albers USA, with
 *   Alaska and Hawaii as insets, about 975 × 610), of every county (from the Census Bureau via
 *   us-atlas), of the states, and of Alaska's state house districts (`ak2016` from
 *   shapes/counties/AK.json, `ak2022` from AK-2022.json), which is how Alaska reports results.
 *   Connecticut and Rhode Island report by town; the site adds their towns up into counties.
 * - public/data/shapes/places/national.json: every state's roads and city labels (from
 *   shapes/places/{ST}.json) moved into the same frame.
 *
 * Each state's own maps are drawn in their own projection. They are moved onto the national map by
 * a polynomial fit: matched county centres first, then the state outline, matched over and over to
 * the national state outline (iterative closest point) with the county centres held as anchors.
 *
 *     node scripts/build-national-counties.mjs
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { feature } from "topojson-client";
import { topology } from "topojson-server";
import {
    bounds,
    centroid,
    densify,
    outerPoints,
    pathRings,
    polynomial,
    refineByOutline,
    robustFit,
} from "./lib/fit.mjs";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("..", import.meta.url));
const shapesDir = join(root, "public/data/shapes");
const countiesDir = join(shapesDir, "counties");
const placesDir = join(shapesDir, "places");
const resultsDir = join(root, "public/data/counties");

const STATE_FIPS = {
    "01": "AL",
    "02": "AK",
    "04": "AZ",
    "05": "AR",
    "06": "CA",
    "08": "CO",
    "09": "CT",
    10: "DE",
    11: "DC",
    12: "FL",
    13: "GA",
    15: "HI",
    16: "ID",
    17: "IL",
    18: "IN",
    19: "IA",
    20: "KS",
    21: "KY",
    22: "LA",
    23: "ME",
    24: "MD",
    25: "MA",
    26: "MI",
    27: "MN",
    28: "MS",
    29: "MO",
    30: "MT",
    31: "NE",
    32: "NV",
    33: "NH",
    34: "NJ",
    35: "NM",
    36: "NY",
    37: "NC",
    38: "ND",
    39: "OH",
    40: "OK",
    41: "OR",
    42: "PA",
    44: "RI",
    45: "SC",
    46: "SD",
    47: "TN",
    48: "TX",
    49: "UT",
    50: "VT",
    51: "VA",
    53: "WA",
    54: "WV",
    55: "WI",
    56: "WY",
};
/** Alaska's district maps, by the name of the topology object they become. */
const ALASKA_MAPS = { ak2016: "AK", ak2022: "AK-2022" };
/** The places file drawn with each state, where it is not the state's own. */
const PLACES_FROM = { AK: "AK-2022" };
/** The county map each state's places are drawn in, where it is not the state's own. */
const FRAME_FROM = { AK: "AK-2022" };
/** Most a fitted state's county centres may miss by, on average, in national pixels. */
const MAX_MISS = 0.5;

const atlas = require("us-atlas/counties-albers-10m.json");
const atlasCounties = feature(atlas, atlas.objects.counties).features;
const atlasStates = feature(atlas, atlas.objects.states).features;

/** The rings of a GeoJSON polygon or multipolygon. */
function geoRings(geometry) {
    if (!geometry) return [];
    if (geometry.type === "Polygon") return geometry.coordinates;
    return geometry.coordinates.flat();
}

/** Area-weighted centre of every ring together. */
function areaCentroid(ringList) {
    let area = 0;
    let x = 0;
    let y = 0;
    for (const ring of ringList) {
        const c = centroid([ring]);
        let a = 0;
        ring.forEach(([x0, y0], i) => {
            const [x1, y1] = ring[(i + 1) % ring.length];
            a += x0 * y1 - x1 * y0;
        });
        if (!c || !a) continue;
        // Winding differs between maps, so every ring counts by its size (holes are rare).
        area += Math.abs(a);
        x += c[0] * Math.abs(a);
        y += c[1] * Math.abs(a);
    }
    return area ? [x / area, y / area] : null;
}

function readJson(path) {
    return JSON.parse(readFileSync(path, "utf8"));
}

const nationalByCode = new Map();
for (const f of atlasCounties) {
    nationalByCode.set(f.id, f);
}
const nationalStates = new Map(
    atlasStates.map((f) => [STATE_FIPS[f.id], f]).filter(([st]) => st),
);

/**
 * The fit moving a state's own map (shapes/counties/{name}.json) onto the national one, with how
 * well it fits.
 */
function fitState(st, name) {
    const ours = readJson(join(countiesDir, `${name}.json`)).counties;
    const ourRingsByKey = new Map();
    for (const [code, county] of Object.entries(ours)) {
        // Towns (Connecticut, Rhode Island) are grouped into the county their code starts with.
        const key = st === "AK" ? null : code.slice(0, 5);
        if (!key) continue;
        if (!ourRingsByKey.has(key)) ourRingsByKey.set(key, []);
        ourRingsByKey.get(key).push(...pathRings(county.path));
    }
    const pairs = [];
    for (const [key, rings] of ourRingsByKey) {
        const national = nationalByCode.get(key);
        if (!national) continue;
        const from = areaCentroid(rings);
        const to = areaCentroid(geoRings(national.geometry));
        if (from && to) pairs.push([from, to]);
    }

    const ourRings = Object.values(ours).flatMap((c) => pathRings(c.path));
    const nationalRings = geoRings(nationalStates.get(st).geometry);
    const affine = polynomial(1);
    const [x0, y0, x1, y1] = bounds(ourRings);
    const [u0, v0, u1, v1] = bounds(nationalRings);
    const corners = [
        [
            [x0, y0],
            [u0, v0],
        ],
        [
            [x1, y0],
            [u1, v0],
        ],
        [
            [x0, y1],
            [u0, v1],
        ],
        [
            [x1, y1],
            [u1, v1],
        ],
    ];
    const start =
        pairs.length >= 4 ? robustFit(affine, pairs, { floor: 0.05 }) : null;
    const anchors = start?.kept ?? [];
    const model = anchors.length >= 15 ? polynomial(2) : affine;
    const size = Math.max(u1 - u0, v1 - v0);
    const cell = Math.max(0.5, size / 60);
    const refined = refineByOutline(
        model,
        start ? model.fit(anchors) : affine.fit(corners),
        outerPoints(ourRings),
        densify(nationalRings, cell / 8).flat(),
        {
            cell,
            floor: 0.05,
            anchors,
            // Anchors count for about as much as the outline does.
            weight: Math.max(1, Math.round(2000 / Math.max(1, anchors.length))),
        },
    );
    const fit = refined.fit;
    const misses = anchors.map(([from, to]) => {
        const [u, v] = model.apply(fit, from);
        return Math.hypot(u - to[0], v - to[1]);
    });
    const centreMiss = misses.length
        ? misses.reduce((a, b) => a + b, 0) / misses.length
        : null;
    return {
        transform: (point) => model.apply(fit, point),
        centreMiss,
        report:
            `${model === affine ? "affine   " : "quadratic"} ` +
            `centres ${anchors.length}/${pairs.length} miss ${centreMiss?.toFixed(3) ?? "  -  "}; ` +
            `outline ${Math.round(refined.share * 100)}% miss ${refined.meanMiss.toFixed(3)}`,
    };
}

const round = (n, digits = 100) => Math.round(n * digits) / digits;

/** The line with points closer than `tolerance` to the simplified line dropped (Douglas–Peucker). */
function simplify(points, tolerance) {
    if (points.length < 3) return points;
    const keep = new Uint8Array(points.length);
    keep[0] = keep[points.length - 1] = 1;
    const stack = [[0, points.length - 1]];
    while (stack.length) {
        const [first, last] = stack.pop();
        const [ax, ay] = points[first];
        const [bx, by] = points[last];
        const length = Math.hypot(bx - ax, by - ay);
        let worst = 0;
        let at = -1;
        for (let i = first + 1; i < last; i++) {
            const [px, py] = points[i];
            const distance = length
                ? Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) /
                  length
                : Math.hypot(px - ax, py - ay);
            if (distance > worst) {
                worst = distance;
                at = i;
            }
        }
        if (worst > tolerance) {
            keep[at] = 1;
            stack.push([first, at], [at, last]);
        }
    }
    return points.filter((_, i) => keep[i]);
}

/** An SVG line path moved by the transform and simplified, without repeated points. */
function movePath(path, transform, digits) {
    let out = "";
    for (const line of pathRings(path)) {
        const points = simplify(line.map(transform), 0.5 / digits);
        let last = null;
        let part = "";
        let count = 0;
        for (const point of points) {
            const [x, y] = point.map((n) => round(n, digits));
            const at = `${x},${y}`;
            if (at === last) continue;
            part += `${count ? "L" : "M"}${at}`;
            last = at;
            count++;
        }
        if (count > 1) out += part;
    }
    return out;
}

const fits = new Map();
let worst = 0;
for (const st of Object.values(STATE_FIPS)) {
    const frame = FRAME_FROM[st] ?? st;
    if (!existsSync(join(countiesDir, `${frame}.json`)))
        throw new Error(`${st}: no ${frame}.json county map`);
    // Rhode Island's own map is by town; its county map is in the same frame.
    const fitName = st === "RI" ? "RI-counties" : frame;
    const result = fitState(st, fitName);
    fits.set(st, result);
    if (st !== "AK" && result.centreMiss !== null)
        worst = Math.max(worst, result.centreMiss);
    console.log(`${st}  ${result.report}`);
}

// Alaska's districts, moved onto the national map.
const alaska = {};
for (const [object, name] of Object.entries(ALASKA_MAPS)) {
    const { transform } = fits.get("AK");
    const districts = readJson(join(countiesDir, `${name}.json`)).counties;
    alaska[object] = {
        type: "FeatureCollection",
        features: Object.entries(districts).map(([code, district]) => ({
            type: "Feature",
            id: code,
            properties: { st: "AK", name: district.name },
            geometry: {
                type: "Polygon",
                coordinates: pathRings(district.path).map((ring) => {
                    const moved = ring.map((p) => transform(p));
                    moved.push(moved[0]);
                    return moved;
                }),
            },
        })),
    };
}

// County names from the state maps, where the codes are counties'.
const names = new Map();
for (const st of Object.values(STATE_FIPS)) {
    const name = st === "RI" ? "RI-counties" : st;
    for (const [code, county] of Object.entries(
        readJson(join(countiesDir, `${name}.json`)).counties,
    ))
        if (/^\d{5}$/.test(code)) names.set(code, county.name);
}

const counties = {
    type: "FeatureCollection",
    features: atlasCounties
        .filter((f) => !f.id.startsWith("02"))
        .map((f) => ({
            type: "Feature",
            id: f.id,
            properties: {
                st: STATE_FIPS[f.id.slice(0, 2)],
                name: names.get(f.id) ?? `${f.properties.name} County`,
            },
            geometry: f.geometry,
        })),
};
const states = {
    type: "FeatureCollection",
    features: atlasStates
        .filter((f) => STATE_FIPS[f.id])
        .map((f) => ({
            type: "Feature",
            id: STATE_FIPS[f.id],
            properties: {},
            geometry: f.geometry,
        })),
};

const nationalTopology = topology({ counties, states, ...alaska }, 1e5);
const [bx0, by0, bx1, by1] = nationalTopology.bbox;
nationalTopology.width = Math.ceil(bx1);
nationalTopology.height = Math.ceil(by1);
writeFileSync(
    join(shapesDir, "national-counties.json"),
    JSON.stringify(nationalTopology) + "\n",
);

// Every state's roads and cities, moved onto the national map.
const major = [];
const minor = [];
const cities = [];
for (const st of Object.values(STATE_FIPS)) {
    const placesName = PLACES_FROM[st] ?? st;
    const path = join(placesDir, `${placesName}.json`);
    if (!existsSync(path)) continue;
    const places = readJson(path);
    const { transform } = fits.get(st);
    major.push(movePath(places.roads.major, transform, 20));
    minor.push(movePath(places.roads.minor, transform, 10));
    for (const city of places.cities) {
        cities.push({
            ...city,
            point: transform(city.point).map((n) => round(n)),
            st,
        });
    }
}
writeFileSync(
    join(placesDir, "national.json"),
    JSON.stringify({
        roads: { major: major.join(""), minor: minor.join("") },
        cities,
    }) + "\n",
);

// Every presidential result should have a shape.
const index = readJson(join(resultsDir, "index.json"));
const shapeKeys = new Set(counties.features.map((f) => f.id));
let unmatched = 0;
for (const race of index.races) {
    const [year, file] = race.split("/");
    if (!file.startsWith("president-") || file.length !== 12) continue;
    const st = file.slice(10, 12);
    if (st === "AK") continue;
    const results = readJson(join(resultsDir, `${race}.json`));
    for (const code of Object.keys(results.counties)) {
        if (!shapeKeys.has(code.slice(0, 5))) {
            console.warn(`${year} ${st}: no shape for ${code}`);
            unmatched++;
        }
    }
}

const kb = (s) => Math.round(Buffer.byteLength(s) / 1024);
console.log(
    `\nnational-counties.json ${kb(JSON.stringify(nationalTopology))} KB; ` +
        `places ${kb(major.join(""))} KB major, ${kb(minor.join(""))} KB minor roads, ${cities.length} cities; ` +
        `${unmatched} results without a shape; worst centre miss ${worst.toFixed(3)}`,
);
if (unmatched || worst > MAX_MISS) process.exit(1);
