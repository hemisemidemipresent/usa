// Parse OpenElections CSVs for one or more states: keep U.S. Senate and governor rows, total by county.
// usage: node scripts/openelections/parse.mjs [st ...]   (reads raw/, writes agg/{st}.json)
import fs from "fs";
import path from "path";
import { WORK } from "./paths.mjs";

const rawRoot = path.join(WORK, "raw"),
    outDir = path.join(WORK, "agg");
const only = process.argv.slice(2).map((s) => s.toLowerCase());
fs.mkdirSync(outDir, { recursive: true });

export function parseCsv(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const rows = [];
    let row = [],
        field = "",
        q = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (q) {
            if (c === '"') {
                if (text[i + 1] === '"') {
                    field += '"';
                    i++;
                } else q = false;
            } else field += c;
        } else if (c === '"' && field === "") q = true;
        else if (c === ",") {
            row.push(field);
            field = "";
        } else if (c === "\n" || c === "\r") {
            if (c === "\r" && text[i + 1] === "\n") i++;
            row.push(field);
            field = "";
            if (row.length > 1 || row[0] !== "") rows.push(row);
            row = [];
        } else field += c;
    }
    if (field !== "" || row.length) {
        row.push(field);
        rows.push(row);
    }
    return rows;
}

const norm = (s) => (s ?? "").trim();
function classifyOffice(officeRaw, districtRaw) {
    const o = officeRaw.toLowerCase().replace(/\s+/g, " ").trim();
    const d = (districtRaw ?? "").toLowerCase();
    if (!o) return null;
    if (
        /lieutenant|lt\.? gov|lt gov|lieut|state sen|school|board|council|executive council/.test(
            o,
        ) &&
        !/^governor ?(and|&|\/)/.test(o)
    )
        return null;
    let office = null;
    if (
        /^(the )?(u\.? ?s\.?|us|united states|federal)\.? ?(senat)/.test(o) ||
        /^senator,? (in congress|u\.?s\.?|united states)/.test(o) ||
        /^us sen\b/.test(o) ||
        /^u\.s\. senator/.test(o) ||
        /united states senator/.test(o)
    )
        office = "senate";
    // "Senate" alone, with no district, is the U.S. Senate (Nebraska, New Mexico)
    else if (
        /^senate( \(special\)| special| - special)?$/.test(o) &&
        !/\d/.test(d)
    )
        office = "senate";
    else if (
        /^(governor|gov\.?)(\b|$)/.test(o) ||
        /^governor ?(and|&|\/)/.test(o) ||
        /^gov\/lt/.test(o) ||
        /^governor\s*-/.test(o)
    )
        office = "governor";
    if (!office) return null;
    const special =
        /special|unexpired|short term|vacancy|class (i|ii|iii)\b.*unexp/.test(
            o + " " + d,
        );
    return { office, special };
}

const PSEUDO =
    /^(total|totals|total votes?( cast)?|ballots? cast|over ?votes?|under ?votes?|overvote|undervote|blank( votes?)?|blanks|registered( voters)?|times (cast|counted|blank|over)|.*\bturnout\b|rejected|void|spoiled|no candidate|no official candidate|exhausted|.*ballots?\b.*|voters|vote for|number of precincts|precincts|registration|.*registered.*)$/i;
const WRITEIN =
    /^(write[- ]?ins?|write-in( votes?)?|scattering|scatter|all others|others|other|wri?te-in.*|uncommitted|none of (these|the) candidates)$/i;

function pickCol(header, names) {
    for (const n of names) {
        const i = header.indexOf(n);
        if (i >= 0) return i;
    }
    return -1;
}

const states = only.length
    ? only
    : fs.readdirSync(rawRoot).filter((d) => d.length === 2);
