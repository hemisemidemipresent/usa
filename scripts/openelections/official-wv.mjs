// West Virginia Senate and governor races, 2008–2012, by county, from the Secretary of State's
// old Election Results Center (apps.sos.wv.gov/elections/results), which covers 2008–2017.
// Its "State And County Totals" CSV has both the election-night ("OfficialResults" No) and the
// certified ("Yes") county rows; this takes the certified rows, and writes a file only when they add
// up to the statewide result in data/results.
// usage: node scripts/openelections/official-wv.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../..");
const WORK =
    process.env.OE_WORK ??
    path.join(process.env.TEMP ?? "/tmp", "usa-openelections");
const CACHE = path.join(WORK, "wv");
const BASE = "https://apps.sos.wv.gov/elections/results/";
const UA = "election-data-script/1.0";

// Election ids on the site, and the races to take from each.
const ELECTIONS = [
    {
        year: 2008,
        eid: 4,
        races: [
            ["senate", "U.S. Senate", false],
            ["governor", "Governor", false],
        ],
    },
    { year: 2010, eid: 6, races: [["senate", "U.S. Senate", true]] },
    { year: 2011, eid: 10, races: [["governor", "Governor", true]] },
    {
        year: 2012,
        eid: 13,
        races: [
            ["senate", "U.S. Senate", false],
            ["governor", "Governor", false],
        ],
    },
];

/** A CSV line's fields (quoted fields may hold commas and doubled quotes). */
function fields(line) {
    const out = [];
    let cur = "",
        q = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (q) {
            if (ch === '"' && line[i + 1] === '"') ((cur += '"'), i++);
            else if (ch === '"') q = false;
            else cur += ch;
        } else if (ch === '"') q = true;
        else if (ch === ",") (out.push(cur), (cur = ""));
        else cur += ch;
    }
    out.push(cur);
    return out;
}

async function csv(eid) {
    fs.mkdirSync(CACHE, { recursive: true });
    const file = path.join(CACHE, `totals-${eid}.csv`);
    if (!fs.existsSync(file)) {
        const res = await fetch(
            `${BASE}readfile.aspx?eid=${eid}&type=StateCountyTotals&format=csv`,
            {
                headers: { "User-Agent": UA },
            },
        );
        if (!res.ok) throw new Error(`eid ${eid}: HTTP ${res.status}`);
        fs.writeFileSync(file, await res.text());
        await new Promise((r) => setTimeout(r, 1000));
    }
    const [head, ...lines] = fs
        .readFileSync(file, "utf8")
        .trim()
        .split(/\r?\n/);
    const cols = fields(head);
    return lines.map((l) =>
        Object.fromEntries(fields(l).map((v, i) => [cols[i], v])),
    );
}

const norm = (s) =>
    s
        .toLowerCase()
        .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, "")
        .replace(/[^a-z ]/g, "")
        .replace(/\s+/g, " ")
        .trim();
const surname = (s) => norm(s).split(" ").at(-1);

const shapes = JSON.parse(
    fs.readFileSync(
        path.join(REPO, "public/data/shapes/counties/WV.json"),
        "utf8",
    ),
).counties;
const codeOf = Object.fromEntries(
    Object.entries(shapes).map(([c, s]) => [
        s.name.replace(/ County$/, "").toLowerCase(),
        c,
    ]),
);

let failed = false;
for (const { year, eid, races } of ELECTIONS) {
    const rows = await csv(eid);
    const results = JSON.parse(
        fs.readFileSync(path.join(REPO, `data/results/${year}.json`), "utf8"),
    );
    for (const [office, label, special] of races) {
        const race = results[office].races.find(
            (r) => r.stateCode === "WV" && !!r.special === special,
        );
        const mine = rows.filter(
            (r) =>
                r.Type === "County" &&
                r.OfficialResults === "Yes" &&
                r.OfficeDescription === label,
        );
        const names = [...new Set(mine.map((r) => r.Name))];
        // Each site candidate's statewide candidate, by surname (and first name when surnames repeat).
        const candOf = {};
        for (const n of names) {
            const hits = race.candidates.filter(
                (c) =>
                    surname(c.name) === surname(n) ||
                    norm(n).split(" ").includes(surname(c.name)),
            );
            const c =
                hits.length > 1
                    ? hits.find((c) =>
                          norm(n).startsWith(norm(c.name).split(" ")[0]),
                      )
                    : hits[0];
            if (!c) throw new Error(`${year} ${office}: no candidate for ${n}`);
            candOf[n] = c;
        }
        const candidates = race.candidates.filter((c) =>
            Object.values(candOf).includes(c),
        );
        const counties = {};
        for (const r of mine) {
            const code = codeOf[r.CountyName.toLowerCase()];
            if (!code) throw new Error(`no county ${r.CountyName}`);
            counties[code] ??= { votes: candidates.map(() => 0), total: 0 };
            counties[code].votes[candidates.indexOf(candOf[r.Name])] +=
                +r.Votes;
        }
        for (const c of Object.values(counties))
            c.total = c.votes.reduce((a, b) => a + b, 0);
        let ok = Object.keys(counties).length === Object.keys(shapes).length;
        if (!ok)
            console.log(
                `${year} ${office}: ${Object.keys(counties).length} counties`,
            );
        candidates.forEach((c, i) => {
            const s = Object.values(counties).reduce(
                (a, r) => a + r.votes[i],
                0,
            );
            if (s !== c.votes)
                ((ok = false),
                    console.log(
                        `${year} ${office} ${c.name}: counties ${s}, statewide ${c.votes}`,
                    ));
        });
        const left = race.candidates.filter((c) => !candidates.includes(c));
        if (left.length)
            ((ok = false),
                console.log(
                    `${year} ${office}: not on the site: ${left.map((c) => c.name).join(", ")}`,
                ));
        const name = `${year}-${office}-WV${special ? "-special" : ""}`;
        if (!ok) {
            failed = true;
            console.log(`${name}: not written`);
            continue;
        }
        const url = `${BASE}download.aspx?year=${year}&eid=${eid}`;
        const out = {
            source: {
                name: "West Virginia Secretary of State",
                title: `${rows.find((r) => r.Description)?.Description.replace(/ (\d{4})$/, ", $1")}: ${label}, by county`,
                url,
                license: "public record",
                licenseUrl: url,
                revisionId: null,
                credit: null,
                updatedAt: null,
            },
            shapes: "WV",
            note: null,
            candidates: candidates.map((c) => ({
                name: c.name,
                party: c.party,
            })),
            counties: Object.fromEntries(
                Object.entries(counties).sort(([a], [b]) => a.localeCompare(b)),
            ),
        };
        fs.writeFileSync(
            path.join(HERE, "official", `${name}.json`),
            JSON.stringify(out, null, 4) + "\n",
        );
        console.log(
            `${name}: written, ${Object.keys(counties).length} counties`,
        );
    }
}
if (failed) process.exit(1);
