/**
 * Connecticut's county map, CT-counties.json, made by merging the towns of CT.json (whose codes
 * start with their county's FIPS code), for results reported only by county. Also copies the
 * town map's roads and cities, which share its coordinates, to places/CT-counties.json.
 *
 *     node scripts/build-ct-counties.mjs
 */
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { topology } from "topojson-server";
import { merge } from "topojson-client";
import { pathRings } from "./lib/fit.mjs";

const shapes = join(process.cwd(), "public/data/shapes");
const towns = JSON.parse(
    readFileSync(join(shapes, "counties/CT.json"), "utf8"),
).counties;

const NAMES = {
    "09001": "Fairfield County",
    "09003": "Hartford County",
    "09005": "Litchfield County",
    "09007": "Middlesex County",
    "09009": "New Haven County",
    "09011": "New London County",
    "09013": "Tolland County",
    "09015": "Windham County",
};

const closed = (ring) => [...ring, ring[0]];
const features = Object.entries(towns).map(([code, town]) => ({
    type: "Feature",
    properties: { county: code.slice(0, 5) },
    geometry: {
        type: "Polygon",
        coordinates: pathRings(town.path).map(closed),
    },
}));
const topo = topology({ towns: { type: "FeatureCollection", features } });

/** Twice the signed area of a closed ring. */
const area = (ring) =>
    ring
        .slice(1)
        .reduce(
            (sum, [x1, y1], i) => sum + ring[i][0] * y1 - x1 * ring[i][1],
            0,
        );

const point = ([x, y]) =>
    `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`;
const counties = {};
for (const [code, name] of Object.entries(NAMES)) {
    const own = topo.objects.towns.geometries.filter(
        (geometry) => geometry.properties.county === code,
    );
    if (!own.length) throw new Error(`${code}: no towns`);
    const merged = merge(topo, own);
    let path = "";
    for (const polygon of merged.coordinates)
        for (const ring of polygon)
            // merging leaves zero-area rings where neighbouring towns' borders meet
            if (Math.abs(area(ring)) >= 1)
                path += `M${ring.slice(0, -1).map(point).join("L")}Z`;
    counties[code] = { name, path };
}

writeFileSync(
    join(shapes, "counties/CT-counties.json"),
    JSON.stringify({ counties }),
);
copyFileSync(
    join(shapes, "places/CT.json"),
    join(shapes, "places/CT-counties.json"),
);
for (const [code, county] of Object.entries(counties))
    console.log(
        code,
        county.name,
        (county.path.match(/M/g) ?? []).length,
        "rings",
    );
