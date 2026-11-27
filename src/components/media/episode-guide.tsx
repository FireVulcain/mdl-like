"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ChevronDown, ChevronUp, Star, Clock, Check } from "lucide-react";
import { SourceToggle } from "@/components/media/source-toggle";
import { SectionHeader, SectionLink } from "@/components/media/section-header";
import { loadEpisodeSynopsis } from "@/actions/mdl-episodes";
import { stripSourceCredit } from "@/lib/source-credit";

function isReleased(airDate: string | null | undefined): boolean {
    if (!airDate) return true;
    return new Date(airDate) <= new Date();
}

interface Episode {
    id: number;
    number: number;
    name: string;
    overview: string;
    airDate: string | null;
    still: string | null;
    runtime: number | null;
    rating: number;
}

export interface MdlEpisodeItem {
    number: number;
    title: string;
    image: string | null;
    airDate: string | null;
    rating: number | null;
    synopsis: string | null;
    reviewCount?: number | null;
    /**
     * Where the synopsis stands. "ask": not read yet, offered behind "Show
     * synopsis". "none": MDL had none when last asked, this week. "unaired"
     * and "hidden" (spoiler-free): nothing to show or offer. Absent means the
     * synopsis field is all there is, as on the full episodes page.
     */
    synopsisState?: "known" | "ask" | "none" | "unaired" | "hidden";
}

interface EpisodeGuideProps {
    episodes: Episode[];
    season: number;
    poster: string | null;
    mdlEpisodes?: MdlEpisodeItem[] | null;
    /** The MDL entry the episodes belong to, for on-demand synopses. */
    mdlSlug?: string | null;
    mediaId?: string;
    watchedProgress?: number;
    // Spoiler-free mode: mask name/synopsis/still of episodes beyond the
    // user's progress (only applies when the show is tracked)
    hideSpoilers?: boolean;
}

