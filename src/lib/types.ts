/**
 * The exact shape of the site's JSON files, in `data/` and `public/data/`.
 *
 * `scripts/validate-data.ts` reads this file with the TypeScript compiler and checks every
 * generated JSON file against these types during `npm run build`, so keep it in step with the
 * pipeline. Only plain types belong here: no functions, no classes, no `any`.
 */

/**
 * Two-letter USPS code of one of the 50 states, e.g. `"PA"`. A fixed list, so a
 * `Record<StateCode, …>` covers every state: `validate-data` checks that each one is there.
 */
export type StateCode =
    | "AK"
    | "AL"
    | "AR"
    | "AZ"
    | "CA"
    | "CO"
    | "CT"
    | "DE"
    | "FL"
    | "GA"
    | "HI"
    | "IA"
    | "ID"
    | "IL"
    | "IN"
    | "KS"
    | "KY"
    | "LA"
    | "MA"
    | "MD"
    | "ME"
    | "MI"
    | "MN"
    | "MO"
    | "MS"
    | "MT"
    | "NC"
    | "ND"
    | "NE"
    | "NH"
    | "NJ"
    | "NM"
    | "NV"
    | "NY"
    | "OH"
    | "OK"
    | "OR"
    | "PA"
    | "RI"
    | "SC"
    | "SD"
    | "TN"
    | "TX"
    | "UT"
    | "VA"
    | "VT"
    | "WA"
    | "WI"
    | "WV"
    | "WY";

/**
 * A place with its own presidential result and county pop-up: a state or the District of
 * Columbia. Only presidential elections have results for DC.
 */
export type PlaceCode = StateCode | "DC";

/**
 * A place that chooses presidential electors: a state (Maine's and Nebraska's two statewide
 * electors), DC, or one of Maine's and Nebraska's House districts, e.g. `"NE-2"`.
 */
export type ElectoralUnit =
    PlaceCode | "ME-1" | "ME-2" | "NE-1" | "NE-2" | "NE-3";

/** A House district key: state code, hyphen, district number, e.g. `"PA-7"`. At-large seats are `"-1"`. */
export type DistrictKey = string;

/** An election year, e.g. `2026`. */
export type ElectionYear = number;

export type Office = "house" | "senate" | "governor" | "president";
export type StatewideOffice = "senate" | "governor";
/** The offices whose states open a pop-up of results by county. */
export type CountyOffice = StatewideOffice | "president";

/** The two major parties, as single letters. */
export type MajorParty = "D" | "R";

/**
 * Where a race stands.
 * - `final`: the race is called and the count is complete.
 * - `counting`: votes are still being counted and the race may not be called yet.
 * - `pendingRunoff`: no one won outright; the runoff has not been held yet (LA-5 and LA-6 in 2026).
 * - `vacant`: no election result fills the seat.
 */
/** "noResults": the election was held but its results are not in the data yet (2016 Senate and governor). */
export type RaceStatus =
    "final" | "counting" | "pendingRunoff" | "vacant" | "noResults";

/** Live-results fields carried by every race. */
export interface RaceProgress {
    /** The Associated Press has declared a winner. */
    called: boolean;
    /**
     * AP's "estimated expected vote percentage": the share of the expected total vote counted so
     * far, 0–100. Uncontested races where no votes are tabulated report 0.
     */
    eevp: number;
    /** ISO 8601 date or date-time of the last update, or null for final results with no timestamp. */
    updatedAt: string | null;
    status: RaceStatus;
}

/** One row of a race's results. A row named "Others" (party "Oth") groups minor candidates and write-ins. */
export interface Candidate {
    name: string;
    /** AP party abbreviation: "Dem", "GOP", "Lib", "Grn", "Ind", "Oth", … */
    party: string;
    votes: number;
    /** Share of all votes in the race, 0–100, rounded to two decimals. */
    percent: number;
    won: boolean;
}

/**
 * Which parties contested a House race: Democrat versus Republican, versus independent, two of
 * the same party, or uncontested.
 */
