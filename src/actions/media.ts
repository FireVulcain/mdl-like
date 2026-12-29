"use server";

import { prisma } from "@/lib/prisma"; // Need to create this
import { mediaService, UnifiedMedia } from "@/services/media.service";
import { revalidatePath } from "next/cache";
import { ActivityAction, ActivityActionType } from "@/types/activity";
import { Prisma } from "@prisma/client";
import { getCurrentUserId } from "@/lib/session";
import { kuryanaGetDetails, mdlFullSizeImage} from "@/lib/kuryana";
import { isSeasonFinished } from "@/lib/format-aired";

// Upsert progress log: within a 30-min window, update the existing entry rather than
// create a new one. This means a misclick that corrects ep 16 → 15 rewrites the log
// to show ep 15 (or deletes it entirely if back to the original starting point).
async function upsertProgressLog(data: {
    userId: string;
    userMediaId: string;
    externalId: string;
    source: string;
    mediaType: string;
    title: string;
    poster?: string | null;
    previousProgress: number;
    newProgress: number;
}) {
    if (data.previousProgress === data.newProgress) return;

    try {
        const thirtyMinsAgo = new Date(Date.now() - 30 * 60 * 1000);
        const recentLog = await prisma.activityLog.findFirst({
            where: {
                userMediaId: data.userMediaId,
                action: ActivityAction.PROGRESS,
                createdAt: { gte: thirtyMinsAgo },
            },
            orderBy: { createdAt: "desc" },
        });

        if (recentLog) {
            const originalFrom = ((recentLog.payload as Record<string, unknown>)?.from as number) ?? 0;
            if (data.newProgress <= originalFrom) {
                // Fully corrected back — remove the log entirely
                await prisma.activityLog.delete({ where: { id: recentLog.id } });
            } else {
                // Partial correction — update the "to" value in place
                await prisma.activityLog.update({
                    where: { id: recentLog.id },
                    data: { payload: { from: originalFrom, to: data.newProgress } as Prisma.InputJsonValue },
                });
            }
        } else if (data.newProgress > data.previousProgress) {
            // No recent log — create a fresh one (only for forward progress)
            await logActivity({
                userId: data.userId,
                userMediaId: data.userMediaId,
                externalId: data.externalId,
                source: data.source,
                mediaType: data.mediaType,
                title: data.title,
                poster: data.poster,
                action: ActivityAction.PROGRESS,
                payload: { from: data.previousProgress, to: data.newProgress },
            });
        }
    } catch (e) {
        console.error("[ActivityLog] Failed to upsert progress log:", e);
    }
}

async function logActivity(data: {
    userId: string;
    userMediaId: string | null;
    externalId: string;
    source: string;
    mediaType: string;
    title: string;
    poster?: string | null;
    action: ActivityActionType;
    payload?: Record<string, unknown>;
    isBackfill?: boolean;
}) {
    try {
        await prisma.activityLog.create({
            data: {
                userId: data.userId,
                userMediaId: data.userMediaId,
                externalId: data.externalId,
                source: data.source,
                mediaType: data.mediaType,
                title: data.title,
                poster: data.poster ?? null,
                action: data.action,
                payload: data.payload ? (data.payload as Prisma.InputJsonValue) : undefined,
                isBackfill: data.isBackfill ?? false,
            },
        });
    } catch (e) {
        console.error("[ActivityLog] Failed to write log:", e);
    }
}

// Ensure we have a singleton Prisma client
// We need to create src/lib/prisma.ts first if not exists, but I'll assume I need to create it.
// Actually, I'll create it in the next step or use the one generated if standard, but best practice is a singleton.

