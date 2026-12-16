/**
 * One-off: gives the films already stored the "movie-" prefix that
 * src/lib/tmdb-id.ts expects, now that a bare TMDB number means a series.
 * Run once, right after deploying that change.
 *
 * Watchlist rows, history and podiums say themselves which are films. MDL link
 * rows do not, so TMDB is asked: a number only a film has is a film; a number
 * both have is one when the MDL slug carries the film's title and not the
 * series'. Links the old matching got wrong are dropped, to be matched again.
 *
 *   npx tsx scripts/prefix-tmdb-films.ts            lists what would change
 *   npx tsx scripts/prefix-tmdb-films.ts --apply    changes it, in one transaction
 */
import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import * as dotenv from "dotenv";

dotenv.config({ path: ".env", quiet: true });
const prisma = new PrismaClient({ adapter: new PrismaPg(new Pool({ connectionString: process.env.DATABASE_URL })) });
const apply = process.argv.includes("--apply");

type Title = { title: string; original: string; adult: boolean };

async function title(type: "movie" | "tv", id: string): Promise<Title | null> {
    for (let attempt = 0; ; attempt++) {
        const res = await fetch(`https://api.themoviedb.org/3/${type}/${id}?api_key=${process.env.TMDB_API_KEY}`);
        if (res.status === 404) return null;
        if (res.ok) {
            const d = await res.json();
            return { title: d.title ?? d.name ?? "", original: d.original_title ?? d.original_name ?? "", adult: d.adult === true };
        }
        if (attempt === 3) throw new Error(`TMDB ${res.status} on ${type}/${id}`);
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
}

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u0080-￿]/g, "");
const slugTitle = (slug: string) => normalize(slug.replace(/^\d+-/, ""));
const isLatin = (s: string) => !/(?!\p{Script=Latin})\p{L}/u.test(s);
const isBare = (id: string) => /^\d+$/.test(id);

async function main() {
    const [watchlist, links, seasonLinks, aliases] = await Promise.all([
        prisma.userMedia.findMany({ where: { source: "TMDB" }, select: { externalId: true, mediaType: true, title: true } }),
        prisma.cachedMdlData.findMany({ select: { tmdbExternalId: true, mdlSlug: true, mdlDisabled: true } }),
        prisma.mdlSeasonLink.findMany({ select: { tmdbExternalId: true } }),
        prisma.mdlAlias.findMany({ select: { tmdbExternalId: true, mdlSlug: true } }),
    ]);
    const films = new Set(watchlist.filter((w) => w.mediaType === "MOVIE" && isBare(w.externalId)).map((w) => w.externalId));
    const series = new Set([...watchlist.filter((w) => w.mediaType !== "MOVIE"), ...seasonLinks.map((s) => ({ externalId: s.tmdbExternalId }))].map((w) => w.externalId));

    const linkFilms = new Set<string>();
    const wrong: string[] = [];
    const candidates = links.filter((l) => isBare(l.tmdbExternalId) && !(series.has(l.tmdbExternalId) && !films.has(l.tmdbExternalId)));
    for (let i = 0; i < candidates.length; i += 20) {
        await Promise.all(
            candidates.slice(i, i + 20).map(async ({ tmdbExternalId: id, mdlSlug, mdlDisabled }) => {
                const [tv, film] = await Promise.all([title("tv", id), title("movie", id)]);
                if (tv?.adult) {
                    wrong.push(id);
                    console.log(`  drop link   ${id}  ${mdlSlug}  (adult series "${tv.title}")`);
                    return;
                }
                if (!film) return;
                const slug = slugTitle(mdlSlug);
                const isFilm = films.has(id) || !tv || (slug !== "" && slug === normalize(film.title) && slug !== normalize(tv.title));
                if (!isFilm) return;
                // Same rule as getMdlData: one Latin title in both languages is MDL's title too, or not on MDL
                if (!mdlDisabled && isLatin(film.original) && normalize(film.title) === normalize(film.original) && slug !== normalize(film.title)) {
                    wrong.push(id);
                    console.log(`  drop link   ${id}  ${mdlSlug}  (film "${film.title}")`);
                    return;
                }
                linkFilms.add(id);
                if (tv) console.log(`  film link   ${id}  ${mdlSlug}  (film "${film.title}", not series "${tv.title}")`);
            }),
        );
    }

    const all = [...new Set([...films, ...linkFilms])];
    const aliasFilms = aliases.filter((a) => linkFilms.has(a.tmdbExternalId));
    const [logs, podiums, feedback, taken] = await Promise.all([
        prisma.activityLog.findMany({ where: { source: "TMDB", mediaType: "MOVIE", NOT: { externalId: { startsWith: "movie-" } } }, select: { externalId: true } }),
        prisma.profilePodium.count({ where: { source: "TMDB", mediaType: "MOVIE", NOT: { externalId: { startsWith: "movie-" } } } }),
        prisma.recommendationFeedback.count({ where: { externalId: { in: [...films] } } }),
        prisma.userMedia.findMany({ where: { externalId: { in: [...films].map((id) => `movie-${id}`) } }, select: { externalId: true, title: true } }),
    ]);
    for (const t of taken) console.log(`  ! ${t.externalId} "${t.title}" was added again since the deploy: two watchlist rows after this`);
    console.log(
        `${films.size} watchlist films, ${logs.length} history rows, ${podiums} podiums, ${feedback} recommendation feedbacks, ` +
            `${linkFilms.size} MDL links, ${aliasFilms.length} aliases to prefix; ${wrong.length} wrong MDL links to drop`,
    );
    if (!apply) return console.log("Nothing written. Add --apply to do it.");

    const logIds = [...new Set(logs.map((l) => l.externalId))].filter(isBare);
    await prisma.$transaction(
        async (tx) => {
            await tx.cachedMdlData.deleteMany({ where: { tmdbExternalId: { in: wrong } } });
            // A link made again since the deploy gives way to the one that may have been set by hand
            await tx.cachedMdlData.deleteMany({ where: { tmdbExternalId: { in: [...linkFilms].map((id) => `movie-${id}`) } } });
            await tx.$executeRaw`update "CachedMdlData" set "tmdbExternalId" = 'movie-' || "tmdbExternalId" where "tmdbExternalId" = any(${[...linkFilms]})`;
            await tx.$executeRaw`update "MdlAlias" set "tmdbExternalId" = 'movie-' || "tmdbExternalId" where "tmdbExternalId" = any(${[...linkFilms]})`;
            await tx.$executeRaw`update "UserMedia" set "externalId" = 'movie-' || "externalId" where source = 'TMDB' and "mediaType" = 'MOVIE' and "externalId" = any(${all})`;
            await tx.$executeRaw`update "ActivityLog" set "externalId" = 'movie-' || "externalId" where source = 'TMDB' and "mediaType" = 'MOVIE' and "externalId" = any(${logIds})`;
            await tx.$executeRaw`update "ProfilePodium" set "externalId" = 'movie-' || "externalId" where source = 'TMDB' and "mediaType" = 'MOVIE' and "externalId" not like 'movie-%'`;
            await tx.$executeRaw`update "RecommendationFeedback" set "externalId" = 'movie-' || "externalId" where "externalId" = any(${[...films]})`;
        },
        { timeout: 60_000 },
    );
    console.log("Done.");
}

main()
    .catch((e) => {
        console.error(e);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect().then(() => process.exit()));
