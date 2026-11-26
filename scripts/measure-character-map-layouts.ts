/**
 * How well the page places the households of every committed chart: the
 * file's grid as written (`plan: "file"`) against the placement the page
 * searches for (`planOf`), scored the way the search scores it — length of
 * the lines, crossings, lines run through a household not their own, canvas
 * size (`scoreLayout` in src/lib/character-map.ts). Writes nothing.
 *
 *   npx tsx scripts/measure-character-map-layouts.ts [slug…] [--all]
 *
 * Lists the charts the search moved, best gain first; --all lists every chart.
 */
import * as fs from "fs";
import * as path from "path";
import { inWholeStory, layoutCompact, scoreLayout, type CharacterMapData } from "../src/lib/character-map";

// The page's own minimum width (W in src/components/media/character-map.tsx)
const W = 1100;

const args = process.argv.slice(2);
const all = args.includes("--all");
const only = args.filter((a) => !a.startsWith("--"));
const dir = path.join(process.cwd(), "prisma", "character-maps");
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json") && (only.length === 0 || only.includes(f.replace(/\.json$/, ""))));

type Row = { slug: string; file: ReturnType<typeof scoreLayout>; best: ReturnType<typeof scoreLayout>; ms: number };
const rows: Row[] = [];
for (const f of files) {
    const map = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as CharacterMapData;
    if (!Array.isArray(map.people) || !map.compact) continue;
    // The whole story, as the page opens it for a finished show; reveals hidden
    const opts = { width: W, everyone: true, hideLink: (l: { reveal: boolean; wholeStory?: boolean }) => l.reveal || !inWholeStory(l) };
    const t0 = performance.now();
    const best = layoutCompact(map, { ...opts, plan: "best" });
    const ms = performance.now() - t0;
    const file = layoutCompact(map, { ...opts, plan: "file" });
    rows.push({ slug: f.replace(/\.json$/, ""), file: scoreLayout(file, file.links), best: scoreLayout(best, best.links), ms });
}

const sum = (pick: (r: Row) => number) => rows.reduce((t, r) => t + pick(r), 0);
const moved = rows.filter((r) => r.best.cost < r.file.cost - 1e-6).sort((a, b) => b.file.cost - b.best.cost - (a.file.cost - a.best.cost));
const fmt = (s: Row["file"]) => `${s.crossings}×, ${s.throughBlocks} through, ${s.length} long, ${s.width}×${s.height}`;
for (const r of all ? rows : moved) console.log(`${r.slug}\n  file  ${fmt(r.file)}\n  best  ${fmt(r.best)}  (${Math.round(r.ms)} ms)`);
console.log(
    `\n${rows.length} charts, ${moved.length} placed differently\n` +
        `crossings      ${sum((r) => r.file.crossings)} → ${sum((r) => r.best.crossings)}\n` +
        `through blocks ${sum((r) => r.file.throughBlocks)} → ${sum((r) => r.best.throughBlocks)}\n` +
        `line length    ${sum((r) => r.file.length)} → ${sum((r) => r.best.length)}\n` +
        `slowest        ${Math.round(Math.max(...rows.map((r) => r.ms)))} ms`,
);
