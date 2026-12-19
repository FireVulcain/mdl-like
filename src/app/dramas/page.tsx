import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { mediaService, UnifiedMedia } from "@/services/media.service";
import { prisma } from "@/lib/prisma";
import { getWatchlistMarks } from "@/actions/user-media";
import type { WatchMark } from "@/lib/watch-mark";
import { getExcludedTagsPreferences, getDisplayPreferences, getViewPreferences } from "@/actions/preferences";
import { getNativeTitlesAndBackfill } from "@/lib/native-titles";
import {
    CATEGORIES,
    clearedParams,
    countActiveFilters,
    dramasUrl,
    excludedTags,
    withParams,
    type DramasParams,
} from "@/lib/dramas-filters";
import { DramaListItem } from "@/components/dramas/drama-list-item";
import { DramaPosterTile } from "@/components/dramas/drama-poster-tile";
import { DramasViewToggle } from "@/components/dramas/view-toggle";
import { FilterDock } from "@/components/dramas/filter-dock";
import { barWidth, headingBar, listWidth, wallBar, wallGrid } from "@/components/dramas/dramas-layout";
import type { Metadata } from "next";

export const metadata: Metadata = {
    title: "Browse Dramas",
    description: "Browse and filter dramas by genre, country, year and rating.",
};

type SearchParams = Promise<{
    category?: string;
    country?: string;
    sort?: string;
    page?: string;
    genre?: string;
    genre_exclude?: string;
    year_from?: string;
    year_to?: string;
    rating_min?: string;
    rating_max?: string;
    tag?: string;
    tag_name?: string;
    tag_exclude?: string;
    tag_exclude_name?: string;
    no_defaults?: string;
    view?: string;
}>;

// What one MDL page holds — the same number browseDramasMDL uses to decide
// whether another page follows.
const PAGE_SIZE = 20;

