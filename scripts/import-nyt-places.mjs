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
 * Connecticut (planning regions there, towns and old counties here) and DC (one area) are fitted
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

/** Area centroid of the largest ring. */
function centroid(ringList) {
    let best = null;
    let bestArea = 0;
    for (const points of ringList) {
        let area = 0;
        let x = 0;
        let y = 0;
        points.forEach(([x0, y0], i) => {
            const [x1, y1] = points[(i + 1) % points.length];
            const cross = x0 * y1 - x1 * y0;
            area += cross;
            x += (x0 + x1) * cross;
            y += (y0 + y1) * cross;
        });
        if (Math.abs(area) > bestArea) {
            bestArea = Math.abs(area);
            best = [x / (3 * area), y / (3 * area)];
        }
    }
    return best;
}

function pathRings(path) {
    return path
        .split(/M/)
        .filter(Boolean)
        .map((ring) => {
            const numbers = ring.match(/-?\d+(?:\.\d+)?/g).map(Number);
            const points = [];
            for (let i = 0; i + 1 < numbers.length; i += 2)
                points.push([numbers[i], numbers[i + 1]]);
            return points;
        });
}

function bounds(pointLists) {
    let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const points of pointLists) {
        for (const [x, y] of points) {
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
        }
    }
    return [minX, minY, maxX, maxY];
}

/**
 * u = a·x + b·y + c, v = b·x − a·y + d (a scale and rotation, with the y axis flipped), by least
 * squares over [[x, y], [u, v]] pairs.
 */
function fitPairs(pairs) {
    const n = pairs.length;
    const mean = (f) => pairs.reduce((sum, p) => sum + f(p), 0) / n;
    const mx = mean(([[x]]) => x);
    const my = mean(([[, y]]) => y);
    const mu = mean(([, [u]]) => u);
    const mv = mean(([, [, v]]) => v);
    let ta = 0;
    let tb = 0;
    let bottom = 0;
    for (const [[x, y], [u, v]] of pairs) {
        const [dx, dy, du, dv] = [x - mx, y - my, u - mu, v - mv];
        ta += dx * du - dy * dv;
        tb += dy * du + dx * dv;
        bottom += dx * dx + dy * dy;
    }
    const a = ta / bottom;
    const b = tb / bottom;
    return { a, b, c: mu - a * mx - b * my, d: mv - b * mx + a * my };
}

const apply = ({ a, b, c, d }, [x, y]) => [
    a * x + b * y + c,
    b * x - a * y + d,
];
const miss = (fit, [from, to]) => {
    const [u, v] = apply(fit, from);
    return Math.hypot(u - to[0], v - to[1]);
};

/** Fits matched county centres, then refits without those far off the fit. */
function robustFit(pairs) {
    let kept = pairs;
    let fit = fitPairs(kept);
    for (let round = 0; round < 4; round++) {
        const misses = kept.map((p) => miss(fit, p)).sort((x, y) => x - y);
        const limit = Math.max(0.5, 3 * misses[Math.floor(misses.length / 2)]);
        const next = kept.filter((p) => miss(fit, p) <= limit);
        if (next.length === kept.length || next.length < 3) break;
        kept = next;
        fit = fitPairs(kept);
    }
    const misses = kept.map((p) => miss(fit, p));
    return {
        fit,
        used: kept.length,
        of: pairs.length,
        meanMiss: misses.reduce((x, y) => x + y, 0) / misses.length,
    };
}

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

/** The points on the outside edge of our map: ends of edges that only one area has. */
function outerPoints(ringList) {
    const edges = new Map();
    for (const points of ringList) {
        points.forEach((point, i) => {
            const next = points[(i + 1) % points.length];
            const a = point.join();
            const b = next.join();
            if (a === b) return;
            const key = a < b ? `${a} ${b}` : `${b} ${a}`;
            const edge = edges.get(key);
            if (edge) edge.count++;
            else edges.set(key, { count: 1, ends: [point, next] });
        });
    }
    const points = new Map();
    for (const { count, ends } of edges.values())
        if (count === 1) for (const end of ends) points.set(end.join(), end);
    return [...points.values()];
}

const CELL = 8;

/** Finds the nearest of the points within about a cell of a place. */
function nearestFinder(points) {
    const grid = new Map();
    for (const point of points) {
        const key = `${Math.floor(point[0] / CELL)} ${Math.floor(point[1] / CELL)}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(point);
    }
    return ([x, y]) => {
        const cx = Math.floor(x / CELL);
        const cy = Math.floor(y / CELL);
        let best = null;
        let bestDistance = Infinity;
        for (let i = -1; i <= 1; i++) {
            for (let j = -1; j <= 1; j++) {
                for (const point of grid.get(`${cx + i} ${cy + j}`) ?? []) {
                    const distance = Math.hypot(point[0] - x, point[1] - y);
                    if (distance < bestDistance) {
                        bestDistance = distance;
                        best = point;
                    }
                }
            }
        }
        return best;
    };
}

/**
 * Improves a fit by matching their state outline to our map's outside edge, over and over
 * (iterative closest point), leaving out the stretches that differ (often coastline drawn
 * differently).
 */
function refineByOutline(fit, theirOutline, ourOutline) {
    const nearest = nearestFinder(ourOutline);
    const step = Math.max(1, Math.floor(theirOutline.length / 4000));
    const source = theirOutline.filter((_, i) => i % step === 0);
    let pairs = [];
    for (let round = 0; round < 40; round++) {
        pairs = [];
        for (const point of source) {
            const match = nearest(apply(fit, point));
            if (match) pairs.push([point, match]);
        }
        if (pairs.length < 10) break;
        const misses = pairs.map((p) => miss(fit, p)).sort((x, y) => x - y);
        const limit = Math.max(0.5, 2 * misses[Math.floor(misses.length / 2)]);
        pairs = pairs.filter((p) => miss(fit, p) <= limit);
        const next = fitPairs(pairs);
        const moved = Math.max(
            ...[apply(next, source[0]), apply(next, source.at(-1))].map(
                (q, i) =>
                    Math.hypot(
                        ...q.map(
                            (v, k) =>
                                v -
                                apply(fit, [source[0], source.at(-1)][i])[k],
                        ),
                    ),
            ),
        );
        fit = next;
        if (moved < 0.01) break;
    }
    const misses = pairs.map((p) => miss(fit, p));
    return {
        fit,
        share: pairs.length / source.length,
        meanMiss: misses.reduce((x, y) => x + y, 0) / misses.length,
    };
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
            ? robustFit(pairs)
            : robustFit(cornerPairs(bounds(theirRings), bounds(ourRings)));
    const refined = refineByOutline(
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