export type HouseContest =
    "DvR" | "DvI" | "RvI" | "DvD" | "RvR" | "uncontested";

/** How an expected margin was built for an uncontested or same-party House race. */
export interface HouseEstimate {
    /** e.g. "Uncontested", "Two Democrats, no Republican". */
    kind: string;
    /** Presidential margin in the district (positive = Democratic), and where it comes from. */
    priorMargin: number;
    priorSource: string;
    /** Average House-minus-presidential margin in the state's contested districts. */
    stateSwing: number;
    swingBasis: string;
    expectedMargin: number;
    /** House votes as a percentage of presidential votes in the state's contested districts. */
    turnoutPercent: number;
    turnoutRelativeTo: string;
    turnoutNote: string;
    democraticVotes: number;
    republicanVotes: number;
}

/** Which round `candidates` shows: the one that decided the race. */
export interface DecidingRound {
    /** `candidates` are runoff results. */
    runoff: boolean;
    /** `candidates` are a ranked-choice count's final round, after no one passed 50% in the first. */
    rankedChoice: boolean;
    /** The earlier round, for a runoff or a ranked-choice final round; otherwise null. */
    firstRound: Candidate[] | null;
}

export interface HouseRace extends RaceProgress, DecidingRound {
    stateCode: StateCode;
    districtNumber: number;
    contest: HouseContest;
    /**
     * Votes counted on each side of the two-party margin. Includes candidates of other parties
     * counted on a side (see `sideNote`), and the expected votes when `estimated`. In
     * ranked-choice races these are first choices, which the popular vote counts; the race's own
     * margin comes from `candidates` (see `houseMargin`).
     */
    democraticVotes: number;
    republicanVotes: number;
    /** The margin is an estimate (uncontested or same-party race), not a vote count. */
    estimated: boolean;
    /** Explains which candidates were counted on which side, when not simply D versus R. */
    sideNote: string | null;
    estimate: HouseEstimate | null;
    candidates: Candidate[];
    /** Party of the winner, or null while no one has won (pending runoff). */
    winningParty: MajorParty | null;
    flipped: boolean;
}

export interface HouseSeatCounts {
    democratic: number;
    republican: number;
    /** Won by a candidate of neither major party. */
    otherParty: number;
    uncalled: number;
    vacant: number;
    pendingRunoff: number;
}

export interface HouseStateSummary {
    stateCode: StateCode;
    districtCount: number;
    /** Estimated statewide two-party House vote, including estimates for uncontested districts. */
    democraticVotes: number;
    republicanVotes: number;
    /** Two-party margin in points; positive = Democratic. */
    margin: number;
    /** Number of districts whose margin is estimated. */
    estimatedDistricts: number;
    seats: HouseSeatCounts;
}

export interface HouseNational {
    democraticVotes: number;
    republicanVotes: number;
    /** Estimated national two-party House margin; positive = Democratic. */
    margin: number;
    /** Two-party margin across contested (DvR, DvI, RvI) districts only. */
    contestedMargin: number;
}

export interface HouseResults {
    year: ElectionYear;
    office: "house";
    /** ISO date the results were last updated, or null for final results. */
    resultsAsOf: string | null;
    national: HouseNational;
    /** Keyed by state code, in the order of state names. */
    states: Record<StateCode, HouseStateSummary>;
    /** Keyed by district key, ordered by state name then district number. */
    districts: Record<DistrictKey, HouseRace>;
}

/** A Senate or governor race. */
export interface StatewideRace extends RaceProgress, DecidingRound {
    stateCode: StateCode;
    /** A special election held alongside (or instead of) the regular one. */
    special: boolean;
    candidates: Candidate[];
    flipped: boolean;
    /**
     * The same seat as another race in this list (2024 California's special and regular Senate
     * elections). Shown on the map but not counted again in seat totals or the closest races.
     */
    duplicate: boolean;
}

export interface SeatsNotUp {
    /** Includes senators who caucus with the Democrats. */
    democratic: number;
    republican: number;
    /** Independent governors (0 for the Senate). */
    independent: number;
}

