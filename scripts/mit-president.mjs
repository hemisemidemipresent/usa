/**
 * Presidential results for 2000, 2004 and 2008: the statewide and Maine and Nebraska district
 * results from each election's Wikipedia article ("Results by state"), and the county results from
 * the MIT Election Data and Science Lab's countypres_2000-2024.csv in the repository root.
 *
 *     node scripts/mit-president.mjs           # dry run: prints each state's check
 *     node scripts/mit-president.mjs --write   # writes the files and updates the indexes
 *
 * Wikipedia articles are cached in the work folder (OE_WORK, as for scripts/openelections).
 * Alaska is left out: its results are by state house district, for maps the site doesn't have.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const YEARS = [2000, 2004, 2008];
const WRITE = process.argv.includes("--write");
const ROOT = process.cwd();
const WORK = join(
    process.env.OE_WORK ?? join(tmpdir(), "usa-openelections"),
    "president",
);
mkdirSync(WORK, { recursive: true });

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const meta = readJson(join(ROOT, "data/meta/states.json"));

// ---------------------------------------------------------------- Wikipedia

/** A Wikipedia article's wikitext, by year (the national article) or title. */
async function article(yearOrTitle) {
    const title =
        typeof yearOrTitle === "number"
            ? `${yearOrTitle}_United_States_presidential_election`
            : yearOrTitle;
    const cache = join(WORK, `wiki-${title}.json`);
    if (!existsSync(cache)) {
        const url =
            "https://en.wikipedia.org/w/api.php?action=query&prop=revisions" +
            "&rvprop=ids|content&rvslots=main&format=json&formatversion=2&titles=" +
            title;
        const response = await fetch(url, {
            headers: { "User-Agent": "election-results-data-script/1.0" },
        });
        if (!response.ok) throw new Error(`${title}: HTTP ${response.status}`);
        writeFileSync(cache, await response.text());
    }
    const page = readJson(cache).query.pages[0];
    const revision = page.revisions[0];
    return {
        title: page.title,
        revid: revision.revid,
        text: revision.slots.main.content,
    };
}

/** A wikitext cell's displayed text. */
function cellText(raw) {
    let text = raw;
    // innermost templates first: {{abbrlink|ME-1|…}} → ME-1, others dropped
    for (let previous = ""; previous !== text;) {
        previous = text;
        text = text.replace(/\{\{([^{}]*)\}\}/g, (_, body) => {
            const parts = body.split("|");
            return /^abbr(link)?$/i.test(parts[0].trim()) ? parts[1] : "";
        });
    }
    text = text
        .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2")
        .replace(/<sup>.*?<\/sup>/g, "")
        .replace(/<br\s*\/?>/g, " ");
    // attributes before a single pipe
    const pipe = text.lastIndexOf("|");
    if (pipe >= 0) text = text.slice(pipe + 1);
    return text.replace(/''/g, "").replace(/[†*]/g, "").trim();
}

const PARTIES = {
    Democratic: "Dem",
    Republican: "GOP",
    Green: "Grn",
    Libertarian: "Lib",
    Reform: "Ref",
    Independent: "Ind",
    "Independent / Reform": "Ind",
    Constitution: "Con",
    "Natural Law": "NLP",
    Others: "Oth",
};

const stateCodes = new Map(
    meta.states.map((state) => [state.name, state.code]),
);
stateCodes.set("D.C.", "DC");
stateCodes.set("District of Columbia", "DC");
stateCodes.set("Washington, D.C.", "DC");

