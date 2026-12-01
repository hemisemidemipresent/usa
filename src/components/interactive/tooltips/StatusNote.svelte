<!--
    A line for races that are not final: a pending runoff (same wording as the original page),
    a race still being counted, a vacant seat, or a race whose results are not in the data yet.
    Final races show nothing.
-->
<script lang="ts">
    import type { RaceProgress } from "../../../lib/types.ts";

    interface Props {
        race: RaceProgress;
    }

    let { race }: Props = $props();
</script>

{#if race.status === "pendingRunoff"}
    <div class="meta">Runoff not yet held. First-round results:</div>
{:else if race.status === "counting"}
    <div class="meta">
        Not yet called · {race.eevp}% of expected vote counted
    </div>
{:else if race.status === "vacant"}
    <div class="meta">Vacant seat</div>
{:else if race.status === "noResults"}
    <div class="meta">Election held; results not yet added.</div>
{/if}