export interface StatewideResults {
    year: ElectionYear;
    office: StatewideOffice;
    resultsAsOf: string | null;
    /** Seats held by each party that were not up for election this year. */
    seatsNotUp: SeatsNotUp;
    /** Ordered by state name, the regular race before the special one. */
    races: StatewideRace[];
}

/** A place's presidential result. */
export interface ElectoralContest {
    unit: ElectoralUnit;
    /** The state the place is in, or DC. */
    stateCode: PlaceCode;
    /** Maine and Nebraska's statewide contests have two; their districts have one each. */
    electoralVotes: number;
    candidates: Candidate[];
    /** Won by a different party than in the election four years before. */
    flipped: boolean;
}

/** `public/data/results/{year}/president.json` (built by ../pipeline/build_president.mjs). */
export interface PresidentialResults {
    year: ElectionYear;
    office: "president";
    resultsAsOf: string | null;
    /** The article the results by state come from, and the revision that was read. */
    source: { title: string; url: string };
    /** Electoral votes as won in each place, whatever electors went on to do. */
    democraticElectoralVotes: number;
    republicanElectoralVotes: number;
    /** How the official count of electoral votes differs, when it does; else null. */
    electorsNote: string | null;
    /** The national popular vote, most votes first. No row is marked as won. */
    popularVote: Candidate[];
    contests: Record<ElectoralUnit, ElectoralContest>;
}

/** `data/results/{year}.json`: all offices for one year but president. */
export interface YearResults {
    year: ElectionYear;
    resultsAsOf: string | null;
    /** Null in an odd year (governors only). */
    house: HouseResults | null;
    /** Null in an odd year (governors only). */
    senate: StatewideResults | null;
    governor: StatewideResults | null;
}

export interface StateInfo {
    code: StateCode;
    name: string;
    /** Number of House districts, keyed by election year. */
    houseDistricts: Record<string, number>;
}

/** `data/meta/states.json`. */
export interface StatesMeta {
    /** Every year with results for any office, oldest first. */
    years: ElectionYear[];
    /** The years with races for each office (odd years have governors only). */
    officeYears: Record<Office, ElectionYear[]>;
    /** All 50 states, in alphabetical order of name. */
    states: StateInfo[];
}

/** One district's shape on the hexmap, in the hexmap's SVG coordinates. */
export interface HexDistrictShape {
    /** SVG path data. */
    path: string;
    /** Where the district number label goes: [x, y]. */
    labelPoint: [number, number];
}

/** `public/data/shapes/hex{year}.json`: state code → district number → shape. */
export type HexMapShapes = Record<StateCode, Record<string, HexDistrictShape>>;

/** Which map draws the House districts. */
export type DistrictShapeKind = "hex" | "geo";

/** The House map: each state's seats, or every district. */
export type MapView = "state" | "district";

/** The Senate, governor and presidential map: states, or every county. */
export type MapShapeKind = "state" | "county";

/** One state on the national geographic district map. */
export interface GeoNationalState {
    /** The state's border, drawn over its districts. */
    outline: string;
    /** District number → SVG path data. */
    districts: Record<string, { path: string }>;
}

/**
 * `public/data/shapes/geo{year}.json`: the national geographic district map, projected to
 * Albers USA with Alaska and Hawaii as insets, in a `width` × `height` coordinate space.
 */
export interface GeoNationalShapes {
    width: number;
    height: number;
    states: Record<StateCode, GeoNationalState>;
}

/** One district on a state's geographic pop-up map, in that map's own coordinates. */
export interface GeoDistrictShape {
    path: string;
    /** A point inside the district for its label: [x, y]. */
    labelPoint: [number, number];
    /** The district's smaller extent, in map units: labels go only where they fit. */
    labelRoom: number;
}

/** `public/data/shapes/geo{year}/{state}.json`: one state's districts in detail. */
export interface GeoStateShapes {
    /** The state's outline: its districts dissolved into one shape. */
    outline: string;
    districts: Record<string, GeoDistrictShape>;
}

