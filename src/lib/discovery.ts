import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import {
    kuryanaGetDetails,
    kuryanaGetRecommendations,
    kuryanaGetTop,
    mdlAiredRange,
    parseMdlWatchers,
    type KuryanaDetails,
    type KuryanaTopParams,
} from "@/lib/kuryana";
import { buildTasteProfile, pickTopDiverse, scoreCandidates, type RecMediaItem, type RecResult } from "@/lib/recommendation";
import { loadRecInputs, parseNameList, parseTagNames } from "@/lib/recommendation-inputs";
import { airedStartDate, hasFinishedAiring } from "@/lib/format-aired";
import { DEFAULT_EXCLUDED_TAGS, type ExcludedTag } from "@/lib/home-preferences";
import type { MdlTitleCache, Prisma } from "@prisma/client";

/*
 * Discovery: "what's next", over MDL rather than over the watchlist.
 *
 * The watchlist's What's next ranks Plan to Watch rows. This ranks MDL entries
 * the user has never added, with the same taste profile and the same scorer, so
 * a 72% here means what a 72% means there. Only the candidates are new:
 *
 *   1. MDL's own "recommended by people who liked this" lists, read for every
 *      show the user rated 10 and their twenty best others. The strongest signal
 *      we have, and the one that finds shows nobody would think to search for.
 *   2. MDL's top lists for Korea and China: completed (overall, and narrowed to
 *      the user's two favourite tags), airing now, and coming up.
 *
 * Every candidate needs its details page to be scored — genres, tags, leads,
 * crew. That is one MDL scrape each, which is why none of this runs while a
 * page renders: a run writes a snapshot, and pages paint from the snapshot.
 * A run is started in the background when the snapshot is a day old, or by the
 * Refresh button. Details are kept in MdlTitleCache, so after the first run a
 * day costs a few dozen scrapes rather than a hundred and more.
 */

export type DiscoveryBucket = "missed" | "airing" | "upcoming";

export type DiscoveryItem = {
    mdlId: string;
    slug: string;
    title: string;
    poster: string | null;
    year: number | null;
    mediaType: "TV" | "MOVIE";
    episodes: number | null;
    rating: number | null;
    country: "KR" | "CN";
    score: number;
    reasons: string[];
    bucket: DiscoveryBucket;
    startDate: string | null; // ISO, for "coming soon"
    tmdbId: string | null; // set when the entry is already linked to TMDB here
    season: number | null;
};

export type DiscoveryData = {
    missed: DiscoveryItem[];
    airing: DiscoveryItem[];
    upcoming: DiscoveryItem[];
    watchedCount: number;
    seedCount: number;
    scannedCount: number;
};

const COUNTRY_CODES: Record<string, "KR" | "CN"> = { "South Korea": "KR", China: "CN" };
const LIST_COUNTRIES = [
    { kuryana: "korean", code: "KR" },
    { kuryana: "chinese", code: "CN" },
] as const;
const SEED_COUNTRIES = new Set(["KR", "CN"]);

// Seeds: every 10, plus this many of the user's other best shows.
const SEED_TOP = 20;
// How many candidates of each kind get their details read, per run. Bounds the
// first run (later ones mostly hit MdlTitleCache). The top-list quotas apply to
// each country on its own: shared, Korea took every slot, since the recs
// already lean Korean for anyone whose favourites do.
const ENRICH_QUOTA = { recs: 60 } as const;
const LIST_QUOTA_PER_COUNTRY = { missed: 20, airing: 12, upcoming: 15 } as const;
// Below this a pick is noise: a shelf goes short, or empty, rather than show it.
const MIN_MATCH = 45;
// Per country and per shelf.
export const PICKS_PER_BUCKET = 12;
// "Coming soon" stops here: a drama a year out is a curiosity, not a next watch.
const UPCOMING_WINDOW_MS = 92 * 24 * 60 * 60 * 1000;
// A show you passed over has to have proved itself; one still airing may be early.
const MISSED_MIN_RATING = 7.5;
const AIRING_MIN_RATING = 7.0;
// Multiplier for "recommended by MDL fans of a show you loved", applied to the
// final score like the sequel boost and for the same reason: as one more facet
// in the weighted average it would only ever drag a score toward its own mean.
const RECS_BOOST = 0.22;

