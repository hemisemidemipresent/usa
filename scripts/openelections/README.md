# OpenElections import

These scripts build Senate and governor county results from
[OpenElections](https://openelections.net/) for 1994–2026. They also build the statewide Senate
and governor results for 1994–2015 from Wikipedia. Maryland, North Carolina and Virginia come from
Tenjin25's forks of the OpenElections repositories. North Carolina is pinned to the commit that was
imported (see `paths.mjs`).

Downloads and intermediate files go in a work folder outside the repository, which takes several
GB. It defaults to `usa-openelections` in the system temp folder; set `OE_WORK` to use another.
The scripts need Node, git and curl.

Run them from the repository root, in this order:

```sh
node scripts/openelections/fetch.mjs            # OpenElections CSVs and Census town tables
node --max-old-space-size=12000 scripts/openelections/parse.mjs   # Senate/governor rows → agg/{st}.json
node scripts/openelections/wiki-fetch.mjs       # Wikipedia race articles, 1990–2015
node scripts/openelections/wiki-parse.mjs       # their election boxes → wiki/parsed.json
node scripts/openelections/wiki-races.mjs       # → wiki-races.json
node scripts/openelections/senate-notup.mjs     # Senate seats not up → senate-notup.json
node scripts/openelections/official-ny.mjs      # some NY races from the State Board → official/
node scripts/openelections/official-hi.mjs      # HI races 2000+ from the Office of Elections (needs pdftotext)
node scripts/openelections/official-pdf.mjs     # AR and KY 2014 from state PDFs (needs pdftotext)
node scripts/openelections/ri-towns.mjs         # RI town map from the Census (run once)
node scripts/openelections/official-ri.mjs      # RI by town, 2008+, from the Board of Elections (needs unzip)
node scripts/openelections/official-ma.mjs      # MA 1994+, from electionstats.state.ma.us, towns added up by county
node scripts/openelections/official-fl.mjs      # FL 1994+, from the Division of Elections' county reports
node scripts/openelections/official-ct.mjs      # CT by town, from electionhistory.ct.gov (rate-limited; cached)
node scripts/openelections/official-wv.mjs      # WV 2008–2012, certified county rows from the old Results Center
node --max-old-space-size=12000 scripts/openelections/build.mjs           # dry run: writes report.json
node --max-old-space-size=12000 scripts/openelections/build.mjs --write   # writes into the repository
node scripts/openelections/discrepancies.mjs    # county totals against statewide results
```

`discrepancies.mjs` takes `--from YEAR`, and `--markdown` or `--json` for its output.

`fetch.mjs` and `parse.mjs` take state codes to limit them to some states. Without `--write`,
`build.mjs` changes nothing but `report.json` in the work folder. To see each OpenElections
source's totals for a race, run `debug.mjs 2018/senate-CA`.

`build.mjs` works out which file to use for each race:

- It tries every OpenElections source for the race's date: a statewide file, or a set of
  per-county files. It also tries January and February of the next year, for runoffs.
- It keeps the source whose totals for the top two candidates are closest to the statewide
  result. A source more than 5% off is not used.
- For a race that already has county results from another source, it replaces them only when
  OpenElections has every county and its top two candidates are at least as close to the
  statewide result.

Its notes give any missing counties, and any differences of more than 0.5% from the statewide
result.

A file in `official/` (from `official-ny.mjs`, `official-hi.mjs`, `official-pdf.mjs`, `official-ri.mjs`,
`official-ma.mjs`, `official-fl.mjs`, `official-ct.mjs` and `official-wv.mjs`) is a race's
county results taken whole from the state's official results, and is used in place of any other
source. Its figures add up to the certified statewide result, apart from any votes the state does
not assign to a county, which its note gives (Hawaii's overseas ballots for federal offices, through
2014; Maine's overseas and military ballots; Rhode Island's Federal Precincts; Florida's federal absentee ballots in 1994–2000). The Maine files (2012–2024) were made by hand from the
Secretary of State's spreadsheets, whose site refuses scripted downloads: each file's `source.url`
is the spreadsheet it came from, and its county figures are the sums of its towns. Nevada 2012 Senate
and 2014 governor were copied by hand from the Secretary of State's results pages (which also refuse
scripted downloads), and Florida 2014 governor from the Division of Elections' county report; each
file's `source.url` is the page.

These were also made by hand, each from the state file in its `source.url`, and each adds up to the
certified statewide result apart from what its note gives: Washington 2012 Senate and governor,
Wisconsin's 2012 recall election for governor, North Carolina 2012 governor (its precinct file, summed
by county), Utah 2012 Senate and governor, Nebraska 2012 Senate, Alabama and Iowa 2014 Senate and
governor, Texas 2014 Senate and governor, Kansas 2014 governor (transcribed from the scanned
results and checked against its printed totals), Maryland 2012 Senate and 2014 governor, and Maine 2014 Senate and governor (from its spreadsheets' county totals). Iowa's and
Maine's sites refuse scripted downloads, so their files were read in a browser.

Connecticut's results site has no town figures for 1998–2010. The files for 1998 Senate and
governor, 2004 Senate and 2010 Senate and governor were transcribed from the scanned Statements of
Vote (`source.url`), with OCR as a cross-check, and kept only where each column adds up to the
printed totals. The 1998 Senate file's note gives a 200-vote gap that is in the document itself.

Rhode Island's map is its 39 cities and towns, as Connecticut's is its towns. `official-ri.mjs` also
writes the presidential files (2012–2024) by town. The 2026 Rhode Island files, by county, are
drawn on the old county map, `RI-counties`, until the state publishes its 2026 results by town.

Nevada's "None of these candidates" is a ballot choice and is kept as a candidate in the statewide
results (party `NPD`), as the state reports it.

Two kinds of fix are applied to county files from other sources, each noted in the file:

- `PATCHES` in `build.mjs`: counties whose figures did not add up, taken from OpenElections.
- `corrections.json`: counties corrected by hand, mostly from the states' official results. Each
  entry applies only to a file from its `source`; votes are keyed by candidate name, and a
  `total`, when given, is the official one. `replaceNote` replaces the source file's note rather
  than adding to it.

After `--write`, run `npm run validate` and `npm test`.
