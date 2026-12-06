// Where the import reads and writes. Downloads and intermediate files go in a work folder outside
// the repository (several GB): set OE_WORK to choose it.
import os from "os";
import path from "path";

/** The repository root. */
export const REPO = path.resolve(import.meta.dirname, "../..");
/** The work folder: raw/, agg/, census/, trees/, wiki/ and the intermediate JSON files. */
export const WORK = path.resolve(
    process.env.OE_WORK ?? path.join(os.tmpdir(), "usa-openelections"),
);

/** Maryland, North Carolina and Virginia come from Tenjin25's forks, which have more of their files. */
export const FORKS = {
    md: "Tenjin25/openelections-data-md",
    nc: "Tenjin25/openelections-data-nc",
    va: "Tenjin25/openelections-data-va",
};
/** North Carolina's files are on a branch of the fork: pinned to the commit that was imported. */
export const NC_REF = "391943fa7f928eecd55b72a817bcf4de77ee3c38";
export const repoOf = (st) =>
    FORKS[st] ?? `openelections/openelections-data-${st}`;
/** The ref that file links point at: the pinned commit for North Carolina, else the default branch. */
export const refOf = (st) =>
    st === "nc" ? NC_REF : st === "md" ? "main" : "master";

export const USER_AGENT = "election-data-script/1.0";

export const STATE_NAMES = {
    AL: "Alabama",
    AK: "Alaska",
    AZ: "Arizona",
    AR: "Arkansas",
    CA: "California",
    CO: "Colorado",
    CT: "Connecticut",
    DE: "Delaware",
    FL: "Florida",
    GA: "Georgia",
    HI: "Hawaii",
    ID: "Idaho",
    IL: "Illinois",
    IN: "Indiana",
    IA: "Iowa",
    KS: "Kansas",
    KY: "Kentucky",
    LA: "Louisiana",
    ME: "Maine",
    MD: "Maryland",
    MA: "Massachusetts",
    MI: "Michigan",
    MN: "Minnesota",
    MS: "Mississippi",
    MO: "Missouri",
    MT: "Montana",
    NE: "Nebraska",
    NV: "Nevada",
    NH: "New Hampshire",
    NJ: "New Jersey",
    NM: "New Mexico",
    NY: "New York",
    NC: "North Carolina",
    ND: "North Dakota",
    OH: "Ohio",
    OK: "Oklahoma",
    OR: "Oregon",
    PA: "Pennsylvania",
    RI: "Rhode Island",
    SC: "South Carolina",
    SD: "South Dakota",
    TN: "Tennessee",
    TX: "Texas",
    UT: "Utah",
    VT: "Vermont",
    VA: "Virginia",
    WA: "Washington",
    WV: "West Virginia",
    WI: "Wisconsin",
    WY: "Wyoming",
};
