/**
 * Derived views of a presidential election: each place's name and race, the electoral vote bar
 * and the closest contests. Pure functions, shared by the server render and the browser.
 */
import { MARGIN_PALETTE } from "./colors.ts";
import { marginColor, topTwoCandidates, type TopTwo } from "./margins.ts";
import type { CloseRace, SeatTally } from "./summaries.ts";
import type {
    Candidate,
    ElectionYear,
    ElectoralContest,
    ElectoralUnit,
    PlaceCode,
    PresidentialResults,
    StatewideRace,
} from "./types.ts";

export const ELECTORAL_VOTES = 538;
const ELECTORAL_MAJORITY = 270;

/**
 * Which presidential map a year uses, named for the first election it applies to: Maine's and
 * Nebraska's districts were redrawn after the 2020 census. The 2012 map also serves 2000–2008, whose
 * districts it draws schematically too; electoral votes are written in from the results.
 */
export function presidentMapYear(year: ElectionYear): ElectionYear {
    return year >= 2024 ? 2024 : 2012;
}

/** A statewide race for any office, or DC's presidential one. */
export type PlaceRace = Omit<StatewideRace, "stateCode"> & {
    stateCode: PlaceCode;
};

/** A presidential contest in the form of the other offices' races, for the county pop-up. */
export function contestRace(contest: ElectoralContest): PlaceRace {
    return {
        stateCode: contest.stateCode,
        special: false,
        candidates: contest.candidates,
        flipped: contest.flipped,
        duplicate: false,
        called: true,
        eevp: 100,
        updatedAt: null,
        status: "final",
        runoff: false,
        rankedChoice: false,
        firstRound: null,
    };
}

/** The contest a map element or a table row names, or null if it names none. */
export function contestFor(
    results: PresidentialResults,
    unit: string | null | undefined,
): ElectoralContest | null {
    return unit && Object.hasOwn(results.contests, unit)
        ? results.contests[unit as ElectoralUnit]
        : null;
}

/** "Pennsylvania", "Maine (statewide)", "Nebraska's 2nd district". */
export function unitName(
    unit: ElectoralUnit,
    placeNames: Record<PlaceCode, string>,
): string {
    const [place, district] = unit.split("-") as [PlaceCode, string?];
    const name = placeNames[place];
    if (district) {
        const ordinal = { "1": "1st", "2": "2nd", "3": "3rd" }[district];
        return `${name}'s ${ordinal} district`;
    }
    return place === "ME" || place === "NE" ? `${name} (statewide)` : name;
}

/** The nominee of a major party, as named in the popular vote. */
export function nominee(
    results: PresidentialResults,
    party: "Dem" | "GOP",
): Candidate {
    const found = results.popularVote.find((row) => row.party === party);
    if (!found) throw new Error(`No ${party} nominee in ${results.year}`);
    return found;
}

/**
 * The popular vote's leader and their margin over the runner-up, as shares of all votes. The
 * leader may have lost the election (2016).
 */
export function popularVoteMargin(results: PresidentialResults): TopTwo {
    const topTwo = topTwoCandidates({
        candidates: results.popularVote,
        called: true,
    });
    if (!topTwo) throw new Error(`No popular vote for ${results.year}`);
    return topTwo;
}

/** Electoral votes won by each candidate. */
export function electoralVoteTally(results: PresidentialResults): SeatTally {
    const democratic = results.democraticElectoralVotes;
    const republican = results.republicanElectoralVotes;
    return {
        democratic,
        republican,
        labels: {
            democratic: nominee(results, "Dem").name,
            republican: nominee(results, "GOP").name,
        },
        total: ELECTORAL_VOTES,
        segments: [
            { seats: democratic, color: MARGIN_PALETTE.D[3] },
            { seats: republican, color: MARGIN_PALETTE.R[3] },
        ],
        caption: "Electoral votes won",
        threshold: `${ELECTORAL_MAJORITY} to win`,
        showsMajority: true,
        barNote: null,
    };
}

/** How a place's electoral votes were split between candidates, most first. */
export function placeElectoralVotes(
    results: PresidentialResults,
    place: PlaceCode,
): { candidate: Candidate; votes: number }[] {
    const byName = new Map<string, { candidate: Candidate; votes: number }>();
    for (const contest of Object.values(results.contests)) {
        if (contest.stateCode !== place) continue;
        const winner = contest.candidates.find((candidate) => candidate.won);
        if (!winner) continue;
        const entry = byName.get(winner.name) ?? {
            candidate: winner,
            votes: 0,
        };
        entry.votes += contest.electoralVotes;
        byName.set(winner.name, entry);
    }
    return [...byName.values()].sort((a, b) => b.votes - a.votes);
}

/** The closest states and districts by the margin between the top two candidates. */
export function closestContests(
    results: PresidentialResults,
    placeNames: Record<PlaceCode, string>,
    count = 12,
): CloseRace[] {
    const rows: CloseRace[] = [];
    for (const contest of Object.values(results.contests)) {
        const topTwo = topTwoCandidates({
            candidates: contest.candidates,
            called: true,
        });
        if (!topTwo) continue;
        rows.push({
            stateCode: contest.stateCode,
            special: false,
            label: unitName(contest.unit, placeNames),
            margin: topTwo.margin,
            side: topTwo.side,
            winner: topTwo.winner,
            flipped: contest.flipped,
            fill: marginColor(topTwo.margin, topTwo.side),
        });
    }
    return rows.sort((a, b) => a.margin - b.margin).slice(0, count);
}
