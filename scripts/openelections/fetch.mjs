// Download the OpenElections CSV files the import reads, and the Census town tables.
// usage: node scripts/openelections/fetch.mjs [st ...]
// Needs git and curl. Files already downloaded are kept.
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import {
    WORK,
    FORKS,
    NC_REF,
    repoOf,
    STATE_NAMES,
    USER_AGENT,
} from "./paths.mjs";

const only = process.argv.slice(2).map((s) => s.toLowerCase());
const states = only.length
    ? only
    : Object.keys(STATE_NAMES).map((s) => s.toLowerCase());
const run = (cmd, args, opts = {}) =>
    execFileSync(cmd, args, { maxBuffer: 1 << 30, ...opts }).toString("utf8");

/** Every file path in a repo at a ref, from a clone without file contents. */
function tree(st) {
    const dir = path.join(WORK, "trees", st);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(path.dirname(dir), { recursive: true });
        run("git", [
            "clone",
            "-q",
            "--filter=blob:none",
            "--no-checkout",
            "--depth",
            "1",
            `https://github.com/${repoOf(st)}.git`,
            dir,
        ]);
        if (st === "nc")
            run("git", [
                "-C",
                dir,
                "fetch",
                "-q",
                "--depth",
                "1",
                "--filter=blob:none",
                "origin",
                NC_REF,
            ]);
    }
    return run("git", [
        "-C",
        dir,
        "ls-tree",
        "-r",
        "--name-only",
        st === "nc" ? NC_REF : "HEAD",
    ])
        .split("\n")
        .filter(Boolean);
}

/** The first Tuesday after the first Monday in November. */
function novDate(y) {
    for (let d = 2; d <= 8; d++)
        if (new Date(Date.UTC(y, 10, d)).getUTCDay() === 2)
            return `${y}11${String(d).padStart(2, "0")}`;
}
const SKIP =
    /primary|municipal|recount|nonpartisan|recall|presidential_preference|_pp_|caucus|democratic|republican|_dem_|_rep_/;
const OTHER_OFFICES =
    /(house|assembly|state_senate|state_house|delegates|judge|court|school|municipal|council|mayor|treasurer|attorney|secretary|auditor|comptroller|commission|amendment|question|ballot|referend|sheriff|clerk|district_attorney)/;

/**
 * The files to download from an OpenElections state repo: the November general election's
 * statewide files (or its per-county files when there are none), plus specials and runoffs.
 */
function select(st, files) {
    const byYear = {};
    for (const l of files) {
        if (!/\.csv$/i.test(l) || !/^\d{4}\//.test(l)) continue;
        const parts = l.split("/");
        const base = parts.at(-1).toLowerCase();
        const m = base.match(/^(\d{4})(\d{4})/);
        if (!m || +m[1] < 1990) continue;
        const y = +m[1];
        const date = base.slice(0, 8);
        // Louisiana's October and November "primaries" are its general elections (jungle primaries).
        if (
            st === "la" &&
            /^\d{4}1[01]\d\d__la__primary\.csv$/.test(base) &&
            parts.length === 2
        ) {
            (byYear[y] ??= []).push({ path: l, top: true, date });
            continue;
        }
        if (SKIP.test(base)) continue;
        const isNov = date === novDate(y);
        const isSpecial =
            /special|runoff/.test(base) ||
            (!isNov && /general/.test(base) && /^\d{4}1[12]/.test(date));
        if (!isNov && !isSpecial) continue;
        if (OTHER_OFFICES.test(base.replace(/^\d+__\w\w__/, ""))) continue;
        (byYear[y] ??= []).push({ path: l, top: parts.length === 2, date });
    }
    const want = [];
    for (const [y, list] of Object.entries(byYear)) {
        const top = list.filter((f) => f.top);
        want.push(...top.map((f) => f.path));
        if (!top.some((f) => f.date === novDate(+y)))
            want.push(
                ...list
                    .filter((f) => !f.top && f.date === novDate(+y))
                    .map((f) => f.path),
            );
    }
    return want;
}

/** The files to download from Tenjin25's forks. */
function selectFork(st, files) {
    const recent = files.filter(
        (p) => /^(199[4-9]|20\d\d)\//.test(p) && /\.csv$/i.test(p),
    );
    if (st === "md") return recent;
    if (st === "va")
        return recent.filter(
            (p) =>
                /us_senate|governor__|statewide/.test(p) &&
                !/lieutenant/.test(p),
        );
    return recent.filter((p) =>
        /^20\d\d\/20\d\d11\d\d__nc__general__precinct\.csv$/.test(p),
    );
}

// Per-county files also wanted where the statewide file is incomplete (New York 2018 has 24 of 62 counties).
const ALSO = { ny: [/^2018\/counties\/20181106__ny__general__.*\.csv$/] };

const config = [];
for (const st of states) {
    const files = tree(st);
    const want = st in FORKS ? selectFork(st, files) : select(st, files);
    for (const re of ALSO[st] ?? [])
        want.push(...files.filter((p) => re.test(p) && !want.includes(p)));
    const ref = st === "nc" ? NC_REF : "HEAD";
    for (const p of want) {
        const out = path.join(WORK, "raw", st, p);
        if (fs.existsSync(out) && fs.statSync(out).size) continue;
        config.push(
            `url = "https://raw.githubusercontent.com/${repoOf(st)}/${ref}/${p}"`,
            `output = "${out.replace(/\\/g, "/")}"`,
        );
    }
    console.log(st, want.length, "files");
}
if (config.length) {
    const cfg = path.join(WORK, "curl.cfg");
    fs.writeFileSync(cfg, config.join("\n") + "\n");
    console.log("downloading", config.length / 2, "files");
    try {
        execFileSync(
            "curl",
            [
                "-s",
                "-f",
                "-A",
                USER_AGENT,
                "--create-dirs",
                "--parallel",
                "--parallel-max",
                "6",
                "--retry",
                "5",
                "--retry-all-errors",
                "-K",
                cfg,
            ],
            { stdio: "inherit" },
        );
    } catch {
        console.error("some downloads failed: run this again to retry them");
    }
}

// Census 2020 county subdivisions: towns in the New England states, whose results are by town.
const CENSUS = { "09": "ct", 23: "me", 25: "ma", 33: "nh", 44: "ri", 50: "vt" };
for (const [fips, st] of Object.entries(CENSUS)) {
    const out = path.join(WORK, "census", `${fips}_${st}.txt`);
    if (fs.existsSync(out)) continue;
    fs.mkdirSync(path.dirname(out), { recursive: true });
    run("curl", [
        "-s",
        "-f",
        "-A",
        USER_AGENT,
        "-o",
        out,
        `https://www2.census.gov/geo/docs/reference/codes2020/cousub/st${fips}_${st}_cousub2020.txt`,
    ]);
}
