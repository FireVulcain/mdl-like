import { prisma } from "@/lib/prisma";
import { kuryanaGetRecommendations } from "@/lib/kuryana";
import { RecsWithToggle } from "./recommendations-with-toggle";
import { getMdlRatingsForTmdbIds } from "@/actions/person";
import type { UnifiedMedia } from "@/services/media.service";
import { SectionHeader } from "./section-header";
import type { WatchMark } from "@/lib/watch-mark";

interface Props {
    tmdbRecs: UnifiedMedia[];
    externalId: string;
    season: number;
    watchlistMarks: [string, WatchMark][];
    mdlSlug?: string; // When provided, skips the TMDB→MDL slug lookup (for MDL-native pages)
}

export async function MdlRecsSection({ tmdbRecs, externalId, season, watchlistMarks, mdlSlug: directSlug }: Props) {
    let effectiveSlug: string | null = directSlug ?? null;

    if (!effectiveSlug) {
        // Resolve the effective MDL slug (season-aware, same logic as episode guide)
        const cached = await prisma.cachedMdlData.findUnique({
            where: { tmdbExternalId: externalId },
            select: { mdlSlug: true, mdlDisabled: true },
        });

        // A show blocked from MDL ("Block MDL") keeps its old, wrong slug in the
        // row; reading it anyway fetched a stranger's photos and recommendations.
        if (cached?.mdlSlug && !cached.mdlDisabled) {
            if (season === 1) {
                effectiveSlug = cached.mdlSlug;
            } else {
                const seasonLink = await prisma.mdlSeasonLink.findUnique({
                    where: { tmdbExternalId_season: { tmdbExternalId: externalId, season } },
                });
                effectiveSlug = seasonLink?.mdlSlug ?? null;
            }
        }
    }

    let mdlRecs = null;
    if (effectiveSlug) {
        const result = await kuryanaGetRecommendations(effectiveSlug);
        mdlRecs = result?.data?.recommendations ?? null;
    }

    // Batch-check which MDL rec slugs are already linked to a TMDB entry + get ratings
    const linkedMap: Record<string, string> = {};
    const mdlSlugToRatingMap: Record<string, number> = {};

    if (mdlRecs && mdlRecs.length > 0) {
        const slugs = mdlRecs.map((r) => r.url.replace(/^\//, ""));
        const linked = await prisma.cachedMdlData.findMany({
            where: { mdlSlug: { in: slugs } },
            select: { mdlSlug: true, tmdbExternalId: true, mdlRating: true },
        });
        for (const row of linked) {
            linkedMap[row.mdlSlug] = row.tmdbExternalId;
            if (row.mdlRating != null) mdlSlugToRatingMap[row.mdlSlug] = row.mdlRating;
        }
    }

    // Pre-fetch MDL ratings for the TMDB recs
    const tmdbIds = tmdbRecs.filter((m) => m.id.startsWith("tmdb-")).map((m) => m.externalId);
    const tmdbMdlRatingsMap = await getMdlRatingsForTmdbIds(tmdbIds);

    if ((!tmdbRecs || tmdbRecs.length === 0) && (!mdlRecs || mdlRecs.length === 0)) {
        return (
            <div>
                <SectionHeader title="Recommendations" />
                <div className="text-center py-12 text-fg-muted">No recommendations available.</div>
            </div>
        );
    }

    return (
        <RecsWithToggle
            tmdbRecs={tmdbRecs}
            mdlRecs={mdlRecs}
            watchlistMarks={watchlistMarks}
            linkedMap={linkedMap}
            tmdbRatingsMap={tmdbMdlRatingsMap}
            mdlSlugToRatingMap={mdlSlugToRatingMap}
        />
    );
}