const DAY_MS = 24 * 60 * 60 * 1000;
const DETAILS_SETTLED_TTL_MS = 7 * DAY_MS;
// Airing and upcoming entries keep changing: episodes, rating, artwork, title.
const DETAILS_LIVE_TTL_MS = 2 * DAY_MS;
const DETAILS_RETRY_TTL_MS = DAY_MS;
const RECS_TTL_MS = 14 * DAY_MS;
// All MDL traffic leaves through one residential address, and Cloudflare reacts
// to bursts more than to volume — one request at a time, with a gap.
const SCRAPE_SPACING_MS = 400;
// MDL fails in runs. Past this many failures in a row, a run stops scraping and
// scores what it already holds.
const MAX_CONSECUTIVE_FAILURES = 5;

export const DISCOVERY_STALE_MS = 20 * 60 * 60 * 1000;
// A run that started this long ago and never finished is treated as dead.
const RUN_TIMEOUT_MS = 20 * 60 * 1000;

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const bare = (slug: string) => slug.replace(/^\/?people\//, "");
// MDL's lists answer "/793070-title"; a slug here never carries the slash,
// or the card links to /media/mdl-/793070-title.
const cleanSlug = (slug: string) => slug.replace(/^\/+/, "");
const mdlIdOf = (slug: string) => cleanSlug(slug).split("-")[0];
// MDL's details title carries the year ("Big Mouth (2022)"); the card shows it apart.
const stripYear = (title: string | null | undefined) => (title ?? "").replace(/\s*\(\d{4}\)\s*$/, "");

type Seed = { slug: string; mdlId: string; title: string; like: number };

type PoolEntry = {
    mdlId: string;
    slug: string;
    sources: Set<"recs" | DiscoveryBucket>;
    seeds: { title: string; like: number }[];
    listWeight: number;
    // The top list's country; recs carry none until their details are read.
    listCountry: "KR" | "CN" | null;
};

/* ---------- MDL reads, through MdlTitleCache ---------- */

class ScrapeBudget {
    private failures = 0;
    get exhausted() {
        return this.failures >= MAX_CONSECUTIVE_FAILURES;
    }
    async run<T>(fn: () => Promise<T | null>): Promise<T | null> {
        if (this.exhausted) return null;
        const result = await fn();
        this.failures = result ? 0 : this.failures + 1;
        await delay(SCRAPE_SPACING_MS);
        return result;
    }
}

function parseRank(raw: string | null | undefined): number | null {
    if (!raw) return null;
    const n = parseInt(raw.replace(/[^\d]/g, ""), 10);
    return Number.isFinite(n) && n > 0 ? n : null;
}

function detailsToRow(slug: string, d: KuryanaDetails["data"]): Omit<Prisma.MdlTitleCacheCreateInput, "mdlId"> {
    const rating = Number(d.rating);
    const year = parseInt(d.year, 10);
    const episodes = parseInt(d.details?.episodes ?? "", 10);
    return {
        slug,
        title: stripYear(d.title) || null,
        poster: d.poster || null,
        country: d.details?.country || null,
        type: d.details?.type || null,
        year: Number.isFinite(year) ? year : null,
        episodes: Number.isFinite(episodes) ? episodes : null,
        rating: Number.isFinite(rating) && rating > 0 ? rating : null,
        popularity: parseRank(d.details?.popularity),
        watchers: parseMdlWatchers(d.details?.watchers),
        aired: mdlAiredRange(d.details),
        genres: (d.others?.genres ?? []) as Prisma.InputJsonValue,
        tags: (d.others?.tags ?? []).map((t) => ({ id: t.id, name: t.name })) as Prisma.InputJsonValue,
        mainCast: (d.casts ?? []).filter((c) => c.slug).map((c) => ({ slug: bare(c.slug), name: c.name })) as Prisma.InputJsonValue,
        directors: (d.others?.directors ?? []) as Prisma.InputJsonValue,
        screenwriters: (d.others?.screenwriter ?? []) as Prisma.InputJsonValue,
        detailsCachedAt: new Date(),
    };
}

function isLive(row: Pick<MdlTitleCache, "aired" | "year">, now: Date): boolean {
    if (hasFinishedAiring(row.aired, now)) return false;
    return !(row.year && row.year < now.getFullYear() - 1);
}

function detailsStale(row: MdlTitleCache | undefined, now: Date): boolean {
    if (!row?.detailsCachedAt) return true;
    const age = now.getTime() - row.detailsCachedAt.getTime();
    if (!row.title) return age > DETAILS_RETRY_TTL_MS;
    return age > (isLive(row, now) ? DETAILS_LIVE_TTL_MS : DETAILS_SETTLED_TTL_MS);
}

async function loadDetails(entries: { mdlId: string; slug: string }[], budget: ScrapeBudget, now: Date): Promise<Map<string, MdlTitleCache>> {
    const rows = await prisma.mdlTitleCache.findMany({ where: { mdlId: { in: entries.map((e) => e.mdlId) } } });
    const byId = new Map(rows.map((r) => [r.mdlId, r]));

    for (const { mdlId, slug } of entries) {
        const kept = byId.get(mdlId);
        if (!detailsStale(kept, now) || budget.exhausted) continue;
        const details = await budget.run(() => kuryanaGetDetails(cleanSlug(kept?.slug ?? slug)));
        if (!details?.data) {
            // Recorded as tried, so a page MDL cannot serve is not asked for on
            // every run. A row that already holds details keeps them.
            if (!kept) {
                const row = await prisma.mdlTitleCache.upsert({
                    where: { mdlId },
                    create: { mdlId, slug, detailsCachedAt: now },
                    update: {},
                });
                byId.set(mdlId, row);
            }
            continue;
        }
        const data = detailsToRow(slug, details.data);
        const row = await prisma.mdlTitleCache.upsert({ where: { mdlId }, create: { mdlId, ...data }, update: data });
        byId.set(mdlId, row);
    }
    return byId;
}

type StoredRec = { slug: string; title: string };

async function loadRecs(seeds: Seed[], budget: ScrapeBudget, now: Date): Promise<Map<string, StoredRec[]>> {
    const rows = await prisma.mdlTitleCache.findMany({
        where: { mdlId: { in: seeds.map((s) => s.mdlId) } },
        select: { mdlId: true, recsJson: true, recsCachedAt: true },
    });
    const byId = new Map(rows.map((r) => [r.mdlId, r]));
    const out = new Map<string, StoredRec[]>();

    for (const seed of seeds) {
        const kept = byId.get(seed.mdlId);
        const stored = (kept?.recsJson as unknown as StoredRec[] | null) ?? null;
        const fresh = kept?.recsCachedAt && now.getTime() - kept.recsCachedAt.getTime() < RECS_TTL_MS;
        if (fresh || budget.exhausted) {
            if (stored) out.set(seed.mdlId, stored);
            continue;
        }
        const result = await budget.run(() => kuryanaGetRecommendations(seed.slug));
        const recs = result?.data?.recommendations;
        if (!recs) {
            if (stored) out.set(seed.mdlId, stored);
            continue;
        }
        const list: StoredRec[] = recs
            .map((r) => ({ slug: r.url.replace(/^\/+/, ""), title: r.title }))
            .filter((r) => /^\d+-/.test(r.slug));
        await prisma.mdlTitleCache.upsert({
            where: { mdlId: seed.mdlId },
            create: { mdlId: seed.mdlId, slug: seed.slug, recsJson: list as unknown as Prisma.InputJsonValue, recsCachedAt: now },
            update: { recsJson: list as unknown as Prisma.InputJsonValue, recsCachedAt: now },
        });
        out.set(seed.mdlId, list);
    }
    return out;
}

/* ---------- the run ---------- */

function recencyWeight(date: Date | null, now: Date): number {
    if (!date) return 0.5;
    const months = Math.max(0, (now.getTime() - date.getTime()) / (30.44 * DAY_MS));
    return Math.max(0.35, Math.exp((-Math.LN2 * months) / 18));
}

function seedLike(score: number | null, meanScore: number, podium: boolean): number {
    const base = score === null ? 0.5 : Math.min(1, Math.max(0.1, 0.6 + (score - meanScore) / 2.5));
    return podium ? Math.min(1, base + 0.2) : base;
}

async function excludedTagsFor(userId: string): Promise<ExcludedTag[]> {
    const prefs = await prisma.userPreferences.findUnique({ where: { userId }, select: { homeExcludedTags: true } });
    if (!prefs || prefs.homeExcludedTags === null) return DEFAULT_EXCLUDED_TAGS;
    return prefs.homeExcludedTags as ExcludedTag[];
}

function bucketOf(row: MdlTitleCache, now: Date): { bucket: DiscoveryBucket; start: Date | null } | null {
    const start = airedStartDate(row.aired);
    if (hasFinishedAiring(row.aired, now)) return { bucket: "missed", start };
    if (start && start <= now) return { bucket: "airing", start };
    if (start) return start.getTime() - now.getTime() <= UPCOMING_WINDOW_MS ? { bucket: "upcoming", start } : null;
    // No date MDL states: an old entry has simply aired, a recent one is TBA.
    if (row.year && row.year < now.getFullYear()) return { bucket: "missed", start: null };
    return null;
}

export async function computeDiscovery(userId: string, now = new Date()): Promise<DiscoveryData> {
    const empty: DiscoveryData = { missed: [], airing: [], upcoming: [], watchedCount: 0, seedCount: 0, scannedCount: 0 };
    const inputs = await loadRecInputs(userId);
    if (inputs.items.length === 0) return empty;

    const [dismissals, excludedTags] = await Promise.all([
        prisma.discoveryDismissal.findMany({ where: { userId }, select: { mdlId: true } }),
        excludedTagsFor(userId),
    ]);
    const dismissedIds = new Set(dismissals.map((d) => d.mdlId));
    const excludedTagIds = new Set(excludedTags.map((t) => t.id));

    // Discovery reads cast from MDL details pages, whose slugs are bare
    // ("2796-name"); castJson stores "/people/2796-name". One form for both
    // sides, or no candidate would ever share an actor with the profile.
    const normalizedItems: RecMediaItem[] = inputs.items.map((i) => ({
        ...i,
        mainCast: i.mainCast.map((c) => ({ ...c, slug: bare(c.slug) })),
        supportCast: i.supportCast.map((c) => ({ ...c, slug: bare(c.slug) })),
    }));

    // Waved-away discoveries count against their features, the way a dismissed
    // Plan to Watch pick does — mildly, since the user never tried them.
    const dismissedRows = dismissedIds.size
        ? await prisma.mdlTitleCache.findMany({ where: { mdlId: { in: [...dismissedIds] }, title: { not: null } } })
        : [];
    for (const row of dismissedRows) {
        const item = toRecItem(row, null, now);
        if (item) normalizedItems.push({ ...item, status: "Plan to Watch", isDismissed: true });
    }

    const profile = buildTasteProfile(normalizedItems, now);

    // What the user already has, as MDL ids. Matched on the numeric id: MDL
    // renames slugs, and the one stored here may be an older spelling.
    const rowKeys = new Set(inputs.items.map((i) => `${i.externalId}-${i.season}`));
    const knownIds = new Set<string>();
    for (const r of inputs.mdlRows) if (rowKeys.has(`${r.tmdbExternalId}-1`)) knownIds.add(mdlIdOf(r.mdlSlug));
    for (const r of inputs.aliasRows) if (rowKeys.has(`${r.tmdbExternalId}-1`)) knownIds.add(mdlIdOf(r.mdlSlug));
    for (const r of inputs.seasonRows) if (rowKeys.has(`${r.tmdbExternalId}-${r.season}`)) knownIds.add(mdlIdOf(r.mdlSlug));
    for (const slug of inputs.mdlSlugById.values()) knownIds.add(mdlIdOf(slug));

    // — Seeds
    const seedRows = normalizedItems.filter(
        (i) =>
            (i.status === "Completed" || i.status === "Watching") &&
            !!i.originCountry &&
            SEED_COUNTRIES.has(i.originCountry) &&
            inputs.mdlSlugById.has(i.id),
    );
    const seedOf = (i: RecMediaItem): Seed => {
        const slug = inputs.mdlSlugById.get(i.id)!;
        return {
            slug,
            mdlId: mdlIdOf(slug),
            title: `${i.title ?? slug}${i.season > 1 ? ` Season ${i.season}` : ""}`,
            like: seedLike(i.score, profile.meanScore, i.isPodium),
        };
    };
    const tens = seedRows.filter((i) => i.score === 10).map(seedOf);
    const others = seedRows
        .filter((i) => i.score !== 10 && (i.score === null || i.score >= profile.meanScore))
        .map((i) => ({ seed: seedOf(i), rank: seedLike(i.score, profile.meanScore, i.isPodium) * recencyWeight(i.lastWatchedAt ?? i.updatedAt, now) }))
        .toSorted((a, b) => b.rank - a.rank)
        .map((x) => x.seed);
    const seeds: Seed[] = [];
    const seenSeeds = new Set<string>();
    for (const s of tens) {
        if (seenSeeds.has(s.mdlId)) continue;
        seenSeeds.add(s.mdlId);
        seeds.push(s);
    }
    let added = 0;
    for (const s of others) {
        if (added >= SEED_TOP) break;
        if (seenSeeds.has(s.mdlId)) continue;
        seenSeeds.add(s.mdlId);
        seeds.push(s);
        added++;
    }

    const budget = new ScrapeBudget();
    const pool = new Map<string, PoolEntry>();
    const addToPool = (slug: string, source: "recs" | DiscoveryBucket, weight: number, seed?: Seed, country?: "KR" | "CN") => {
        const mdlId = mdlIdOf(slug);
        if (!/^\d+$/.test(mdlId) || knownIds.has(mdlId) || dismissedIds.has(mdlId)) return;
        let entry = pool.get(mdlId);
        if (!entry) {
            entry = { mdlId, slug: cleanSlug(slug), sources: new Set(), seeds: [], listWeight: 0, listCountry: null };
            pool.set(mdlId, entry);
        }
        entry.sources.add(source);
        entry.listWeight = Math.max(entry.listWeight, weight);
        if (country) entry.listCountry = country;
        if (seed && !entry.seeds.some((s) => s.title === seed.title)) entry.seeds.push({ title: seed.title, like: seed.like });
    };

    // — Source 1: MDL recommendations of the seeds
    const recsBySeed = await loadRecs(seeds, budget, now);
    for (const seed of seeds) {
        for (const rec of recsBySeed.get(seed.mdlId) ?? []) addToPool(rec.slug, "recs", 0, seed);
    }

    // — Source 2: top lists. The two favourite tags narrow one list each: MDL's
    // overall top is the same hundred titles for everyone.
    const tagIdByName = new Map<string, number>();
    for (const r of inputs.mdlRows) {
        if (!Array.isArray(r.tags)) continue;
        for (const t of r.tags as unknown[]) {
            if (t && typeof t === "object" && "id" in t && "name" in t) {
                const { id, name } = t as { id: number; name: string };
                if (id > 0) tagIdByName.set(name, id);
            }
        }
    }
    const favouriteTagIds = [...profile.tags.entries()]
        .toSorted((a, b) => b[1] - a[1])
        .map(([name]) => tagIdByName.get(name))
        .filter((id): id is number => !!id && !excludedTagIds.has(id))
        .slice(0, 2);
    const tagExclude = [...excludedTagIds].join(",") || undefined;

    const lists: { status: "completed" | "ongoing" | "upcoming"; bucket: DiscoveryBucket; params: KuryanaTopParams; bonus: number }[] = [
        { status: "completed", bucket: "missed", params: { page: 1 }, bonus: 0 },
        { status: "completed", bucket: "missed", params: { page: 2 }, bonus: 0 },
        ...favouriteTagIds.map((tag) => ({ status: "completed" as const, bucket: "missed" as const, params: { tag }, bonus: 0.3 })),
        { status: "ongoing", bucket: "airing", params: { sort: "popular" }, bonus: 0 },
        { status: "upcoming", bucket: "upcoming", params: { sort: "popular" }, bonus: 0 },
        { status: "upcoming", bucket: "upcoming", params: { sort: "popular", page: 2 }, bonus: 0 },
    ];
    for (const country of LIST_COUNTRIES) {
        for (const list of lists) {
            if (budget.exhausted) break;
            // A day in the fetch cache: these lists move slowly, and a second
            // run the same day should cost nothing.
            const result = await budget.run(() =>
                kuryanaGetTop(country.kuryana, list.status, { ...list.params, tag_exclude: tagExclude }, DAY_MS / 1000),
            );
            const shows = result?.data?.shows ?? [];
            shows.forEach((show, idx) => {
                const position = 1 - Math.min(idx, 40) / 40;
                // Unrated entries come back as "" despite the type
                const rating = Number(show.rating) || 0;
                const weight =
                    list.bucket === "missed"
                        ? 0.4 + Math.max(0, rating - MISSED_MIN_RATING) / 1.5 + list.bonus
                        : 0.4 + 0.4 * position;
                addToPool(show.url, list.bucket, weight, undefined, country.code);
            });
        }
    }

    // — Pick which candidates get their details read
    const entries = [...pool.values()];
    const recsStrength = (e: PoolEntry) => e.seeds.reduce((acc, s) => acc + s.like, 0);
    const chosen = new Map<string, PoolEntry>();
    const take = (list: PoolEntry[], n: number) => list.slice(0, n).forEach((e) => chosen.set(e.mdlId, e));
    take(entries.filter((e) => e.sources.has("recs")).toSorted((a, b) => recsStrength(b) - recsStrength(a)), ENRICH_QUOTA.recs);
    for (const { code } of LIST_COUNTRIES) {
        for (const bucket of ["missed", "airing", "upcoming"] as const) {
            take(
                entries
                    .filter((e) => e.sources.has(bucket) && e.listCountry === code)
                    .toSorted((a, b) => b.listWeight - a.listWeight),
                LIST_QUOTA_PER_COUNTRY[bucket],
            );
        }
    }

    const details = await loadDetails([...chosen.values()], budget, now);

    // TMDB links, for the card's href and for the sequel boost: a season 2
    // linked to a show whose season 1 you finished is a continuation.
    const chosenIds = [...chosen.keys()];
    const linkOf = new Map<string, { tmdbId: string; season: number }>();
    if (chosenIds.length) {
        const startsWith = chosenIds.map((id) => ({ mdlSlug: { startsWith: `${id}-` } }));
        const [cached, seasons, aliases] = await Promise.all([
            prisma.cachedMdlData.findMany({ where: { OR: startsWith }, select: { mdlSlug: true, tmdbExternalId: true } }),
            prisma.mdlSeasonLink.findMany({ where: { OR: startsWith }, select: { mdlSlug: true, tmdbExternalId: true, season: true } }),
            prisma.mdlAlias.findMany({ where: { OR: startsWith }, select: { mdlSlug: true, tmdbExternalId: true } }),
        ]);
        for (const r of cached) linkOf.set(mdlIdOf(r.mdlSlug), { tmdbId: r.tmdbExternalId, season: 1 });
        for (const r of seasons) if (!linkOf.has(mdlIdOf(r.mdlSlug))) linkOf.set(mdlIdOf(r.mdlSlug), { tmdbId: r.tmdbExternalId, season: r.season });
        for (const r of aliases) if (!linkOf.has(mdlIdOf(r.mdlSlug))) linkOf.set(mdlIdOf(r.mdlSlug), { tmdbId: r.tmdbExternalId, season: 1 });
    }

    // — Score
    const candidates: { item: RecMediaItem; row: MdlTitleCache; bucket: DiscoveryBucket; start: Date | null; entry: PoolEntry }[] = [];
    for (const entry of chosen.values()) {
        const row = details.get(entry.mdlId);
        if (!row?.title) continue;
        if (parseTagIds(row.tags).some((id) => excludedTagIds.has(id))) continue;
        const placed = bucketOf(row, now);
        if (!placed) continue;
        if (placed.bucket === "missed" && (row.rating ?? 0) < MISSED_MIN_RATING) continue;
        if (placed.bucket === "airing" && row.rating !== null && row.rating < AIRING_MIN_RATING) continue;
        const item = toRecItem(row, linkOf.get(entry.mdlId) ?? null, now);
        if (!item) continue;
        candidates.push({ item, row, bucket: placed.bucket, start: placed.start, entry });
    }

    const byId = new Map(candidates.map((c) => [c.item.id, c]));
    const ranked: RecResult[] = scoreCandidates(profile, candidates.map((c) => c.item), now).map((r) => {
        const c = byId.get(r.id)!;
        const seedsHere = c.entry.seeds.toSorted((a, b) => b.like - a.like);
        if (seedsHere.length === 0) return r;
        const strength = Math.min(1, seedsHere[0].like + 0.25 * (seedsHere.length - 1));
        const reason =
            seedsHere.length > 1
                ? `Recommended by MDL fans of ${seedsHere[0].title} and ${seedsHere.length - 1} more`
                : `Recommended by MDL fans of ${seedsHere[0].title}`;
        // A sequel line stays first: "you finished Season 1" outranks anything.
        const at = r.reasons[0]?.startsWith("You ") ? 1 : 0;
        const reasons = [...r.reasons.slice(0, at), reason, ...r.reasons.slice(at)].slice(0, 3);
        return { ...r, score: Math.round(Math.min(100, r.score * (1 + RECS_BOOST * strength))), reasons };
    });

    const itemsById = new Map(candidates.map((c) => [c.item.id, c.item]));
    const shelf = (bucket: DiscoveryBucket): DiscoveryItem[] => {
        const inBucket = ranked
            .filter((r) => byId.get(r.id)!.bucket === bucket && r.score >= MIN_MATCH)
            .toSorted((a, b) => b.score - a.score);
        // Picked per country, so the page's Korean / Chinese filter still has a
        // full shelf to show: picked together, the stronger country takes every
        // slot. "All" shows the best of the two merged.
        const picks = (["KR", "CN"] as const)
            .flatMap((country) =>
                pickTopDiverse(inBucket.filter((r) => byId.get(r.id)!.item.originCountry === country), itemsById, PICKS_PER_BUCKET),
            )
            .toSorted((a, b) => b.score - a.score);
        return picks.map((r) => {
            const { item, row, start } = byId.get(r.id)!;
            const link = linkOf.get(item.id) ?? null;
            return {
                mdlId: item.id,
                slug: cleanSlug(row.slug),
                title: stripYear(row.title),
                poster: row.poster,
                year: row.year,
                mediaType: item.mediaType as "TV" | "MOVIE",
                episodes: row.episodes,
                rating: row.rating,
                country: item.originCountry as "KR" | "CN",
                score: r.score,
                reasons: r.reasons,
                bucket,
                startDate: start ? start.toISOString() : null,
                tmdbId: link?.tmdbId ?? null,
                season: link?.season ?? null,
            };
        });
    };

    // Every shelf is stored best match first, up to PICKS_PER_BUCKET per
    // country; the page cuts and orders what it shows.
    return {
        missed: shelf("missed"),
        airing: shelf("airing"),
        upcoming: shelf("upcoming"),
        watchedCount: profile.watchedCount,
        seedCount: seeds.length,
        scannedCount: candidates.length,
    };
}

function parseTagIds(raw: Prisma.JsonValue | null): number[] {
    if (!Array.isArray(raw)) return [];
    return (raw as unknown[]).flatMap((t) => (t && typeof t === "object" && "id" in t ? [Number((t as { id: number }).id)] : []));
}

function toRecItem(row: MdlTitleCache, link: { tmdbId: string; season: number } | null, now: Date): RecMediaItem | null {
    const country = row.country ? COUNTRY_CODES[row.country] : undefined;
    if (!country) return null;
    const mediaType = row.type === "Drama" ? "TV" : row.type === "Movie" ? "MOVIE" : null;
    if (!mediaType) return null; // variety ("TV Show") and specials are not a next watch
    const cast = Array.isArray(row.mainCast) ? (row.mainCast as { slug: string; name: string }[]) : [];
    return {
        id: row.mdlId,
        // Linked entries carry their TMDB id, which is what lets the scorer see
        // a season 2 of a show the user finished as the continuation it is.
        externalId: link?.tmdbId ?? `mdl-${row.mdlId}`,
        source: "MDL",
        season: link?.season ?? 1,
        title: row.title,
        poster: row.poster,
        year: row.year,
        originCountry: country,
        mediaType,
        status: "Discovery",
        score: null,
        progress: 0,
        totalEp: row.episodes,
        tmdbRating: null,
        // Each shelf holds one kind of status, so "Currently airing" would be
        // on every card of one shelf and on none of the others.
        airingStatus: null,
        aired: row.aired,
        lastWatchedAt: null,
        updatedAt: now,
        genres: parseNameList(row.genres),
        tags: parseTagNames(row.tags),
        mainCast: cast.filter((c) => c?.slug),
        supportCast: [],
        directors: parseNameList(row.directors),
        screenwriters: parseNameList(row.screenwriters),
        mdlRating: row.rating,
        mdlPopularity: row.popularity,
        isPodium: false,
        addedAt: null,
    };
}

/* ---------- running it ---------- */

const running = new Set<string>();

export function isRunning(snapshot: { startedAt: Date | null; computedAt: Date | null } | null, now = Date.now()): boolean {
    if (!snapshot?.startedAt) return false;
    if (snapshot.computedAt && snapshot.computedAt >= snapshot.startedAt) return false;
    return now - snapshot.startedAt.getTime() < RUN_TIMEOUT_MS;
}

async function runDiscovery(userId: string) {
    if (running.has(userId)) return;
    running.add(userId);
    try {
        const data = await computeDiscovery(userId);
        await prisma.discoverySnapshot.update({
            where: { userId },
            data: { dataJson: data as unknown as Prisma.InputJsonValue, computedAt: new Date() },
        });
    } catch (error) {
        console.error("[Discovery] run failed:", error);
        // Clears the running state, so the page offers Refresh again instead of
        // waiting out the timeout.
        await prisma.discoverySnapshot.update({ where: { userId }, data: { startedAt: null } }).catch(() => {});
    } finally {
        running.delete(userId);
    }
}

/**
 * Start a run in the background when the snapshot is missing or a day old, or
 * always with `force`. Must be called inside a request (page or action): the
 * run rides on after(), so the response never waits for MDL.
 */
export async function kickDiscovery(userId: string, force = false): Promise<boolean> {
    const snapshot = await prisma.discoverySnapshot.findUnique({ where: { userId }, select: { startedAt: true, computedAt: true } });
    if (isRunning(snapshot) || running.has(userId)) return false;
    if (!force && snapshot?.computedAt && Date.now() - snapshot.computedAt.getTime() < DISCOVERY_STALE_MS) return false;
    await prisma.discoverySnapshot.upsert({
        where: { userId },
        create: { userId, startedAt: new Date() },
        update: { startedAt: new Date() },
    });
    after(() => runDiscovery(userId));
    return true;
}