/**
 * A five-digit county FIPS code, e.g. `"48201"`; for Connecticut and Rhode Island, a ten-digit
 * Census town code; for Alaska, a state house district number.
 */
export type CountyCode = string;

/**
 * `public/data/shapes/counties/{name}.json`: a state's counties, upright Albers, ~1000 units.
 * Named by state code. Connecticut's map is its 169 towns, Rhode Island's its 39 cities and towns;
 * Alaska's, its state house districts.
 */
export interface CountyShapes {
    counties: Record<
        CountyCode,
        {
            name: string;
            path: string;
            /** Where the area's label and lead circle go, when its middle is not good enough. */
            labelPoint?: [number, number];
        }
    >;
}

/**
 * `public/data/shapes/places/{name}.json`: the roads and city labels drawn over the county map of
 * the same name, in its coordinates. Taken from The New York Times' 2024 county maps by
 * scripts/import-nyt-places.mjs.
 */
export interface MapPlaces {
    /** SVG paths of lines (M x,y L x,y …): the main highways, and the other main roads. */
    roads: { major: string; minor: string };
    cities: {
        name: string;
        point: [number, number];
        /** The Times' class, 1 to 4; 1 marks the most important cities (mostly capitals). */
        rank: number;
        /** Where the name goes from the point: its text-anchor and offset in screen pixels. */
        anchor: "start" | "middle" | "end";
        offset: [number, number];
        /** The city's state, on the national map's places. */
        st?: PlaceCode;
    }[];
}

/**
 * `public/data/shapes/national-counties.json`: a TopoJSON topology, already projected (Albers USA,
 * Alaska and Hawaii as insets), of every county (`counties`, ids FIPS codes), the states
 * (`states`, ids state codes) and Alaska's state house districts under its two plans (`ak2016`,
 * `ak2022`, ids district numbers). Built by scripts/build-national-counties.mjs.
 * `public/data/shapes/places/national.json` holds every state's roads and city labels in the same
 * frame, each city with its `st`.
 */
/**
 * One shape in a {@link NationalCountyTopology}. Its `arcs` are indexes into the topology's
 * `arcs` (a negative index `~i` is arc `i` reversed): per ring for a polygon, per ring per part
 * for a multipolygon.
 */
export type NationalCountyGeometry =
    | {
          type: "Polygon";
          id: string;
          properties?: { st?: string; name?: string };
          arcs: number[][];
      }
    | {
          type: "MultiPolygon";
          id: string;
          properties?: { st?: string; name?: string };
          arcs: number[][][];
      };

export interface NationalCountyTopology {
    type: "Topology";
    /** The frame's size, in its own units. */
    width: number;
    height: number;
    bbox: [number, number, number, number];
    transform?: { scale: [number, number]; translate: [number, number] };
    arcs: [number, number][][];
    objects: Record<
        "counties" | "states" | "ak2016" | "ak2022",
        {
            type: "GeometryCollection";
            geometries: NationalCountyGeometry[];
        }
    >;
}

/**
 * `public/data/shapes/regions/{ST}.json`: a state in a few regions, each a group of whole
 * counties, drawn as a hexmap whose areas follow the votes cast in each region (built by
 * ../pipeline/build_region_maps.mjs). Its coordinates are its own, not the county map's.
 */
export interface RegionMap {
    regions: Record<
        string,
        {
            name: string;
            path: string;
            labelPoint: [number, number];
            /**
             * Write the name in the page's ink (black, or white when dark) rather than in a
             * colour chosen for the region's fill: for a name that runs off its region.
             */
            plainLabel?: boolean;
            /**
             * Where the name goes instead, outside the region: the name ends at this point and a
             * line in the same ink runs from it to labelPoint.
             */
            callout?: [number, number];
            /** The region's counties, by code. */
            counties: CountyCode[];
        }
    >;
}