export default async function DramasPage({ searchParams }: { searchParams: SearchParams }) {
    const {
        category: rawCategory,
        country: rawCountry,
        sort: rawSort,
        page: rawPage,
        genre: rawGenre,
        genre_exclude: rawGenreExclude,
        year_from: rawYearFrom,
        year_to: rawYearTo,
        rating_min: rawRatingMin,
        rating_max: rawRatingMax,
        tag: rawTag,
        tag_name: rawTagName,
        tag_exclude: rawTagExclude,
        tag_exclude_name: rawTagExcludeName,
        no_defaults: rawNoDefaults,
        view: rawView,
    } = await searchParams;

    const excludedPrefs = await getExcludedTagsPreferences();

    const category = CATEGORIES.some((c) => c.value === rawCategory) ? rawCategory! : "popular";
    const country = rawCountry ?? "all";
    const sort = rawSort ?? "top";
    const page = Math.max(1, parseInt(rawPage ?? "1", 10));
    const genre = rawGenre ?? "";
    const genreExclude = rawGenreExclude ?? "";
    const year_from = rawYearFrom ? parseInt(rawYearFrom, 10) : undefined;
    const year_to = rawYearTo ? parseInt(rawYearTo, 10) : undefined;
    const rating_min = rawRatingMin ? parseFloat(rawRatingMin) : undefined;
    const rating_max = rawRatingMax ? parseFloat(rawRatingMax) : undefined;
    const tag = rawTag ? parseInt(rawTag, 10) : undefined;
    // "list" is the MDL-shaped reading view. A ?view= param wins for the visit;
    // without one, the saved preference decides, so the switch survives leaving
    // the page rather than only riding on the URL.
    const view: "grid" | "list" =
        rawView === "list" || rawView === "grid" ? rawView : (await getViewPreferences()).dramasView;

    // Every link and filter on the page is built from these: the parameters that
    // are set, and nothing else.
    const params: DramasParams = { category, country, sort };
    if (genre) params.genre = genre;
    if (genreExclude) params.genre_exclude = genreExclude;
    if (rawYearFrom) params.year_from = rawYearFrom;
    if (rawYearTo) params.year_to = rawYearTo;
    if (rawRatingMin) params.rating_min = rawRatingMin;
    if (rawRatingMax) params.rating_max = rawRatingMax;
    if (rawTag) { params.tag = rawTag; if (rawTagName) params.tag_name = rawTagName; }
    if (rawTagExclude) { params.tag_exclude = rawTagExclude; if (rawTagExcludeName) params.tag_exclude_name = rawTagExcludeName; }
    // Defaults stay implicit (reapplied server-side), but an explicit opt-out must survive navigation
    if (rawNoDefaults) params.no_defaults = rawNoDefaults;
    // Written out even when it matches the saved default: every filter link is
    // built from these params, and an implicit view would flip mid-session if
    // the preference changed in another tab.
    params.view = view;
    params.page = page.toString();

    // The Settings exclusions apply here only when "also apply to browse" is on.
    // The dock shows them as such, and any change made to them there is written
    // into the URL, so there is no hidden state.
    const defaultExcluded = excludedPrefs.applyToBrowse
        ? excludedPrefs.tags.map((t) => ({ id: String(t.id), name: t.name }))
        : [];
    const tagExclude = excludedTags(params, defaultExcluded).tags.map((t) => t.id).join(",") || undefined;

    const mdlSort = sort === "popular" ? "popular" : "top";

    const selectedGenres = genre ? genre.split(",").filter(Boolean) : [];
    const excludedGenres = genreExclude ? genreExclude.split(",").filter(Boolean) : [];

    const result = await mediaService.browseDramasMDL({
        country,
        category,
        sort: mdlSort,
        page,
        genre: selectedGenres.length > 0 ? selectedGenres.join(",") : undefined,
        genre_exclude: excludedGenres.length > 0 ? excludedGenres.join(",") : undefined,
        year_from,
        year_to,
        rating_min,
        rating_max,
        tag,
        tag_exclude: tagExclude,
    });
    let items: UnifiedMedia[] = result.items;

    // Display-only native titles (progressively cached from MDL detail pages)
    const displayPrefs = await getDisplayPreferences();
    if (displayPrefs.titleLanguage === "native" && items.length > 0) {
        const slugOf = (m: UnifiedMedia) => m.id.replace(/^mdl-/, "");
        const titles = await getNativeTitlesAndBackfill(items.map(slugOf));
        items = items.map((m) => {
            const native = m.nativeTitle || titles.get(slugOf(m));
            return native ? { ...m, title: native } : m;
        });
    }
    const hasNextPage = result.hasNextPage;

    // Look up which MDL slugs are already linked to a TMDB entry + fetch watchlist in parallel
    let linkedBySlug = new Map<string, { tmdbExternalId: string; season?: number }>();
    let watchMarks = new Map<string, WatchMark>();
    if (items.length > 0) {
        const slugs = items.map((m) => m.id.replace(/^mdl-/, ""));
        const [linkedRows, seasonRows, aliasRows, watchlistMarks] = await Promise.all([
            prisma.cachedMdlData.findMany({
                where: { mdlSlug: { in: slugs } },
                select: { mdlSlug: true, tmdbExternalId: true },
            }),
            prisma.mdlSeasonLink.findMany({
                where: { mdlSlug: { in: slugs } },
                select: { mdlSlug: true, tmdbExternalId: true, season: true },
            }),
            prisma.mdlAlias.findMany({
                where: { mdlSlug: { in: slugs } },
                select: { mdlSlug: true, tmdbExternalId: true },
            }),
            getWatchlistMarks(),
        ]);
        linkedBySlug = new Map([
            ...linkedRows.map((r) => [r.mdlSlug, { tmdbExternalId: r.tmdbExternalId }] as const),
            ...seasonRows.map((r) => [r.mdlSlug, { tmdbExternalId: r.tmdbExternalId, season: r.season }] as const),
            ...aliasRows.map((r) => [r.mdlSlug, { tmdbExternalId: r.tmdbExternalId }] as const),
        ]);
        watchMarks = new Map(watchlistMarks);
    }
    // A season's own entry speaks for that season only — tracked under TMDB, or
    // under this MDL entry itself (see getWatchlistMarks)
    const markFor = (slug: string, tmdbExternalId: string | undefined, season: number | undefined) => {
        if (!tmdbExternalId) return undefined;
        if (!season) return watchMarks.get(tmdbExternalId);
        return watchMarks.get(`${tmdbExternalId}:${season}`) ?? watchMarks.get(slug);
    };

    // Everything a result needs whichever way it is drawn
    const shows = items.map((media, index) => {
        const slug = media.id.replace(/^mdl-/, "");
        const entry = linkedBySlug.get(slug);
        const tmdbExternalId = entry?.tmdbExternalId;
        return {
            media,
            href: tmdbExternalId
                ? `/media/tmdb-${tmdbExternalId}${entry?.season ? `?season=${entry.season}` : ""}`
                : `/media/mdl-${slug}`,
            // Position in the list being read, the way MDL numbers its own. The
            // row's own `popularity` is MDL's site-wide rank, which under a
            // filter counts in jumps and reads as noise.
            rank: (page - 1) * PAGE_SIZE + index + 1,
            mark: markFor(slug, tmdbExternalId, entry?.season),
            unlinkedSlug: tmdbExternalId ? undefined : slug,
        };
    });

    const step = "flex items-center gap-1 px-3 py-2 rounded-lg text-sm font-medium transition-all border border-line-strong";
    const stepOn = "bg-surface-2 text-fg-soft hover:bg-surface-4 hover:text-fg";
    const stepOff = "opacity-30 pointer-events-none bg-surface-1 text-fg-dim";

    return (
        // The room at the bottom is the dock's: the pagination has to clear it
        <div className="group/dramas relative min-h-screen pt-6 pb-28 md:pt-10">
            <div className={view === "list" ? undefined : headingBar}>
                <div className={`mb-5 flex items-end justify-between gap-4 ${view === "list" ? `${listWidth} px-4` : barWidth}`}>
                    <div>
                        <h1 className="mb-1 font-display text-3xl font-bold text-fg">Drama Library</h1>
                        <p className="text-sm text-fg-muted">Asian dramas · Powered by MDL</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3.5">
                        <p className="hidden text-sm text-fg-muted sm:block">
                            Page <span className="font-medium text-fg">{page}</span> · MDL data
                        </p>
                        <DramasViewToggle
                            view={view}
                            hrefFor={{
                                grid: dramasUrl(withParams(params, { view: "grid" })),
                                list: dramasUrl(withParams(params, { view: "list" })),
                            }}
                        />
                    </div>
                </div>
            </div>

            {/* Dimmed while the dock waits for the next results, which are
                seconds away: the ticks move at once, the posters do not. */}
            <div className="transition-opacity duration-200 group-has-[[data-busy]]/dramas:opacity-45">
                {shows.length === 0 ? (
                    <div className="px-4 py-24 text-center text-fg-dim">
                        <p>No shows found for the selected filters.</p>
                        {countActiveFilters(params) > 0 && (
                            <Link
                                href={dramasUrl(clearedParams(params))}
                                className="mt-3 inline-block py-2 text-sm text-fg-muted transition-colors hover:text-fg"
                            >
                                Clear filters
                            </Link>
                        )}
                    </div>
                ) : view === "list" ? (
                    <div className={`${listWidth} flex flex-col gap-3 px-4`}>
                        {shows.map((show) => (
                            <DramaListItem key={show.media.id} {...show} />
                        ))}
                    </div>
                ) : (
                    <div className={wallBar}>
                        <div className={`${barWidth} ${wallGrid}`}>
                            {shows.map(({ media, href, mark, unlinkedSlug }) => (
                                <DramaPosterTile key={media.id} media={media} href={href} mark={mark} unlinkedSlug={unlinkedSlug} />
                            ))}
                        </div>
                    </div>
                )}

                {/* Pagination — prev/next (total pages unknown from MDL API) */}
                {(page > 1 || hasNextPage) && (
                    <div className="mt-10 flex items-center justify-center gap-3">
                        <Link
                            href={dramasUrl(withParams(params, { page: Math.max(1, page - 1).toString() }))}
                            aria-disabled={page <= 1}
                            className={`${step} ${page <= 1 ? stepOff : stepOn}`}
                        >
                            <ChevronLeft className="h-4 w-4" />
                            Prev
                        </Link>
                        <span className="text-sm text-fg-dim">Page {page}</span>
                        <Link
                            href={dramasUrl(withParams(params, { page: (page + 1).toString() }))}
                            aria-disabled={!hasNextPage}
                            className={`${step} ${hasNextPage ? stepOn : stepOff}`}
                        >
                            Next
                            <ChevronRight className="h-4 w-4" />
                        </Link>
                    </div>
                )}
            </div>

            <FilterDock params={params} defaultExcluded={defaultExcluded} />
        </div>
    );
}
