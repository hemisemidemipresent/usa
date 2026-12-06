// Parse Wikipedia race articles' election boxes into general-election (and runoff) results.
// usage: node scripts/openelections/wiki-parse.mjs   (reads wiki/articles-*.json, writes wiki/parsed.json)
import fs from "fs";
import { WORK } from "./paths.mjs";

const args = fs
    .readdirSync(`${WORK}/wiki`)
    .filter((f) => /^articles-.*\.json$/.test(f))
    .map((f) => `${WORK}/wiki/${f}`);
const outFile = `${WORK}/wiki/parsed.json`;

/** Top-level templates in wikitext, with their start offsets. */
function templates(text) {
    const out = [];
    let depth = 0,
        start = -1;
    for (let i = 0; i < text.length - 1; i++) {
        if (text[i] === "{" && text[i + 1] === "{") {
            if (depth === 0) start = i;
            depth++;
            i++;
        } else if (text[i] === "}" && text[i + 1] === "}") {
            if (depth > 0) {
                depth--;
                i++;
                if (depth === 0)
                    out.push({ start, body: text.slice(start + 2, i - 1) });
            }
        }
    }
    return out;
}

/** Split a template body on top-level pipes into name and params. */
function params(body) {
    const parts = [];
    let depth = 0,
        sq = 0,
        cur = "";
    for (let i = 0; i < body.length; i++) {
        const c = body[i],
            n = body[i + 1];
        if (c === "{" && n === "{") {
            depth++;
            cur += "{{";
            i++;
            continue;
        }
        if (c === "}" && n === "}") {
            depth--;
            cur += "}}";
            i++;
            continue;
        }
        if (c === "[" && n === "[") {
            sq++;
            cur += "[[";
            i++;
            continue;
        }
        if (c === "]" && n === "]") {
            sq--;
            cur += "]]";
            i++;
            continue;
        }
        if (c === "|" && depth === 0 && sq === 0) {
            parts.push(cur);
            cur = "";
            continue;
        }
        cur += c;
    }
    parts.push(cur);
    const name = parts
        .shift()
        .trim()
        .toLowerCase()
        .replace(/_/g, " ")
        .replace(/\s+/g, " ");
    const p = {};
    let pos = 1;
    for (const part of parts) {
        const eq = part.indexOf("=");
        if (eq > 0 && !/[{[]/.test(part.slice(0, eq)))
            p[part.slice(0, eq).trim().toLowerCase()] = part
                .slice(eq + 1)
                .trim();
        else p[pos++] = part.trim();
    }
    return { name, p };
}

export function plain(s) {
    if (!s) return "";
    let t = s
        .replace(/<ref[^>]*\/>/gi, "")
        .replace(/<ref[\s\S]*?<\/ref>/gi, "")
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/<br\s*\/?>/gi, " ")
        .replace(/<[^>]+>/g, "");
    // drop templates like {{efn|...}}, {{refn}}, keep {{sortname|A|B}} → A B, {{nowrap|x}} → x
    for (let k = 0; k < 5; k++)
        t = t.replace(/\{\{([^{}]*)\}\}/g, (_, b) => {
            const parts = b.split("|");
            const n = parts[0].trim().toLowerCase();
            if (/^(sortname|sort name)$/.test(n))
                return `${parts[1]} ${parts[2]}`;
            if (/^(nowrap|nobr|small|nobold|sic|abbr)$/.test(n))
                return parts[1] ?? "";
            if (/^(sort)$/.test(n)) return parts[2] ?? parts[1] ?? "";
            return "";
        });
    t = t
        .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
        .replace(/\[https?:\S+\s([^\]]*)\]/g, "$1");
    t = t
        .replace(/'''?/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/[†‡*]/g, "");
    t = t
        .replace(/\((incumbent|inc\.)\)/gi, "")
        .replace(/\s+/g, " ")
        .trim();
    return t;
}
/** The governor's name from a ticket ({{ubl|Gov|Lt}}, a plainlist, or "Gov<br>Lt"). */
function firstName(raw) {
    let s = raw
        .replace(/<ref[\s\S]*?<\/ref>|<ref[^>]*\/>|<!--[\s\S]*?-->/gi, "")
        .trim();
    const t = templates(s)[0];
    if (t && t.start === 0) {
        const { name, p } = params(t.body);
        if (
            /^(ubl|unbulleted list|plainlist|plain list|hlist|flatlist|nowrap|bulleted list|ublist)$/.test(
                name,
            )
        ) {
            const first = p[1] ?? "";
            s =
                first
                    .split(/\n\s*\*\s*|^\s*\*\s*/)
                    .map((x) => x.trim())
                    .filter(Boolean)[0] ?? first;
        }
    }
    s =
        s
            .split(/<br\s*\/?>|\n/i)
            .map((x) => x.trim())
            .filter((x) => plain(x))[0] ?? s;
    return plain(s.replace(/^\*\s*/, ""));
}
const num = (s) => {
    const m = plain(s)
        .replace(/[,\s]/g, "")
        .match(/^-?\d+(\.\d+)?/);
    return m ? Number(m[0]) : null;
};

/** Templates at every depth, in document order (election boxes are sometimes nested in others). */
function allTemplates(text, offset = 0, out = []) {
    for (const t of templates(text)) {
        out.push({ start: offset + t.start, body: t.body });
        if (t.body.includes("{{"))
            allTemplates(t.body, offset + t.start + 2, out);
    }
    return out;
}

function parseBoxes(text) {
    const tpls = allTemplates(text).sort((a, b) => a.start - b.start);
    const boxes = [];
    let cur = null;
    for (const t of tpls) {
        const { name, p } = params(t.body);
        if (name === "election results") {
            const box = {
                title: "Election results",
                rawTitle: "",
                candidates: [],
                total: null,
                holdGain: null,
                start: t.start,
            };
            for (
                let n = 1;
                p[`votes${n}`] != null || p[`cand${n}`] != null;
                n++
            ) {
                const v = num(p[`votes${n}`]);
                if (v == null) continue;
                box.candidates.push({
                    name: firstName(p[`cand${n}`] ?? ""),
                    party: plain(p[`party${n}`] ?? ""),
                    votes: v,
                    percent: null,
                    winner: /'''/.test(p[`cand${n}`] ?? ""),
                });
            }
            if (p.writein && num(p.writein))
                box.candidates.push({
                    name: "Write-ins",
                    party: "Write-in",
                    votes: num(p.writein),
                    writeIn: true,
                });
            boxes.push(box);
            continue;
        }
        if (name.startsWith("election box begin")) {
            cur = {
                title: plain(p.title ?? ""),
                rawTitle: p.title ?? "",
                candidates: [],
                writeIn: 0,
                total: null,
                holdGain: null,
                start: t.start,
            };
            boxes.push(cur);
        } else if (!cur) continue;
        else if (name.startsWith("election box end")) cur = null;
        else if (
            /^election box (winning )?candidate/.test(name) ||
            /^election box (winning )?candidate with party link/.test(name)
        ) {
            const partyRaw = p.party ?? "";
            const partyLink = /with party link/.test(name)
                ? plain(partyRaw)
                : plain(partyRaw);
            cur.candidates.push({
                name: firstName(p.candidate ?? ""),
                party: partyLink,
                votes: num(p.votes),
                percent: num(p.percentage),
                winner: /winning/.test(name),
            });
        } else if (
            /^election box write-?in/.test(name) ||
            /^election box (other|scattering|blank|none of)/.test(name)
        ) {
            const v = num(p.votes);
            if (/write|other|scatter/.test(name) && v != null)
                cur.candidates.push({
                    name: "Write-ins",
                    party: "Write-in",
                    votes: v,
                    percent: num(p.percentage),
                    winner: false,
                    writeIn: true,
                });
            // Nevada's "None of these candidates" line: a ballot choice, listed as one in the results.
            else if (/none of/.test(name) && v != null)
                cur.candidates.push({
                    name: "None of these candidates",
                    party: "",
                    votes: v,
                    percent: num(p.percentage),
                    winner: false,
                });
        } else if (/^election box total/.test(name)) cur.total = num(p.votes);
        else if (/^election box (gain|hold)/.test(name))
            cur.holdGain = {
                type: /gain/.test(name) ? "gain" : "hold",
                winner: plain(p.winner ?? ""),
                loser: plain(p.loser ?? ""),
            };
        else if (
            /^election box (turnout|majority|rejected|registered|margin|invalid|swing|plurality)/.test(
                name,
            )
        ) {
        }
    }
    return boxes;
}