for (const st of states) {
    const files = [];
    (function walk(dir) {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) walk(p);
            else if (/\.csv$/i.test(e.name)) files.push(p);
        }
    })(path.join(rawRoot, st));
    const out = [];
    const problems = [];
    for (const file of files.sort()) {
        const base = path.basename(file).toLowerCase();
        const date = base.slice(0, 8);
        let text;
        try {
            text = fs.readFileSync(file, "utf8");
        } catch {
            continue;
        }
        if (!text.length) {
            problems.push(`${base}: empty`);
            continue;
        }
        const rows = parseCsv(text);
        if (rows.length < 2) continue;
        const header = rows[0].map((h) =>
            h.trim().toLowerCase().replace(/^"|"$/g, ""),
        );
        const ci = pickCol(header, [
            "county",
            "parish",
            "county_name",
            "countyname",
            "county name",
            "jurisdiction",
        ]);
        const ti = pickCol(header, [
            "town",
            "city/town",
            "municipality",
            "city",
            "town/city",
            "township",
        ]);
        const oi = pickCol(header, [
            "office",
            "race",
            "contest",
            "office_name",
            "contest_name",
        ]);
        const di = pickCol(header, ["district"]);
        const pi = pickCol(header, ["party", "party_name"]);
        const ni = pickCol(header, [
            "candidate",
            "candidate_name",
            "name",
            "candidate name",
            "choice",
        ]);
        const vi = pickCol(header, [
            "votes",
            "total_votes",
            "total votes",
            "vote",
            "total",
            "count",
            "votes_total",
        ]);
        const pri = pickCol(header, [
            "precinct",
            "precinct_name",
            "ward",
            "precinct name",
            "election_district",
            "precinct_code",
            "pct",
        ]);
        // No votes column: add up the vote-type columns (Georgia: election day, advance, absentee, provisional).
        const modeCols =
            vi >= 0
                ? []
                : header
                      .map((h, i) => [h, i])
                      .filter(
                          ([h]) =>
                              /(_votes$|^election_day|^early|^absentee|^provisional|^advance|^mail)/.test(
                                  h,
                              ) && !/total|registered|ballots/.test(h),
                      )
                      .map(([, i]) => i);
        if (oi < 0 || ni < 0 || (vi < 0 && !modeCols.length)) {
            problems.push(`${base}: unrecognised header ${header.join("|")}`);
            continue;
        }
        const fileCounty = (() => {
            const segs = base
                .replace(/\.csv$/, "")
                .split("__")
                .slice(2)
                .filter(
                    (s) =>
                        !/^(general|special|runoff|general_runoff|precinct|county|statewide|raw|ward|town)$/.test(
                            s,
                        ),
                );
            return segs.length
                ? segs[segs.length - 1].replace(/_/g, " ")
                : null;
        })();
        const isPrecinct =
            /precinct|ward|town/.test(base) ||
            (pri >= 0 && ci >= 0 && !/county/.test(base));
        // Subtotal rows ("Total", "County Totals", "City of Buffalo Total", "Cumulative"), but not
        // absentee or early-vote rows, which hold votes found nowhere else.
        const isTotal = (s) => {
            const v = norm(s).replace(/^"|"$/g, "");
            return (
                /\b(sub-?)?totals?\b|cumulative|accumulated/i.test(v) &&
                !/absentee|provisional|early|mail|uocava|military|overseas|affidavit|federal|one stop|curbside/i.test(
                    v,
                )
            );
        };
        // Drop precinct-column total rows only when the file also has real precinct rows.
        const hasPrecincts =
            pri >= 0 &&
            rows.some(
                (row, i) => i > 0 && norm(row[pri]) && !isTotal(row[pri]),
            );
        // A county's total as a "precinct" named after the county ("ALAMEDA CA"): dropped
        // when the county also has real precincts, so a one-precinct county keeps its votes.
        const plainKey = (s) =>
            norm(s)
                .toLowerCase()
                .replace(/[^a-z0-9]/g, "");
        const countyOf = (row) =>
            (ci >= 0 ? norm(row[ci]) : "") || fileCounty || "";
        const isCountyRow = (row) => {
            if (pri < 0) return false;
            const p = plainKey(row[pri]),
                c = plainKey(countyOf(row));
            // Only with the state code after it: many states have real precincts named after their county.
            return !!c && (p === c + st || p === c + "county" + st);
        };
        // California's county files end with roll-ups of the same votes by jurisdiction.
        const CA_ROLLUP =
            /^(california|(congressional|senate|assembly|supervisorial|board of equalization|state senate|judicial|school|water|fire|community college|county supervisor)( district)?\b.*|(city|town) of .*|unin?c?orporated.*|.*\bdistrict \d+)$/i;
        const isRollup = (row) =>
            st === "ca" && pri >= 0 && CA_ROLLUP.test(norm(row[pri]));
        const countiesWithPrecincts = new Set();
        for (let r = 1; r < rows.length; r++)
            if (
                pri >= 0 &&
                norm(rows[r][pri]) &&
                !isCountyRow(rows[r]) &&
                !isTotal(rows[r][pri])
            )
                countiesWithPrecincts.add(countyOf(rows[r]));
        const races = {};
        let used = 0;
        for (let r = 1; r < rows.length; r++) {
            const row = rows[r];
            const cls = classifyOffice(norm(row[oi]), di >= 0 ? row[di] : "");
            if (!cls) continue;
            let cand = norm(row[ni]).replace(/\s+/g, " ");
            if (!cand || PSEUDO.test(cand)) continue;
            const num = (x) =>
                Number(String(x ?? "").replace(/[, ]/g, "") || 0);
            const v =
                vi >= 0
                    ? Number(String(row[vi]).replace(/[, ]/g, ""))
                    : modeCols.reduce((s, i) => s + num(row[i]), 0);
            if (!Number.isFinite(v)) continue;
            let county = ci >= 0 ? norm(row[ci]) : "";
            if (!county && fileCounty) county = fileCounty;
            if (st === "ak") {
                // Alaska's areas are state house districts: the precinct code starts with the district.
                const p = pri >= 0 ? norm(row[pri]) : "";
                const m =
                    p.match(/^(\d{1,2})-/) ??
                    p.match(/^(?:district|hd)\s*(\d{1,2})\b/i);
                county = m ? String(Number(m[1])) : "?";
            }
            const town = ti >= 0 ? norm(row[ti]) : "";
            if (town && isTotal(town)) continue;
            if (hasPrecincts && isTotal(row[pri])) continue;
            if (isCountyRow(row) && countiesWithPrecincts.has(countyOf(row)))
                continue;
            if (isRollup(row) && countiesWithPrecincts.has(countyOf(row)))
                continue;
            const key = `${cls.office}${cls.special ? "-special" : ""}|${norm(row[oi])}`;
            const race = (races[key] ??= {
                office: cls.office,
                special: cls.special,
                officeName: norm(row[oi]),
                counties: {},
                towns: {},
            });
            const party = pi >= 0 ? norm(row[pi]) : "";
            const add = (bucket, place) => {
                const c = (bucket[place] ??= {});
                const e = (c[cand] ??= { parties: [], votes: 0 });
                e.votes += v;
                if (party && !e.parties.includes(party)) e.parties.push(party);
            };
            add(race.counties, county || "?");
            if (town) add(race.towns, `${county}|${town}`);
            used++;
        }
        if (used)
            out.push({
                file: path
                    .relative(path.join(rawRoot, st), file)
                    .replace(/\\/g, "/"),
                date,
                precinct: isPrecinct,
                races: Object.values(races),
            });
    }
    fs.writeFileSync(
        path.join(outDir, `${st}.json`),
        JSON.stringify({ files: out, problems }),
    );
    console.log(
        st,
        "files with races:",
        out.length,
        "problems:",
        problems.length,
    );
}
