<!-- A formatted margin in its side's text colour, e.g. "D+12.3" in blue. -->
<script lang="ts">
    import { PARTY_TEXT_COLORS, type Side } from "../../lib/colors.ts";
    import { formatMargin, marginSide } from "../../lib/margins.ts";

    interface Props {
        margin: number;
        side?: Side | null;
    }

    let { margin, side = null }: Props = $props();
</script>

<span class="margin" style:color={PARTY_TEXT_COLORS[marginSide(margin, side)]}>
    {formatMargin(margin, side)}
</span>

<style>
    .margin {
        font-family: var(--margin-mono);
    }
</style>