/** "Maine's 1st", "Maine-1", "ME-1", "Maine" → an electoral unit. */
function unitOf(name) {
    const district =
        /^(Maine|Nebraska)(?:'s |-)(\d)/.exec(name) ??
        /^(ME|NE)-(\d)$/.exec(name);
    if (district) {
        const st =
            district[1].length === 2
                ? district[1]
                : stateCodes.get(district[1]);
        return `${st}-${district[2]}`;
    }
    return stateCodes.get(name) ?? null;
}

const number = (text) => {
    const digits = text.replace(/[,\s]/g, "");
    return /^\d+$/.test(digits) ? Number(digits) : 0;
};

/** The results-by-state table: candidates and each unit's votes. */
function resultsTable(text, year) {
    const start = text.indexOf("Results by state");
    const tableStart = text.indexOf("wikitable sortable", start);
    const table = text.slice(tableStart, text.indexOf("\n|}", tableStart));
    const candidates = [];
    for (const line of table.split("\n")) {
        const header = /^!.*colspan="?3"?\s*(?:scope="col"\s*)?\|\s*(.*)$/.exec(
            line,
        );
        if (!header) continue;
        const [name, party = "Others"] = header[1].split(/<br\s*\/?>/);
        candidates.push({
            name: cellText(name),
            party: PARTIES[cellText(party)] ?? "Oth",
        });
    }
    const units = {};
    for (const row of table.split(/\n\|-/).slice(1)) {
        const cells = [];
        for (const line of row.split("\n").slice(1)) {
            if (!/^[|!]/.test(line) || /^\|[}+]/.test(line)) continue;
            cells.push(
                ...line
                    .slice(1)
                    .split(/\|\||!!/)
                    .map(cellText),
            );
        }
        const unit = cells.length ? unitOf(cells[0]) : null;
        if (!unit) continue;
        if (units[unit]) throw new Error(`${year}: ${unit} twice`);
        units[unit] = {
            electoralVotes: number(cells[1]),
            votes: candidates.map((_, i) => number(cells[2 + 3 * i] ?? "")),
            stateTotal: number(cells[2 + 3 * candidates.length + 3] ?? ""),
        };
    }
    if (Object.keys(units).length !== 56)
        throw new Error(`${year}: ${Object.keys(units).length} places`);
    return { candidates, units };
}

const round2 = (value) => Math.round(value * 100) / 100;
const MAJOR = new Set(["Dem", "GOP"]);
/** Minor candidates with at least this share of the national vote are named; others are Others. */
const NAMED_SHARE = 0.25;

function candidateRows(table, votes, named, winner) {
    const rows = new Map();
    table.candidates.forEach((candidate, i) => {
        const key = named.has(candidate.name) ? candidate.name : "Others";
        const row = rows.get(key) ?? {
            name: key,
            party: key === "Others" ? "Oth" : candidate.party,
            votes: 0,
        };
        row.votes += votes[i];
        rows.set(key, row);
    });
    const total = [...rows.values()].reduce((sum, row) => sum + row.votes, 0);
    const rank = (row) =>
        MAJOR.has(row.party) ? 0 : row.party === "Oth" ? 2 : 1;
    const list = [...rows.values()]
        .filter((row) => row.votes > 0)
        .sort((a, b) => rank(a) - rank(b) || b.votes - a.votes);
    const top = Math.max(...list.map((row) => row.votes));
    return {
        total,
        candidates: list.map((row) => ({
            ...row,
            percent: round2((row.votes / total) * 100),
            won: winner && row.votes === top,
        })),
    };
}

const ELECTORS_NOTES = {
    2000: "Electoral votes are counted as won in each state. One elector from the District of Columbia cast a blank ballot, so the official count was 271 for Bush and 266 for Gore.",
    2004: "Electoral votes are counted as won in each state. One elector from Minnesota voted for John Edwards, so the official count was 286 for Bush and 251 for Kerry.",
};

function winnerParty(contest) {
    return contest.candidates.find((candidate) => candidate.won)?.party;
}

async function presidentialResults(year, previous) {
    const { title, revid, text } = await article(year);
    const table = resultsTable(text, year);
    const states = Object.entries(table.units).filter(
        ([unit]) => !unit.includes("-"),
    );
    const national = table.candidates.map((_, i) =>
        states.reduce((sum, [, unit]) => sum + unit.votes[i], 0),
    );
    const nationalTotal = national.reduce((a, b) => a + b, 0);
    const named = new Set(
        table.candidates
            .filter(
                (candidate, i) =>
                    candidate.party !== "Oth" &&
                    (MAJOR.has(candidate.party) ||
                        (national[i] / nationalTotal) * 100 >= NAMED_SHARE),
            )
            .map((candidate) => candidate.name),
    );
    const contests = {};
    let democratic = 0;
    let republican = 0;
    for (const unit of Object.keys(table.units).sort()) {
        const row = table.units[unit];
        const { total, candidates } = candidateRows(
            table,
            row.votes,
            named,
            true,
        );
        if (row.stateTotal && Math.abs(row.stateTotal - total) > 1)
            console.warn(
                `${year} ${unit}: columns add up to ${total}, table says ${row.stateTotal}`,
            );
        const contest = {
            unit,
            stateCode: unit.split("-")[0],
            electoralVotes: row.electoralVotes,
            candidates,
            flipped: false,
        };
        const before = previous?.contests[unit];
        contest.flipped = before
            ? winnerParty(before) !== winnerParty(contest)
            : false;
        const party = winnerParty(contest);
        if (party === "Dem") democratic += contest.electoralVotes;
        else if (party === "GOP") republican += contest.electoralVotes;
        else throw new Error(`${year} ${unit}: won by ${party}`);
        contests[unit] = contest;
    }
    const popular = candidateRows(table, national, named, false);
    return {
        year,
        office: "president",
        resultsAsOf: null,
        source: {
            title,
            url: `https://en.wikipedia.org/w/index.php?oldid=${revid}`,
        },
        democraticElectoralVotes: democratic,
        republicanElectoralVotes: republican,
        electorsNote: ELECTORS_NOTES[year] ?? null,
        popularVote: popular.candidates.sort(
            (a, b) =>
                (a.party === "Oth") - (b.party === "Oth") || b.votes - a.votes,
        ),
        contests,
    };
}

