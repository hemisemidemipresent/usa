// Town results for Rhode Island's Senate, governor and presidential races, 2008 on, from the state's
// labeled precinct files (www.ri.gov/election/results/{year}/general_election/data/rigen{year}l.zip).
// Each precinct is named for its city or town ("Barrington 0101", "Cranston Limited"), apart from
// a few that the state reports only statewide: its Federal Precincts (2012 on) and, in 2010, two
// State Limited Districts. Their votes go in each file's note.
//
// Senate and governor races are written to official/{year}-{office}-RI.json, which build.mjs uses in
// place of any other source. Presidential races are written straight to
// public/data/counties/{year}/president-RI.json, for the years the site has presidential county
// results, with the candidates that file already has. Needs curl and unzip.
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { REPO, WORK, USER_AGENT } from "./paths.mjs";

const YEARS = [2008, 2010, 2012, 2014, 2016, 2018, 2020, 2022, 2024];
const CONTESTS = [
    { office: "senate", test: /^senator in congress$/i },
    { office: "governor", test: /^governor$/i },
    { office: "president", test: /^presidential electors/i },
];

const dl = path.join(WORK, "rhode-island");
fs.mkdirSync(dl, { recursive: true });
const baseUrl = (y) =>
    `https://www.ri.gov/election/results/${y}/general_election/`;

/** The year's final labeled precinct file: the one at the top of the zip. */
function precinctFile(y) {
    const zip = path.join(dl, `rigen${y}l.zip`);
    const dir = path.join(dl, String(y));
    if (!fs.existsSync(zip))
        execFileSync("curl", [
            "-sfL",
            "-m",
            "300",
            "-A",
            USER_AGENT,
            "-o",
            zip,
            `${baseUrl(y)}data/rigen${y}l.zip`,
        ]);
    if (!fs.existsSync(dir))
        execFileSync("unzip", ["-o", "-q", zip, "-d", dir]);
    const name = fs
        .readdirSync(dir)
        .find((f) => new RegExp(`^rigen${y}l\\.(asc|txt)$`, "i").test(f));
    if (!name) throw new Error(`${y}: no rigen${y}l file in the zip`);
    return path.join(dir, name);
}

/**
 * The file's rows. Each line is a run of digits (contest, candidate and precinct numbers, then six-
 * digit vote counts: the precinct's total first), then fixed-width labels: party, contest,
 * candidate and precinct.
 */
function rows(file) {
    return fs
        .readFileSync(file, "latin1")
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
            const digits = line.match(/^\d+/)[0];
            const rest = line.slice(digits.length);
            return {
                votes: +digits.slice(11, 17),
                contest: rest.slice(10, 66).trim(),
                candidate: rest.slice(66, 104).trim(),
                precinct: rest.slice(104, 159).trim(),
            };
        });
}

const shapes = JSON.parse(
    fs.readFileSync(`${REPO}/public/data/shapes/counties/RI.json`, "utf8"),
).counties;
// Longest names first, so "West Warwick" is not taken for "Warwick".
const towns = Object.entries(shapes)
    .map(([code, s]) => ({ code, name: s.name.toLowerCase() }))
    .sort((a, b) => b.name.length - a.name.length);
const townOf = (precinct) => {
    const p = precinct.toLowerCase();
    return towns.find((t) => p === t.name || p.startsWith(`${t.name} `))?.code;
};

const key = (n) =>
    n
        .replace(/&quot;/g, '"')
        .replace(/"[^"]*"/g, "")
        .replace(/^(DEM|REP|IND|Ind|Lib|Grn|Mod)\s+/, "")
        .replace(/,?\s+(jr|sr|ii|iii|iv)\.?$/i, "")
        .replace(/,.*$/, "")
        .trim()
        .split(/\s+/)
        .at(-1)
        .normalize("NFD")
        .replace(/[^a-z]/gi, "")
        .toLowerCase();
// The state's names that the statewide results give differently.
const ALIASES = { "r.f.k. jr.": "kennedy" };
const keyOf = (name) => ALIASES[name.toLowerCase()] ?? key(name);
const fmt = (n) => n.toLocaleString("en-US");

