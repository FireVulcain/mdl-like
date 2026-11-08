import { prisma } from "@/lib/prisma";
import { ActivityAction } from "@/types/activity";
import type { RecMediaItem } from "@/lib/recommendation";
import type { Prisma } from "@prisma/client";

// Everything the taste profile is built from, read for one user. Shared by the
// watchlist's "What's next" (which scores Plan to Watch rows) and discovery
// (which scores MDL entries the user has never added), so both read the same
// person the same way.

type CastEntry = { slug?: string; name?: string };

export function parseCast(raw: Prisma.JsonValue | null): { main: CastEntry[]; support: CastEntry[] } {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { main: [], support: [] };
    const obj = raw as { main?: CastEntry[]; support?: CastEntry[] };
    return { main: obj.main ?? [], support: obj.support ?? [] };
}

export function parseTagNames(raw: Prisma.JsonValue | null): string[] {
    if (!Array.isArray(raw)) return [];
    return (raw as unknown[]).flatMap((t) => {
        if (typeof t === "string") return [t];
        if (t && typeof t === "object" && "name" in t) return [(t as { name: string }).name];
        return [];
    });
}

export function parseNameList(raw: Prisma.JsonValue | null | undefined): string[] {
    if (!Array.isArray(raw)) return [];
    return (raw as unknown[]).filter((n): n is string => typeof n === "string" && n.length > 0);
}

function parseGenres(raw: Prisma.JsonValue | null, tmdbGenres: string | null): string[] {
    if (Array.isArray(raw) && raw.length > 0) return (raw as string[]).map((g) => g.trim()).filter(Boolean);
    if (tmdbGenres) return tmdbGenres.split(",").map((g) => g.trim()).filter(Boolean);
    return [];
}

export type RecInputs = {
    items: RecMediaItem[];
    // MDL slug of each row, where the row is linked: the season's own entry for
    // season 2+, the show's otherwise. Keyed by RecMediaItem.id.
    mdlSlugById: Map<string, string>;
    // Show-level MDL slugs and their aliases, by TMDB id.
    mdlRows: { tmdbExternalId: string; mdlSlug: string; tags: Prisma.JsonValue | null }[];
    aliasRows: { tmdbExternalId: string; mdlSlug: string }[];
    seasonRows: { tmdbExternalId: string; season: number; mdlSlug: string }[];
};