// ---------------------------------------------------------------- counties

function readCsv(path) {
    const lines = readFileSync(path, "utf8").trim().split(/\r?\n/);
    const parse = (line) => {
        const out = [];
        let cell = "";
        let quoted = false;
        for (const ch of line) {
            if (ch === '"') quoted = !quoted;
            else if (ch === "," && !quoted) {
                out.push(cell);
                cell = "";
            } else cell += ch;
        }
        out.push(cell);
        return out;
    };
    const header = parse(lines[0]);
    return lines.slice(1).map((line) => {
        const cells = parse(line);
        return Object.fromEntries(header.map((name, i) => [name, cells[i]]));
    });
}

/** Codes the county maps don't have, and where their votes are counted. */
const MERGED = {
    2938000: "29095", // Kansas City → Jackson County
    15005: "15009", // Kalawao → Maui
    46113: "46102", // Shannon County, renamed Oglala Lakota County in 2015
    51515: "51019", // Bedford city, merged into Bedford County in 2013
};

/** Rows not assigned to any county. */
const UNASSIGNED = {
    "CT:STATEWIDE WRITEIN": "votes not reported by county (such as write-ins)",
    "ME:MAINE UOCAVA":
        "votes not reported by county (such as overseas ballots)",
    "RI:FEDERAL PRECINCT": null, // has its own note
};

const SOURCE = {
    name: "MIT Election Data and Science Lab",
    title: "County Presidential Election Returns 2000–2024",
    url: "https://doi.org/10.7910/DVN/VOQCHQ",
    license: "CC0 1.0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    revisionId: null,
    credit: null,
    updatedAt: null,
};

const formatted = (value) => value.toLocaleString("en-US");

/** Largest gap between the counties' and the statewide votes of the two main candidates. */
const worstGap = (counties, official) =>
    Math.max(
        ...[0, 1].map((i) => {
            const sum = Object.values(counties).reduce(
                (acc, row) => acc + row.votes[i],
                0,
            );
            return Math.abs(sum - official[i]) / official[i];
        }),
    );

/**
 * A state's county results from the "By county" table of its Wikipedia article, for states whose
 * MIT figures are off. Null if the article has no such table or a county can't be placed.
 */
async function wikiCounties(year, st, map, dem, gop) {
    const name = meta.states.find((state) => state.code === st).name;
    const { title, revid, text } = await article(
        `${year}_United_States_presidential_election_in_${name.replaceAll(" ", "_")}`,
    );
    const start = text.search(
        /==+ *(By county|Results by county|County results)/i,
    );
    if (start < 0) return null;
    const tableStart = text.indexOf("{|", start);
    const table = text.slice(tableStart, text.indexOf("\n|}", tableStart));
    const columns = [
        ...table.matchAll(/colspan="?2"?\s*\|\s*([^<\n]*)<br/g),
    ].map((m) => cellText(m[1]));
    const slots = [dem, gop].map((nominee) => columns.indexOf(nominee));
    if (slots.includes(-1)) return null;
    const codes = new Map(
        Object.entries(map).map(([code, county]) => [
            county.name.replace(/ (County|Parish)$/, "").toLowerCase(),
            code,
        ]),
    );
    const counties = {};
    for (const row of table.split(/\n\|-/).slice(1)) {
        const cells = row
            .split("\n")
            .slice(1)
            .filter((line) => line.startsWith("|"))
            .flatMap((line) => line.slice(1).split("||"))
            .map(cellText);
        if (cells.length < 2 * columns.length + 1) continue;
        const code = codes.get(
            cells[0].replace(/ (County|Parish)$/, "").toLowerCase(),
        );
        if (!code) {
            if (/total/i.test(cells[0])) continue;
            console.warn(`${year} ${st}: no county called ${cells[0]}`);
            return null;
        }
        counties[code] = {
            votes: slots.map((slot) => number(cells[1 + 2 * slot])),
            total: number(cells[cells.length - 1]),
        };
    }
    if (Object.keys(counties).length !== Object.keys(map).length) return null;
    const sorted = Object.fromEntries(Object.entries(counties).sort());
    return {
        counties: sorted,
        source: {
            name: "Wikipedia",
            title,
            url: `https://en.wikipedia.org/w/index.php?oldid=${revid}`,
            license: "CC BY-SA 4.0",
            licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
            revisionId: revid,
            credit: null,
            updatedAt: null,
        },
    };
}