export async function addToWatchlist(
    media: UnifiedMedia,
    status: string = "Plan to Watch",
    season: number = 1,
    totalEpForSeason?: number,
    initialData?: {
        progress?: number;
        score?: number;
        notes?: string;
    },
) {
    const userId = await getCurrentUserId();

    try {
        const existing = await prisma.userMedia.findFirst({
            where: {
                userId,
                externalId: media.externalId,
                source: media.source,
                season: season,
            },
        });

        // If totalEpForSeason is provided (from season selector), use it.
        // Otherwise fallback to media.totalEp if likely a movie or single season, or just media.totalEp if undefined.
        const epCount = totalEpForSeason || media.totalEp || null;

        // Determine correct poster and year
        // If we have seasons data and we are adding a specific season, prefer the
        // season's own air year — media.year is the show's FIRST air year, which is
        // wrong for later seasons (e.g. a 2024 show whose S2 airs in 2027).
        let displayPoster = media.poster;
        let displayYear = media.year ? parseInt(media.year) : null;
        if (media.seasons && season) {
            const seasonData = media.seasons.find((s) => s.seasonNumber === season);
            if (seasonData && seasonData.poster) {
                displayPoster = seasonData.poster;
            }
            if (seasonData?.airDate) {
                displayYear = parseInt(seasonData.airDate.slice(0, 4)) || displayYear;
            } else if (seasonData && season > 1) {
                displayYear = null; // announced season, air date unknown — better N/A than the show's first-air year
            }
        }

        if (existing) {
            const updated = await prisma.userMedia.update({
                where: { id: existing.id },
                data: {
                    status,
                    progress: initialData?.progress ?? existing.progress,
                    score: initialData?.score ?? existing.score,
                    notes: initialData?.notes ?? existing.notes,
                    lastWatchedAt: status === "Watching" || initialData?.progress !== undefined ? new Date() : undefined,
                    // Update cached metadata
                    totalEp: epCount,
                    title: media.title,
                    poster: displayPoster,
                    backdrop: media.backdrop || media.poster || null,
                    year: displayYear,
                    originCountry: media.originCountry,
                    genres: media.genres?.join(","),
                    airingStatus: media.status || null,
                },
            });
            if (existing.status !== status) {
                await logActivity({
                    userId,
                    userMediaId: existing.id,
                    externalId: media.externalId,
                    source: media.source,
                    mediaType: media.type,
                    title: media.title,
                    poster: displayPoster,
                    action: ActivityAction.STATUS_CHANGED,
                    payload: { from: existing.status, to: status },
                });
            }
            revalidatePath("/watchlist");
            revalidatePath("/history");
            return updated;
        }

        const newItem = await prisma.userMedia.create({
            data: {
                userId,
                externalId: media.externalId,
                source: media.source,
                mediaType: media.type,
                status,
                progress: initialData?.progress || 0,
                score: initialData?.score,
                notes: initialData?.notes,
                season,
                // Cache metadata
                title: media.title,
                poster: displayPoster,
                backdrop: media.backdrop || media.poster || null,
                year: displayYear,
                originCountry: media.originCountry,
                totalEp: epCount,
                genres: media.genres?.join(","),
                airingStatus: media.status || null,
                lastWatchedAt: status === "Watching" || (initialData?.progress ?? 0) > 0 ? new Date() : null,
            },
        });

        await logActivity({
            userId,
            userMediaId: newItem.id,
            externalId: media.externalId,
            source: media.source,
            mediaType: media.type,
            title: media.title,
            poster: displayPoster,
            action: ActivityAction.ADDED,
            payload: { status, season },
        });

        revalidatePath("/watchlist");
        revalidatePath("/history");
        return newItem;
    } catch (error) {
        console.error("Failed to add to watchlist:", error);
        throw new Error("Failed to add to watchlist");
    }
}

export async function updateProgress(id: string, progress: number) {
    try {
        const current = await prisma.userMedia.findUnique({ where: { id } });
        const previousProgress = current?.progress ?? 0;

        const updated = await prisma.userMedia.update({
            where: { id },
            data: {
                progress,
                lastWatchedAt: new Date(),
            },
        });

        await upsertProgressLog({
            userId: updated.userId,
            userMediaId: id,
            externalId: updated.externalId,
            source: updated.source,
            mediaType: updated.mediaType,
            title: updated.title ?? "",
            poster: updated.poster,
            previousProgress,
            newProgress: progress,
        });

        revalidatePath("/watchlist");
        revalidatePath("/history");
        return updated;
    } catch (error) {
        console.error("Failed to update progress:", error);
        throw new Error("Failed to update progress");
    }
}

export async function deleteUserMedia(id: string) {
    try {
        const item = await prisma.userMedia.findUnique({ where: { id } });
        await prisma.userMedia.delete({ where: { id } });

        if (item) {
            await logActivity({
                userId: item.userId,
                userMediaId: null,
                externalId: item.externalId,
                source: item.source,
                mediaType: item.mediaType,
                title: item.title ?? "",
                poster: item.poster,
                action: ActivityAction.REMOVED,
            });
        }

        revalidatePath("/watchlist");
        revalidatePath("/history");
    } catch (error) {
        console.error("Failed to delete user media:", error);
        throw new Error("Failed to delete user media");
    }
}

