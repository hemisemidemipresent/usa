// Statewide Senate/governor races from parsed Wikipedia articles.
// usage: node scripts/openelections/wiki-races.mjs   (reads wiki/parsed.json, writes wiki-races.json)
import fs from "fs";
import { WORK } from "./paths.mjs";
const inFile = `${WORK}/wiki/parsed.json`,
    outFile = `${WORK}/wiki-races.json`;
const parsed = JSON.parse(fs.readFileSync(inFile, "utf8"));

export function partyCode(name) {
    const n = (name || "").toLowerCase();
    if (/write-?in/.test(n)) return "Oth";
    if (/for lieberman/.test(n)) return "Ind";
    if (
        /democratic[–-]farmer|democratic[–-]nonpartisan|democratic|^dfl/.test(n)
    )
        return "Dem";
    if (/republican/.test(n)) return "GOP";
    if (/libertarian/.test(n)) return "Lib";
    if (/mountain/.test(n)) return "Mnt";
    if (/green/.test(n)) return "Grn";
    if (/constitution|taxpayers/.test(n)) return "CST";
    if (/alaskan independence/.test(n)) return "AKI";
    if (/american independent/.test(n)) return "AIP";
    if (/independence/.test(n)) return "IP";
    if (/reform/.test(n)) return "RP";
    if (/natural law/.test(n)) return "NLP";
    if (/working families/.test(n)) return "WF";
    if (/liberty union/.test(n)) return "LUn";
    if (/conservative/.test(n)) return "Con";
    if (/socialist workers/.test(n)) return "SWP";
    if (/socialist/.test(n)) return "Soc";
    if (/peace and freedom/.test(n)) return "PF";
    if (/progressive/.test(n)) return "Prg";
    if (/none of these/.test(n)) return "NPD";
    if (
        /^(independent|nonpartisan|no party|unaffiliated|non-?partisan|independent politician)/.test(
            n,
        ) ||
        n === ""
    )
        return "Ind";
    const w = name
        .replace(/\(.*?\)/g, "")
        .replace(/\bparty\b/gi, "")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    return w.length > 1
        ? w
              .map((x) => x[0].toUpperCase())
              .join("")
              .slice(0, 3)
        : (w[0] || "Oth").slice(0, 3);
}
const sideOf = (code) => (code === "Dem" ? "D" : code === "GOP" ? "R" : "I");

const ROUND_TITLE =
    /jungle|open primary|blanket|nonpartisan primary|first round|top[- ]two/i;
const NOT_GENERAL =
    /primary|caucus|convention|lieutenant|nominat|endorse|recount|exit poll|poll/i;
function roundsOf(a) {
    return a.boxes.filter(
        (b) =>
            (ROUND_TITLE.test(b.title) || !NOT_GENERAL.test(b.title)) &&
            !/legislat|general assembly|house of representatives vote/i.test(
                b.title,
            ) &&
            b.candidates.reduce((t, c) => t + (c.votes || 0), 0) >= 5000,
    );
}