async function countyResults(year, rows, president) {
    const contest = (st) => president.contests[st];
    const nominee = (party) =>
        president.popularVote.find((candidate) => candidate.party === party)
            .name;
    const dem = nominee("Dem");
    const gop = nominee("GOP");
    const byState = {};
    for (const row of rows) {
        if (row.state_po === "AK") continue;
        const st = row.state_po;
        const state = (byState[st] ??= {
            counties: {},
            unassigned: {},
            merged: new Set(),
        });
        const votes = Number(row.candidatevotes);
        const slot =
            row.party === "DEMOCRAT"
                ? 0
                : row.party === "REPUBLICAN"
                  ? 1
                  : null;
        if (!/^\d+$/.test(row.county_fips)) {
            const key = `${st}:${row.county_name}`;
            if (!(key in UNASSIGNED))
                throw new Error(`${year}: unknown row ${key}`);
            const bucket = (state.unassigned[key] ??= {
                votes: [0, 0],
                total: 0,
            });
            if (slot !== null) bucket.votes[slot] += votes;
            bucket.total += votes;
            continue;
        }
        let code = row.county_fips.padStart(5, "0");
        if (MERGED[code]) {
            state.merged.add(code);
            code = MERGED[code];
        }
        const county = (state.counties[code] ??= {
            votes: [0, 0],
            total: 0,
            parts: new Set(),
        });
        if (slot !== null) county.votes[slot] += votes;
        // totalvotes repeats on each of a county's rows
        const part = row.county_fips;
        if (!county.parts.has(part)) {
            county.parts.add(part);
            county.total += Number(row.totalvotes);
        }
    }

    const files = {};
    for (const [st, state] of Object.entries(byState).sort()) {
        const shapes =
            st === "CT" ? "CT-counties" : st === "RI" ? "RI-counties" : st;
        const map = readJson(
            join(ROOT, "public/data/shapes/counties", `${shapes}.json`),
        ).counties;
        let counties = {};
        for (const code of Object.keys(state.counties).sort()) {
            if (!map[code])
                throw new Error(
                    `${year} ${st}: ${code} not on the ${shapes} map`,
                );
            const { votes, total } = state.counties[code];
            counties[code] = { votes, total };
        }
        let unassigned = Object.entries(state.unassigned);
        const official = contest(st).candidates;
        const officialVotes = [dem, gop].map(
            (name) =>
                official.find((candidate) => candidate.name === name)?.votes ??
                0,
        );
        const officialTotal = official.reduce((acc, row) => acc + row.votes, 0);
        const withUnassigned = () => ({
            ...counties,
            ...Object.fromEntries(unassigned),
        });

        // Where MIT's figures are off, Wikipedia's county table may add up.
        let source = SOURCE;
        let merged = state.merged;
        const mitGap = worstGap(withUnassigned(), officialVotes);
        if (mitGap > 0.005) {
            const wiki = await wikiCounties(year, st, map, dem, gop);
            const wikiGap = wiki
                ? worstGap(wiki.counties, officialVotes)
                : Infinity;
            console.log(
                `${year} ${st}: MIT off by ${(mitGap * 100).toFixed(2)}%, Wikipedia by ${(wikiGap * 100).toFixed(2)}%`,
            );
            if (wikiGap < mitGap && wikiGap <= 0.005) {
                ({ counties, source } = wiki);
                unassigned = [];
                merged = new Set();
            }
        }

        const rowsOf = (list) => Object.values(list);
        const sum = (list, i) =>
            list.reduce((acc, row) => acc + row.votes[i], 0);
        const all = rowsOf(withUnassigned());
        const unassignedRows = unassigned.map(([, row]) => row);
        const unassignedTotal = unassignedRows.reduce(
            (acc, row) => acc + row.total,
            0,
        );
        const allTotal = all.reduce((acc, row) => acc + row.total, 0);
        const totalOff = (allTotal - officialTotal) / officialTotal;
        const worst = worstGap(withUnassigned(), officialVotes);

        const notes = [];
        if (unassignedTotal) {
            if (st === "RI") {
                const [d, r] = unassignedRows[0].votes;
                notes.push(
                    `Votes cast in Rhode Island's Federal Precincts, which the state reports only statewide, are not in the county figures (${dem} ${formatted(d)}, ${gop} ${formatted(r)}).`,
                );
            } else {
                notes.push(
                    `${formatted(unassignedTotal)} ${UNASSIGNED[unassigned[0][0]]} aren't on the map.`,
                );
            }
        }
        if (merged.has("2938000"))
            notes.push(
                "Kansas City reports separately; its votes are counted in Jackson County.",
            );
        if (merged.has("15005") || (st === "HI" && !counties["15005"]))
            notes.push("Kalawao County's votes are counted in Maui County.");
        if (st === "CO" && !counties["08014"])
            notes.push(
                "Broomfield County was formed in 2001; its votes are counted in the counties it was part of.",
            );
        if (worst > 0.005) {
            notes.push(
                `The figures on this map add up to within ${(Math.ceil(worst * 1000) / 10).toFixed(1)}% of each main candidate's statewide result.`,
            );
        } else if (Math.abs(totalOff) > 0.005) {
            notes.push(
                `The county figures count ${(Math.abs(totalOff) * 100).toFixed(1)}% ${totalOff > 0 ? "more" : "fewer"} votes in all than the statewide result, the difference being in votes not cast for the two main candidates, so margins here may be slightly off.`,
            );
        }
        console.log(
            `${year} ${st.padEnd(2)}  D ${sum(all, 0) - officialVotes[0]}  R ${sum(all, 1) - officialVotes[1]}  total ${(totalOff * 100).toFixed(2)}%`,
        );
        files[st] = {
            source,
            shapes,
            note: notes.length ? notes.join(" ") : null,
            candidates: [
                { name: dem, party: "Dem" },
                { name: gop, party: "GOP" },
            ],
            counties,
        };
    }
    return files;
}

