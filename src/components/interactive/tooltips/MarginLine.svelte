<!-- The big margin at the top of a tooltip, optionally marked "(estimated)". -->
<script lang="ts">
    import { PARTY_TEXT_COLORS, type Side } from "../../../lib/colors.ts";
    import { formatMargin, marginSide } from "../../../lib/margins.ts";

    interface Props {
        margin: number;
        side?: Side | null;
        estimated?: boolean;
    }

    let { margin, side = null, estimated = false }: Props = $props();
</script>

<span
    class="margin-line"
    style:color={PARTY_TEXT_COLORS[marginSide(margin, side)]}
>
    <b>{formatMargin(margin, side)}</b>{#if estimated}
        <small>(estimated)</small>{/if}
</span>
