/**
 * Builds public/data/shapes/places/{name}.json, the roads and city labels drawn over each county map
 * (public/data/shapes/counties/{name}.json), from the New York Times' 2024 state county maps:
 *
 *     https://static01.nyt.com/elections-assets/maps/v17/2024a/{ST}_counties.topojson
 *
 * Only the `roads` and `cities` objects are used: the counties and state outlines come from our own
 * files. The Times' maps are in a per-state Lambert projection and ours in a per-state upright
 * Albers, which agree to well under a unit across a state, so each map is fitted with a scale (the
 * y axis flipped) and a shift. The fit matches the centres of counties both maps share, dropping
 * those that differ (where one map clips a county to the shoreline and the other does not).
 * Connecticut (planning regions there, towns here), Rhode Island (counties there, towns here) and
 * DC (one area) are fitted
 * by the state's bounding box instead; Alaska's older district map is drawn in the same frame as its
 * 2022 one.
 *
 *     node scripts/import-nyt-places.mjs [folder with {ST}_counties.topojson files]
 *
 * Without a folder, the files are downloaded.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
    bounds,
    centroid,
    flippedSimilarity,
    outerPoints,
    pathRings,
    refineByOutline,
    robustFit,
} from "./lib/fit.mjs";

const SOURCE_URL = "https://static01.nyt.com/elections-assets/maps/v17/2024a";
const root = fileURLToPath(new URL("..", import.meta.url));
const countiesDir = join(root, "public/data/shapes/counties");
const placesDir = join(root, "public/data/shapes/places");
const sourceDir = process.argv[2];

/** Maps whose areas the Times' file does not share, and what to fit them by instead. */
const FIT_FROM = { AK: "AK-2022" };
/** Fewer shared areas than this, and the first fit is by bounds. */
const MIN_AREAS = 8;

async function loadTopology(stateCode) {
    const file = `${stateCode}_counties.topojson`;
    if (sourceDir)
        return JSON.parse(readFileSync(join(sourceDir, file), "utf8"));
    const response = await fetch(`${SOURCE_URL}/${file}`);
    if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
    return response.json();
}

/** The topology's arcs as absolute coordinates. */
function decodeArcs(topology) {
    const { scale, translate } = topology.transform ?? {
        scale: [1, 1],
        translate: [0, 0],
    };
    return topology.arcs.map((arc) => {
        let x = 0;
        let y = 0;
        return arc.map(([dx, dy]) => {
            x += dx;
            y += dy;
            return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
        });
    });
}

function line(arcs, indexes) {
    const points = [];
    for (const index of indexes) {
        const arc = index >= 0 ? arcs[index] : arcs[~index].slice().reverse();
        points.push(...(points.length ? arc.slice(1) : arc));
    }
    return points;
}

/** Every ring of a polygon or multipolygon geometry. */
function rings(arcs, geometry) {
    const polygons =
        geometry.type === "Polygon" ? [geometry.arcs] : (geometry.arcs ?? []);
    return polygons.flatMap((polygon) => polygon.map((r) => line(arcs, r)));
}

/** Every line of a line or multiline geometry. */
function lines(arcs, geometry) {
    if (geometry.type === "LineString") return [line(arcs, geometry.arcs)];
    if (geometry.type === "MultiLineString")
        return geometry.arcs.map((l) => line(arcs, l));
    return [];
}

const model = flippedSimilarity;
const apply = model.apply;

/** The Times' area code (GEOID) for one of our area codes. */
function theirCode(name, code) {
    return name.startsWith("AK") ? `029${code.padStart(2, "0")}` : code;
}

/** The four corners of their bounds matched to ours, for a first fit. */
function cornerPairs([x0, y0, x1, y1], [u0, v0, u1, v1]) {
    // Their y runs up and ours down, so their top-left (x0, y1) is our (u0, v0).
    return [
        [
            [x0, y1],
            [u0, v0],
        ],
        [
            [x1, y0],
            [u1, v1],
        ],
        [
            [x0, y0],
            [u0, v1],
        ],
        [
            [x1, y1],
            [u1, v0],
        ],
    ];
}