function nominees(ib) {
    const out = [];
    for (let n = 1; n <= 9; n++) {
        const v = num(ib["popular_vote" + n] ?? "");
        if (v == null) continue;
        out.push({
            name: firstName(ib["nominee" + n] ?? ib["candidate" + n] ?? ""),
            party: plain(ib["party" + n] ?? ""),
            votes: v,
            percent: num(ib["percentage" + n] ?? ""),
        });
    }
    return out;
}

const out = {};
for (const f of args) {
    const data = JSON.parse(fs.readFileSync(f, "utf8"));
    for (const a of Object.values(data)) {
        if (!a.content) continue;
        // a regular title that redirects to a special (or vice versa) is kept under the resolved title
        const boxes = parseBoxes(a.content).filter((b) => b.candidates.length);
        const ib = (() => {
            const t = templates(a.content).find((t) =>
                /^infobox election/i.test(t.body.trim()),
            );
            return t ? params(t.body).p : {};
        })();
        out[a.title] = {
            y: a.y,
            st: a.st,
            office: a.office,
            special: a.special,
            title: a.title,
            resolved: a.resolved,
            revid: a.revid,
            boxes,
            infobox: {
                date: plain(ib.election_date ?? ""),
                dateRaw: ib.election_date ?? "",
                before: plain(ib.before_party ?? ""),
                after: plain(ib.after_party ?? ""),
                type: plain(ib.type ?? ""),
                nominees: nominees(ib),
            },
        };
    }
}
fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
console.log("parsed", Object.keys(out).length);
