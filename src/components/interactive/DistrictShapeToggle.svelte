<!-- Switches the House district maps between hexagons and the geographic map. -->
<script lang="ts">
    import type { DistrictShapeKind } from "../../lib/types.ts";

    interface Props {
        value: DistrictShapeKind;
        onSelect: (value: DistrictShapeKind) => void;
        labelledBy?: string;
        label?: string;
    }

    let { value, onSelect, labelledBy, label }: Props = $props();

    const options: { value: DistrictShapeKind; text: string }[] = [
        { value: "hex", text: "Hexagons" },
        { value: "geo", text: "Geographical" },
    ];
</script>

<div
    class="segmented"
    role="group"
    aria-labelledby={labelledBy}
    aria-label={label}
>
    {#each options as option (option.value)}<button
            type="button"
            aria-pressed={value === option.value}
            onclick={() => onSelect(option.value)}
        >
            {option.text}
        </button>{/each}
</div>
