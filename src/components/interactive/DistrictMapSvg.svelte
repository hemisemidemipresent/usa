<!--
    One state's district map in its pop-up: filled districts and their number labels. Used for
    both the hexagon and the geographic shapes.
-->
<script lang="ts" module>
    export interface PopUpDistrict {
        number: string;
        path: string;
        labelPoint: [number, number];
        /** False where the district is too small for its number. */
        showLabel: boolean;
    }
</script>

<script lang="ts">
    import { districtPaint, flipPatternsMarkup } from "../../lib/flip-patterns.ts";
    import { NO_DATA_TEXT } from "../../lib/colors.ts";
    import type { LegendHighlight } from "../../lib/legend-highlight.svelte.ts";
    import { districtTextColor } from "../../lib/margins.ts";
    import { districtKey, houseRaceFor } from "../../lib/summaries.ts";
    import type { HouseResults, StateCode } from "../../lib/types.ts";

    interface Props {
        stateCode: StateCode;
        stateName: string;
        house: HouseResults;
        districts: PopUpDistrict[];
        viewBox: string;
        fontSize: number;
        strokeWidth: number;
        /** What the legend picks out. */
        highlight: LegendHighlight;
    }

    let {
        stateCode,
        stateName,
        house,
        districts,
        viewBox,
        fontSize,
        strokeWidth,
        highlight,
    }: Props = $props();
</script>

<svg
    {viewBox}
    xmlns="http://www.w3.org/2000/svg"
    role="img"
    aria-label="{stateName} congressional districts"
>
    <defs>{@html flipPatternsMarkup("pop-up", viewBox)}</defs>
    {#each districts as district (district.number)}
        {@const race = houseRaceFor(house, stateCode, district.number)}
        <path
            class="district"
            class:dimmed={highlight.dimsDistrict(race)}
            data-district={districtKey(stateCode, district.number)}
            d={district.path}
            fill={districtPaint(race, "pop-up")}
            fill-rule="evenodd"
            stroke="var(--panel)"
            stroke-width={strokeWidth}
            stroke-linejoin="round"
        />
    {/each}
    {#each districts as district (district.number)}
        {#if district.showLabel}
            {@const race = houseRaceFor(house, stateCode, district.number)}
            <text
                x={district.labelPoint[0]}
                y={district.labelPoint[1]}
                text-anchor="middle"
                dominant-baseline="central"
                font-size={fontSize}
                fill={highlight.dimsDistrict(race)
                    ? NO_DATA_TEXT
                    : districtTextColor(race)}
                pointer-events="none"
            >
                {districts.length === 1 ? "AL" : district.number}
            </text>
        {/if}
    {/each}
</svg>

<style>
    svg {
        width: 100%;
        height: auto;
        max-height: 62vh;
        display: block;
    }
    text {
        font-family: var(--mono) !important;
        font-weight: 500 !important;
    }
    .district {
        cursor: pointer;
        transition: opacity 0.2s ease;
    }
    .district:hover {
        filter: brightness(0.86);
    }
</style>