function fitMap(name, topology, arcs) {
    const fitName = FIT_FROM[name] ?? name;
    const ours = JSON.parse(
        readFileSync(join(countiesDir, `${fitName}.json`), "utf8"),
    ).counties;
    const ourRings = Object.values(ours).flatMap((c) => pathRings(c.path));
    const theirRings = topology.objects.state.geometries.flatMap((g) =>
        rings(arcs, g),
    );
    const theirs = new Map(
        topology.objects.main.geometries.map((g) => [g.properties.GEOID, g]),
    );
    const pairs = [];
    for (const [code, county] of Object.entries(ours)) {
        const geometry = theirs.get(theirCode(fitName, code));
        if (!geometry) continue;
        const from = centroid(rings(arcs, geometry));
        const to = centroid(pathRings(county.path));
        if (from && to) pairs.push([from, to]);
    }
    // Too few shared areas to fit by: start from the bounds.
    const start =
        pairs.length >= MIN_AREAS
            ? robustFit(model, pairs)
            : robustFit(
                  model,
                  cornerPairs(bounds(theirRings), bounds(ourRings)),
              );
    const refined = refineByOutline(
        model,
        start.fit,
        theirRings.flat(),
        outerPoints(ourRings),
    );
    return {
        fit: refined.fit,
        report:
            `start ${pairs.length >= MIN_AREAS ? `areas ${start.used}/${start.of}` : "bounds"} miss ${start.meanMiss.toFixed(2)}; ` +
            `outline ${Math.round(refined.share * 100)}% miss ${refined.meanMiss.toFixed(2)}`,
    };
}

const round = (n) => Math.round(n * 10) / 10;

/** An SVG path of the lines, rounded to tenths, without repeated points. */
function linePath(fit, lineList) {
    let path = "";
    for (const points of lineList) {
        let last = null;
        let part = "";
        let count = 0;
        for (const point of points) {
            const [x, y] = apply(fit, point).map(round);
            const at = `${x},${y}`;
            if (at === last) continue;
            part += `${count ? "L" : "M"}${at}`;
            last = at;
            count++;
        }
        if (count > 1) path += part;
    }
    return path;
}

/** Whether a road is one of the main ones: the Times' "big" roads, or DC's class 1 streets. */
function isMajor(properties) {
    return properties.isbig || properties.class === 1;
}

mkdirSync(placesDir, { recursive: true });
const names = readdirSync(countiesDir)
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.slice(0, -5))
    .sort();
const topologies = new Map();
for (const name of names) {
    const stateCode = name.slice(0, 2);
    if (!topologies.has(stateCode)) {
        const topology = await loadTopology(stateCode);
        topologies.set(stateCode, { topology, arcs: decodeArcs(topology) });
    }
    const { topology, arcs } = topologies.get(stateCode);
    const { fit, report } = fitMap(name, topology, arcs);
    const roads = topology.objects.roads?.geometries ?? [];
    const major = linePath(
        fit,
        roads
            .filter((g) => isMajor(g.properties))
            .flatMap((g) => lines(arcs, g)),
    );
    const minor = linePath(
        fit,
        roads
            .filter((g) => !isMajor(g.properties))
            .flatMap((g) => lines(arcs, g)),
    );
    const { scale, translate } = topology.transform;
    const cities = (topology.objects.cities?.geometries ?? []).map((g) => {
        const p = g.properties;
        const [x, y] = apply(fit, [
            g.coordinates[0] * scale[0] + translate[0],
            g.coordinates[1] * scale[1] + translate[1],
        ]).map(round);
        return {
            name: p["label-text"] ?? p.NAME,
            point: [x, y],
            rank: p.CLASS,
            anchor: p["text-anchor"],
            offset: [round(p.dx), round(p.dy)],
        };
    });
    const places = { roads: { major, minor }, cities };
    writeFileSync(
        join(placesDir, `${name}.json`),
        JSON.stringify(places) + "\n",
    );
    console.log(
        `${name.padEnd(12)} ${report}  ${cities.length} cities  ${Math.round((major.length + minor.length) / 1024)} KB of roads`,
    );
}
