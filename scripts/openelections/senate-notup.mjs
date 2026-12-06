// Senate seats not up in each even year 1994–2014, from Wikipedia's "{year} United States Senate elections".
// usage: node scripts/openelections/senate-notup.mjs   (after wiki-fetch.mjs)
import fs from "fs";
import { WORK } from "./paths.mjs";
const out = {};
for (const y of [
    1994, 1996, 1998, 2000, 2002, 2004, 2006, 2008, 2010, 2012, 2014,
]) {
    const t = JSON.parse(
        fs.readFileSync(`${WORK}/wiki/years/senate-${y}.json`),
    ).parse.wikitext.replace(/<!--[\s\S]*?-->/g, "");
    const i = t.search(/\|\s*Not up\s*\n/i);
    if (i < 0) {
        console.log(y, "no Not up row");
        continue;
    }
    const hs = t.lastIndexOf("Parties", i);
    const lines = t.slice(hs, i).split("\n");
    // header names: '!' lines between the first '|-' and the next '|-'
    const names = [];
    let inHead = false;
    for (const l of lines) {
        if (/^\|-/.test(l)) {
            if (names.length) break;
            inHead = true;
            continue;
        }
        if (inHead && /^!/.test(l) && !/Total|rowspan/.test(l))
            names.push(
                l
                    .replace(/^!\s*/, "")
                    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
                    .replace(/\{\{party shortname\|([^}]*)\}\}/i, "$1")
                    .trim(),
            );
    }
    const vals = [];
    for (const l of t.slice(i).split("\n").slice(1)) {
        if (/^!/.test(l) || /^\|-/.test(l)) break;
        if (/^\|/.test(l)) vals.push(l.split("|").pop().trim());
    }
    const row = { democratic: 0, republican: 0, independent: 0 };
    names.forEach((n, k) => {
        const v = Number(vals[k]?.replace(/[^\d]/g, "") || 0);
        if (/^Republican/i.test(n)) row.republican += v;
        else row.democratic += v; // Democrats and the independents and others who caucus with them
    });
    out[y] = row;
    console.log(y, names.join("/"), "=>", vals.join("/"), JSON.stringify(row));
}
fs.writeFileSync(`${WORK}/senate-notup.json`, JSON.stringify(out, null, 1));