// ---------------------------------------------------------------- run

const csv = readCsv(join(ROOT, "countypres_2000-2024.csv"));
const index = readJson(join(ROOT, "public/data/counties/index.json"));
let previous = await presidentialResults(1996, null);
for (const year of YEARS) {
    const president = await presidentialResults(year, previous);
    previous = president;
    const flips = Object.values(president.contests)
        .filter((contest) => contest.flipped)
        .map((contest) => contest.unit);
    console.log(
        `${year}: D ${president.democraticElectoralVotes}, R ${president.republicanElectoralVotes}; flipped ${flips.join(" ")}`,
    );
    console.log(
        "  " +
            president.popularVote
                .map((c) => `${c.name} ${c.votes} ${c.percent}%`)
                .join(", "),
    );
    const files = await countyResults(
        year,
        csv.filter((row) => row.year === String(year)),
        president,
    );
    if (!WRITE) continue;
    const folder = join(ROOT, "public/data/results", String(year));
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "president.json"), JSON.stringify(president));
    mkdirSync(join(ROOT, "public/data/counties", String(year)), {
        recursive: true,
    });
    for (const [st, file] of Object.entries(files)) {
        writeFileSync(
            join(
                ROOT,
                "public/data/counties",
                String(year),
                `president-${st}.json`,
            ),
            JSON.stringify(file),
        );
        const key = `${year}/president-${st}`;
        if (!index.races.includes(key)) index.races.push(key);
    }
    if (!meta.officeYears.president.includes(year))
        meta.officeYears.president.push(year);
}
if (WRITE) {
    index.races.sort();
    meta.officeYears.president.sort((a, b) => a - b);
    writeFileSync(
        join(ROOT, "public/data/counties/index.json"),
        JSON.stringify(index),
    );
    writeFileSync(
        join(ROOT, "data/meta/states.json"),
        JSON.stringify(meta, null, 1) + "\n",
    );
}