const outDir = path.join(import.meta.dirname, "official");
fs.mkdirSync(outDir, { recursive: true });
for (const y of YEARS) {
    const all = rows(precinctFile(y));
    for (const { office, test } of CONTESTS) {
        const contest = all.filter((r) => test.test(r.contest));
        if (!contest.length) continue;

        let statewide, candidates, outFile;
        if (office === "president") {
            outFile = `${REPO}/public/data/counties/${y}/president-RI.json`;
            if (!fs.existsSync(outFile)) continue;
            statewide = JSON.parse(
                fs.readFileSync(
                    `${REPO}/public/data/results/${y}/president.json`,
                    "utf8",
                ),
            ).contests.RI.candidates;
            candidates = JSON.parse(
                fs.readFileSync(outFile, "utf8"),
            ).candidates;
        } else {
            outFile = `${outDir}/${y}-${office}-RI.json`;
            statewide = JSON.parse(
                fs.readFileSync(`${REPO}/data/results/${y}.json`, "utf8"),
            )[office].races.find(
                (r) => r.stateCode === "RI" && !r.special,
            ).candidates;
            candidates = statewide
                .filter((c) => c.party !== "Oth")
                .map(({ name, party }) => ({ name, party }));
        }

        const counties = {};
        const elsewhere = {}; // precinct → candidate index → votes
        const byCandidate = candidates.map(() => ({ towns: 0, elsewhere: 0 }));
        for (const r of contest) {
            const i = candidates.findIndex(
                (c) => keyOf(c.name) === keyOf(r.candidate),
            );
            const code = townOf(r.precinct);
            if (code) {
                counties[code] ??= {
                    votes: candidates.map(() => 0),
                    total: 0,
                };
                counties[code].total += r.votes;
                if (i >= 0) {
                    counties[code].votes[i] += r.votes;
                    byCandidate[i].towns += r.votes;
                }
            } else if (i >= 0) {
                const group = r.precinct
                    .replace(/\s{2,}.*$/, "")
                    .replace(/\s*(#\s*)?\d+\w?$/, "");
                elsewhere[group] ??= candidates.map(() => 0);
                elsewhere[group][i] += r.votes;
                byCandidate[i].elsewhere += r.votes;
            }
        }
        const missing = Object.keys(shapes).filter((c) => !counties[c]);
        if (missing.length)
            throw new Error(`${y} ${office}: no figures for ${missing}`);
        const off = candidates.filter((c, i) => {
            const s = statewide.find((x) => keyOf(x.name) === keyOf(c.name));
            return (
                !s ||
                s.votes !== byCandidate[i].towns + byCandidate[i].elsewhere
            );
        });
        if (off.length)
            throw new Error(
                `${y} ${office}: the precincts do not add up to the statewide result for ${off.map((c) => c.name)}`,
            );

        const groups = Object.keys(elsewhere);
        const left = candidates
            .map((c, i) => ({ name: c.name, n: byCandidate[i].elsewhere }))
            .filter((x) => x.n);
        const where = groups.some((g) => /federal/i.test(g))
            ? "Rhode Island's Federal Precincts"
            : groups.some((g) => /state limited/i.test(g))
              ? "Rhode Island's State Limited Districts"
              : groups.join(", ");
        const note = left.length
            ? `Votes cast in ${where}, which the state reports only statewide, are not in the town figures (${left.map((x) => `${x.name} ${fmt(x.n)}`).join(", ")}).`
            : null;
        const url = `${baseUrl(y)}data/`;
        const file = {
            source: {
                name: "Rhode Island Board of Elections",
                title: `${y} General Election, results by precinct`,
                url,
                license: "public record",
                licenseUrl: url,
                revisionId: null,
                credit: null,
                updatedAt: null,
            },
            shapes: "RI",
            note,
            candidates,
            counties: Object.fromEntries(
                Object.entries(counties).sort(([a], [b]) => a.localeCompare(b)),
            ),
        };
        fs.writeFileSync(
            outFile,
            office === "president"
                ? JSON.stringify(file) + "\n"
                : JSON.stringify(file, null, 1) + "\n",
        );
        console.log(
            `${y} ${office}:`,
            left.length
                ? `statewide only (${where}): ${left.map((x) => `${x.name} ${x.n}`).join(", ")}`
                : "towns add up to the statewide result",
        );
    }
}
