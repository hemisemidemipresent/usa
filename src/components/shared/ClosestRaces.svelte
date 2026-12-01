<!-- The closest races of a year for one office. Rows can open the race's districts or counties. -->
<script lang="ts">
    import { textColorOnFill } from "../../lib/colors.ts";
    import { closestRacesSubtitle, closestRacesTitle } from "../../lib/copy.ts";
    import { formatMargin, partyAbbreviation } from "../../lib/margins.ts";
    import type { CloseRace } from "../../lib/summaries.ts";
    import type { ElectionYear, Office } from "../../lib/types.ts";

    interface Props {
        rows: CloseRace[];
        office: Office;
        year: ElectionYear;
        /** Called when a row is selected; without it, rows are plain text. */
        onOpenRace?: (row: CloseRace) => void;
    }

    let { rows, office, year, onOpenRace }: Props = $props();
</script>

<section class="section" aria-labelledby="closest-title">
    <h2 id="closest-title">{closestRacesTitle(office, year)}</h2>
    <p class="section-subtitle">{closestRacesSubtitle(office)}</p>
    {#if rows.length === 0}
        <p class="empty">No results for {year} yet.</p>
    {:else}
        <table class="race-table">
            <thead>
                <tr>
                    <th class="rank" scope="col">#</th>
                    <th scope="col">Race</th>
                    <th scope="col">Winner</th>
                    <th class="number" scope="col">Margin</th>
                </tr>
            </thead>
            <tbody>
                {#each rows as row, i (row.label)}
                    <tr>
                        <td class="rank">{i + 1}</td>
                        <td>
                            {#if onOpenRace}<button
                                    class="race-name"
                                    type="button"
                                    onclick={() => onOpenRace(row)}
                                >
                                    {row.label}
                                </button>{:else}<span class="race-name">
                                    {row.label}
                                </span>{/if}{#if row.flipped}<span
                                    class="flip-badge"
                                >
                                    Flip
                                </span>{/if}
                        </td>
                        <td>
                            {#if row.winner}{row.winner.name}
                                <span class="winner-party">
                                    ({partyAbbreviation(row.winner.party)})
                                </span>{:else}–{/if}
                        </td>
                        <td class="number">
                            <span
                                class="margin-pill"
                                style:background={row.fill}
                                style:color={textColorOnFill(row.fill)}
                            >
                                {formatMargin(row.margin, row.side)}
                            </span>
                        </td>
                    </tr>
                {/each}
            </tbody>
        </table>
    {/if}
</section>

<style>
    .empty {
        color: var(--muted);
        margin: 0;
    }
    .race-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 15px;
    }
    th {
        font: 500 12px var(--mono);
        color: var(--muted);
        text-align: left;
        padding: 6px 8px 6px 0;
        border-bottom: 1px solid var(--ink);
        font-weight: 500;
    }
    td {
        padding: 7px 8px 7px 0;
        border-bottom: 1px solid var(--hairline);
        vertical-align: middle;
    }
    th.number,
    td.number {
        text-align: right;
        padding-right: 0;
    }
    .rank {
        font: 400 13px var(--mono);
        color: var(--muted);
        width: 2.2em;
    }
    .race-name {
        font-weight: 700;
    }
    button.race-name {
        background: none;
        border: 0;
        padding: 0;
        cursor: pointer;
        text-align: left;
        text-decoration: underline;
        text-decoration-color: var(--hairline);
        text-underline-offset: 3px;
    }
    button.race-name:hover {
        text-decoration-color: currentColor;
    }
    .winner-party {
        color: var(--muted);
        font-size: 14px;
    }
    .margin-pill {
        display: inline-block;
        min-width: 62px;
        text-align: center;
        padding: 2px 6px;
        font: 500 13px var(--margin-mono);
        font-variant-numeric: tabular-nums;
    }
    .flip-badge {
        font: 500 11px var(--mono);
        border: 1px solid currentColor;
        padding: 0 4px;
        margin-left: 6px;
        color: var(--muted);
        vertical-align: 1px;
    }
</style>
