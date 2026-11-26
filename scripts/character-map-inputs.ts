/**
 * Gathers everything a relationship chart is read from, for one MDL entry,
 * into one text file — so that writing the chart is a reading job, not a
 * fetching job.
 *
 *   npx tsx scripts/character-map-inputs.ts <entry> [--ko "위키 제목"] [--zh "维基标题"] [--en "Wikipedia title"] [--recaps] [--range 1-8]
 *
 * <entry> is the MDL slug, or what the site's own page is called: `tmdb-307853`,
 * `mdl-<slug>`, or the page's URL (https://dramatrackr.fr/media/tmdb-307853) —
 * a TMDB id is looked up in CachedMdlData, which the media page fills the
 * first time it is opened.
 *
 * Writes prisma/character-maps/inputs/<slug>.txt. The reading itself lives
 * in src/lib/character-map-inputs.ts, shared with the generator behind the
 * media page's admin button; a title passed here wins over the pinned one in
 * prisma/character-maps/wiki-titles.json — record it there so the next
 * machine (or the next run) does not search again. `--recaps` appends the
 * episode recaps the extension kept for the entry, in episode order, the
 * way the generator reads them — for a chart written by hand with dated links.
 * `--range 1-8` keeps only the recaps inside those episodes. Either way the
 * script prints the line each recap starts on, so a long file (24 CPOPHome
 * recaps are about 80K tokens) can be read in parts.
 */
import * as fs from "fs";
import * as path from "path";
import * as dotenv from "dotenv";

dotenv.config({ path: ".env" });

/** The MDL slug an entry names: a slug as is, `mdl-<slug>`, or `tmdb-<id>` looked up in the cache — each also inside a /media/ URL. */
async function resolveSlug(entry: string): Promise<string> {
    const id = entry.replace(/^https?:\/\/[^/]+\/media\//, "").replace(/[?#/].*$/, "");
    if (id.startsWith("mdl-")) return id.slice(4);
    const tmdb = id.match(/^tmdb-(\d+)$/);
    if (!tmdb) return id;
    const { prisma } = await import("../src/lib/prisma");
    const row = await prisma.cachedMdlData.findUnique({ where: { tmdbExternalId: tmdb[1] }, select: { mdlSlug: true, mdlDisabled: true } });
    if (!row?.mdlSlug || row.mdlDisabled) {
        console.error(`${id}: no MDL entry cached for TMDB ${tmdb[1]} — open the media page once, or pass the MDL slug`);
        process.exit(1);
    }
    return row.mdlSlug;
}

async function main() {
    const [entry, ...rest] = process.argv.slice(2);
    if (!entry) {
        console.error("usage: npx tsx scripts/character-map-inputs.ts <mdl-slug | tmdb-id | page URL> [--ko title] [--zh title] [--en title] [--recaps] [--range 1-8]");
        process.exit(1);
    }
    const withRecaps = rest.includes("--recaps");
    const flags = rest.filter((a) => a !== "--recaps");
    const given: Record<string, string> = {};
    for (let i = 0; i < flags.length; i += 2) if (flags[i]?.startsWith("--")) given[flags[i].slice(2)] = flags[i + 1];
    const range = given.range?.match(/^(\d+)-(\d+)$/);
    if (given.range && !range) {
        console.error(`--range ${given.range}: write it as 1-8`);
        process.exit(1);
    }
    delete given.range;

    // Imported after dotenv so KURYANA_URL and DATABASE_URL are read from .env
    const slug = await resolveSlug(entry);
    const { gatherChartInputs } = await import("../src/lib/character-map-inputs");
    const all = withRecaps || range ? await (await import("../src/lib/character-map-recaps")).listRecaps(slug) : [];
    const recaps = range ? all.filter((r) => r.fromEp >= +range[1] && r.toEp <= +range[2]) : all;
    const inputs = await gatherChartInputs(slug, given, undefined, recaps);

    const dir = path.join(process.cwd(), "prisma", "character-maps", "inputs");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, range ? `${slug}.ep${range[1]}-${range[2]}.txt` : `${slug}.txt`);
    fs.writeFileSync(file, inputs.text, "utf-8");
    const { main: m, support: s, guest: g } = inputs.cast;
    console.log(`${file}\n${inputs.title} · cast ${m.length} main, ${s.length} support, ${g.length} guest · ${inputs.year ?? ""} ${inputs.country}${recaps.length || withRecaps ? ` · ${recaps.length} recaps` : ""}`);
    // Where each recap starts, for reading the file in parts
    if (recaps.length) {
        const lines = inputs.text.split("\n");
        const starts = lines.flatMap((l, i) => {
            const ep = l.startsWith("=== ") ? l.match(/ · Episodes? ([\d-]+) · /) : null;
            return ep ? [`ep ${ep[1]} → line ${i + 1}`] : [];
        });
        console.log(`${lines.length} lines, ~${Math.round(inputs.text.length / 4 / 1000)}K tokens · ${starts.join(" · ")}`);
    }
    // the pool behind the recaps would otherwise keep the process alive
    process.exit(0);
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
