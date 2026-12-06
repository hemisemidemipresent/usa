// County results for Florida's Senate and governor races, 1994 on, from the Division of Elections'
// results site (results.elections.myflorida.com): each race's report by county. A race's total is
// all of its candidates' votes, write-ins included. Writes official/{year}-{office}-FL.json, which
// build.mjs uses in place of any other source, for each race whose counties add up to the statewide
// result; reports the others.
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { REPO, WORK, USER_AGENT } from "./paths.mjs";

const SITE = "https://results.elections.myflorida.com";
const RACES = {
    senate: {
        code: "USS",
        years: [1994, 1998, 2000, 2004, 2006, 2010, 2012, 2016, 2018, 2024],
    },
    governor: {
        code: "GOV",
        years: [1994, 1998, 2002, 2006, 2010, 2014, 2018, 2022],
    },
};

/** The general election: the Tuesday after the first Monday in November. */
function electionDate(y) {
    const firstMonday =
        1 + ((8 - new Date(Date.UTC(y, 10, 1)).getUTCDay()) % 7);
    return `11/${firstMonday + 1}/${y}`;
}

const dir = path.join(WORK, "florida");
fs.mkdirSync(dir, { recursive: true });
function report(y, code) {
    const file = path.join(dir, `${y}-${code}.html`);
    const url = `${SITE}/DetailRpt.Asp?ELECTIONDATE=${electionDate(y)}&RACE=${code}&PARTY=&DIST=&GRP=&DATAMODE=`;
    if (!fs.existsSync(file))
        execFileSync("curl", [
            "-sfL",
            "-m",
            "120",
            "-A",
            USER_AGENT,
            "-o",
            file,
            url,
        ]);
    return { url, html: fs.readFileSync(file, "latin1") };
}

/** The report's table: candidate names (each followed by "(PARTY)") and each county's votes. */
function table(html) {
    const lines = html
        .replace(/<script[\s\S]*?<\/script>/gi, "")
        .replace(/<(br|tr|\/tr|p|div|td|th)[^>]*>/gi, "\n")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/[ \t]+/g, " ")
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
    let i = lines.indexOf("County") + 1;
    if (!i) throw new Error("no County column");
    const names = [];
    while (lines[i + 1] && /^\(.+\)$/.test(lines[i + 1])) {
        names.push(lines[i]);
        i += 2;
    }
    const rows = {};
    while (i < lines.length && /^[A-Z][A-Za-z.\- ]+$/.test(lines[i])) {
        const v = lines
            .slice(i + 1, i + 1 + names.length)
            .map((x) => +x.replace(/,/g, ""));
        if (v.length < names.length || v.some(Number.isNaN)) break;
        if (!/^(sub )?total$/i.test(lines[i])) rows[lines[i]] = v;
        i += 1 + names.length;
    }
    return { names, rows };
}

const norm = (s) =>
    s
        .toLowerCase()
        .replace(/ county$/, "")
        .replace(/^st\.? /, "saint ")
        .replace(/[^a-z]/g, "");
const shapes = JSON.parse(
    fs.readFileSync(`${REPO}/public/data/shapes/counties/FL.json`, "utf8"),
).counties;
const codeOf = Object.fromEntries(
    Object.entries(shapes).map(([code, s]) => [norm(s.name), code]),
);
codeOf[norm("DeSoto")] ??= codeOf[norm("De Soto")];
codeOf[norm("Dade")] ??= codeOf[norm("Miami-Dade")];
// Names the reports shorten.
const ALIASES = { '"Nikki O."': "Nikki Oldaker" };
const surname = (n) =>
    (ALIASES[n] ?? n)
        .replace(/\s*\/.*$/, "") // older reports name tickets "Chiles / MacKay"
        .replace(/,?\s+(jr|sr|ii|iii|iv)\.?$/i, "")
        .trim()
        .split(/\s+/)
        .at(-1)
        .normalize("NFD")
        .replace(/[^a-z]/gi, "")
        .toLowerCase();

const outDir = path.join(import.meta.dirname, "official");
fs.mkdirSync(outDir, { recursive: true });
for (const [office, { code, years }] of Object.entries(RACES))
    for (const y of years) {
        const key = `${y}/${office}`;
        const race = JSON.parse(
            fs.readFileSync(`${REPO}/data/results/${y}.json`, "utf8"),
        )[office].races.find((r) => r.stateCode === "FL" && !r.special);
        const { url, html } = report(y, code);
        const { names, rows } = table(html);
        const candidates = race.candidates
            .filter((c) => c.party !== "Oth")
            .map((c) => ({
                ...c,
                col: names.findIndex((n) => surname(n) === surname(c.name)),
            }));
        const unmatched = candidates.filter((c) => c.col < 0);
        if (unmatched.length) {
            console.log(
                `${key}: not written: no column for ${unmatched.map((c) => c.name)} (site: ${names.join(", ")})`,
            );
            continue;
        }
        const counties = {};
        // Rows that are not counties, such as 1994's "Fed Abs" (federal absentee ballots), are
        // reported only statewide: they go in the note.
        const elsewhere = {};
        for (const [name, v] of Object.entries(rows)) {
            const c = codeOf[norm(name)];
            if (!c) {
                elsewhere[name] = candidates.map((x) => v[x.col]);
                continue;
            }
            counties[c] = {
                votes: candidates.map((x) => v[x.col]),
                total: v.reduce((s, n) => s + n, 0),
            };
        }
        const missing = Object.keys(shapes).filter((c) => !counties[c]);
        const off = candidates
            .map((c, i) => ({
                c,
                d:
                    Object.values(counties).reduce(
                        (s, r) => s + r.votes[i],
                        0,
                    ) +
                    Object.values(elsewhere).reduce((s, v) => s + v[i], 0) -
                    c.votes,
            }))
            .filter((x) => x.d);
        if (missing.length || off.length) {
            console.log(
                `${key}: not written:`,
                missing.length ? `${missing.length} counties missing;` : "",
                off
                    .map((x) => `${x.c.name} ${x.d > 0 ? "+" : ""}${x.d}`)
                    .join(", "),
            );
            continue;
        }
        fs.writeFileSync(
            `${outDir}/${y}-${office}-FL.json`,
            JSON.stringify(
                {
                    source: {
                        name: "Florida Division of Elections",
                        title: `${y} General Election, official results: ${office === "senate" ? "United States Senator" : "Governor"}`,
                        url,
                        license: "public record",
                        licenseUrl: url,
                        revisionId: null,
                        credit: null,
                        updatedAt: null,
                    },
                    shapes: "FL",
                    note: Object.keys(elsewhere).length
                        ? `Votes that Florida reports only statewide (${Object.keys(
                              elsewhere,
                          )
                              .map((n) =>
                                  /^fed abs/i.test(n)
                                      ? "federal absentee ballots"
                                      : n,
                              )
                              .join(
                                  ", ",
                              )}) are not in the county figures (${candidates
                              .map((c, i) => ({
                                  c,
                                  n: Object.values(elsewhere).reduce(
                                      (s, v) => s + v[i],
                                      0,
                                  ),
                              }))
                              .filter((x) => x.n)
                              .map(
                                  (x) =>
                                      `${x.c.name} ${x.n.toLocaleString("en-US")}`,
                              )
                              .join(", ")}).`
                        : null,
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
        console.log(`${key}: counties add up to the statewide result`);
    }