export async function loadRecInputs(userId: string): Promise<RecInputs> {
    const [userMedia, podiums, feedback] = await Promise.all([
        prisma.userMedia.findMany({ where: { userId } }),
        prisma.profilePodium.findMany({ where: { userId }, select: { externalId: true } }),
        prisma.recommendationFeedback.findMany({ where: { userId }, select: { externalId: true, season: true } }),
    ]);

    if (userMedia.length === 0) return { items: [], mdlSlugById: new Map(), mdlRows: [], aliasRows: [], seasonRows: [] };

    const externalIds = Array.from(new Set(userMedia.map((m) => m.externalId)));
    const podiumIds = new Set(podiums.map((p) => p.externalId));
    const dismissedKeys = new Set(feedback.map((f) => `${f.externalId}-${f.season}`));
    const ptwRows = userMedia.filter((m) => m.status === "Plan to Watch");

    const [mdlRows, seasonRows, aliasRows, addLogs] = await Promise.all([
        prisma.cachedMdlData.findMany({
            where: { tmdbExternalId: { in: externalIds } },
            select: {
                tmdbExternalId: true,
                mdlSlug: true,
                mdlRating: true,
                mdlPopularity: true,
                tags: true,
                genres: true,
                castJson: true,
                directors: true,
                screenwriters: true,
                aired: true,
            },
        }),
        // MDL files each season as its own entry, so a row tracked as season 2+
        // has a rating, cast and tags of its own. CachedMdlData is show-level —
        // read alone, it put season 1's numbers on a season 2 card.
        prisma.mdlSeasonLink.findMany({
            where: { tmdbExternalId: { in: externalIds }, season: { gt: 1 } },
            select: {
                tmdbExternalId: true,
                season: true,
                mdlSlug: true,
                mdlRating: true,
                mdlPopularity: true,
                tags: true,
                genres: true,
                castJson: true,
                aired: true,
            },
        }),
        prisma.mdlAlias.findMany({
            where: { tmdbExternalId: { in: externalIds } },
            select: { tmdbExternalId: true, mdlSlug: true },
        }),
        // When each Plan to Watch row was added — recent adds signal current interest
        prisma.activityLog.findMany({
            where: {
                userId,
                action: ActivityAction.ADDED,
                userMediaId: { in: ptwRows.map((r) => r.id) },
            },
            select: { userMediaId: true, createdAt: true },
            orderBy: { createdAt: "desc" },
        }),
    ]);

    const mdlByExternalId = new Map(mdlRows.map((r) => [r.tmdbExternalId, r]));
    const mdlBySeason = new Map(seasonRows.map((r) => [`${r.tmdbExternalId}-${r.season}`, r]));
    const addedAtByMediaId = new Map<string, Date>();
    for (const log of addLogs) {
        if (log.userMediaId && !addedAtByMediaId.has(log.userMediaId)) {
            addedAtByMediaId.set(log.userMediaId, log.createdAt);
        }
    }

    const mdlSlugById = new Map<string, string>();
    const items = userMedia.map((m): RecMediaItem => {
        const mdl = mdlByExternalId.get(m.externalId);
        // The season's own entry where there is one, the show's otherwise. A
        // season link that has not been scraped yet holds nulls, and each
        // field falls through to the show-level value on its own.
        const seasonMdl = m.season > 1 ? mdlBySeason.get(`${m.externalId}-${m.season}`) : undefined;
        const slug = m.season > 1 ? seasonMdl?.mdlSlug : mdl?.mdlSlug;
        if (slug) mdlSlugById.set(m.id, slug);
        const cast = parseCast(seasonMdl?.castJson ?? mdl?.castJson ?? null);
        return {
            id: m.id,
            externalId: m.externalId,
            source: m.source,
            season: m.season,
            title: m.title,
            poster: m.poster,
            year: m.year,
            originCountry: m.originCountry,
            mediaType: m.mediaType,
            status: m.status,
            score: m.score,
            progress: m.progress,
            totalEp: m.totalEp,
            tmdbRating: m.tmdbRating,
            airingStatus: m.airingStatus,
            // Unlike genres or cast, a range must not fall through to the
            // show's: season 1's finished run says nothing about a season 2
            // that has no link yet. Unknown stays unknown.
            aired: m.season > 1 ? (seasonMdl?.aired ?? null) : (mdl?.aired ?? null),
            lastWatchedAt: m.lastWatchedAt,
            updatedAt: m.updatedAt,
            genres: parseGenres(seasonMdl?.genres ?? mdl?.genres ?? null, m.genres),
            tags: parseTagNames(seasonMdl?.tags ?? mdl?.tags ?? null),
            mainCast: cast.main.filter((c) => c.slug).map((c) => ({ slug: c.slug!, name: c.name ?? c.slug! })),
            supportCast: cast.support.filter((c) => c.slug).map((c) => ({ slug: c.slug!, name: c.name ?? c.slug! })),
            directors: parseNameList(mdl?.directors),
            screenwriters: parseNameList(mdl?.screenwriters),
            mdlRating: seasonMdl?.mdlRating ?? mdl?.mdlRating ?? m.mdlRating,
            mdlPopularity: seasonMdl?.mdlPopularity ?? mdl?.mdlPopularity ?? null,
            isPodium: podiumIds.has(m.externalId),
            addedAt: addedAtByMediaId.get(m.id) ?? null,
            isDismissed: m.status === "Plan to Watch" && dismissedKeys.has(`${m.externalId}-${m.season}`),
        };
    });

    return {
        items,
        mdlSlugById,
        mdlRows: mdlRows.map((r) => ({ tmdbExternalId: r.tmdbExternalId, mdlSlug: r.mdlSlug, tags: r.tags })),
        aliasRows,
        seasonRows: seasonRows.map((r) => ({ tmdbExternalId: r.tmdbExternalId, season: r.season, mdlSlug: r.mdlSlug })),
    };
}
