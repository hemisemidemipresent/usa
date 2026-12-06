// County (or town) results from states' official result PDFs, for races whose OpenElections or Wikipedia
// figures are incomplete. Writes official/{year}-{office}-{ST}.json, which build.mjs uses in place
// of any other source. Needs pdftotext (poppler).
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { REPO, WORK, USER_AGENT } from "./paths.mjs";

/**
 * Each race: the PDF, the line (or consecutive lines) its table starts after, the line it ends at,
 * and its columns in order, named as in the statewide result (null for a column that is not a
 * candidate's, such as write-ins; a candidate on several party lines names several columns). `total` is "last" when the table's last column is the county total; otherwise the
 * total is the sum of all the columns.
 */
const RACES = [
    {
        key: "2014/senate-AR",
        source: "Arkansas Secretary of State",
        title: "2014 General Election, official results",
        url: "https://www.sos.arkansas.gov/uploads/elections/2014_GE.pdf",
        start: "U.S. Senate",
        stop: /^Totals/,
        columns: [
            "Tom Cotton",
            "Mark Pryor",
            "Mark Swaney",
            "Nathan LaFrance",
            null,
        ],
        total: "last",
    },
    {
        key: "2014/governor-AR",
        source: "Arkansas Secretary of State",
        title: "2014 General Election, official results",
        url: "https://www.sos.arkansas.gov/uploads/elections/2014_GE.pdf",
        start: "Governor",
        stop: /^Totals/,
        columns: ["Asa Hutchinson", "Mike Ross", "Josh Drake", "Frank Gilbert"],
        total: "last",
    },
    {
        key: "2014/senate-KY",
        source: "Kentucky State Board of Elections",
        title: "2014 General Election results",
        url: "https://elect.ky.gov/SiteCollectionDocuments/Election%20Results/2010-2019/2014/2014%20General%20Election%20Results.pdf",
        start: "United States Senator",
        stop: /^Total Votes/,
        columns: [
            "Mitch McConnell",
            "Alison Lundergan Grimes",
            "David M. Patterson",
            null,
            null,
            null,
            null,
        ],
        total: "sum",
    },
];

const dl = path.join(WORK, "official-pdf");
fs.mkdirSync(dl, { recursive: true });
const norm = (s) =>
    s
        .toLowerCase()
        .replace(/ county$/, "")
        .replace(/[^a-z]/g, "");
const outDir = path.join(import.meta.dirname, "official");
fs.mkdirSync(outDir, { recursive: true });

for (const r of RACES) {
    const [year, rest] = r.key.split("/");
    const [office, ST] = rest.split("-");
    const file = path.join(dl, `${r.key.replace("/", "-")}.pdf`);
    if (!fs.existsSync(file))
        execFileSync("curl", [
            "-sf",
            "-m",
            "180",
            "-A",
            USER_AGENT,
            "-o",
            file,
            r.url,
        ]);
    const lines = execFileSync("pdftotext", ["-raw", file, "-"])
        .toString()
        .split(/\r?\n/)
        .map((l) => l.trim());

    const shapes = JSON.parse(
        fs.readFileSync(
            `${REPO}/public/data/shapes/counties/${ST}.json`,
            "utf8",
        ),
    ).counties;
    const codeOf = Object.fromEntries(
        Object.entries(shapes).map(([code, s]) => [norm(s.name), code]),
    );
    const race = JSON.parse(
        fs.readFileSync(`${REPO}/data/results/${year}.json`, "utf8"),
    )[office].races.find((x) => x.stateCode === ST && !x.special);
    const candidates = [...new Set(r.columns.filter(Boolean))].map((name) => {
        const c = race.candidates.find((x) => x.name === name);
        if (!c) throw new Error(`${r.key}: no candidate ${name}`);
        return c;
    });

    const counties = {};
    let totals = null;
    const starts = [r.start].flat();
    const first = lines.findIndex((l, i) =>
        starts.every((s, k) => lines[i + k] === s),
    );
    if (first < 0) throw new Error(`${r.key}: no table`);
    for (let i = first + starts.length; i < lines.length; i++) {
        const l = lines[i];
        if (r.stop.test(l)) {
            totals = l.split(/\s+/).filter((x) => /^[\d,]+$/.test(x));
            break;
        }
        const m = l.match(/^([A-Z][A-Za-z.' ]*?[a-z.])\s+((?:[\d,]+\s*)+)$/);
        if (!m) continue;
        const nums = m[2]
            .trim()
            .split(/\s+/)
            .map((x) => +x.replace(/,/g, ""));
        const width = r.columns.length + (r.total === "last" ? 1 : 0);
        if (nums.length !== width) continue;
        const code = codeOf[norm(r.aliases?.[m[1]] ?? m[1])];
        if (!code) throw new Error(`${r.key}: no county ${m[1]}`);
        counties[code] = {
            votes: candidates.map((c) =>
                r.columns.reduce(
                    (s, n, k) => (n === c.name ? s + nums[k] : s),
                    0,
                ),
            ),
            total:
                r.total === "last"
                    ? nums.at(-1)
                    : nums.reduce((s, v) => s + v, 0),
        };
    }
    const missing = Object.keys(shapes).filter((c) => !counties[c]);
    if (missing.length) throw new Error(`${r.key}: missing ${missing}`);
    const sums = candidates.map((c, i) =>
        Object.values(counties).reduce((s, row) => s + row.votes[i], 0),
    );
    const off = candidates.filter((c, i) => sums[i] !== c.votes);
    if (off.length)
        throw new Error(
            `${r.key}: counties do not add up to the statewide result for ${off.map((c) => c.name)}`,
        );
    fs.writeFileSync(
        `${outDir}/${year}-${office}-${ST}.json`,
        JSON.stringify(
            {
                source: {
                    name: r.source,
                    title: r.title,
                    url: r.url,
                    license: "public record",
                    licenseUrl: r.url,
                    revisionId: null,
                    credit: null,
                    updatedAt: null,
                },
                shapes: ST,
                note: r.note ?? null,
                candidates: candidates.map((c) => ({
                    name: c.name,
                    party: c.party,
                })),
                counties,
            },
            null,
            1,
        ) + "\n",
    );
    console.log(
        r.key,
        Object.keys(counties).length,
        "counties; add up to the statewide result",
    );
}
