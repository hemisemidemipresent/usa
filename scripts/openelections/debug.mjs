// Each OpenElections source's tallies for races, against the statewide result.
// usage: node scripts/openelections/debug.mjs 2018/senate-CA [...]
import fs from "fs";
process.argv.push("--quiet");
const { sources, tally, agg, newYears } = await import("./build.mjs");
import { REPO } from "./paths.mjs";
for (const k of process.argv.slice(2).filter((a) => a.includes("/"))) {
    const [y, rest] = k.split("/");
    const [office, ST, sp] = rest.split("-");
    const R =
        +y >= 2016
            ? JSON.parse(fs.readFileSync(`${REPO}/data/results/${y}.json`))
            : newYears[+y];
    const race = R[office].races.find(
        (r) => r.stateCode === ST && r.special === !!sp,
    );
    console.log(
        "=====",
        k,
        race.candidates
            .slice(0, 3)
            .map((c) => `${c.name} ${c.votes}`)
            .join("; "),
    );
    const st = ST.toLowerCase();
    const dates = [...new Set(agg(st).files.map((f) => f.date))].filter((d) =>
        d.startsWith(y),
    );
    for (const src of sources(st, ST, dates)) {
        const t = tally(src, ST, office, race.special);
        if (!t) continue;
        const tot = {};
        for (const a of Object.values(t.areas))
            for (const [n, v] of Object.entries(a)) tot[n] = (tot[n] || 0) + v;
        const top = Object.entries(tot)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4)
            .map(([n, v]) => `${n}=${v}`)
            .join("; ");
        const un = Object.entries(t.unplaced)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 2)
            .map(([n, v]) => `${n}=${v}`)
            .join("; ");
        console.log(
            ` ${src.date} ${src.files.length}f ${src.files[0].file.slice(0, 55)} areas=${Object.keys(t.areas).length} | ${top} | unplaced: ${un}`,
        );
    }
}
