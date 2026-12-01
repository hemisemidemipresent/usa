/**
 * Works around a bug in @astrojs/svelte 9.1.x (dist/editor.cjs), which `astro check` uses to type
 * Svelte components. It builds a replacement string containing `$$Component` and passes it to
 * String.prototype.replace, which turns `$$` into `$`. The generated type then refers to an
 * undefined `$Component`, so every Svelte component appears to take no props.
 *
 * Runs on `npm install` (postinstall). Idempotent; once a fixed release is installed the pattern
 * is no longer found and this does nothing.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const editorPath = fileURLToPath(
    new URL("../node_modules/@astrojs/svelte/dist/editor.cjs", import.meta.url),
);
// Exactly two dollar signs (not already four). The replacement is a function, because a
// replacement *string* would itself turn `$$` into `$`.
const broken = /__AstroComponent_ = (?<!\$)\$\$Component as unknown/;
const fixed = "__AstroComponent_ = $$$$Component as unknown";

if (existsSync(editorPath)) {
    const source = readFileSync(editorPath, "utf8");
    if (broken.test(source)) {
        writeFileSync(
            editorPath,
            source.replace(broken, () => fixed),
        );
        console.log("Patched @astrojs/svelte editor types ($$Component).");
    }
}