function candidatesOf(box) {
    const named = [];
    let others = 0;
    const nameOf = (n) =>
        n
            .split(/\s*\/\s*(?=[A-Z])/)[0]
            .replace(/\s*\[.*$/, "")
            .trim();
    // Boxes listing each party line and then a "Total" row per candidate (New York): use the totals.
    const totals = box.candidates.filter((c) =>
        /^totals?$/i.test((c.party || "").trim()),
    );
    const totalNames = new Set(totals.map((c) => nameOf(c.name)));
    for (const c of box.candidates) {
        if (c.votes == null) continue;
        if (
            totalNames.size &&
            totalNames.has(nameOf(c.name)) &&
            !/^totals?$/i.test((c.party || "").trim())
        ) {
            const t = totals.find((x) => nameOf(x.name) === nameOf(c.name));
            if (!t.mainParty) t.mainParty = c.party;
            continue;
        }
        if (/\(write-?in\)/i.test(c.name)) {
            others += c.votes;
            continue;
        }
        // Blank and void ballots are not votes for anyone, and not in the total.
        if (/^(blanks?|void)\b/i.test(c.name || "")) continue;
        if (
            c.writeIn ||
            !c.name ||
            /^(write-?ins?|scattering|(all )?others?)/i.test(c.name)
        ) {
            others += c.votes;
            continue;
        }
        const code = partyCode(
            /^totals?$/i.test((c.party || "").trim()) ? c.mainParty : c.party,
        );
        if (/none of these/i.test(c.name)) {
            named.push({
                name: "None of these candidates",
                party: "NPD",
                votes: c.votes,
                w: false,
            });
            continue;
        }
        named.push({
            name: nameOf(c.name),
            party: code === "Oth" ? "Ind" : code,
            votes: c.votes,
            w: c.winner,
        });
    }
    // merge fusion lines of the same candidate (e.g. New York): keep the first (main) party
    const merged = [];
    for (const c of named) {
        const m = merged.find((x) => x.name === c.name);
        if (m) {
            m.votes += c.votes;
            m.w ||= c.w;
        } else merged.push({ ...c });
    }
    const total = merged.reduce((s, c) => s + c.votes, 0) + others;
    if (!total || !merged.length) return null;
    merged.sort((a, b) => b.votes - a.votes);
    const winnerIdx = merged.some((c) => c.w)
        ? merged.findIndex((c) => c.w)
        : 0;
    const rows = merged.map((c, i) => ({
        name: c.name,
        party: c.party,
        votes: c.votes,
        percent: Math.round((10000 * c.votes) / total) / 100,
        won: i === winnerIdx,
    }));
    if (others)
        rows.push({
            name: "Others",
            party: "Oth",
            votes: others,
            percent: Math.round((10000 * others) / total) / 100,
            won: false,
        });
    return rows;
}

// Races whose articles give results only in a plain table: figures copied from those articles.
const MANUAL = {
    "1999 Mississippi gubernatorial election": [
        { name: "Ronnie Musgrove", party: "Democratic", votes: 379033 },
        { name: "Michael Parker", party: "Republican", votes: 370691 },
        { name: "Jerry Ladner", party: "Reform", votes: 8208 },
        { name: "Helen Perkins", party: "Independent", votes: 6005 },
    ],
    // The replacement question (the infobox nested in the article's): the other 132 candidates as Others,
    // from Schwarzenegger's 48.58%.
    "2003 California gubernatorial recall election": [
        { name: "Arnold Schwarzenegger", party: "Republican", votes: 4206284 },
        { name: "Cruz Bustamante", party: "Democratic", votes: 2724874 },
        { name: "Tom McClintock", party: "Republican", votes: 1161287 },
        {
            name: "Write-ins",
            party: "Write-in",
            votes:
                Math.round((4206284 * 100) / 48.58) -
                4206284 -
                2724874 -
                1161287,
            writeIn: true,
        },
    ],
};

// Nonpartisan-ballot specials (the box gives no party) and full legal names in a box: as commonly known.
const FIXES = {
    "2000 United States Senate special election in Georgia": {
        "Zell Miller": { party: "Dem" },
        "Mack Mattingly": { party: "GOP" },
    },
    "2008 United States Senate special election in Mississippi": {
        "Roger Wicker": { party: "GOP" },
        "Ronnie Musgrove": { party: "Dem" },
    },
    // The Division of Elections' official results (results.elections.myflorida.com).
    "2004 United States Senate election in Florida": {
        "Melquíades Rafael Martínez Ruiz": { name: "Mel Martinez" },
        "Elizabeth Castor": { name: "Betty Castor" },
    },
    "2006 Florida gubernatorial election": {
        "Karl C.C. Behm": { votes: 10486 },
    },
    // The Secretary of the State's figures (electionhistory.ct.gov).
    "1994 United States Senate election in Connecticut": {
        "Gary R. Garneau": { votes: 20989 },
    },
    "1994 Connecticut gubernatorial election": {
        Various: { name: "Others", party: "Oth" },
    },
    // All of the race's write-ins (Oldaker had 29 of them).
    "2000 United States Senate election in Florida": {
        "Nikki Oldaker": { name: "Others", party: "Oth" },
    },
    // The State Board of Elections' certified total (results.elections.ny.gov/contest/1729).
    "2014 New York gubernatorial election": {
        "Rob Astorino": { votes: 1537077, percent: 40.25 },
    },
    // As spelled on the ballot and in the other years' articles.
    "2010 United States Senate election in Hawaii": {
        "Lloyd Jeffrey Mallen": { name: "Lloyd Jeffrey Mallan" },
    },
    // As spelled in the state's results.
    "2010 Rhode Island gubernatorial election": {
        "Joeseph Lusi": { name: "Joseph Lusi" },
    },
    "1995 Kentucky gubernatorial election": {
        "Paul E. Patton": { name: "Paul Patton" },
    },
    "2010 United States Senate election in Florida": {
        "Marco Antonio Rubio": { name: "Marco Rubio" },
        "Charles Joseph Crist Jr.": { name: "Charlie Crist" },
        // The Division of Elections' official results.
        "Rick Tyler": { votes: 7397 },
    },
};
// The infobox's nominee names are the common forms ("Paul Patton" for "Paul E. Patton"): use them.
const surname = (n) =>
    n
        .replace(/\(.*?\)|".*?"/g, " ")
        .replace(/,?\s+(jr|sr|ii|iii|iv)\.?$/i, "")
        .trim()
        .split(/\s+/)
        .at(-1)
        ?.toLowerCase()
        .replace(/[^a-z]/g, "") ?? "";
function commonNames(rows, nominees) {
    for (const r of rows ?? []) {
        r.name = r.name
            .replace(/\s*\((incumbent|write-?in)[^)]*\)/gi, "")
            .trim();
        const first = (n) =>
            n
                .trim()
                .split(/\s+/)[0]
                .replace(/[^a-z]/gi, "")
                .toLowerCase();
        const m = (nominees ?? []).filter(
            (n) =>
                n.name &&
                surname(n.name) === surname(r.name) &&
                (first(n.name)[0] === first(r.name)[0] ||
                    r.name.toLowerCase().includes(first(n.name))),
        );
        if (m.length === 1 && m[0].name !== r.name) r.name = m[0].name;
    }
    return rows;
}
function applyFixes(title, rows) {
    for (const r of rows ?? []) Object.assign(r, FIXES[title]?.[r.name] ?? {});
    return rows;
}