// Fetch alternate poster/backdrop images for a given media — TMDB's alternates
// plus the MDL entry's poster(s) — so the user can manually pick which one to use.
export async function getMediaImages(source: string, externalId: string, season = 1) {
    if (source === "MDL") {
        // MDL-native row: externalId is the slug, one poster, no backdrops
        const details = await kuryanaGetDetails(externalId);
        const poster = mdlFullSizeImage(details?.data?.poster);
        return { posters: [], backdrops: [], mdlPosters: poster ? [poster] : [] };
    }
    if (source !== "TMDB") return { posters: [], backdrops: [], mdlPosters: [] };

    // MDL slugs for this show: the season link's entry first (its poster is
    // season-specific), then the main entry
    const [details, cachedMdl, seasonLink] = await Promise.all([
        mediaService.getDetails(`tmdb-${externalId}`),
        prisma.cachedMdlData.findUnique({
            where: { tmdbExternalId: externalId },
            select: { mdlSlug: true, mdlDisabled: true },
        }),
        season > 1
            ? prisma.mdlSeasonLink.findUnique({
                  where: { tmdbExternalId_season: { tmdbExternalId: externalId, season } },
                  select: { mdlSlug: true },
              })
            : null,
    ]);

    const slugs = [
        ...(seasonLink?.mdlSlug ? [seasonLink.mdlSlug] : []),
        ...(cachedMdl?.mdlSlug && !cachedMdl.mdlDisabled ? [cachedMdl.mdlSlug] : []),
    ].filter((slug, i, arr) => arr.indexOf(slug) === i);

    const mdlResults = await Promise.allSettled(slugs.map((slug) => kuryanaGetDetails(slug)));
    // Offer the full-size original: whatever is picked here gets stored and
    // later rendered large on the media page
    const mdlPosters = mdlResults
        .map((r) => (r.status === "fulfilled" ? mdlFullSizeImage(r.value?.data?.poster) : null))
        .filter((p, i, arr): p is string => !!p && arr.indexOf(p) === i);

    return {
        posters: details?.images?.posters || [],
        backdrops: details?.images?.backdrops || [],
        mdlPosters,
    };
}

export type UpdateUserMediaData = {
    status?: string;
    progress?: number;
    score?: number | null;
    notes?: string | null;
    poster?: string | null;
    backdrop?: string | null;
};

export async function updateUserMedia(id: string, data: UpdateUserMediaData) {
    try {
        const current = await prisma.userMedia.findUnique({ where: { id } });
        const { status, progress, score, notes, poster, backdrop } = data;
        const updated = await prisma.userMedia.update({
            where: { id },
            data: {
                status,
                progress,
                // The lowest real score is 0.5; a 0 is an unrated row and must stay null
                score: score === 0 ? null : score,
                notes,
                poster,
                backdrop,
                lastWatchedAt: status !== undefined || progress !== undefined ? new Date() : undefined,
            },
        });

        const base = {
            userId: updated.userId,
            userMediaId: id,
            externalId: updated.externalId,
            source: updated.source,
            mediaType: updated.mediaType,
            title: updated.title ?? "",
            poster: updated.poster,
        };

        if (status !== undefined && current?.status !== status) {
            await logActivity({ ...base, action: ActivityAction.STATUS_CHANGED, payload: { from: current?.status, to: status } });
        }
        if (progress !== undefined) {
            await upsertProgressLog({
                ...base,
                userMediaId: id,
                previousProgress: current?.progress ?? 0,
                newProgress: progress,
            });
        }
        if (score !== undefined && score !== null && score > 0 && current?.score !== score) {
            await logActivity({ ...base, action: ActivityAction.SCORED, payload: { from: current?.score ?? null, to: score } });
        }
        if (notes !== undefined && notes && current?.notes !== notes) {
            await logActivity({ ...base, action: ActivityAction.NOTED });
        }

        revalidatePath("/watchlist");
        revalidatePath("/history");
        return updated;
    } catch (error) {
        console.error("Failed to update user media:", error);
        throw new Error("Failed to update user media");
    }
}

// Helper to optimize TMDB image URLs (convert original to w1280 for backdrops)
function optimizeImageUrl(url: string | null): string | null {
    if (!url) return null;
    // Replace /original/ with /w1280/ for TMDB backdrop images
    return url.replace("/t/p/original/", "/t/p/w1280/");
}

type NextEpisodeData = {
    airDate: string;
    episodeNumber: number;
    seasonNumber: number;
    name?: string;
    seasonEpisodeCount?: number; // Total episodes in season (from TVmaze, more accurate than TMDB)
};

