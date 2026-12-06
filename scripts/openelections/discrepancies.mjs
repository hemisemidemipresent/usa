// Senate and governor races whose county results do not add up to the statewide result.
// usage: node scripts/openelections/discrepancies.mjs [--from YEAR] [--json | --markdown]
// "Total" is every vote in the county file (its counties' `total`s) against the statewide result's
// candidates added up, write-ins included.
import fs from "fs";
import { REPO } from "./paths.mjs";

const args = process.argv.slice(2);
const fromIndex = args.indexOf("--from");
const from = fromIndex >= 0 ? Number(args[fromIndex + 1]) : 0;

const pub = `${REPO}/public/data`;
const { races } = JSON.parse(
    fs.readFileSync(`${pub}/counties/index.json`, "utf8"),
);
const yearCache = {};
const yearOf = (y) =>
    (yearCache[y] ??= JSON.parse(
        fs.readFileSync(`${REPO}/data/results/${y}.json`, "utf8"),
    ));

const rows = [];
let checked = 0;
for (const key of races) {
    const [y, rest] = key.split("/");
    const m = rest.match(/^(senate|governor)-([A-Z]{2})(-special)?$/);
    if (!m || Number(y) < from) continue;
    const [, office, ST, special] = m;
    const race = yearOf(y)[office]?.races.find(
        (r) => r.stateCode === ST && r.special === !!special,
    );
    if (!race) continue;
    checked++;
    const county = JSON.parse(
        fs.readFileSync(`${pub}/counties/${key}.json`, "utf8"),
    );
    const shapes = JSON.parse(
        fs.readFileSync(`${pub}/shapes/counties/${county.shapes}.json`, "utf8"),
    ).counties;
    const sums = county.candidates.map((_, i) =>
        Object.values(county.counties).reduce(
            (s, c) => s + (c.votes[i] ?? 0),
            0,
        ),
    );
    const total = Object.values(county.counties).reduce(
        (s, c) => s + Math.max(0, c.total),
        0,
    );
    const statewideTotal = race.candidates.reduce((s, c) => s + c.votes, 0);
    // Each named candidate against the statewide figure; "Others" against everyone not named.
    const named = new Set(county.candidates.map((c) => c.name));
    const diffs = county.candidates.map((c, i) => {
        const state =
            c.name === "Others"
                ? race.candidates
                      .filter((x) => !named.has(x.name) || x.name === "Others")
                      .reduce((s, x) => s + x.votes, 0)
                : (race.candidates.find((x) => x.name === c.name)?.votes ??
                  null);
        return {
            name: c.name,
            county: sums[i],
            state,
            diff: state == null ? null : sums[i] - state,
        };
    });
    const top = diffs.filter((d) => d.name !== "Others" && d.state);
    const maxRel = Math.max(0, ...top.map((d) => Math.abs(d.diff) / d.state));
    // Kalawao County's few votes are counted with Maui's.
    const missing = Object.keys(shapes).filter(
        (c) => !county.counties[c] && c !== "15005",
    );
    const unmatched = diffs.filter((d) => d.state == null).map((d) => d.name);
    if (!top.some((d) => d.diff !== 0) && !missing.length && !unmatched.length)
        continue;
    rows.push({
        key,
        source: county.source.name,
        maxRel,
        total,
        statewideTotal,
        totalDiff: total - statewideTotal,
        missing: missing.length,
        of: Object.keys(shapes).length,
        unmatched,
        diffs: top.slice(0, 2),
        others: top.slice(2).filter((d) => d.diff),
    });
}
rows.sort((a, b) => b.maxRel - a.maxRel);

const num = (n) => n.toLocaleString("en-US");
const signed = (n) => (n > 0 ? "+" : n < 0 ? "−" : "±") + num(Math.abs(n));
const share = (diff, of) =>
    of && diff
        ? ` (${diff > 0 ? "+" : "−"}${Math.abs((diff / of) * 100).toFixed(2)}%)`
        : "";
const notes = (r) =>
    [
        r.missing ? `${r.missing} of ${r.of} areas missing` : "",
        r.unmatched.length
            ? `not in the statewide result: ${r.unmatched.join(", ")}`
            : "",
        r.others.map((d) => `${d.name} ${signed(d.diff)}`).join(", "),
    ]
        .filter(Boolean)
        .join("; ");

if (args.includes("--json")) console.log(JSON.stringify(rows, null, 1));
else if (args.includes("--markdown")) {
    const groups = {};
    for (const r of rows) (groups[r.source] ??= []).push(r);
    for (const [source, list] of Object.entries(groups).sort(
        (a, b) => b[1].length - a[1].length,
    )) {
        console.log(`\n**${source} (${list.length})**\n`);
        console.log(
            "| Race | Top two: county sum minus statewide | Total votes: county / statewide | Other differences |",
        );
        console.log("|---|---|---|---|");
        for (const r of list)
            console.log(
                `| ${r.key.replace("/", " ")} | ${r.diffs.map((d) => `${d.name} ${signed(d.diff)}${share(d.diff, d.state)}`).join("; ")} | ${num(r.total)} / ${num(r.statewideTotal)} (${signed(r.totalDiff)}${share(r.totalDiff, r.statewideTotal)}) | ${notes(r)} |`,
            );
    }
    console.log(`\n${rows.length} of ${checked} races differ.`);
} else {
    for (const r of rows)
        console.log(
            [
                r.key,
                r.source,
                r.diffs.map((d) => `${d.name} ${signed(d.diff)}`).join(", "),
                `total ${num(r.total)} / ${num(r.statewideTotal)} (${signed(r.totalDiff)})`,
                notes(r),
            ].join(" | "),
        );
    console.log(rows.length, "of", checked, "races differ");
}
