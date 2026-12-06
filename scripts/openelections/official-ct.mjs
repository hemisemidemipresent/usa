// Town results for Connecticut's Senate and governor races from the Secretary of the State's
// election history site (electionhistory.ct.gov), whose figures come from the statements of vote.
// Each candidate's votes are the sum of their party lines. The site has no town figures for
// 1998, or for 2002 to 2010 (its rows for those races are all zeros), so those races keep their
// other sources. Writes official/{year}-{office}-CT.json, which build.mjs uses in place of any other
// source, for each race whose towns add up to the statewide result; reports the others.
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { REPO, WORK, USER_AGENT } from "./paths.mjs";

/** electionhistory.ct.gov contest ids of the general elections. */
const CONTESTS = {
    "1994/senate": 33904,
    "1994/governor": 9544,
    "2000/senate": 8373,
    "2012/senate": 5481,
    "2014/governor": 5743,
    "2016/senate": 4637,
    "2018/senate": 3782,
    "2018/governor": 3781,
    "2022/senate": 34715,
    "2022/governor": 35080,
    "2024/senate": 36585,
};

const API = "https://ct.elstats3.civera.com/api/graphql_pr";
const query = `query G($contestId: Int!) {
  contestGranularData(contestId: $contestId, voteChannels: false, splitParty: false) {
    candidates { candidateId candidate { displayName pseudocandidate } }
    divisions {
      children { division { name divisionTypeName } granularRow { candidateId votes } }
    }
  }
}`;

const shapes = JSON.parse(
    fs.readFileSync(`${REPO}/public/data/shapes/counties/CT.json`, "utf8"),
).counties;
const codeOf = Object.fromEntries(
    Object.entries(shapes).map(([code, s]) => [s.name.toLowerCase(), code]),
);
const surname = (n) =>
    n
        .replace(/ and .*$/, "") // governor tickets: "Ned Lamont and Susan Bysiewicz"
        .replace(/,?\s+(jr|sr|ii|iii|iv)\.?$/i, "")
        .trim()
        .split(/[\s.]+/)
        .at(-1)
        .toLowerCase();

/** A contest's figures, cached in the work folder. The API sometimes answers with an error page: retried. */
function contest(id) {
    const file = path.join(WORK, "connecticut", `${id}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    for (let tries = 0; !fs.existsSync(file); tries++) {
        const body = execFileSync(
            "curl",
            [
                "-sL",
                "-m",
                "120",
                "-A",
                USER_AGENT,
                "-H",
                "Content-Type: application/json",
                "--data-binary",
                "@-",
                API,
            ],
            {
                input: JSON.stringify({ query, variables: { contestId: id } }),
                maxBuffer: 1 << 28,
            },
        ).toString();
        if (body.startsWith("{") && JSON.parse(body).data) {
            fs.writeFileSync(file, body);
            // Spaced out: the site refuses quick runs of requests.
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);
        } else if (tries >= 4)
            throw new Error(`contest ${id}: no answer from the API`);
        else
            Atomics.wait(
                new Int32Array(new SharedArrayBuffer(4)),
                0,
                0,
                5000 * (tries + 1),
            );
    }
    return JSON.parse(fs.readFileSync(file, "utf8")).data.contestGranularData;
}

const outDir = path.join(import.meta.dirname, "official");
fs.mkdirSync(outDir, { recursive: true });
for (const [key, id] of Object.entries(CONTESTS)) {
    const [year, office] = key.split("/");
    const race = JSON.parse(
        fs.readFileSync(`${REPO}/data/results/${year}.json`, "utf8"),
    )[office].races.find((r) => r.stateCode === "CT" && !r.special);
    const data = contest(id);
    const divisions = [data.divisions].flat()[0].children;

    const real = data.candidates.filter((c) => !c.candidate.pseudocandidate);
    const candidates = race.candidates
        .filter((c) => c.party !== "Oth")
        .map((c) => {
            const m = real.filter(
                (r) => surname(r.candidate.displayName) === surname(c.name),
            );
            return m.length === 1
                ? { ...c, id: m[0].candidateId }
                : { ...c, id: null };
        });
    const unmatched = candidates.filter((c) => c.id === null);
    if (unmatched.length) {
        console.log(
            `${key}: not written: no candidate on the site for ${unmatched.map((c) => c.name)} (site: ${real.map((r) => r.candidate.displayName).join(", ")})`,
        );
        continue;
    }
    const counted = new Set(real.map((c) => c.candidateId));
    const counties = {};
    for (const d of divisions) {
        if (d.division.divisionTypeName !== "City/Town") continue;
        const code = codeOf[d.division.name.toLowerCase()];
        if (!code) throw new Error(`${key}: no town ${d.division.name}`);
        const v = Object.fromEntries(
            d.granularRow.map((r) => [r.candidateId, r.votes]),
        );
        counties[code] = {
            votes: candidates.map((c) => v[c.id] ?? 0),
            total: d.granularRow
                .filter((r) => counted.has(r.candidateId))
                .reduce((s, r) => s + r.votes, 0),
        };
    }
    const missing = Object.keys(shapes).filter((c) => !counties[c]);
    const sums = candidates.map((c, i) =>
        Object.values(counties).reduce((s, r) => s + r.votes[i], 0),
    );
    const off = candidates
        .map((c, i) => ({ c, d: sums[i] - c.votes }))
        .filter((x) => x.d);
    if (missing.length || off.length) {
        console.log(
            `${key}: not written:`,
            missing.length ? `${missing.length} towns missing;` : "",
            off
                .map((x) => `${x.c.name} ${x.d > 0 ? "+" : ""}${x.d}`)
                .join(", "),
        );
        continue;
    }
    const url = `https://electionhistory.ct.gov/contest/${id}`;
    fs.writeFileSync(
        `${outDir}/${year}-${office}-CT.json`,
        JSON.stringify(
            {
                source: {
                    name: "Connecticut Secretary of the State",
                    title: `${year} ${office === "senate" ? "U.S. Senate" : "Governor"} general election, by town`,
                    url,
                    license: "public record",
                    licenseUrl: "https://electionhistory.ct.gov/",
                    revisionId: null,
                    credit: null,
                    updatedAt: null,
                },
                shapes: "CT",
                note: "Each candidate's votes include all of their party lines.",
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
    console.log(`${key}: towns add up to the statewide result`);
}
