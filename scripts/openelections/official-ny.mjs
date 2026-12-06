// County results for some New York races from the State Board of Elections' results site, whose
// figures add up to the certified statewide results. Writes official/{year}-{office}-NY.json, which
// build.mjs uses in place of any other source for the race.
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { REPO, USER_AGENT } from "./paths.mjs";

/** results.elections.ny.gov contest ids. */
const CONTESTS = {
    "2012/senate": 2386,
    "2014/governor": 1729,
    "2018/senate": 596,
    "2018/governor": 1336,
    "2024/senate": 5582,
};

const API = "https://results.elections.ny.gov/api/graphql_pr";
const query = `query G($contestId: Int!) {
  contestGranularData(contestId: $contestId, voteChannels: false, splitParty: false) {
    candidates { candidateId candidate { displayName pseudocandidate } }
    divisions {
      granularRow { candidateId votes }
      children { division { name divisionTypeName } granularRow { candidateId votes } }
    }
  }
}`;
// Pseudo-candidates on the site: scattering (write-ins) counts toward the total; blank and void
// ballots and the total-votes row do not.
const SCATTERING = 6;
const NOT_VOTES = new Set([1, 9, 10]);

const shapes = JSON.parse(
    fs.readFileSync(`${REPO}/public/data/shapes/counties/NY.json`, "utf8"),
).counties;
const codeOf = Object.fromEntries(
    Object.entries(shapes).map(([code, s]) => [
        s.name.replace(/ County$/, ""),
        code,
    ]),
);
const surname = (n) =>
    n
        .replace(/,?\s+(jr|sr|ii|iii|iv)\.?$/i, "")
        .trim()
        .split(/\s+/)
        .at(-1)
        .toLowerCase();

const outDir = path.join(import.meta.dirname, "official");
fs.mkdirSync(outDir, { recursive: true });
for (const [key, id] of Object.entries(CONTESTS)) {
    const [year, office] = key.split("/");
    const race = JSON.parse(
        fs.readFileSync(`${REPO}/data/results/${year}.json`, "utf8"),
    )[office].races.find((r) => r.stateCode === "NY" && !r.special);
    const body = JSON.stringify({ query, variables: { contestId: id } });
    const data = JSON.parse(
        execFileSync(
            "curl",
            [
                "-s",
                "-m",
                "60",
                "-A",
                USER_AGENT,
                "-H",
                "Content-Type: application/json",
                "--data-binary",
                "@-",
                API,
            ],
            { input: body, maxBuffer: 1 << 28 },
        ).toString(),
    ).data.contestGranularData;

    // The statewide result's candidates, matched to the site's by surname.
    const real = data.candidates.filter(
        (c) => !NOT_VOTES.has(c.candidateId) && c.candidateId !== SCATTERING,
    );
    const candidates = race.candidates
        .filter((c) => c.party !== "Oth")
        .map((c) => {
            const m = real.filter(
                (r) => surname(r.candidate.displayName) === surname(c.name),
            );
            return m.length === 1 ? { ...c, id: m[0].candidateId } : null;
        })
        .filter(Boolean);
    const counties = {};
    for (const d of data.divisions.children) {
        if (d.division.divisionTypeName !== "County") continue;
        const code = codeOf[d.division.name];
        if (!code) throw new Error(`${key}: no county ${d.division.name}`);
        const v = Object.fromEntries(
            d.granularRow.map((r) => [r.candidateId, r.votes]),
        );
        counties[code] = {
            votes: candidates.map((c) => v[c.id] ?? 0),
            total: d.granularRow
                .filter((r) => !NOT_VOTES.has(r.candidateId))
                .reduce((s, r) => s + r.votes, 0),
        };
    }
    const file = {
        source: {
            name: "New York State Board of Elections",
            title: `${year} ${office === "senate" ? "U.S. Senate" : "Governor"} general election, by county`,
            url: `https://results.elections.ny.gov/contest/${id}`,
            license: "public record",
            licenseUrl: "https://results.elections.ny.gov/",
            revisionId: null,
            credit: null,
            updatedAt: null,
        },
        shapes: "NY",
        note: "Each candidate's votes include all of their party lines.",
        candidates: candidates.map((c) => ({ name: c.name, party: c.party })),
        counties,
    };
    fs.writeFileSync(
        `${outDir}/${year}-${office}-NY.json`,
        JSON.stringify(file, null, 1) + "\n",
    );
    const sums = candidates.map((c, i) =>
        Object.values(counties).reduce((s, r) => s + r.votes[i], 0),
    );
    console.log(
        key,
        Object.keys(counties).length,
        "counties;",
        candidates
            .map((c, i) => `${c.name} ${sums[i]} (statewide ${c.votes})`)
            .join(", "),
    );
}
