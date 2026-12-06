// Rhode Island's map of its 39 cities and towns, public/data/shapes/counties/RI.json, from the
// Census Bureau's 2023 cartographic boundary file of county subdivisions (1:500,000):
//
//     https://www2.census.gov/geo/tiger/GENZ2023/kml/cb_2023_44_cousub_500k.zip
//
// Areas are keyed by ten-digit Census town code, as Connecticut's are. The towns are drawn in the
// frame of the county map they replaced, so the roads and city labels drawn over it
// (shapes/places/RI.json) still fit: longitude is scaled by the cosine of the state's middle
// latitude, then each axis is scaled and shifted by FIT, which was found by least squares on the
// five counties' bounding boxes (the counties made of these towns against the old county map; no
// corner more than 1.6 units off in a frame 1,000 high).
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { REPO, WORK, USER_AGENT } from "./paths.mjs";

const URL_ =
    "https://www2.census.gov/geo/tiger/GENZ2023/kml/cb_2023_44_cousub_500k.zip";
const LAT0 = 41.5825685;
const FIT = {
    x: [1149.9837262893843, 61816.95129574707],
    y: [1146.2733168957886, 48164.87456316896],
};

const dir = path.join(WORK, "census", "ri-cousub");
fs.mkdirSync(dir, { recursive: true });
const zip = path.join(dir, "cb_2023_44_cousub_500k.zip");
const kml = path.join(dir, "cb_2023_44_cousub_500k.kml");
if (!fs.existsSync(kml)) {
    execFileSync("curl", [
        "-sfL",
        "-m",
        "180",
        "-A",
        USER_AGENT,
        "-o",
        zip,
        URL_,
    ]);
    execFileSync("unzip", ["-o", "-q", zip, "-d", dir]);
}

const k = Math.cos((LAT0 * Math.PI) / 180);
const project = ([lon, lat]) => [
    FIT.x[0] * lon * k + FIT.x[1],
    FIT.y[0] * -lat + FIT.y[1],
];
const ring = (coords) => {
    const points = [];
    for (const p of coords.trim().split(/\s+/)) {
        const [x, y] = project(p.split(",").map(Number)).map(
            (v) => Math.round(v * 10) / 10,
        );
        const last = points.at(-1);
        if (!last || last[0] !== x || last[1] !== y) points.push([x, y]);
    }
    if (points.length > 1) {
        const [first, last] = [points[0], points.at(-1)];
        if (first[0] === last[0] && first[1] === last[1]) points.pop();
    }
    return points.length >= 3
        ? `M${points.map(([x, y]) => `${x},${y}`).join("L")}Z`
        : "";
};

const counties = {};
for (const m of fs
    .readFileSync(kml, "utf8")
    .matchAll(/<Placemark[^>]*>([\s\S]*?)<\/Placemark>/g)) {
    const field = (name) =>
        m[1].match(new RegExp(`<SimpleData name="${name}">([^<]*)`))[1];
    const rings = [
        ...m[1].matchAll(/<coordinates>([^<]*)<\/coordinates>/g),
    ].map((c) => ring(c[1]));
    counties[field("GEOID")] = { name: field("NAME"), path: rings.join("") };
}
if (Object.keys(counties).length !== 39)
    throw new Error(`${Object.keys(counties).length} towns, not 39`);
const sorted = Object.fromEntries(
    Object.entries(counties).sort(([a], [b]) => a.localeCompare(b)),
);
fs.writeFileSync(
    `${REPO}/public/data/shapes/counties/RI.json`,
    JSON.stringify({ counties: sorted }) + "\n",
);
console.log("RI.json:", Object.keys(sorted).length, "towns");
