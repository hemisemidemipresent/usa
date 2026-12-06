// County results for Massachusetts' Senate and governor races, 1994 on, from the Secretary of the
// Commonwealth's election statistics (electionstats.state.ma.us): each race's results by city and
// town, added up by county. A candidate's votes are as the site gives them; a race's total is its
// candidates' votes and "All Others" (write-ins), without blanks. Writes
// official/{year}-{office}-MA[-special].json, which build.mjs uses in place of any other source, for
// each race whose towns add up to the statewide result; reports the others.
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { REPO, WORK, USER_AGENT } from "./paths.mjs";

const SITE = "https://electionstats.state.ma.us";
/** The site's election ids for the general elections, as listed by its search. */
const ELECTIONS = {
    "1994/senate": 96275,
    "1994/governor": 96278,
    "1996/senate": 97299,
    "1998/governor": 98067,
    "2000/senate": 102504,
    "2002/senate": 110156,
    "2002/governor": 110151,
    "2006/senate": 103154,
    "2006/governor": 103149,
    "2008/senate": 104461,
    "2010/senate-special": 104711,
    "2010/governor": 105493,
    "2012/senate": 112702,
    "2013/senate-special": 124797,
    "2014/senate": 126089,
    "2014/governor": 126084,
    "2018/senate": 131505,
    "2018/governor": 131501,
    "2020/senate": 140755,
    "2022/governor": 154338,
    "2024/senate": 165304,
};

const dir = path.join(WORK, "massachusetts");
fs.mkdirSync(dir, { recursive: true });
function csv(id) {
    const file = path.join(dir, `${id}.csv`);
    if (!fs.existsSync(file))
        execFileSync("curl", [
            "-sfL",
            "-m",
            "120",
            "-A",
            USER_AGENT,
            "-o",
            file,
            `${SITE}/elections/download/${id}/precincts_include:0/`,
        ]);
    return fs
        .readFileSync(file, "utf8")
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
            const cells = [];
            let cell = "";
            let quoted = false;
            for (const ch of line) {
                if (ch === '"') quoted = !quoted;
                else if (ch === "," && !quoted) {
                    cells.push(cell);
                    cell = "";
                } else cell += ch;
            }
            cells.push(cell);
            return cells.map((c) => c.trim());
        });
}

// Each town's county, from the Census list of county subdivisions that fetch.mjs downloads.
const countyOf = {};
for (const line of fs
    .readFileSync(path.join(WORK, "census", "25_ma.txt"), "utf8")
    .split(/\r?\n/)
    .slice(1)) {
    const f = line.split("|");
    if (f.length < 7 || f[4] === "00000") continue;
    const name = f[6].replace(/ (Town city|city|town)$/i, "").toLowerCase();
    countyOf[name] = `${f[1]}${f[2]}`;
}
const townCounty = (t) => {
    // Abbreviated in some years: "E. Bridgewater", "N. Andover", "Mt. Washington".
    const n = t
        .toLowerCase()
        .replace(/^e\.\s*/, "east ")
        .replace(/^w\.\s*/, "west ")
        .replace(/^n\.\s*/, "north ")
        .replace(/^s\.\s*/, "south ")
        .replace(/^mt\.\s*/, "mount ");
    return (
        countyOf[n] ??
        countyOf[n.replace(/-/g, " ")] ??
        countyOf[n.replace(/ /g, "-")]
    );
};

const surname = (n) =>
    n
        .replace(/( and |\/).*$/, "") // governor tickets: "Weld/ Cellucci"
        .replace(/,?\s+(jr|sr|ii|iii|iv)\.?$/i, "")
        .trim()
        .split(/[\s.]+/)
        .at(-1)
        .toLowerCase();

const outDir = path.join(import.meta.dirname, "official");
fs.mkdirSync(outDir, { recursive: true });
const shapes = JSON.parse(
    fs.readFileSync(`${REPO}/public/data/shapes/counties/MA.json`, "utf8"),
).counties;
for (const [key, id] of Object.entries(ELECTIONS)) {
    const [year, kind] = key.split("/");
    const office = kind.replace("-special", "");
    const special = kind.endsWith("-special");
    const results = JSON.parse(
        fs.readFileSync(`${REPO}/data/results/${year}.json`, "utf8"),
    );
    const race = results[office]?.races.find(
        (r) => r.stateCode === "MA" && !!r.special === special,
    );
    if (!race) {
        console.log(`${key}: no statewide result`);
        continue;
    }
    const rows = csv(id);
    const head = rows[0];
    const others = head.indexOf("All Others");
    const blanks = head.indexOf("Blanks");
    const firstCandidate = 3;
    const columns = head.slice(firstCandidate, others);
    const candidates = race.candidates
        .filter((c) => c.party !== "Oth")
        .map((c) => ({
            ...c,
            col:
                firstCandidate +
                columns.findIndex((n) => surname(n) === surname(c.name)),
        }));
    const unmatched = candidates.filter((c) => c.col < firstCandidate);
    if (unmatched.length) {
        console.log(
            `${key}: not written: no column for ${unmatched.map((c) => c.name)} (site: ${columns.join(", ")})`,
        );
        continue;
    }
    const num = (s) => +(s || "0").replace(/,/g, "");
    const counties = {};
    let totals = null;
    for (const r of rows.slice(2)) {
        if (r[0] === "TOTALS") {
            totals = r;
            continue;
        }
        const code = townCounty(r[0]);
        if (!code) throw new Error(`${key}: no county for ${r[0]}`);
        counties[code] ??= { votes: candidates.map(() => 0), total: 0 };
        candidates.forEach(
            (c, i) => (counties[code].votes[i] += num(r[c.col])),
        );
        for (let k = firstCandidate; k < blanks; k++)
            counties[code].total += num(r[k]);
    }
    const missing = Object.keys(shapes).filter((c) => !counties[c]);
    if (missing.length) throw new Error(`${key}: no towns in ${missing}`);
    const sums = candidates.map((c, i) =>
        Object.values(counties).reduce((s, r) => s + r.votes[i], 0),
    );
    // The site's own statewide row, to tell its towns from our statewide figure.
    const siteTotals = candidates.map((c) => num(totals?.[c.col]));
    const off = candidates
        .map((c, i) => ({ c, d: sums[i] - c.votes, site: siteTotals[i] }))
        .filter((x) => x.d);
    if (off.length) {
        console.log(
            `${key}: not written:`,
            off
                .map(
                    (x) =>
                        `${x.c.name} towns ${x.c.votes + x.d} (site total ${x.site}), statewide ${x.c.votes}`,
                )
                .join("; "),
        );
        continue;
    }
    const url = `${SITE}/elections/view/${id}/`;
    fs.writeFileSync(
        `${outDir}/${year}-${office}-MA${special ? "-special" : ""}.json`,
        JSON.stringify(
            {
                source: {
                    name: "Massachusetts Secretary of the Commonwealth",
                    title: `${year} ${office === "senate" ? "U.S. Senate" : "Governor"}${special ? " special" : ""} general election, by city and town`,
                    url,
                    license: "public record",
                    licenseUrl: SITE,
                    revisionId: null,
                    credit: null,
                    updatedAt: null,
                },
                shapes: "MA",
                note: null,
                candidates: candidates.map((c) => ({
                    name: c.name,
                    party: c.party,
                })),
                counties: Object.fromEntries(
                    Object.entries(counties).sort(([a], [b]) =>
                        a.localeCompare(b),
                    ),
                ),
            },
            null,
            1,
        ) + "\n",
    );
    console.log(`${key}: towns add up to the statewide result`);
}
