/** Page text that depends on the office, view or year. */
import type { DistrictShapeKind, ElectionYear, Office } from "./types.ts";

export const PAGE_TITLES: Record<Office, string> = {
    house: "U.S. House Election Results",
    senate: "U.S. Senate Election Results",
    governor: "U.S. Gubernatorial Election Results",
    president: "U.S. Presidential Election Results",
};

export const OFFICE_TAB_LABELS: Record<Office, string> = {
    house: "House",
    senate: "Senate",
    governor: "Governors",
    president: "President",
};

/** The office as written inside sentences: "House", "Senate", "governor", "presidential". */
export const OFFICE_IN_SENTENCE: Record<Office, string> = {
    house: "House",
    senate: "Senate",
    governor: "governor",
    president: "presidential",
};

/** The page's title; with a pop-up open, led by its state, e.g. "Montana: U.S. Senate…". */
export function documentTitle(
    office: Office,
    year: ElectionYear,
    place?: { name: string; special: boolean } | null,
): string {
    const title = `${PAGE_TITLES[office]}, ${year}`;
    if (!place) return title;
    return `${place.name}${place.special ? " (special)" : ""}: ${title}`;
}

export function mapTitle(
    office: Office,
    showingDistricts: boolean,
    year: ElectionYear,
    /** The Senate, governor or presidential map shows every county. */
    showingCounties = false,
): string {
    if (office === "president" && showingCounties) {
        return `Presidential vote by county, ${year}`;
    }
    if (office !== "house" && showingCounties) {
        return `${office === "senate" ? "Senate" : "Governor"} races by county, ${year}`;
    }
    if (office === "house") {
        return showingDistricts
            ? `House margin by district, ${year}`
            : `House popular vote by state, ${year}`;
    }
    if (office === "president") return `Electoral votes by state, ${year}`;
    return `${office === "senate" ? "Senate" : "Governor"} races, ${year}`;
}

export function mapHint(
    office: Office,
    showingDistricts: boolean,
    districtShapes: DistrictShapeKind = "hex",
    /** Some of the year's races were held but their results are not in the data yet. */
    awaitingResults = false,
    /** The Senate, governor or presidential map shows every county. */
    showingCounties = false,
): string {
    if (office === "president" && showingCounties) {
        return "Margin between the top two candidates in each county (Alaska: each state house district), from D+60 to R+60. Zoom in for more roads and towns; click a county for its state.";
    }
    if (office !== "house" && showingCounties) {
        return `Margin between the top two candidates in each county (Alaska: each state house district), from D+60 to R+60. Shaded states had no race this year${awaitingResults ? "; grey counties' results are not yet added" : ""}. Zoom in for more roads and towns; click a county for its state's race.`;
    }
    if (office === "president") {
        return "Numbers are electoral votes; Maine and Nebraska give two to their statewide winner and one to the winner of each district. Click a state for its results by county.";
    }
    if (office !== "house") {
        return awaitingResults
            ? "Margin between the top two candidates. Light grey states had no race this year; darker grey races' results are not yet added."
            : "Margin between the top two candidates. Grey states had no race this year. Click a state for its results by county.";
    }
    if (!showingDistricts) {
        return "Estimated two-party House vote in each state. Hover for seats and votes; click a state to open its districts.";
    }
    return districtShapes === "hex"
        ? "Each shape is one congressional district. Hover for its margin and candidates; click to open its state."
        : "Each shape is one congressional district, drawn to its real boundaries. Hover for its margin and candidates; click to open its state.";
}

const AP_MONTHS = [
    "Jan.",
    "Feb.",
    "March",
    "April",
    "May",
    "June",
    "July",
    "Aug.",
    "Sept.",
    "Oct.",
    "Nov.",
    "Dec.",
];

/** An ISO date in AP style: "2026-11-23" → "Nov. 23, 2026". */
export function formatApDate(isoDate: string): string {
    const [year, month, day] = isoDate.slice(0, 10).split("-").map(Number);
    return `${AP_MONTHS[(month ?? 1) - 1]} ${day}, ${year}`;
}

/** The note under the map: "Results as of Nov. 23, 2026" while counting, else "Final results, 2024". */
export function sourceNote(
    year: ElectionYear,
    resultsAsOf: string | null,
): string {
    return resultsAsOf
        ? `Results as of ${formatApDate(resultsAsOf)}`
        : `Final results, ${year}`;
}

export function closestRacesTitle(office: Office, year: ElectionYear): string {
    if (office === "president") return `The closest states of ${year}`;
    return `The closest ${OFFICE_IN_SENTENCE[office]} races of ${year}`;
}

export function closestRacesSubtitle(office: Office): string {
    if (office === "president") {
        return "By margin between the top two candidates, with Maine's and Nebraska's districts. Select one to open its state's counties.";
    }
    return office === "house"
        ? "Contested districts by two-party margin. Select a district to open its state map."
        : "By margin between the top two candidates.";
}

export const DISTRICT_MAP_HINT =
    "Hover over a district for its margin and each candidate's share.";