function fromNominees(noms) {
    // Infobox nominees only: the rest of the vote is "Others", from the leader's share.
    const top = noms.filter((n) => n.votes);
    if (!top.length) return null;
    const lead = top.find((n) => n.percent) ?? null;
    const sum = top.reduce((s, n) => s + n.votes, 0);
    const total = lead
        ? Math.max(sum, Math.round((lead.votes * 100) / lead.percent))
        : sum;
    const box = {
        candidates: top.map((n, i) => ({
            name: n.name,
            party: n.party,
            votes: n.votes,
            winner: false,
        })),
    };
    if (total - sum > 0)
        box.candidates.push({
            name: "Write-ins",
            party: "Write-in",
            votes: total - sum,
            writeIn: true,
        });
    return candidatesOf(box);
}

const MONTH = {
    january: 1,
    february: 2,
    march: 3,
    april: 4,
    may: 5,
    june: 6,
    july: 7,
    august: 8,
    september: 9,
    october: 10,
    november: 11,
    december: 12,
};
const monthOf = (d) =>
    MONTH[(d.match(/[A-Za-z]+/) ?? [""])[0].toLowerCase()] ?? null;

const races = [];
const seen = new Set();
for (const a of Object.values(parsed)) {
    if (seen.has(a.resolved)) continue;
    // a title that redirects to an article for a different election (e.g. regular → special) counts once, as the article it reaches
    const special = /special|recall/i.test(a.resolved);
    if (!a.resolved.startsWith(String(a.y))) continue;
    seen.add(a.resolved);
    const base = {
        y: a.y,
        st: a.st,
        office: a.office,
        special,
        title: a.resolved,
        revid: a.revid,
        date: a.infobox.date,
        month: (() => {
            const m = (a.infobox.dateRaw || "").match(
                /start date[^|]*\|\s*\d{4}\s*\|\s*(\d{1,2})/i,
            );
            return m ? Number(m[1]) : monthOf(a.infobox.date);
        })(),
    };
    const before = a.infobox.before ? partyCode(a.infobox.before) : null;
    const after =
        a.infobox.after && !/contingent/i.test(a.infobox.after)
            ? partyCode(a.infobox.after)
            : a.infobox.after
              ? partyCode(a.infobox.after.replace(/via.*$/i, ""))
              : null;
    const rounds = roundsOf(a);
    let candidates = null,
        first = null,
        hg = null,
        source = "box";
    if (MANUAL[a.resolved]) {
        candidates = candidatesOf({
            candidates: MANUAL[a.resolved].map((c, i) => ({
                ...c,
                winner: i === 0,
            })),
        });
        source = "table";
    } else if (rounds.length) {
        let deciding =
            rounds.find((b) => b.holdGain) ?? rounds[rounds.length - 1];
        const di = rounds.indexOf(deciding);
        const later = rounds
            .slice(di + 1)
            .find((b) => /runoff|second round/i.test(b.title));
        if (later) {
            first = deciding;
            deciding = later;
        } else if (/runoff|second round/i.test(deciding.title) && di > 0)
            first = rounds[di - 1];
        else if (ROUND_TITLE.test(deciding.title) && rounds[di + 1]) {
            first = deciding;
            deciding = rounds[di + 1];
        }
        candidates = candidatesOf(deciding);
        hg =
            deciding.holdGain ??
            rounds.find((b) => b.holdGain)?.holdGain ??
            null;
        first = first ? candidatesOf(first) : null;
    }
    if (!candidates && a.infobox.nominees?.length) {
        candidates = fromNominees(a.infobox.nominees);
        source = "infobox";
    }
    candidates = applyFixes(
        a.resolved,
        commonNames(candidates, a.infobox.nominees),
    );
    first = applyFixes(a.resolved, commonNames(first, a.infobox.nominees));
    if (!candidates) {
        races.push({ ...base, noResults: true, before });
        continue;
    }
    races.push({
        ...base,
        source,
        candidates,
        firstRound: first,
        runoff: !!first,
        holdGain: hg ? hg.type : null,
        before,
        after,
        winnerParty: candidates.find((c) => c.won).party,
    });
}
fs.writeFileSync(outFile, JSON.stringify(races, null, 1));
const by = {};
for (const r of races) {
    const k = `${r.y} ${r.office}`;
    by[k] = (by[k] || 0) + 1;
}
console.log(by);
console.log(
    "noResults:",
    races.filter((r) => r.noResults).map((r) => r.title),
);
console.log(
    "no hold/gain:",
    races.filter((r) => !r.noResults && !r.holdGain).length,
);
