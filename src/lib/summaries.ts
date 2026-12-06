/**
 * Derived views of one year's results for one office: seat tallies, the closest races and
 * district labels. Pure functions, shared by the server render and the browser.
 */
import {
    MARGIN_PALETTE,
    AWAITING_FILL,
    NO_DATA_FILL,
    deeperShade,
    type Side,
    UNCONTESTED_COLORS,
} from "./colors.ts";
import {
    candidateSide,
    marginColor,
    houseMargin,
    topTwoCandidates,
} from "./margins.ts";
import type {
    Candidate,
    DistrictKey,
    HouseRace,
    HouseResults,
    PlaceCode,
    RaceStatus,
    StateCode,
    StatewideRace,
    StatewideResults,
} from "./types.ts";

export const HOUSE_SEATS = 435;
export const SENATE_SEATS = 100;
export const GOVERNORSHIPS = 50;

/** One coloured segment of the seat bar. */
export interface SeatBarSegment {
    seats: number;
    color: string;
}

export interface SeatTally {
    democratic: number;
    republican: number;
    /** Independent governors; left out for the other offices. */
    independent?: number;
    /** What each side is called, when not "Democrats" and "Republicans". */
    labels?: { democratic: string; republican: string };
    /** Seats in the whole chamber (the bar's full width). */
    total: number;
    /** Left to right. Segments with no seats are left out. */
    segments: SeatBarSegment[];
    /** "House seats won", "Senate seats after the election", … */
    caption: string;
    /** "218 seats for a majority", … */
    threshold: string;
    /** Whether to draw the majority marker at the middle of the bar. */
    showsMajority: boolean;
    /**
     * Note about the bar, between the caption and the threshold, or null. Rendered as HTML, so it
     * may hold inline elements (<b>, <span style="…">, …); never put unescaped data text in it.
     */
    barNote: string | null;
}

function segments(list: SeatBarSegment[]): SeatBarSegment[] {
    return list.filter((segment) => segment.seats > 0);
}

/** House seats won by each party; uncalled, vacant and pending seats sit grey in the middle. */
export function houseSeatTally(results: HouseResults): SeatTally {
    let democratic = 0;
    let republican = 0;
    let undecided = 0;
    for (const state of Object.values(results.states)) {
        democratic += state.seats.democratic;
        republican += state.seats.republican;
        undecided +=
            state.seats.otherParty +
            state.seats.uncalled +
            state.seats.vacant +
            state.seats.pendingRunoff;
    }
    return {
        democratic,
        republican,
        total: HOUSE_SEATS,
        segments: segments([
            { seats: democratic, color: MARGIN_PALETTE.D[3] },
            { seats: undecided, color: NO_DATA_FILL },
            { seats: republican, color: MARGIN_PALETTE.R[3] },
        ]),
        caption: "House seats won",
        threshold: "218 seats for a majority",
        showsMajority: true,
        barNote: null,
    };
}

/** Whether a race has a winner to count: called, and not awaiting a runoff or vacant. */
export function hasWinner(race: {
    called: boolean;
    status: RaceStatus;
}): boolean {
    return (
        race.called &&
        race.status !== "pendingRunoff" &&
        race.status !== "vacant"
    );
}

/**
 * Senate seats or governorships after the election: seats won this year plus seats not up.
 * Independent senators count with the Democrats; independent governors count separately, in the
 * middle of the bar. Duplicate listings of a seat count once; races
 * without a winner yet count for neither party.
 */
/**
 * Whether any state on a year's Senate or governor map is coloured Independent: a race with results
 * whose winner (or leader) is neither a Democrat nor a Republican.
 */
export function hasIndependentState(results: StatewideResults): boolean {
    return results.races.some(
        (race) =>
            race.status !== "noResults" &&
            race.status !== "pendingRunoff" &&
            race.status !== "vacant" &&
            topTwoCandidates(race)?.side === "I",
    );
}

export function statewideSeatTally(results: StatewideResults): SeatTally {
    const won: Record<Side, number> = { D: 0, R: 0, I: 0 };
    for (const race of results.races) {
        if (race.duplicate || !hasWinner(race)) continue;
        const topTwo = topTwoCandidates(race);
        if (topTwo) won[topTwo.side]++;
    }
    const notUp = results.seatsNotUp;
    const isSenate = results.office === "senate";
    const democraticWon = won.D + (isSenate ? won.I : 0);
    const independent = isSenate ? 0 : won.I + notUp.independent;
    return {
        democratic: democraticWon + notUp.democratic,
        republican: won.R + notUp.republican,
        ...(isSenate ? {} : { independent }),
        total: isSenate ? SENATE_SEATS : GOVERNORSHIPS,
        segments: segments([
            {
                seats: notUp.democratic,
                color: deeperShade(MARGIN_PALETTE.D[3]),
            },
            { seats: democraticWon, color: MARGIN_PALETTE.D[3] },
            { seats: won.I, color: MARGIN_PALETTE.I[2] },
            { seats: notUp.independent, color: MARGIN_PALETTE.I[3] },
            { seats: won.R, color: MARGIN_PALETTE.R[3] },
            {
                seats: notUp.republican,
                color: deeperShade(MARGIN_PALETTE.R[3]),
            },
        ]),
        caption: isSenate
            ? "Senate seats after the election"
            : "Governorships after the election",
        threshold: isSenate ? "51 seats for a majority" : "50 governorships",
        showsMajority: isSenate,
        barNote: `
        <span class="swatches">${[
            `<span class="swatch" style="background:${UNCONTESTED_COLORS.D}"></span>`,
            `<span class="swatch" style="background:${UNCONTESTED_COLORS.R}"></span>`,
            notUp.independent
                ? `<span class="swatch" style="background:${MARGIN_PALETTE.I[3]}"></span> (Ind.)`
                : "",
        ].join("")}</span> - not up for election.
        `,
    };
}

