// Fetch the Wikipedia articles for every possible Senate and governor race in 1990–2015 (1990–1993
// only to seed the chain of governors), one file per year, and the "{year} United States Senate
// elections" pages for the seats not up. Years already fetched are skipped.
// usage: node scripts/openelections/wiki-fetch.mjs [fromYear toYear]
import fs from "fs";
import { execFileSync } from "child_process";
import { WORK, STATE_NAMES, USER_AGENT } from "./paths.mjs";

const [from = 1990, to = 2015] = process.argv.slice(2).map(Number);
const outDir = `${WORK}/wiki`;
fs.mkdirSync(`${outDir}/years`, { recursive: true });
const API = "https://en.wikipedia.org/w/api.php";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** POST to the API with curl (Node's fetch times out against Wikipedia here), retrying when rate limited. */
async function api(params) {
    const p = new URLSearchParams({
        format: "json",
        formatversion: "2",
        redirects: "1",
        ...params,
    });
    for (let a = 0; a < 5; a++) {
        try {
            const out = execFileSync(
                "curl",
                ["-s", "-f", "-A", USER_AGENT, "--data", p.toString(), API],
                { maxBuffer: 1 << 30 },
            );
            return JSON.parse(out.toString("utf8"));
        } catch (e) {
            console.error(String(e).slice(0, 200));
        }
        await sleep(5000 * (a + 1));
    }
    throw new Error("fetch failed");
}
const query = (titles) =>
    api({
        action: "query",
        prop: "revisions",
        rvprop: "content|ids",
        rvslots: "main",
        titles: titles.join("|"),
    });

for (let y = from; y <= to; y++) {
    const file = `${outDir}/articles-${y}-${y}.json`;
    if (fs.existsSync(file)) continue;
    const wanted = [];
    for (const [st, name] of Object.entries(STATE_NAMES)) {
        wanted.push({
            y,
            st,
            office: "senate",
            special: false,
            title: `${y} United States Senate election in ${name}`,
        });
        wanted.push({
            y,
            st,
            office: "senate",
            special: true,
            title: `${y} United States Senate special election in ${name}`,
        });
        wanted.push({
            y,
            st,
            office: "governor",
            special: false,
            title: `${y} ${name} gubernatorial election`,
        });
        wanted.push({
            y,
            st,
            office: "governor",
            special: true,
            title: `${y} ${name} gubernatorial special election`,
        });
        wanted.push({
            y,
            st,
            office: "governor",
            special: true,
            recall: true,
            title: `${y} ${name} gubernatorial recall election`,
        });
    }
    const results = {};
    for (let i = 0; i < wanted.length; i += 50) {
        const batch = wanted.slice(i, i + 50);
        const d = await query(batch.map((w) => w.title));
        const norm = Object.fromEntries(
            (d.query.normalized ?? []).map((n) => [n.from, n.to]),
        );
        const redir = Object.fromEntries(
            (d.query.redirects ?? []).map((n) => [n.from, n.to]),
        );
        const pages = Object.fromEntries(
            (d.query.pages ?? []).map((p) => [p.title, p]),
        );
        for (const w of batch) {
            const t = norm[w.title] ?? w.title;
            const resolved = redir[t] ?? t;
            const p = pages[resolved];
            if (!p || p.missing) continue;
            const rev = p.revisions?.[0];
            results[w.title] = {
                ...w,
                resolved,
                revid: rev?.revid ?? null,
                content: rev?.slots?.main?.content ?? null,
            };
        }
        await sleep(1500);
    }
    // The API returns content for only some pages of a batch: fetch the rest one at a time.
    for (const r of Object.values(results)) {
        if (r.content != null) continue;
        const p = (await query([r.resolved])).query.pages[0];
        r.revid = p.revisions?.[0]?.revid ?? null;
        r.content = p.revisions?.[0]?.slots?.main?.content ?? null;
        await sleep(500);
    }
    fs.writeFileSync(file, JSON.stringify(results));
    console.log(y, "articles:", Object.keys(results).length);
    await sleep(3000);
}

for (let y = 1994; y <= 2014; y += 2) {
    const file = `${outDir}/years/senate-${y}.json`;
    if (fs.existsSync(file)) continue;
    fs.writeFileSync(
        file,
        JSON.stringify(
            await api({
                action: "parse",
                prop: "wikitext|revid",
                page: `${y}_United_States_Senate_elections`,
            }),
        ),
    );
    await sleep(3000);
}
