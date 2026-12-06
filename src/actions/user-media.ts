"use server";

import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/session";
import { strongerMark, type WatchMark } from "@/lib/watch-mark";

// Helper to get user specific media data
// Wrapped with React.cache() for per-request deduplication
export const getUserMedia = cache(async (userId: string, externalId: string, source: string, season: number = 1) => {
  if (!userId) return null;

  return await prisma.userMedia.findFirst({
    where: {
      userId,
      externalId,
      source,
      season,
    }
  });
});

/**
 * Hand-picked posters from the watchlist, so surfaces that list a user's shows
 * can honour the artwork they chose instead of falling back to TMDB's.
 *
 * Returned as rows rather than a Map: this module is "use server", so the value
 * crosses a serialization boundary. Callers key it themselves — by season where
 * they know it, since a show tracked as several seasons has a poster per row.
 */
export const getWatchlistPosters = cache(async (): Promise<{ externalId: string; season: number; poster: string | null }[]> => {
  const userId = await getCurrentUserId();
  if (!userId) return [];
  return prisma.userMedia.findMany({
    where: { userId, source: "TMDB", poster: { not: null } },
    select: { externalId: true, season: true, poster: true },
  });
});

/**
 * Watchlist marks at season precision, keyed "source:externalId:season".
 *
 * getWatchlistMarks answers "is this show tracked at all", which is the wrong
 * question anywhere seasons are listed side by side: MDL files each season as
 * its own entry, and they all resolve to the same TMDB id, so a show tracked
 * for season 1 marked seasons 2 and 3 as tracked too.
 *
 * Returned as entries rather than a Map: this module is "use server", so the
 * value crosses a serialization boundary. Callers split the keys back.
 */
export const getWatchlistSeasonMarks = cache(async (): Promise<[string, WatchMark][]> => {
  const userId = await getCurrentUserId();
  const rows = await prisma.userMedia.findMany({
    where: { userId },
    select: { externalId: true, source: true, season: true, status: true, progress: true, totalEp: true },
  });
  return rows.map((r) => [`${r.source}:${r.externalId}:${r.season}`, markOf(r)]);
});

function markOf(r: { status: string; progress: number; totalEp: number | null }): WatchMark {
  return { status: r.status, progress: r.progress, totalEp: r.totalEp };
}

/**
 * The watchlist mark of every tracked show, keyed by its external id — and by
 * the id it is linked to on the other side (TMDB ↔ MDL), so a show added under
 * one is recognised under the other too. Show precision: where several rows
 * share an id, the most active one speaks for the show (see strongerMark).
 *
 * Each TMDB row is also keyed "externalId:season", for cards that stand for
 * one season: a second season airing on the home page must not wear the tick
 * of a first season already watched. Ids never contain a colon, so the two
 * kinds of key can't collide.
 *
 * Returned as entries rather than a Map: this module is "use server", so the
 * value crosses a serialization boundary. Callers rebuild the Map.
 */
export const getWatchlistMarks = cache(async (): Promise<[string, WatchMark][]> => {
  const userId = await getCurrentUserId();
  const items = await prisma.userMedia.findMany({
    where: { userId },
    select: { externalId: true, source: true, season: true, status: true, progress: true, totalEp: true },
  });

  const marks = new Map<string, WatchMark>();
  for (const i of items) {
    marks.set(i.externalId, strongerMark(marks.get(i.externalId), markOf(i))!);
    if (i.source === "TMDB") marks.set(`${i.externalId}:${i.season}`, markOf(i));
  }

  const tmdbIds = items.filter((i) => i.source === "TMDB").map((i) => i.externalId);
  const mdlSlugs = items.filter((i) => i.source === "MDL").map((i) => i.externalId);
  if (tmdbIds.length > 0 || mdlSlugs.length > 0) {
    const links = await prisma.cachedMdlData.findMany({
      where: { OR: [{ tmdbExternalId: { in: tmdbIds } }, { mdlSlug: { in: mdlSlugs } }] },
      select: { tmdbExternalId: true, mdlSlug: true },
    });
    for (const l of links) {
      const mark = strongerMark(marks.get(l.tmdbExternalId), marks.get(l.mdlSlug));
      if (!mark) continue;
      marks.set(l.tmdbExternalId, mark);
      marks.set(l.mdlSlug, mark);
    }
  }

  return [...marks];
});