function EpisodeRow({ ep: raw, poster, isWatched }: { ep: Episode; poster: string | null; isWatched?: boolean }) {
    const ep = { ...raw, overview: stripSourceCredit(raw.overview) };
    const [expanded, setExpanded] = useState(false);
    const hasOverview = ep.overview.trim().length > 0;
    const isLong = ep.overview.length > 150;

    const formattedDate = ep.airDate ? new Date(ep.airDate).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }) : null;

    return (
        <div className="group flex gap-4 py-3 transition-colors">
            {/* Episode still */}
            <div className="relative flex-none w-24 h-13.5 sm:w-36 sm:h-20.25 overflow-hidden rounded-lg bg-surface-3 shadow-md ring-1 ring-line-strong">
                {ep.still || poster ? (
                    <Image unoptimized={true}
                        src={ep.still ?? poster!}
                        alt={ep.name}
                        fill
                        className={`opacity-0 transition-opacity duration-500 object-cover object-top ${isWatched ? "brightness-75" : ""}`}
                        loading="lazy"
                        sizes="144px"
                        onLoad={(e) => {
                            (e.currentTarget as HTMLImageElement).classList.replace("opacity-0", "opacity-100");
                        }}
                    />
                ) : (
                    <div className="flex h-full w-full items-center justify-center">
                        <span className="text-xs text-fg-dim">No image</span>
                    </div>
                )}
                <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-xs font-semibold text-white backdrop-blur-sm">
                    Ep {ep.number}
                </span>
                {isWatched && (
                    <span className="absolute top-1.5 right-1.5 flex items-center justify-center rounded-full bg-black/60 p-0.5 backdrop-blur-sm">
                        <Check className="size-3 text-emerald-400" strokeWidth={3} />
                    </span>
                )}
            </div>

            {/* Episode info */}
            <div className="flex-1 min-w-0 flex flex-col gap-1">
                <div className="flex items-start justify-between gap-2">
                    <h4 className="font-medium text-fg leading-snug truncate" title={ep.name}>
                        {ep.name}
                    </h4>
                    <div className="flex items-center gap-2 flex-none text-xs text-fg-muted">
                        {ep.rating > 0 && isReleased(ep.airDate) && (
                            <span className="flex items-center gap-0.5 text-yellow-400/90">
                                <Star className="size-3 fill-current" />
                                {ep.rating.toFixed(1)}
                            </span>
                        )}
                        {ep.runtime && (
                            <span className="flex items-center gap-0.5">
                                <Clock className="size-3" />
                                {ep.runtime}m
                            </span>
                        )}
                    </div>
                </div>

                {formattedDate && <span className="text-xs text-fg-dim">{formattedDate}</span>}

                {hasOverview && (
                    <div className="mt-0.5">
                        <p className="text-sm text-fg-muted leading-relaxed">
                            {isLong && !expanded ? `${ep.overview.slice(0, 150).trimEnd()}…` : ep.overview}
                        </p>
                        {isLong && (
                            <button
                                onClick={() => setExpanded((v) => !v)}
                                className="cursor-pointer mt-1 flex items-center gap-0.5 text-xs text-sky-400 hover:text-sky-300 transition-colors"
                            >
                                {expanded ? (
                                    <>
                                        Less <ChevronUp className="size-3" />
                                    </>
                                ) : (
                                    <>
                                        More <ChevronDown className="size-3" />
                                    </>
                                )}
                            </button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

type SynopsisLoad = { state: "idle" | "loading" | "none" | "error" } | { state: "ok"; synopsis: string; title: string | null };

function MdlEpisodeRow({ ep, poster, mediaId, mdlSlug, isWatched }: { ep: MdlEpisodeItem; poster: string | null; mediaId?: string; mdlSlug?: string | null; isWatched?: boolean }) {
    const [expanded, setExpanded] = useState(false);
    const [load, setLoad] = useState<SynopsisLoad>({ state: "idle" });
    const synopsis = stripSourceCredit(load.state === "ok" ? load.synopsis : ep.synopsis);
    const hasSynopsis = !!synopsis?.trim();
    const isLong = (synopsis?.length ?? 0) > 60;
    const title = (load.state === "ok" && load.title) || ep.title;

    const askSynopsis = async () => {
        if (!mdlSlug) return;
        setLoad({ state: "loading" });
        try {
            const res = await loadEpisodeSynopsis(mdlSlug, ep.number);
            setLoad(res.status === "ok" ? { state: "ok", synopsis: res.synopsis, title: res.title } : { state: res.status });
            // A synopsis that just arrived reads in full; the reader asked for it
            if (res.status === "ok") setExpanded(true);
        } catch {
            setLoad({ state: "error" });
        }
    };

    const formattedDate = ep.airDate ? new Date(ep.airDate).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }) : null;

    const episodeHref = mediaId ? `/media/${mediaId}/episode/${ep.number}` : undefined;

    return (
        <div className="flex gap-4 py-3 transition-colors">
            {/* Episode still — clicking navigates to episode page */}
            {episodeHref ? (
                <Link href={episodeHref} className="relative flex-none w-24 h-13.5 sm:w-36 sm:h-20.25 overflow-hidden rounded-lg bg-surface-3 shadow-md ring-1 ring-line-strong shrink-0">
                    {ep.image || poster ? (
                        <Image unoptimized={true}
                            src={ep.image ?? poster!}
                            alt={title}
                            fill
                            className={`opacity-0 transition-opacity duration-500 object-cover object-top ${isWatched ? "brightness-75" : ""}`}
                            loading="lazy"
                            sizes="144px"
                            onLoad={(e) => {
                                (e.currentTarget as HTMLImageElement).classList.replace("opacity-0", "opacity-100");
                            }}
                        />
                    ) : (
                        <div className="flex h-full w-full items-center justify-center">
                            <span className="text-xs text-fg-dim">No image</span>
                        </div>
                    )}
                    <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-xs font-semibold text-white backdrop-blur-sm">
                        Ep {ep.number}
                    </span>
                    {isWatched && (
                        <span className="absolute top-1.5 right-1.5 flex items-center justify-center rounded-full bg-black/60 p-0.5 backdrop-blur-sm">
                            <Check className="size-3 text-emerald-400" strokeWidth={3} />
                        </span>
                    )}
                </Link>
            ) : (
                <div className="relative flex-none w-24 h-13.5 sm:w-36 sm:h-20.25 overflow-hidden rounded-lg bg-surface-3 shadow-md ring-1 ring-line-strong">
                    {ep.image || poster ? (
                        <Image unoptimized={true}
                            src={ep.image ?? poster!}
                            alt={title}
                            fill
                            className={`opacity-0 transition-opacity duration-500 object-cover object-top ${isWatched ? "brightness-75" : ""}`}
                            loading="lazy"
                            sizes="144px"
                            onLoad={(e) => {
                                (e.currentTarget as HTMLImageElement).classList.replace("opacity-0", "opacity-100");
                            }}
                        />
                    ) : (
                        <div className="flex h-full w-full items-center justify-center">
                            <span className="text-xs text-fg-dim">No image</span>
                        </div>
                    )}
                    <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-xs font-semibold text-white backdrop-blur-sm">
                        Ep {ep.number}
                    </span>
                    {isWatched && (
                        <span className="absolute top-1.5 right-1.5 flex items-center justify-center rounded-full bg-black/60 p-0.5 backdrop-blur-sm">
                            <Check className="size-3 text-emerald-400" strokeWidth={3} />
                        </span>
                    )}
                </div>
            )}

            {/* Episode info */}
            <div className="flex-1 min-w-0 flex flex-col gap-1">
                <div className="flex items-start justify-between gap-2">
                    {episodeHref ? (
                        <Link href={episodeHref} className="font-medium leading-snug truncate hover:text-blue-400 transition-colors" title={title}>
                            {title}
                        </Link>
                    ) : (
                        <h4 className="font-medium text-fg leading-snug truncate" title={title}>
                            {title}
                        </h4>
                    )}
                    {ep.rating !== null && ep.rating > 0 && isReleased(ep.airDate) && (
                        <span className="flex items-center gap-0.5 flex-none text-xs text-yellow-400/90">
                            <Star className="size-3 fill-current" />
                            {ep.rating.toFixed(1)}
                        </span>
                    )}
                </div>

                {formattedDate && <span className="text-xs text-fg-dim">{formattedDate}</span>}

                {!hasSynopsis && mdlSlug && (ep.synopsisState === "ask" || ep.synopsisState === "none") && (
                    <div className="mt-0.5 text-xs">
                        {load.state === "idle" && ep.synopsisState === "ask" && (
                            <button type="button" onClick={askSynopsis} className="text-fg-dim transition-colors hover:text-fg-soft cursor-pointer">
                                Show synopsis
                            </button>
                        )}
                        {load.state === "loading" && <span className="text-fg-dim">Loading synopsis…</span>}
                        {(load.state === "none" || (load.state === "idle" && ep.synopsisState === "none")) && (
                            <span className="text-fg-faint">No synopsis on MyDramaList yet.</span>
                        )}
                        {load.state === "error" && (
                            <span className="text-fg-dim">
                                Couldn&apos;t reach MyDramaList.{" "}
                                <button type="button" onClick={askSynopsis} className="text-fg-soft underline-offset-2 hover:text-fg hover:underline cursor-pointer">
                                    Try again
                                </button>
                            </span>
                        )}
                    </div>
                )}

                {hasSynopsis && (
                    <div className="mt-0.5">
                        <p className={`text-sm text-fg-muted leading-relaxed ${!expanded ? "line-clamp-1" : ""}`}>{synopsis}</p>
                        {isLong && (
                            <button
                                onClick={() => setExpanded((v) => !v)}
                                className="mt-1 flex items-center gap-0.5 text-xs text-sky-400 hover:text-sky-300 transition-colors cursor-pointer"
                            >
                                {expanded ? (
                                    <>Less <ChevronUp className="size-3" /></>
                                ) : (
                                    <>More <ChevronDown className="size-3" /></>
                                )}
                            </button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}

export function EpisodeGuide({ episodes, season, poster, mdlEpisodes, mdlSlug, mediaId, watchedProgress, hideSpoilers }: EpisodeGuideProps) {
    const [showAll, setShowAll] = useState(false);
    const [source, setSource] = useState<"tmdb" | "mdl">("mdl");

    // Mask unwatched episodes' details before rendering (data-level, so both
    // row variants stay untouched)
    const masking = hideSpoilers && watchedProgress !== undefined;
    if (masking) {
        episodes = episodes.map((ep) =>
            ep.number > watchedProgress ? { ...ep, name: `Episode ${ep.number}`, overview: "", still: null } : ep,
        );
        mdlEpisodes = mdlEpisodes?.map((ep) =>
            ep.number > watchedProgress ? { ...ep, title: `Episode ${ep.number}`, synopsis: null, image: null, synopsisState: "hidden" as const } : ep,
        );
    }

    const activeEpisodes = source === "mdl" && mdlEpisodes ? mdlEpisodes : null;
    const count = activeEpisodes ? activeEpisodes.length : episodes.length;

    // Show 4 rows collapsed: 3 full + the 4th partially cut by the fade
    const INITIAL_COUNT = 4;
    const needsToggle = count > INITIAL_COUNT;
    const visibleTmdb = showAll ? episodes : episodes.slice(0, INITIAL_COUNT);
    const visibleMdl = activeEpisodes ? (showAll ? activeEpisodes : activeEpisodes.slice(0, INITIAL_COUNT)) : [];

    return (
        <div>
            {/* The season is in the title above and the count sits by the
                heading, so the "Season 1 · 16 episodes" note that closed this
                row said nothing twice. */}
            <SectionHeader
                title="Episodes"
                count={count}
                right={
                    <>
                        {mdlEpisodes && episodes.length > 0 && (
                            <SourceToggle
                                value={source}
                                onChange={(next) => {
                                    setSource(next);
                                    setShowAll(false);
                                }}
                            />
                        )}
                        {mediaId && <SectionLink href={`/media/${mediaId}/episodes?season=${season}`} />}
                    </>
                }
            />

            {/* Collapsed, the last rows fade out through a mask. An overlay
                painted in --panel read as a pale blue band on the page's
                backdrop, which is a different colour. */}
            <div
                className={`relative ${needsToggle && !showAll ? "[mask-image:linear-gradient(to_bottom,black_calc(100%_-_7rem),transparent)]" : ""}`}
            >
                <div className="flex flex-col divide-y divide-line">
                    {source === "mdl" && activeEpisodes
                        ? visibleMdl.map((ep) => <MdlEpisodeRow key={ep.number} ep={ep} poster={poster} mediaId={mediaId} mdlSlug={mdlSlug} isWatched={!!watchedProgress && ep.number <= watchedProgress} />)
                        : visibleTmdb.map((ep) => <EpisodeRow key={ep.id} ep={ep} poster={poster} isWatched={!!watchedProgress && ep.number <= watchedProgress} />)}
                </div>

            </div>

            {needsToggle && (
                <button
                    onClick={() => setShowAll((v) => !v)}
                    className="cursor-pointer mt-3 flex w-full items-center justify-center gap-1.5 py-2.5 text-sm text-fg-muted hover:text-fg transition-colors"
                >
                    {showAll ? (
                        <>
                            Show less <ChevronUp className="size-4" />
                        </>
                    ) : (
                        <>
                            Show all {count} episodes <ChevronDown className="size-4" />
                        </>
                    )}
                </button>
            )}
        </div>
    );
}