/** Where a race's county results come from, and the credit its licence asks for. */
export interface CountyResultsSource {
    /** e.g. "Wikipedia", "Call the Map". */
    name: string;
    /** The article or dataset. */
    title: string;
    /** For Wikipedia, a permanent link to the revision the numbers were read from. */
    url: string;
    license: string;
    licenseUrl: string;
    /** Wikipedia revision id, or null. */
    revisionId: number | null;
    /** Further credit the source asks for (e.g. civicAPI for rows it compiled), or null. */
    credit: string | null;
    /** ISO date-time the county counts were last updated, when the source gives one. */
    updatedAt: string | null;
}

/** One county's votes, in the order of `CountyResults.candidates`. */
export interface CountyVotes {
    votes: number[];
    /** All votes cast in the county for this race, including other candidates. */
    total: number;
}

/** `public/data/counties/{year}/{office}-{state}[-special].json`. */
export interface CountyResults {
    source: CountyResultsSource;
    /** The county map to draw these results on: `public/data/shapes/counties/{shapes}.json`. */
    shapes: string;
    /** How these county figures differ from the statewide result, when they do; else null. */
    note: string | null;
    /** The race's main candidates, as named in our statewide results. */
    candidates: { name: string; party: string }[];
    counties: Record<CountyCode, CountyVotes>;
}

/**
 * `public/data/counties/index.json`: which races have county results, as
 * `"{year}/{office}-{state}[-special]"` keys (presidential ones included), so the browser asks only for files that exist.
 */
export interface CountyResultsIndex {
    races: string[];
}

/**
 * `public/data/shapes/regions/{ST}.cells.json`: a state's region hexmap as cells, made with the
 * region editor (/tools/region-editor), in the coordinates of its county map. Each race's map is
 * laid out from it in the browser (src/lib/region-cells.ts): a region's core cells are always its
 * own, and each buffer cell goes to one of the regions listed on it, so that every region's area
 * follows its share of the race's votes.
 */
export interface RegionCellMap {
    /** The county map the counties and the cells' coordinates come from (`shapes/counties/{name}.json`). */
    countyMap: string;
    /** The whole map is this many hexagons' worth of area. */
    hexagons: number;
    regions: Record<
        string,
        {
            name: string;
            counties: CountyCode[];
            /** Where the name goes; when left out, on the core cell nearest the region's middle. */
            labelPoint?: [number, number];
        }
    >;
    /** Each region's average share of the votes (0–1), used when a race's votes are not known. */
    baseShares: Record<string, number>;
    /**
     * The map's pieces: whole or border-cut hexagons, or thirds of hexagons where buffer cells were
     * split. A piece has either `region` (a core cell) or `buffer` (the regions that may take it).
     */
    cells: { path: string; region?: string; buffer?: string[] }[];
    /** How the editor laid out its grid, so the file can be opened in it again. */
    grid: RegionGridSettings;
    /** How regions choose which buffer pieces to take; the layout's defaults when left out. */
    priority?: RegionPriority;
}

/**
 * How regions choose which buffer pieces to take: each piece is scored by these measures, each
 * times its weight (0 leaves it out), and the lowest score is taken first. Which region takes a
 * piece next, and so how close regions come to their targets, does not depend on them.
 */
export interface RegionPriority {
    /** Distance from the edge of the region's core (to the nearest core piece). */
    edge: number;
    /** Distance from the centre of the region's core. */
    centre: number;
    /**
     * How much the region's border grows (or, negative, shrinks) by taking the piece, counting only
     * borders between cells, not the state's outline: low scores keep regions compact.
     */
    border: number;
}

/**
 * The region editor's grid: its size comes from `RegionCellMap.hexagons`. Every cell touching the
 * state is kept unless under 1% of it lies inside (MIN_SLIVER in src/lib/region-editor.ts).
 */
export interface RegionGridSettings {
    orientation: "pointy" | "flat";
    /** The grid moved right and down, as fractions (0–1) of the distance after which it repeats. */
    shift: [number, number];
    /** Whether border cells follow the state's border, or stay whole hexagons. */
    clip: boolean;
    /** Whether buffer cells were split into thirds, so borders move by a third of a hexagon. */
    splitBuffers: boolean;
}
