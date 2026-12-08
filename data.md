# Data

Data is stored in two folders:

- **`data/`** is read only when the site is built.
- **`public/data/`** is copied to the built site and loaded by the browser as needed. The build
  also reads its presidential results and hexmaps.

In the paths below, `{ST}` is a two-letter state code. County results and presidential results
also use `DC`.

| Path                                                     | Contents                                                     | Type                     |
| -------------------------------------------------------- | ------------------------------------------------------------ | ------------------------ |
| `data/meta/states.json`                                  | Years for each office; state names and House district counts | `StatesMeta`             |
| `data/results/{year}.json`                               | House, Senate and governor results for a year                | `YearResults`            |
| `public/data/results/{year}/house.json`                  | House results                                                | `HouseResults`           |
| `public/data/results/{year}/senate.json`                 | Senate results                                               | `StatewideResults`       |
| `public/data/results/{year}/governor.json`               | Governor results                                             | `StatewideResults`       |
| `public/data/results/{year}/president.json`              | Presidential results (the only copy)                         | `PresidentialResults`    |
| `public/data/counties/index.json`                        | List of races with county results                            | `CountyResultsIndex`     |
| `public/data/counties/{year}/{office}-{ST}.json`         | One race's county results (Senate, governor or president)    | `CountyResults`          |
| `public/data/counties/{year}/{office}-{ST}-special.json` | County results for a special election (Senate or governor)   | `CountyResults`          |
| `public/data/shapes/hex{year}.json`                      | National hexmap of House districts                           | `HexMapShapes`           |
| `public/data/shapes/geo{year}.json`                      | National map of real House district boundaries               | `GeoNationalShapes`      |
| `public/data/shapes/geo{year}/{ST}.json`                 | One state's House district boundaries, in more detail        | `GeoStateShapes`         |
| `public/data/shapes/counties/{name}.json`                | A state's counties or equivalent areas                       | `CountyShapes`           |
| `public/data/shapes/places/{name}.json`                  | Roads and city labels drawn over the county map of that name | `MapPlaces`              |
| `public/data/shapes/national-counties.json`              | Every county on one national map (presidential county view)  | `NationalCountyTopology` |
| `public/data/shapes/places/national.json`                | Every state's roads and city labels, on the national map     | `MapPlaces`              |
| `public/data/shapes/regions/{ST}.json`                   | Region hexmap, for the six states listed above               | `RegionMap`              |
| `public/data/shapes/usmap.svg`                           | National state map                                           | SVG                      |
| `public/data/shapes/president-{2012,2024}.svg`           | Electoral vote maps (2012 is used for 2000–2020)             | SVG                      |

**[`src/lib/types.ts`](src/lib/types.ts) is the full reference for the JSON format.**
It documents the fields in each type.

## Common conventions

- **District keys** look like `PA-7`. At-large districts use `-1`, such as `AK-1`.
- **Offices** are `house`, `senate`, `governor` and `president`.
- **Parties:** candidates use abbreviations such as `Dem`, `GOP`, `Lib`, `Grn`, `Ind` and `Oth`.
  A House race's `winningParty` is `D`, `R` or `null`.
- **Numbers:** percentages run from 0 to 100. In stored House margins, positive numbers are
  Democratic leads and negative numbers are Republican leads.
- **Dates** use ISO 8601. `resultsAsOf` is `null` when a year's results are final.
- **Race status** (`status`) is `final`, `counting`, `pendingRunoff`, `vacant` or `noResults`.
  Presidential contests don't have this field.
- **Shapes** are stored as SVG path strings, not GeoJSON. Their coordinates are for drawing and
  aren't latitude and longitude. `labelPoint` is an `[x, y]` position. Different types of map
  don't share coordinates.

## Results

`data/results/{year}.json` combines three offices. Any office without elections that year is `null`:

```json
{
    "year": 2025,
    "resultsAsOf": null,
    "house": null,
    "senate": null,
    "governor": { "year": 2025, "office": "governor", "...": "..." }
}
```