async function getWatchlistForUser(userId: string) {
    const items = await prisma.userMedia.findMany({
        where: { userId },
        // We'll sort in memory to handle the custom status order
    });

    const statusWeight: Record<string, number> = {
        Watching: 1,
        Completed: 2,
        "Plan to Watch": 3,
        "On Hold": 4,
        Dropped: 5,
    };

    const uniqueExternalIds = [...new Set(items.map((i) => i.externalId))];
    const [allMdlRows, allSeasonLinkRows] = await Promise.all([
        prisma.cachedMdlData.findMany({
            where: { tmdbExternalId: { in: uniqueExternalIds } },
            select: { tmdbExternalId: true, mdlSlug: true, mdlRating: true, tags: true, genres: true, aired: true, mdlDisabled: true },
        }),
        prisma.mdlSeasonLink.findMany({
            where: { tmdbExternalId: { in: uniqueExternalIds } },
            select: { tmdbExternalId: true, season: true, mdlSlug: true, mdlRating: true, aired: true },
        }),
    ]);
    // Blocked shows ("Block MDL") are left out, seasons included: their row
    // keeps the wrong entry's slug for a restore, and nothing read through it
    // belongs here. Filtered here rather than in the queries, which keeps them
    // running side by side.
    const blocked = new Set(allMdlRows.filter((r) => r.mdlDisabled).map((r) => r.tmdbExternalId));
    const cachedMdlRows = allMdlRows.filter((r) => !r.mdlDisabled);
    const seasonLinkRows = allSeasonLinkRows.filter((r) => !blocked.has(r.tmdbExternalId));
    const mdlSlugByExternalId = new Map(cachedMdlRows.map((r) => [r.tmdbExternalId, r.mdlSlug]));
    const mdlRatingByExternalId = new Map(cachedMdlRows.map((r) => [r.tmdbExternalId, r.mdlRating]));
    // MDL theme tags (legacy string[] or {id, name}[]), cleaned of the "(... tags)" suffix
    const parseTagNames = (raw: unknown): string[] =>
        Array.isArray(raw)
            ? (raw as unknown[])
                  .map((t) =>
                      typeof t === "string" ? t : t && typeof t === "object" && "name" in t ? String((t as { name: unknown }).name) : "",
                  )
                  .map((n) => n.replace(/\s*\(.*?tags\)\s*$/i, "").trim())
                  .filter(Boolean)
            : [];
    const tagsByExternalId = new Map(cachedMdlRows.map((r) => [r.tmdbExternalId, parseTagNames(r.tags)]));
    // MDL genres (plain string[]) — the stats page's Top Genres prefers these, so the
    // watchlist genre filter must be able to match them too
    const mdlGenresByExternalId = new Map(
        cachedMdlRows.map((r) => [
            r.tmdbExternalId,
            Array.isArray(r.genres) ? (r.genres as string[]).map((g) => g.trim()).filter(Boolean) : [],
        ]),
    );
    const mdlSlugBySeason = new Map(seasonLinkRows.map((r) => [`${r.tmdbExternalId}-${r.season}`, r.mdlSlug]));
    const mdlRatingBySeason = new Map(seasonLinkRows.map((r) => [`${r.tmdbExternalId}-${r.season}`, r.mdlRating]));
    const airedByExternalId = new Map(cachedMdlRows.map((r) => [r.tmdbExternalId, r.aired]));
    const airedBySeason = new Map(seasonLinkRows.map((r) => [`${r.tmdbExternalId}-${r.season}`, r.aired]));

    return items
        .map((item) => {
            const seasonKey = `${item.externalId}-${item.season}`;
            const mdlSlug =
                mdlSlugBySeason.get(seasonKey) ??
                (item.season <= 1 ? mdlSlugByExternalId.get(item.externalId) : null) ??
                null;
            const mdlRating =
                mdlRatingBySeason.get(seasonKey) ??
                (item.season <= 1 ? mdlRatingByExternalId.get(item.externalId) : null) ??
                null;
            const aired =
                airedBySeason.get(seasonKey) ??
                (item.season <= 1 ? airedByExternalId.get(item.externalId) : null) ??
                null;
            return {
                ...item,
                seasonFinished: isSeasonFinished(item, aired),
                // Optimize backdrop URLs for better performance
                backdrop: optimizeImageUrl(item.backdrop),
                // Next episode data is fetched client-side via /api/next-episodes
                nextEpisode: null as NextEpisodeData | null,
                seasonAirDate: null as string | null,
                mdlSlug,
                mdlRating,
                tags: tagsByExternalId.get(item.externalId) ?? [],
                mdlGenres: mdlGenresByExternalId.get(item.externalId) ?? [],
            };
        })
        .sort((a, b) => {
            const weightA = statusWeight[a.status] || 99;
            const weightB = statusWeight[b.status] || 99;

            if (weightA !== weightB) {
                return weightA - weightB;
            }

            // Secondary sort by Title
            const titleDiff = (a.title || "").localeCompare(b.title || "");
            if (titleDiff !== 0) {
                return titleDiff;
            }

            // Tertiary sort by Season
            return (a.season || 1) - (b.season || 1);
        });
}

export async function getWatchlist() {
    const userId = await getCurrentUserId();
    return getWatchlistForUser(userId);
}

export async function getPublicWatchlist(userId: string) {
    return getWatchlistForUser(userId);
}
