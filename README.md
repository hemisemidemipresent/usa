# Yet another election results viewer

Interactive maps of U.S. House, Senate, governor and presidential election results,
with breakdown to congressional districts and counties.
Built with [Astro](https://astro.build) and [Svelte](https://svelte.dev).

**Live site:** <https://hemisemidemipresent.github.io/usa/>

## Features

### Elections covered

| Office    | Years                              |
| --------- | ---------------------------------- |
| House     | 2016, 2018, 2020, 2022, 2024, 2026 |
| Senate    | 2016, 2018, 2020, 2022, 2024, 2026 |
| Governor  | Every year from 2016 to 2026       |
| President | Every four years from 2000 to 2024 |

The 2026 results are as of November 23, 2026, with two House runoffs (LA-5 and LA-6) pending.
The site doesn't update live.

### National maps

- **House:** by state (estimated popular vote) or by district. Districts can be drawn as hexagons
  or with their real boundaries.
- **Senate and Governor:** states coloured by the margin between the top two candidates. A special
  Senate election held alongside a regular one appears as a circle on the state.
- **President:** electoral votes by state and DC, including Maine's and Nebraska's districts.
- Stripes mark flipped seats/states
- Hovering shows details such as candidates, votes and margins.
- Hovering over a margin band, "Uncontested" or "Flipped" in the legend dims every other seat;
  clicking keeps it so until clicked again.

### State pop-ups

Click a state or district to open its pop-up.

- **House:** the state's seats, popular vote and district map, as hexagons or real boundaries.
- **Senate, governor and president:** the statewide result and a map by county, with a link to the
  source of the county results. There are two ways to view the map:
    - **Margin** colours each county on a continuous scale.
    - **Size of lead** draws circles whose area is proportional to the lead in votes.
- **Regions:** Georgia, Iowa, Ohio, Pennsylvania, Texas and Wisconsin can also be shown as a
  hexmap of regions, sized by votes cast (currently experimental). Results are added up from the counties.
- Some places don't use counties:
    - Alaska uses state house districts.
    - Connecticut uses towns.
    - DC is a single area.
- If a state has both a regular and a special election, the pop-up can switch between them.

### Comparing elections

- **National:** `/compare/` (the "Compare" button beside the map switch) shades every county by its
  swing between two Senate, governor or presidential elections, such as 2026 Senate against 2024
  President. Only counties with results in both are compared. Click one to compare its state's races.
- **By state:** `/compare/PA/`, for example (the "Compare" button in a state's pop-up), compares two
  of the state's races by margin or by votes.

### Totals and close races

- Seat totals for each party, including Senate seats and governorships that weren't up for
  election, or electoral votes and the national popular vote for presidential elections.
- An estimated national House popular vote. Uncontested and same-party races use an estimate based
  on presidential results. Hover over one of these districts to see the calculation.
- A list of each election's closest races, which open the state's pop-up when selected.

The site's "How to read this" section explains the margins and estimates in full.

### Navigation and display

- Each office and year has its own page, such as `/2024/senate/`. The home page shows the
  latest House results. Changing the office or year within a page doesn't change its address.
- <kbd>←</kbd> and <kbd>→</kbd> change the year, or the office when an office tab is focused. With
  a county pop-up open, they skip years without that type of race in the state.
  <kbd>Esc</kbd> closes a pop-up.
- There are switches for dark mode and for showing margins on the national state maps. The browser
  remembers both; dark mode follows the system setting until it is changed.

## Data

Documentation on how data is handled can be found in [./data.md](./data.md)
