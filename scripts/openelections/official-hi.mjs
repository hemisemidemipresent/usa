// County results for Hawaii's Senate and governor races, 2000 on, from the Office of Elections'
// county summary reports (elections.hawaii.gov/election-results). Writes
// official/{year}-{office}-HI.json, which build.mjs uses in place of any other source.
// Needs pdftotext (poppler).
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { REPO, WORK, USER_AGENT } from "./paths.mjs";

/** The county reports: Hawaii, Honolulu, Kauai and Maui (with Kalawao) counties. */
const COUNTIES = { coh: "15001", cch: "15003", cok: "15007", com: "15009" };
const urlOf = (y, f) =>
    y === 2024
        ? `https://files.hawaii.gov/elections/files/results/2024/General/${f}.pdf`
        : `https://files.hawaii.gov/elections/files/results/${y}/general/${f}.pdf`;
/**
 * Years whose precinct files (media.txt) show the statewide-only votes to be exactly the "Overseas"
 * precincts. 2000 has no such file, so its statewide-only votes are not named.
 */
const OVERSEAS_CONFIRMED = new Set([2004, 2006, 2010, 2012, 2014]);
const TITLE =
    /^(U\.?\s?S\.? SENATOR( VACANCY)?|Governor( and Lieutenant Governor|\/Lt Governor)?)\b/i;

const dl = path.join(WORK, "hawaii");
fs.mkdirSync(dl, { recursive: true });
function pdfLines(y, f) {
    const file = path.join(dl, `${y}-${f}.pdf`);
    if (!fs.existsSync(file))
        execFileSync("curl", [
            "-sf",
            "-m",
            "120",
            "-A",
            USER_AGENT,
            "-o",
            file,
            urlOf(y, f),
        ]);
    return execFileSync("pdftotext", ["-raw", file, "-"])
        .toString()
        .split(/\r?\n/);
}

/** Each Senate/governor contest in a report: votes by candidate surname, upper case. */
function contests(y, lines) {
    const out = {};
    for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(TITLE);
        if (!m) continue;
        const office = /gov/i.test(m[0])
            ? "governor"
            : /vacancy/i.test(m[0])
              ? "senate-special"
              : "senate";
        const res = {};
        if (y === 2002) {
            // "LINGLE/AIONA (R) 197,009 51.1%", in columns beside other contests.
            for (const l of lines.slice(i, i + 12))
                for (const c of l.matchAll(
                    /([A-Z][A-Z'-]+)\/[A-Z'-]+ \([A-Z]+\) ([\d,]+) \d/g,
                ))
                    res[c[1]] = +c[2].replace(/,/g, "");
        } else {
            // Names ("(D) INOUYE, Daniel K.") and votes ("313,629 72.7%") come in the same order,
            // though not always on the same line.
            const block = [];
            for (let j = i + 1; j < lines.length && j < i + 40; j++) {
                block.push(lines[j]);
                if (/over votes/i.test(lines[j])) break;
            }
            const text = block.join("\n");
            const names = [
                ...text.matchAll(/\(([A-Z]{1,2}) ?\)\s*([A-Z][A-Za-z'-]+)/g),
            ].map((x) => x[2].toUpperCase());
            const votes = [
                ...text.matchAll(/(?<![\d.])([\d,]+) (\d{1,3}\.\d)%?/g),
            ]
                .filter((x) => x[2] !== "100.0" || x[1].includes(","))
                .map((x) => +x[1].replace(/,/g, ""));
            names.forEach((n, k) => (res[n] = votes[k]));
        }
        out[office] = res;
    }
    return out;
}

const surname = (n) =>
    n
        .replace(/,?\s+(jr|sr|ii|iii|iv)\.?$/i, "")
        .trim()
        .split(/\s+/)
        .at(-1)
        .normalize("NFD")
        .replace(/[^a-z]/gi, "")
        .toUpperCase();

const outDir = path.join(import.meta.dirname, "official");
fs.mkdirSync(outDir, { recursive: true });
for (let y = 2000; y <= 2024; y += 2) {
    const resultsFile = `${REPO}/data/results/${y}.json`;
    if (!fs.existsSync(resultsFile)) continue;
    const results = JSON.parse(fs.readFileSync(resultsFile, "utf8"));
    const races = ["senate", "governor"].flatMap((office) =>
        (results[office]?.races ?? [])
            .filter((r) => r.stateCode === "HI" && r.candidates.length)
            .map((r) => ({
                race: r,
                key: r.special ? `${office}-special` : office,
                office,
            })),
    );
    if (!races.length) continue;
    const reports = Object.fromEntries(
        [...Object.keys(COUNTIES), "histatewide"].map((f) => [
            f,
            contests(y, pdfLines(y, f)),
        ]),
    );
    for (const { race, key } of races) {
        const candidates = race.candidates.filter(
            (c) => !["Oth", "WI"].includes(c.party),
        );
        const counties = {};
        for (const [f, code] of Object.entries(COUNTIES)) {
            const res = reports[f][key];
            if (!res) throw new Error(`${y} ${key}: not in ${f}.pdf`);
            const votes = candidates.map((c) => res[surname(c.name)]);
            if (votes.some((v) => v == null))
                throw new Error(
                    `${y} ${key} ${f}: no ${candidates.filter((c, i) => votes[i] == null).map((c) => c.name)}`,
                );
            counties[code] = {
                votes,
                total: Object.values(res).reduce((s, v) => s + v, 0),
            };
        }
        // Overseas ballots for federal offices are reported only statewide.
        const statewide = reports.histatewide[key];
        const left = candidates
            .map((c, i) => ({
                name: c.name,
                n:
                    statewide[surname(c.name)] -
                    Object.values(counties).reduce((s, r) => s + r.votes[i], 0),
            }))
            .filter((x) => x.n);
        if (left.some((x) => x.n < 0))
            throw new Error(
                `${y} ${key}: counties add up to more than statewide`,
            );
        const file = {
            source: {
                name: "Hawaii Office of Elections",
                title: `${y} General Election, county summary reports`,
                url: "https://elections.hawaii.gov/election-results/",
                license: "public record",
                licenseUrl: "https://elections.hawaii.gov/election-results/",
                revisionId: null,
                credit: null,
                updatedAt: null,
            },
            shapes: "HI",
            note: left.length
                ? `${OVERSEAS_CONFIRMED.has(y) ? "Overseas ballots for federal offices, which Hawaii reports only statewide," : "Votes that Hawaii reports only statewide"} are not in the county figures (${left.map((x) => `${x.name} ${x.n.toLocaleString("en-US")}`).join(", ")}). Kalawao County is counted with Maui County.`
                : "Kalawao County is counted with Maui County.",
            candidates: candidates.map((c) => ({
                name: c.name,
                party: c.party,
            })),
            counties,
        };
        const office = race.special ? `${key.replace("-special", "")}` : key;
        fs.writeFileSync(
            `${outDir}/${y}-${office}-HI${race.special ? "-special" : ""}.json`,
            JSON.stringify(file, null, 1) + "\n",
        );
        console.log(
            `${y} ${key}:`,
            left.length
                ? `statewide-only ${left.map((x) => `${x.name} ${x.n}`).join(", ")}`
                : "counties add up to the statewide result",
        );
    }
}
