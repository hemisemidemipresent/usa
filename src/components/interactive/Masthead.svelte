<!-- Top bar: wordmark, office tabs (arrow keys move between them) and the settings switches. -->
<script lang="ts">
    import { OFFICE_TAB_LABELS } from "../../lib/copy.ts";
    import type { Office } from "../../lib/types.ts";
    import MarginToggle from "./MarginToggle.svelte";
    import ThemeToggle from "./ThemeToggle.svelte";

    interface Props {
        office: Office;
        onSelectOffice: (office: Office) => void;
    }

    let { office, onSelectOffice }: Props = $props();

    const offices: Office[] = ["house", "senate", "governor", "president"];
    let tabList: HTMLElement;

    function moveBetweenTabs(event: KeyboardEvent) {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        const tabs = [...tabList.querySelectorAll("button")];
        const index = tabs.indexOf(document.activeElement as HTMLButtonElement);
        if (index < 0) return;
        const step = event.key === "ArrowRight" ? 1 : tabs.length - 1;
        const next = tabs[(index + step) % tabs.length];
        next?.focus();
        next?.click();
    }
</script>

<header class="masthead">
    <div class="masthead-inner">
        <div class="wordmark">
            <svg width="22" height="14" viewBox="0 0 22 14" aria-hidden="true">
                <rect width="10" height="14" fill="var(--democratic-text)" />
                <rect
                    x="12"
                    width="10"
                    height="14"
                    fill="var(--republican-text)"
                />
            </svg>
            Yet another results website
        </div>
        <nav
            class="office-tabs"
            role="tablist"
            aria-label="Office"
            bind:this={tabList}
            onkeydown={moveBetweenTabs}
        >
            {#each offices as tab (tab)}
                <button
                    type="button"
                    role="tab"
                    aria-selected={tab === office}
                    onclick={() => onSelectOffice(tab)}
                >
                    {OFFICE_TAB_LABELS[tab]}
                </button>
            {/each}
        </nav>
        <div class="settings"><MarginToggle /><ThemeToggle /></div>
    </div>
</header>

<style>
    .masthead {
        border-bottom: 1px solid var(--hairline);
    }
    .masthead-inner {
        max-width: 1080px;
        margin: 0 auto;
        padding: 0 20px;
        display: flex;
        align-items: stretch;
        gap: 36px;
    }
    .wordmark,
    .settings {
        align-self: center;
    }
    .settings {
        margin-left: auto;
        display: flex;
        flex: none;
        gap: 20px;
    }
    .wordmark {
        font-weight: 800;
        font-size: 17px;
        letter-spacing: -0.01em;
        font-variation-settings: "wdth" 88;
        /*font: 900 16px var(--mono);
        letter-spacing: -0.05em;*/
        display: flex;
        align-items: center;
        gap: 8px;
    }
    .wordmark svg {
        display: block;
    }
    .office-tabs {
        display: flex;
        gap: 24px;
        overflow-x: auto;
        scrollbar-width: none;
    }
    .office-tabs button {
        background: none;
        border: 0;
        border-bottom: 4px solid transparent;
        padding: 16px 0 12px;
        margin-bottom: -1px;
        cursor: pointer;
        font-weight: 700;
        font-size: 17px;
        letter-spacing: -0.005em;
        color: var(--muted);
        white-space: nowrap;
    }
    .office-tabs button:hover {
        color: var(--ink);
    }
    .office-tabs button[aria-selected="true"] {
        color: var(--ink);
        border-bottom-color: var(--ink);
    }
    /* The office tabs get their own row, under the wordmark and settings. */
    @media (max-width: 980px) {
        .masthead-inner {
            flex-wrap: wrap;
            gap: 0 16px;
        }
        .wordmark {
            padding-top: 10px;
        }
        /* with the button's own 6px, 10px above the switch as in the original */
        .settings {
            padding-top: 4px;
        }
        .office-tabs {
            order: 3;
            width: 100%;
            gap: 20px;
        }
        .office-tabs button {
            padding: 8px 0 8px;
            font-size: 16px;
        }
    }
    /* On phones the settings have their own row too. */
    @media (max-width: 560px) {
        .masthead-inner {
            padding: 0 14px;
        }
        .settings {
            width: 100%;
            margin-left: 0;
        }
    }
</style>