/**
 * "PA-7", or "AK at-large" for a state with a single district. Given the state's name, it is
 * written out: "Pennsylvania-7". (The name is passed in: this module runs in the browser, where
 * data.ts, which reads files, cannot.)
 */
export function districtLabel(
    stateCode: StateCode,
    districtNumber: number,
    districtCount: number,
    stateName?: string,
): string {
    const state = stateName ?? stateCode;
    const lastTwo = districtNumber % 100;
    const suffix =
        lastTwo >= 11 && lastTwo <= 13
            ? "th"
            : (["th", "st", "nd", "rd"][districtNumber % 10] ?? "th");
    return districtCount === 1
        ? `${state} at-large`
        : `${state} ${districtNumber}${suffix} district`;
}

export function districtKey(
    stateCode: StateCode,
    districtNumber: number | string,
): DistrictKey {
    return `${stateCode}-${districtNumber}`;
}

/** The House race for one district, or throws if the data has no such district. */
export function houseRaceFor(
    results: HouseResults,
    stateCode: StateCode,
    districtNumber: number | string,
): HouseRace {
    const race = results.districts[districtKey(stateCode, districtNumber)];
    if (!race) {
        throw new Error(
            `No ${results.year} House race for ${stateCode}-${districtNumber}`,
        );
    }
    return race;
}

export interface CloseRace {
    stateCode: PlaceCode;
    /** A Senate or governor special election (always false for the House). */
    special: boolean;
    label: string;
    margin: number;
    /** The side to show the margin for; null means "by the margin's sign". */
    side: Side | null;
    winner: Candidate | null;
    flipped: boolean;
    fill: string;
}

/** Races excluded from the closest-races table: estimated margins, vacant seats and pending runoffs. */
function isRankable(race: HouseRace): boolean {
    return (
        !race.estimated &&
        race.status !== "vacant" &&
        race.status !== "pendingRunoff"
    );
}

/** The closest contested House races by two-party margin (the final round's, in ranked-choice races). */
export function closestHouseRaces(
    results: HouseResults,
    count = 12,
): CloseRace[] {
    const rows: CloseRace[] = [];
    for (const race of Object.values(results.districts)) {
        if (!isRankable(race)) continue;
        const margin = houseMargin(race);
        rows.push({
            stateCode: race.stateCode,
            special: false,
            label: districtLabel(
                race.stateCode,
                race.districtNumber,
                results.states[race.stateCode].districtCount,
            ),
            margin,
            side: null,
            winner: race.candidates.find((candidate) => candidate.won) ?? null,
            flipped: race.flipped,
            fill: marginColor(margin),
        });
    }
    return byClosest(rows).slice(0, count);
}

/** The closest Senate or governor races by the margin between the top two candidates. */
export function closestStatewideRaces(
    results: StatewideResults,
    stateNames: Record<StateCode, string>,
    count = 12,
): CloseRace[] {
    const rows: CloseRace[] = [];
    for (const race of results.races) {
        if (race.duplicate || race.status === "vacant") continue;
        if (race.status === "pendingRunoff") continue;
        const topTwo = topTwoCandidates(race);
        if (!topTwo) continue;
        rows.push({
            stateCode: race.stateCode,
            special: race.special,
            label:
                stateNames[race.stateCode] + (race.special ? " (special)" : ""),
            margin: topTwo.margin,
            side: topTwo.side,
            winner: topTwo.winner,
            flipped: race.flipped,
            fill: marginColor(topTwo.margin, topTwo.side),
        });
    }
    return byClosest(rows).slice(0, count);
}

function byClosest(rows: CloseRace[]): CloseRace[] {
    return rows.sort((a, b) => Math.abs(a.margin) - Math.abs(b.margin));
}

/** Map fill for a Senate or governor race: top-two margin colour, grey without a result. */
export function statewideFill(race: StatewideRace): string {
    if (race.status === "noResults") return AWAITING_FILL;
    if (race.status === "pendingRunoff" || race.status === "vacant") {
        return NO_DATA_FILL;
    }
    const topTwo = topTwoCandidates(race);
    return topTwo ? marginColor(topTwo.margin, topTwo.side) : NO_DATA_FILL;
}

/** Swatch colour for a candidate in tables: safe shade of their side, likely shade for independents. */
export function candidateSwatch(
    candidate: Candidate,
    fixedIndex?: 0 | 1 | 2 | 3,
): string {
    const side = candidateSide(candidate);
    if (fixedIndex) return MARGIN_PALETTE[side][fixedIndex];
    return side === "I" ? MARGIN_PALETTE.I[2] : MARGIN_PALETTE[side][3];
}
