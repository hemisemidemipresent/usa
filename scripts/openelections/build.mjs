// Build county results (all years) from OpenElections, and statewide Senate/governor results for
// 1994–2015 from Wikipedia. usage: node build.mjs [--write]
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { resolvePlace, TOWN_STATES } from "./places.mjs";
import { shapesFor, REPO } from "./counties.mjs";

const WRITE = process.argv.includes("--write");
import { WORK as S, FORKS as REPOS, repoOf, refOf } from "./paths.mjs";
const FIRST_NEW = 1994,
    LAST_NEW = 2015;

const STATES = JSON.parse(
    fs.readFileSync(`${REPO}/data/meta/states.json`, "utf8"),
).states;
const NAME = Object.fromEntries(STATES.map((s) => [s.code, s.name]));
const ORDER = Object.fromEntries(STATES.map((s, i) => [s.code, i]));

// ---------- names ----------
function nameKey(raw) {
    let s = (raw || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\(.*?\)/g, " ")
        .replace(/".*?"/g, " ");
    s = s.replace(/\b(incumbent|write-?in)\b/gi, " ");
    // a ticket ("Scott / Lopez-Cantera", "Romney and Healy", "Hoeven & Dalrymple"): the governor
    s = s.split(/\s+(?:and|&)\s+|\s*\/\s*/i)[0];
    if (/,/.test(s)) {
        const [last, ...rest] = s.split(",");
        const restS = rest.join(" ").trim();
        if (!/^(jr|sr|ii|iii|iv)\.?$/i.test(restS)) s = `${restS} ${last}`;
    }
    const words = s
        .toLowerCase()
        .replace(/[^a-z\s'-]/g, " ")
        .replace(/['-]/g, "")
        .split(/\s+/)
        .filter((w) => w && !/^(jr|sr|ii|iii|iv|dr|mr|mrs|ms)$/.test(w));
    return {
        first: words[0] ?? "",
        last: words[words.length - 1] ?? "",
        words,
    };
}
function sameCandidate(sw, oe) {
    const a = nameKey(sw),
        b = nameKey(oe);
    if (!a.last || !b.last) return false;
    if (a.last === b.last) return true;
    // compound or hyphenated surnames, or a running mate's name appended
    if (a.last.length > 2 && b.words.includes(a.last)) return true;
    // spaced or joined surnames ("Echo Hawk" / "EchoHawk", "Ben-David" / "Ben David")
    const joinedA = a.words.slice(1).join(""),
        joinedB = b.words.join("");
    return (
        (a.last.length >= 4 && joinedB.includes(a.last)) ||
        (joinedA.length >= 6 && joinedB.endsWith(joinedA))
    );
}

// ---------- OpenElections sources ----------

const aggCache = {};
function agg(st) {
    const f = `${S}/agg/${st}.json`;
    if (!fs.existsSync(f)) return { files: [] };
    return (aggCache[st] ??= JSON.parse(fs.readFileSync(f, "utf8")));
}

/** Candidate sources for a state and dates: single files, and per-county file sets combined. */
function sources(st, ST, dates) {
    const out = [];
    const files = agg(st).files.filter((f) => dates.includes(f.date));
    const byDate = {};
    for (const f of files) (byDate[f.date] ??= []).push(f);
    for (const [date, fs_] of Object.entries(byDate)) {
        const year = +date.slice(0, 4);
        const perCounty = [];
        for (const f of fs_) {
            const base = path
                .basename(f.file)
                .toLowerCase()
                .replace(/\.csv$/, "");
            const segs = base
                .split("__")
                .slice(2)
                .filter(
                    (s) =>
                        !/^(general|special|runoff|general_runoff|precinct|county|statewide|town|ward|raw)$/.test(
                            s,
                        ),
                );
            const seg = segs.at(-1);
            const isCountyFile =
                seg && !/^\d+$/.test(seg)
                    ? !!resolvePlace(ST, year, seg.replace(/_/g, " "), "")
                    : ST === "AK" && /^\d+$/.test(seg ?? "");
            if (isCountyFile) perCounty.push(f);
            else out.push({ date, files: [f], county: /county/.test(base) });
        }
        if (perCounty.length)
            out.push({ date, files: perCounty, county: false, multi: true });
    }
    return out;
}

/** Totals by map code and candidate for one office in a source. */
// Rows that are not votes for anyone: blank and void ballots, over- and undervotes, ballots cast,
// contest totals and rejected write-ins. ("Scattering" alone is write-ins, and is kept.)
const NOT_VOTES =
    /blank|void|\b(over|under) ?votes?\b|^(over|under)$|\b(over|under) vote count\b|over and under|under ?\/ ?over|^cast vo|total ?votes|contest totals|times (blank|over)|invalid|rejected|unqualified|bvs subtotal|^no vote$|number of under/i;

function tally(src, ST, office, special) {
    const year = +src.date.slice(0, 4);
    const areas = {};
    const unplaced = {};
    let anyRace = false;
    const specials = new Set();
    for (const f of src.files)
        for (const r of f.races)
            if (r.office === office) specials.add(r.special);
    for (const f of src.files) {
        for (const r of f.races) {
            if (r.office !== office) continue;
            // when a file has both a regular and a special race, keep them apart; otherwise take what is there
            if (specials.size > 1 && r.special !== special) continue;
            anyRace = true;
            const useTowns =
                Object.keys(r.towns).length > 0 && TOWN_STATES.has(ST);
            const buckets = useTowns ? r.towns : r.counties;
            for (const [place, cands] of Object.entries(buckets)) {
                const [c, t] = useTowns ? place.split("|") : [place, ""];
                const code =
                    ST === "AK"
                        ? /^\d+$/.test(c)
                            ? c
                            : null
                        : resolvePlace(ST, year, c, t);
                for (const [name, e] of Object.entries(cands)) {
                    if (NOT_VOTES.test(name)) continue;
                    if (!code) {
                        unplaced[name] = (unplaced[name] || 0) + e.votes;
                        continue;
                    }
                    const a = (areas[code] ??= {});
                    a[name] = (a[name] || 0) + e.votes;
                }
            }
        }
    }
    return anyRace ? { areas, unplaced } : null;
}

/** Match a statewide race to the best OpenElections source; returns county results or a reason. */
/** OpenElections candidate name → the statewide result's candidate name, for a tally's names. */
function mapNames(named, t) {
    const oeNames = new Set();
    for (const a of Object.values(t.areas))
        for (const n of Object.keys(a)) oeNames.add(n);
    const mapping = {};
    for (const n of oeNames) {
        const m = named.filter((c) => sameCandidate(c.name, n));
        if (m.length === 1) mapping[n] = m[0].name;
        else if (m.length > 1) {
            const k = nameKey(n);
            let exact = m.filter((c) => nameKey(c.name).first === k.first);
            if (exact.length !== 1)
                exact = m.filter(
                    (c) => nameKey(c.name).first[0] === k.first[0],
                );
            if (exact.length === 1) mapping[n] = exact[0].name;
        }
    }
    return mapping;
}

/**
 * Counties whose figures in another source's county file are typos (they do not add up, or are off
 * by a round number), to take from OpenElections instead. Found with discrepancies.mjs.
 */
const PATCHES = {
    "2018/governor-CA": ["06095"], // Sonoma: Newsom 3,000 short
    "2018/senate-NY": ["36059"], // Nassau: Farley about 100,000 short
    "2018/governor-NY": ["36053", "36083", "36111"], // Madison, Rensselaer, Ulster: do not add up
    "2022/senate-NY": ["36113"], // Warren: Schumer 1,000 short
    "2024/senate-NY": ["36083"], // Rensselaer: its total is Queens's
    "2024/governor-IN": ["18061"], // Harrison: Braun 13,785 for 13,875
};

/**
 * Counties corrected by hand in another source's county file, mostly from the state's official
 * results, where OpenElections has nothing to patch them from (corrections.json). Each applies
 * only to a file from its `source`. A county's `votes` are by candidate name; its `total`, when
 * given, is the official one.
 */
const CORRECTIONS = JSON.parse(
    fs.readFileSync(new URL("./corrections.json", import.meta.url), "utf8"),
);

/**
 * County files taken whole from a state's official results (official/{year}-{office}-{ST}.json,
 * written by official-ny.mjs), used in place of any other source for the race.
 */
const OFFICIAL_DIR = new URL("./official/", import.meta.url);
const OFFICIAL = Object.fromEntries(
    (fs.existsSync(OFFICIAL_DIR) ? fs.readdirSync(OFFICIAL_DIR) : [])
        .filter((f) => f.endsWith(".json"))
        .map((f) => [
            f.replace(/^(\d{4})-/, "$1/").replace(/\.json$/, ""),
            JSON.parse(fs.readFileSync(new URL(f, OFFICIAL_DIR), "utf8")),
        ]),
);

/**
 * A county row with a correction applied. Without an official total, a total that was just the
 * sum of the candidates' votes is recomputed; any other is kept, unless the votes now exceed it.
 */
function correctRow(file, code, fixRow, key) {
    const row = file.counties[code];
    if (!row) throw new Error(`${key}: no county ${code} to correct`);
    const votes = [...row.votes];
    for (const [name, v] of Object.entries(fixRow.votes ?? {})) {
        const i = file.candidates.findIndex((c) => c.name === name);
        if (i < 0) throw new Error(`${key}: no candidate ${name}`);
        votes[i] = v;
    }
    const sum = (a) => a.reduce((s, v) => s + v, 0);
    let total =
        fixRow.total ?? (row.total === sum(row.votes) ? sum(votes) : row.total);
    if (total < sum(votes)) total = sum(votes);
    return { ...row, votes, total };
}

/**
 * A committed county file with some counties' rows replaced by OpenElections' figures for them,
 * from the source with the most counties that has them all. Null when no source has them.
 */
function patchFile(prev, race, year, office, codes) {
    const ST = race.stateCode,
        st = ST.toLowerCase();
    const named = race.candidates.filter((c) => c.name !== "Others");
    const dates = [...new Set(agg(st).files.map((f) => f.date))].filter(
        (d) => +d.slice(0, 4) === year,
    );
    let best = null;
    for (const src of sources(st, ST, dates)) {
        const t = tally(src, ST, office, race.special);
        if (!t || !codes.every((c) => t.areas[c])) continue;
        if (
            !best ||
            Object.keys(t.areas).length > Object.keys(best.t.areas).length
        )
            best = { src, t };
    }
    if (!best) return null;
    const mapping = mapNames(named, best.t);
    const file = structuredClone(prev);
    for (const code of codes) {
        const a = best.t.areas[code];
        const votes = file.candidates.map((c) =>
            c.name === "Others"
                ? Object.entries(a)
                      .filter(
                          ([n]) =>
                              !mapping[n] ||
                              !file.candidates.some(
                                  (x) => x.name === mapping[n],
                              ),
                      )
                      .reduce((s, [, v]) => s + v, 0)
                : Object.entries(a)
                      .filter(([n]) => mapping[n] === c.name)
                      .reduce((s, [, v]) => s + v, 0),
        );
        file.counties[code] = {
            votes,
            total: Object.values(a).reduce((s, v) => s + v, 0),
        };
    }
    const shapes = shapesFor(ST, year).counties;
    const names = codes.map((c) => shapes[c]?.name ?? c);
    const list =
        names.length > 1
            ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
            : names[0];
    const repo = repoOf(st);
    file.note = [
        file.note,
        `${list}: OpenElections (${repo.split("/")[1]}: ${best.src.files.length > 1 ? path.dirname(best.src.files[0].file) + "/" : best.src.files[0].file}), as the figures here did not add up.`,
    ]
        .filter(Boolean)
        .join(" ");
    return { file, source: best.src.files[0].file };
}

/** A county results file as committed at HEAD, or null. */
function committedFile(keyName) {
    try {
        return JSON.parse(
            execFileSync(
                "git",
                [
                    "-C",
                    REPO,
                    "show",
                    `HEAD:public/data/counties/${keyName}.json`,
                ],
                { stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 28 },
            ).toString("utf8"),
        );
    } catch {
        return null;
    }
}

/** How far a county file's top two candidates are from the statewide result, as a fraction. */
function errOf(file, race) {
    let err = 0;
    for (const c of race.candidates
        .filter((c) => c.name !== "Others")
        .slice(0, 2)) {
        const i = file.candidates.findIndex((x) => x.name === c.name);
        const sum =
            i < 0
                ? 0
                : Object.values(file.counties).reduce(
                      (s, x) => s + (x.votes[i] ?? 0),
                      0,
                  );
        err = Math.max(err, Math.abs(sum - c.votes) / Math.max(c.votes, 1));
    }
    return err;
}

function countyResultsFor(race, year, office) {
    const ST = race.stateCode,
        st = ST.toLowerCase();
    const named = race.candidates.filter(
        (c) => c.party !== "Oth" && c.name !== "Others",
    );
    const totalSw = race.candidates.reduce((s, c) => s + c.votes, 0);
    const key = named.slice(0, 2);
    // dates: the year's elections, and January–February of the next for runoffs held then
    const dates = [...new Set(agg(st).files.map((f) => f.date))].filter(
        (d) =>
            +d.slice(0, 4) === year ||
            (race.runoff && +d.slice(0, 4) === year + 1 && +d.slice(4, 6) <= 2),
    );
    let best = null;
    for (const src of sources(st, ST, dates)) {
        const t = tally(src, ST, office, race.special);
        if (!t) continue;
        const mapping = mapNames(named, t);
        const sums = {};
        for (const a of Object.values(t.areas))
            for (const [n, v] of Object.entries(a))
                if (mapping[n]) sums[mapping[n]] = (sums[mapping[n]] || 0) + v;
        let err = 0;
        for (const c of key)
            err = Math.max(
                err,
                Math.abs((sums[c.name] || 0) - c.votes) / Math.max(c.votes, 1),
            );
        const score =
            err + (src.county ? 0 : 0.0005) + (src.multi ? 0.0002 : 0);
        if (!best || score < best.score)
            best = { src, t, mapping, sums, err, score };
    }
    if (!best) return { reason: "no OpenElections data" };
    // Up to 5% off; or, when counties are missing and the rest only add up to less, up to 10%.
    const allCodes = Object.keys(shapesFor(ST, year).counties);
    const missingCodes = allCodes.filter(
        (c) => !best.t.areas[c] && !(ST === "HI" && c === "15005"),
    ).length;
    const areasMissing =
        missingCodes > 0 && missingCodes <= allCodes.length / 10;
    const under = key.every((c) => (best.sums[c.name] || 0) <= c.votes);
    if (best.err > (areasMissing && under ? 0.1 : 0.05))
        return {
            reason: `best source off by ${(best.err * 100).toFixed(1)}% (${best.src.files[0].file})`,
        };
    // More votes than the statewide result for a candidate with a real share means rows counted twice.
    const over = named.find(
        (c) =>
            c.votes >= 0.02 * totalSw &&
            (best.sums[c.name] || 0) > c.votes * 1.01,
    );
    if (over)
        return {
            reason: `best source overcounts ${over.name} by ${((best.sums[over.name] / over.votes - 1) * 100).toFixed(1)}% (${best.src.files[0].file})`,
        };

    const shapes = shapesFor(ST, year);
    const cands = named.filter((c) => best.sums[c.name] > 0);
    const counties = {};
    for (const code of Object.keys(best.t.areas).sort()) {
        if (!shapes.counties[code]) continue;
        const a = best.t.areas[code];
        const votes = cands.map((c) =>
            Object.entries(a)
                .filter(([n]) => best.mapping[n] === c.name)
                .reduce((s, [, v]) => s + v, 0),
        );
        const total = Object.values(a).reduce((s, v) => s + v, 0);
        if (total <= 0) continue;
        counties[code] = { votes, total };
    }
    const allAreas = Object.keys(shapes.counties).length;
    // Kalawao County's few votes are counted with Maui's.
    const missing = Object.keys(shapes.counties).filter(
        (c) => !counties[c] && !(ST === "HI" && c === "15005"),
    ).length;
    const notes = [];
    const unit =
        ST === "AK"
            ? "state house districts"
            : ST === "CT" || ST === "RI"
              ? "towns"
              : ST === "LA"
                ? "parishes"
                : "counties";
    if (missing > 0)
        notes.push(
            `OpenElections has no figures for ${missing} of the ${allAreas} ${unit}.`,
        );
    const diffs = cands.filter(
        (c) => Math.abs(best.sums[c.name] - c.votes) / c.votes > 0.005,
    );
    if (diffs.length && !missing)
        notes.push(
            `The county figures add up to slightly different totals than the statewide result (${diffs
                .slice(0, 2)
                .map(
                    (c) =>
                        `${c.name}: ${best.sums[c.name].toLocaleString("en-US")} by county, ${c.votes.toLocaleString("en-US")} statewide`,
                )
                .join("; ")}).`,
        );
    else if (diffs.length)
        notes.push(
            `Their totals differ from the statewide result accordingly.`,
        );
    if (ST === "AK")
        notes.unshift(
            "Absentee, early and question votes are counted in the districts they were reported for.",
        );
    const files = best.src.files.map((f) => f.file);
    const repo = repoOf(st);
    const ref = refOf(st);
    const single = files.length === 1;
    const fileUrl = single
        ? `https://github.com/${repo}/blob/${ref}/${files[0]}`
        : `https://github.com/${repo}/tree/${ref}/${path.dirname(files[0])}`;
    return {
        result: {
            source: {
                name: "OpenElections",
                title: single
                    ? `${repo.split("/")[1]}: ${files[0]}`
                    : `${repo.split("/")[1]}: ${path.dirname(files[0])}/ (${files.length} files, one per ${ST === "AK" ? "district" : "county"})`,
                url: fileUrl,
                license: "public record",
                licenseUrl: `https://github.com/${repo}`,
                revisionId: null,
                credit:
                    st in REPOS
                        ? "Compiled by OpenElections volunteers; Maryland, North Carolina and Virginia files from Tenjin25's fork of the OpenElections repository."
                        : "Compiled by OpenElections volunteers from official returns.",
                updatedAt: null,
            },
            shapes: ST === "AK" && year >= 2022 ? "AK-2022" : ST,
            note: notes.length ? notes.join(" ") : null,
            candidates: cands.map((c) => ({ name: c.name, party: c.party })),
            counties,
        },
        err: best.err,
        files,
        missing,
    };
}

// ---------- statewide races 1994–2015 from Wikipedia ----------
const wiki = JSON.parse(fs.readFileSync(`${S}/wiki-races.json`, "utf8"));
const sideOf = (p) => (p === "Dem" ? "D" : p === "GOP" ? "R" : "I");
function keepWiki(r) {
    if (r.noResults) return false;
    if (r.office === "senate" && r.y % 2 === 1) return false;
    if (
        r.office === "senate" &&
        r.special &&
        r.month &&
        r.month < 11 &&
        r.month > 2
    )
        return false;
    if (r.office === "senate" && r.special && r.month && r.month <= 2)
        return false; // January specials belong to the year before
    return true;
}
const allGov = wiki.filter((r) => r.office === "governor" && !r.noResults);
function prevWinner(r) {
    const seat = wiki.filter(
        (x) =>
            x.office === r.office &&
            x.st === r.st &&
            !x.noResults &&
            (x.y < r.y ||
                (x.y === r.y && x.month && r.month && x.month < r.month)),
    );
    if (r.office === "senate") return null; // seats differ; use Wikipedia's hold/gain or infobox
    seat.sort((a, b) => a.y - b.y);
    return seat.at(-1)?.winnerParty ?? null;
}
function statewideRace(r) {
    let flipped;
    if (r.holdGain) flipped = r.holdGain === "gain";
    else if (r.before) flipped = sideOf(r.before) !== sideOf(r.winnerParty);
    else {
        const p = prevWinner(r);
        flipped = p ? sideOf(p) !== sideOf(r.winnerParty) : false;
    }
    return {
        stateCode: r.st,
        special: r.special,
        candidates: r.candidates,
        flipped,
        runoff: r.runoff,
        rankedChoice: false,
        firstRound: r.firstRound ?? null,
        duplicate: false,
        called: true,
        eevp: 100,
        updatedAt: null,
        status: "final",
    };
}
const senateNotUp = JSON.parse(
    fs.readFileSync(`${S}/senate-notup.json`, "utf8"),
);
Object.assign(senateNotUp, {
    2000: { democratic: 31, republican: 35, independent: 0 },
    2006: { democratic: 27, republican: 40, independent: 0 },
    2008: { democratic: 39, republican: 26, independent: 0 },
    2010: { democratic: 40, republican: 23, independent: 0 },
});

// governor holder by state before a year, from every race we know (Wikipedia 1990–2015, site 2016–)
const siteYears = fs
    .readdirSync(`${REPO}/data/results`)
    .map((f) => +f.slice(0, 4))
    .filter((y) => y >= 2016)
    .sort();
const siteGov = [];
for (const y of siteYears) {
    const R = JSON.parse(
        fs.readFileSync(`${REPO}/data/results/${y}.json`, "utf8"),
    );
    for (const r of R.governor?.races ?? []) {
        const w = r.candidates.find((c) => c.won);
        if (w)
            siteGov.push({
                y,
                st: r.stateCode,
                winnerParty: w.party,
                month: 11,
            });
    }
}
// Governorships that changed party between elections (a successor of the other party, or a switch).
const SUCCESSIONS = [
    { y: 1996, month: 7, st: "AR", winnerParty: "GOP" }, // Jim Guy Tucker resigned; Mike Huckabee
    { y: 2009, month: 1, st: "AZ", winnerParty: "GOP" }, // Janet Napolitano resigned; Jan Brewer
    { y: 2010, month: 4, st: "FL", winnerParty: "Ind" }, // Charlie Crist left the Republican Party
    { y: 2013, month: 5, st: "RI", winnerParty: "Dem" }, // Lincoln Chafee joined the Democratic Party
];
function govNotUp(year, upStates) {
    const all = [...allGov, ...siteGov, ...SUCCESSIONS];
    const out = { democratic: 0, republican: 0, independent: 0 };
    for (const s of STATES) {
        if (upStates.has(s.code)) continue;
        const last = all
            .filter(
                (x) =>
                    x.st === s.code &&
                    (x.y < year || (x.y === year && (x.month ?? 11) < 10)),
            )
            .sort((a, b) => a.y - b.y || (a.month ?? 11) - (b.month ?? 11))
            .at(-1);
        if (!last) {
            out.unknown = (out.unknown || 0) + 1;
            continue;
        }
        const side = sideOf(last.winnerParty);
        out[
            side === "D"
                ? "democratic"
                : side === "R"
                  ? "republican"
                  : "independent"
        ]++;
    }
    return out;
}

const newYears = {};
for (let y = FIRST_NEW; y <= LAST_NEW; y++) {
    const res = {
        year: y,
        resultsAsOf: null,
        house: null,
        senate: null,
        governor: null,
    };
    for (const office of ["senate", "governor"]) {
        const rs = wiki.filter(
            (r) => r.y === y && r.office === office && keepWiki(r),
        );
        if (!rs.length) continue;
        rs.sort(
            (a, b) =>
                ORDER[a.st] - ORDER[b.st] ||
                Number(a.special) - Number(b.special),
        );
        const races = rs.map(statewideRace);
        const seatsNotUp =
            office === "senate"
                ? senateNotUp[y]
                : govNotUp(y, new Set(rs.map((r) => r.st)));
        if (office === "senate" && seatsNotUp) {
            const sum =
                seatsNotUp.democratic +
                seatsNotUp.republican +
                seatsNotUp.independent;
            if (sum + races.length !== 100)
                console.warn(
                    `! ${y} senate: ${sum} not up + ${races.length} races ≠ 100`,
                );
        }
        if (office === "governor") {
            const sum =
                seatsNotUp.democratic +
                seatsNotUp.republican +
                seatsNotUp.independent;
            if (
                sum + new Set(rs.map((r) => r.st)).size !== 50 ||
                seatsNotUp.unknown
            )
                console.warn(
                    `! ${y} governor not up`,
                    seatsNotUp,
                    races.length,
                );
            delete seatsNotUp.unknown;
        }
        res[office] = { year: y, office, resultsAsOf: null, seatsNotUp, races };
        res[`${office}Meta`] = rs;
    }
    newYears[y] = res;
}
// check the chain against the site's own 2016 figure
console.log(
    "governor not up 2016 (chain):",
    JSON.stringify(
        govNotUp(
            2016,
            new Set(
                JSON.parse(
                    fs.readFileSync(`${REPO}/data/results/2016.json`, "utf8"),
                ).governor.races.map((r) => r.stateCode),
            ),
        ),
    ),
    "site:",
    JSON.stringify(
        JSON.parse(fs.readFileSync(`${REPO}/data/results/2016.json`, "utf8"))
            .governor.seatsNotUp,
    ),
);

// ---------- county files for every race ----------
const report = [];
const countyFiles = {};
const allYears = [...Object.keys(newYears).map(Number), ...siteYears];
for (const y of allYears) {
    const R =
        y >= 2016
            ? JSON.parse(
                  fs.readFileSync(`${REPO}/data/results/${y}.json`, "utf8"),
              )
            : newYears[y];
    for (const office of ["senate", "governor"]) {
        for (const race of R[office]?.races ?? []) {
            const keyName = `${y}/${office}-${race.stateCode}${race.special ? "-special" : ""}`;
            if (race.status === "noResults" || !race.candidates.length) {
                report.push({
                    key: keyName,
                    ok: false,
                    reason: "no statewide result",
                });
                continue;
            }
            let r;
            try {
                r = countyResultsFor(race, y, office);
            } catch (e) {
                r = { reason: `error: ${e.message}` };
            }
            if (r.result) {
                // A file from another source (as committed) is replaced only by complete figures that
                // agree with the statewide result at least as well.
                const prev = committedFile(keyName);
                const existing = !!prev && prev.source.name !== "OpenElections";
                const replace =
                    !existing ||
                    (r.missing === 0 && r.err <= errOf(prev, race));
                if (replace) countyFiles[keyName] = r.result;
                report.push({
                    key: keyName,
                    ok: true,
                    kept: !replace,
                    existing,
                    err: r.err,
                    files: r.files.length,
                    missing: r.missing,
                    note: r.result.note,
                });
            } else report.push({ key: keyName, ok: false, reason: r.reason });
            if (PATCHES[keyName] && !countyFiles[keyName]) {
                const prev = committedFile(keyName);
                const patched =
                    prev && patchFile(prev, race, y, office, PATCHES[keyName]);
                if (patched) countyFiles[keyName] = patched.file;
                report.push({
                    key: keyName,
                    patched: !!patched,
                    counties: PATCHES[keyName],
                    from: patched?.source ?? null,
                });
            }
            if (OFFICIAL[keyName]) {
                countyFiles[keyName] = OFFICIAL[keyName];
                report.push({ key: keyName, official: true });
            }
            const fix = CORRECTIONS[keyName];
            if (fix) {
                const base = countyFiles[keyName] ?? committedFile(keyName);
                // Only onto the file the corrections were made for.
                if (base && base.source.name === fix.source) {
                    const file = structuredClone(base);
                    for (const [code, fixRow] of Object.entries(fix.counties))
                        file.counties[code] = correctRow(
                            file,
                            code,
                            fixRow,
                            keyName,
                        );
                    // replaceNote: the source's note (that the figures did not add up) no longer holds.
                    file.note = fix.replaceNote
                        ? fix.note
                        : [file.note, fix.note].filter(Boolean).join(" ");
                    countyFiles[keyName] = file;
                }
                report.push({
                    key: keyName,
                    patched: !!base && base.source.name === fix.source,
                    corrected: Object.keys(fix.counties),
                });
            }
        }
    }
}
fs.writeFileSync(`${S}/report.json`, JSON.stringify(report, null, 1));
const ok = report.filter((r) => r.ok).length;
console.log(
    `county results from OpenElections: ${ok} of ${report.filter((r) => !("patched" in r)).length} races`,
);
for (let y = FIRST_NEW; y <= 2026; y++) {
    const rs = report.filter((r) => r.key.startsWith(`${y}/`));
    if (rs.length)
        console.log(y, `${rs.filter((r) => r.ok).length}/${rs.length}`);
}

export { sources, tally, agg, nameKey, sameCandidate, newYears };
// Windows sometimes refuses to open a file for a moment (an indexer or editor has it): retry.
function writeFile(file, data) {
    for (let a = 0; ; a++) {
        try {
            return fs.writeFileSync(file, data);
        } catch (e) {
            if (a >= 10 || !/UNKNOWN|EBUSY|EPERM/.test(e.code ?? "")) throw e;
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
        }
    }
}

if (WRITE) {
    const pub = `${REPO}/public/data`;
    // statewide results for the new years
    for (const [y, res] of Object.entries(newYears)) {
        const { senateMeta, governorMeta, ...clean } = res;
        writeFile(
            `${REPO}/data/results/${y}.json`,
            JSON.stringify(clean, null, 1) + "\n",
        );
        fs.mkdirSync(`${pub}/results/${y}`, { recursive: true });
        for (const office of ["senate", "governor"])
            if (clean[office])
                writeFile(
                    `${pub}/results/${y}/${office}.json`,
                    JSON.stringify(clean[office]) + "\n",
                );
    }
    // county files: OpenElections where it matched; otherwise keep what was there
    for (const [k, v] of Object.entries(countyFiles)) {
        fs.mkdirSync(path.dirname(`${pub}/counties/${k}.json`), {
            recursive: true,
        });
        writeFile(`${pub}/counties/${k}.json`, JSON.stringify(v) + "\n");
    }
    // OpenElections files from earlier runs that no longer qualify: back to the committed file from
    // another source, or removed when there was none.
    for (const d of fs.readdirSync(`${pub}/counties`)) {
        if (!/^\d{4}$/.test(d)) continue;
        for (const f of fs.readdirSync(`${pub}/counties/${d}`)) {
            const k = `${d}/${f.replace(/\.json$/, "")}`;
            if (countyFiles[k] || k.includes("president")) continue;
            if (
                JSON.parse(fs.readFileSync(`${pub}/counties/${k}.json`, "utf8"))
                    .source.name !== "OpenElections"
            )
                continue;
            const prev = committedFile(k);
            if (prev && prev.source.name !== "OpenElections")
                writeFile(
                    `${pub}/counties/${k}.json`,
                    execFileSync(
                        "git",
                        [
                            "-C",
                            REPO,
                            "show",
                            `HEAD:public/data/counties/${k}.json`,
                        ],
                        { maxBuffer: 1 << 28 },
                    ),
                );
            else fs.rmSync(`${pub}/counties/${k}.json`);
        }
        if (!fs.readdirSync(`${pub}/counties/${d}`).length)
            fs.rmdirSync(`${pub}/counties/${d}`);
    }
    const existing = [];
    for (const d of fs.readdirSync(`${pub}/counties`)) {
        if (!/^\d{4}$/.test(d)) continue;
        for (const f of fs.readdirSync(`${pub}/counties/${d}`))
            existing.push(`${d}/${f.replace(/\.json$/, "")}`);
    }
    writeFile(
        `${pub}/counties/index.json`,
        JSON.stringify({ races: existing.sort() }) + "\n",
    );
    // years
    const meta = JSON.parse(
        fs.readFileSync(`${REPO}/data/meta/states.json`, "utf8"),
    );
    for (const [y, res] of Object.entries(newYears)) {
        for (const office of ["senate", "governor"])
            if (res[office] && !meta.officeYears[office].includes(+y))
                meta.officeYears[office].push(+y);
        if (!meta.years.includes(+y)) meta.years.push(+y);
    }
    meta.years.sort((a, b) => a - b);
    for (const o of Object.keys(meta.officeYears))
        meta.officeYears[o].sort((a, b) => a - b);
    writeFile(
        `${REPO}/data/meta/states.json`,
        JSON.stringify(meta, null, 1) + "\n",
    );
    console.log("written");
}
