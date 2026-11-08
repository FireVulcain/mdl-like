"use server";

import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/session";
import { tmdb } from "@/lib/tmdb";
import {
    buildTasteProfile,
    scoreCandidates,
    pickTopDiverse,
} from "@/lib/recommendation";
import { loadRecInputs } from "@/lib/recommendation-inputs";

export type RecommendationPick = {
    id: string;
    externalId: string;
    source: string;
    season: number;
    title: string | null;
    poster: string | null;
    year: number | null;
    originCountry: string | null;
    score: number;
    reasons: string[];
};

export type RecommendationsPayload = {
    // Every Plan to Watch row, ranked best-first — used for the "Recommended" sort
    ranked: { id: string; score: number; reasons: string[] }[];
    // Diversified top picks for the "What to watch next" dialog
    topPicks: RecommendationPick[];
    watchedCount: number;
};

export async function getRecommendations(): Promise<RecommendationsPayload> {
    const userId = await getCurrentUserId();
    const { items: allItems } = await loadRecInputs(userId);
    if (allItems.length === 0) return { ranked: [], topPicks: [], watchedCount: 0 };

    const profile = buildTasteProfile(allItems);

    // Candidates: Plan to Watch only, minus dismissed ("not interested") items.
    // Skip later seasons of shows where an earlier season is also PTW —
    // recommending "S3" before S1 is watched makes no sense.
    const ptwItems = allItems.filter((i) => i.status === "Plan to Watch" && !i.isDismissed);
    const minPtwSeason = new Map<string, number>();
    for (const i of ptwItems) {
        const cur = minPtwSeason.get(i.externalId);
        if (cur === undefined || i.season < cur) minPtwSeason.set(i.externalId, i.season);
    }
    let candidates = ptwItems.filter((i) => i.season === minPtwSeason.get(i.externalId));

    // Release check. UserMedia.year is the show's FIRST air year, so a season-2+ row
    // can look released while that season actually airs years later — fetch the real
    // season air date from TMDB (cheap: only season-2+ rows, cached 1h). Unreleased
    // titles can't be "watched next", so they're dropped from the candidate set.
    const today = new Date().toISOString().slice(0, 10);
    const currentYear = new Date().getFullYear();
    const unreleased = new Set<string>();
    await Promise.all(
        candidates
            .filter((c) => c.season > 1 && c.mediaType === "TV" && c.source === "TMDB")
            .map(async (c) => {
                try {
                    const details = await tmdb.getDetails("tv", c.externalId);
                    const season = details.seasons?.find((s) => s.season_number === c.season);
                    if (!season) return;
                    if (season.air_date) {
                        if (season.air_date > today) unreleased.add(c.id);
                        else c.year = parseInt(season.air_date.slice(0, 4)); // true season year for era fit + display
                    } else if (c.progress === 0) {
                        // No air date at all — treat as unreleased. TMDB sometimes lists a
                        // phantom TBA episode (episode_count 1) for announced seasons, so the
                        // count can't be trusted; existing watch progress is the only
                        // reliable evidence the season actually aired despite the data gap.
                        unreleased.add(c.id);
                    }
                } catch {
                    // TMDB hiccup: keep the candidate rather than silently hiding it
                }
            }),
    );
    candidates = candidates.filter(
        (c) =>
            !unreleased.has(c.id) &&
            !(c.year && c.year > currentYear) &&
            // TMDB show statuses meaning nothing has aired yet
            c.airingStatus !== "In Production" &&
            c.airingStatus !== "Planned",
    );

    const ranked = scoreCandidates(profile, candidates);

    const itemsById = new Map(candidates.map((i) => [i.id, i]));
    const topPicks = pickTopDiverse(ranked, itemsById, 5).map((r) => {
        const item = itemsById.get(r.id)!;
        return {
            id: r.id,
            externalId: item.externalId,
            source: item.source,
            season: item.season,
            title: item.title,
            poster: item.poster,
            year: item.year,
            originCountry: item.originCountry,
            score: r.score,
            reasons: r.reasons,
        };
    });

    return { ranked, topPicks, watchedCount: profile.watchedCount };
}

// "Not interested" on a recommendation: hides the show+season from future picks
// and feeds a mild negative signal into the taste profile.
export async function dismissRecommendation(externalId: string, season: number) {
    const userId = await getCurrentUserId();
    await prisma.recommendationFeedback.upsert({
        where: { userId_externalId_season: { userId, externalId, season } },
        create: { userId, externalId, season },
        update: {},
    });
    return { success: true };
}

export async function undoDismissRecommendation(externalId: string, season: number) {
    const userId = await getCurrentUserId();
    await prisma.recommendationFeedback.deleteMany({
        where: { userId, externalId, season },
    });
    return { success: true };
}