The same `house`, `senate` and `governor` objects are also stored as separate files in
`public/data/results/{year}/`. If an office is `null`, it has no separate file.
Years before 2016 have only Senate and governor results, so `house` is `null` in them.

- **House** results contain `national` totals, `states` keyed by state code, and `districts` keyed
  by district.
- **Senate and governor** results contain a `races` list and `seatsNotUp`, the seats each party
  held that weren't up for election.
- **Presidential** results contain electoral vote totals, `popularVote`, the `source`, and
  `contests`. Contests are keyed by state, `DC`, or a Maine or Nebraska district such as `NE-2`.
  The `ME` and `NE` entries are for those states' two statewide electoral votes.

Each race or presidential contest has a `candidates` list. For example, this is PA-7 in 2024, with
some fields left out:

```json
{
    "stateCode": "PA",
    "districtNumber": 7,
    "contest": "DvR",
    "democraticVotes": 199626,
    "republicanVotes": 203688,
    "estimated": false,
    "candidates": [
        {
            "name": "Ryan Mackenzie",
            "party": "GOP",
            "votes": 203688,
            "percent": 50.5,
            "won": true
        },
        {
            "name": "Susan Wild",
            "party": "Dem",
            "votes": 199626,
            "percent": 49.5,
            "won": false
        }
    ],
    "winningParty": "R",
    "flipped": true,
    "status": "final"
}
```

In House, Senate and governor races, `candidates` holds the deciding round. If that was a runoff or
a ranked-choice final round, `firstRound` holds the earlier results. In House races,
`democraticVotes` and `republicanVotes` are the two sides of the two-party margin. They can include
other parties' candidates (explained in `sideNote`) or estimated votes (when `estimated` is true).

## County results

There are 1,085 county results files. They cover every presidential race on the site except Alaska's
before 2016, every Senate and governor race from 2016, and the earlier Senate and governor races that
OpenElections or the state has county figures for. [scripts/openelections](scripts/openelections/README.md)
rebuilds the OpenElections files and lists the races whose county figures differ from the statewide
result. `node scripts/mit-president.mjs --write` builds the 2000–2008 presidential results: each
state's and Maine's and Nebraska's districts' from Wikipedia, and the counties' from the MIT
Election Data and Science Lab's `countypres_2000-2024.csv` (in the repository root). Where the MIT
figures for the two main candidates are more than 0.5% off the statewide result (Maine, Mississippi
and New York in 2004, New York in 2008), it uses the state article's Wikipedia county table instead,
which adds up. This is an excerpt from
`public/data/counties/2016/president-WY.json`, with `source` shortened and only one county shown:

```json
{
    "source": {
        "name": "MIT Election Data and Science Lab",
        "license": "CC0 1.0",
        "...": "..."
    },
    "shapes": "WY",
    "note": null,
    "candidates": [
        { "name": "Hillary Clinton", "party": "Dem" },
        { "name": "Donald Trump", "party": "GOP" }
    ],
    "counties": {
        "56001": { "votes": [6890, 7602], "total": 17060 }
    }
}
```

- `votes` is in the same order as `candidates`. `total` includes all candidates, so it can be
  higher than the sum of `votes`.
- `shapes` is the name of a file in `public/data/shapes/counties/`, without `.json`. Codes in
  `counties` match the codes in that file.
- `note` explains any differences from the statewide result.
- `source` has the source's title, link and licence, plus any further details it provides.
- `index.json` lists each race as `{year}/{office}-{ST}`, with `-special` added for special
  elections. **The site only loads county results listed there.**

Most area codes are five-digit county FIPS codes, and most map files are named by state code. The
exceptions are:

| Map file      | Areas                                                                                                                 | Codes                       |
| ------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `AK`          | Alaska's state house districts before 2022                                                                            | District numbers            |
| `AK-2022`     | Alaska's state house districts from 2022                                                                              | District numbers            |
| `CT`          | Connecticut's towns                                                                                                   | Ten-digit Census town codes |
| `RI`          | Rhode Island's cities and towns                                                                                       | Ten-digit Census town codes |
| `CT-counties` | Connecticut's counties, for presidential results 2000–2008 (`node scripts/build-ct-counties.mjs` merges `CT`'s towns) | County FIPS codes           |
| `RI-counties` | Rhode Island's counties, for 2026 and presidential 2000–2008                                                          | County FIPS codes           |

## Map shapes

- **`hex{year}.json`:** state code → district number → `{ path, labelPoint }`.
- **`geo{year}.json`:** the map's `width` and `height`, plus `states`. Each state has an `outline`
  and the `path` of each district. The map uses the Albers USA projection, with Alaska and Hawaii
  as insets.
- **`geo{year}/{ST}.json`:** an `outline` and `districts`. Each district has a `path`,
  `labelPoint` and `labelRoom`, which is used to check whether its label fits.
- **`counties/{name}.json`:** `counties`, with a `name`, `path` and optional `labelPoint` for each
  area code.
- **`places/{name}.json`:** `roads` (`major` and `minor`, each one SVG path of lines) and
  `cities`, each with a `name`, `point`, `rank`, and the `anchor` and `offset` (in screen pixels)
  of its label. They use the coordinates of the county map with the same name. They are made by
  `node scripts/import-nyt-places.mjs` from The New York Times' 2024 county maps, which it fits to
  our county maps.
- **`national-counties.json` and `places/national.json`:** the presidential map by county. The
  first is a TopoJSON topology, already projected (Albers USA, Alaska and Hawaii as insets), with
  `counties` (U.S. Census Bureau counties from us-atlas, ids FIPS codes), `states`, and Alaska's
  state house districts (`ak2016`, `ak2022`). Connecticut and Rhode Island are drawn by county; the
  site adds their town results up by the county code their town codes start with. The second
  holds every state's `places/{name}.json` moved onto the same map, each city with its `st`. Both
  are made by `node scripts/build-national-counties.mjs`, which fits each state's own county map
  onto the national one (county centres, then the state outline) and fails if any state is off by
  more than half a pixel. Run it again after changing a county map or a places file.
- **`regions/{ST}.json`:** `regions`, each with a `name`, `path`, `labelPoint` and list of county
  codes. Some also have label settings.
- **SVG maps:** `usmap.svg` identifies states with lowercase codes in `data-st`. The presidential
  maps identify places with `data-unit`, such as `PA`, `DC` or `NE-2`.

## Editing the data

1. If you change House, Senate or governor results, update both `data/results/{year}.json` and the
   matching file in `public/data/results/{year}/`. The tests check that they match. Presidential
   results have only one copy.
2. Update any totals affected by your change. House state and national totals are stored in the
   files and aren't recalculated by the build.
3. If you add or remove county results, update `public/data/counties/index.json`. If you add an
   election year, update `data/meta/states.json` and add any map shapes it needs.
4. If you change the format, update `src/lib/types.ts`. For a new type of JSON file, also update
   the list in `scripts/validate-data.ts`.
5. Check your changes:

    ```sh
    npm ci            # install dependencies (needed the first time)
    npm run validate  # check JSON files against src/lib/types.ts
    npm test          # check the results and the code that uses them
    ```

`npm run build` also validates the data. When changes are pushed to `main`, GitHub Actions runs the
tests and build before publishing, so a failure in either stops the update.

Some code comments mention scripts in `../pipeline/`. They generated some of the data, but aren't
in this repository.

## Sources

Results come from the Associated Press, Wikipedia, the MIT Election Data and Science Lab, Call the
Map (with data from civicAPI), OpenElections, and state election offices. The Downballot provides House district
maps and the presidential results by district used in House estimates. County maps come from the
U.S. Census Bureau; the roads and cities drawn on them come from The New York Times.

Sources have different licences, including CC BY-SA 4.0, CC BY 4.0 and CC0 1.0. See the site's
[credits](src/components/static/Credits.astro) for details. Each county results file also gives its
own source and licence.
