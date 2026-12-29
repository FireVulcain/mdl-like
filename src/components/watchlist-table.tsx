"use client";

import { useState, useMemo, useRef, memo, useCallback, useEffect } from "react";
import Fuse from "fuse.js";
import { useRouter, useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import Link from "next/link";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { updateProgress, updateUserMedia } from "@/actions/media";
import { backfillBackdrops, refreshAllBackdrops, refreshMediaData, refreshWatchlistMdlRatings, clearNextEpisodeCache } from "@/actions/backfill";
import { saveViewPreferences } from "@/actions/preferences";
import { importWatchlist } from "@/actions/import-watchlist";
import {
    getRecommendations,
    dismissRecommendation,
    undoDismissRecommendation,
    type RecommendationPick,
    type RecommendationsPayload,
} from "@/actions/recommendations";
import { WhatsNextDialog } from "./whats-next-dialog";
import {
    Plus,
    Minus,
    Check,
    Pencil,
    ChevronDown,
    Eye,
    CheckCircle,
    Clock,
    XCircle,
    RefreshCw,
    X,
    Search,
    ImageOff,
    MoreHorizontal,
    Star,
    Layers,
    SlidersHorizontal,
    ExternalLink,
    Download,
    Upload,
    GalleryVertical,
    GalleryHorizontal,
    TimerReset,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "./confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

const COUNTRY_NAMES: Record<string, string> = {
    AF: "Afghanistan", AL: "Albania", DZ: "Algeria", AR: "Argentina", AU: "Australia",
    AT: "Austria", BE: "Belgium", BR: "Brazil", CA: "Canada", CL: "Chile",
    CN: "China", CO: "Colombia", HR: "Croatia", CZ: "Czech Republic", DK: "Denmark",
    EG: "Egypt", FI: "Finland", FR: "France", DE: "Germany", GR: "Greece",
    HK: "Hong Kong", HU: "Hungary", IN: "India", ID: "Indonesia", IR: "Iran",
    IQ: "Iraq", IE: "Ireland", IL: "Israel", IT: "Italy", JP: "Japan",
    JO: "Jordan", KZ: "Kazakhstan", KE: "Kenya", KR: "South Korea", KW: "Kuwait",
    LB: "Lebanon", MY: "Malaysia", MX: "Mexico", MA: "Morocco", NL: "Netherlands",
    NZ: "New Zealand", NG: "Nigeria", NO: "Norway", PK: "Pakistan", PE: "Peru",
    PH: "Philippines", PL: "Poland", PT: "Portugal", QA: "Qatar", RO: "Romania",
    RU: "Russia", SA: "Saudi Arabia", RS: "Serbia", SG: "Singapore", ZA: "South Africa",
    ES: "Spain", SE: "Sweden", CH: "Switzerland", TW: "Taiwan", TH: "Thailand",
    TR: "Turkey", UA: "Ukraine", AE: "United Arab Emirates", GB: "United Kingdom",
    US: "United States", UZ: "Uzbekistan", VN: "Vietnam",
};

const countryName = (code: string) => COUNTRY_NAMES[code] ?? code;

type ConfirmAction = "backfill" | null;

type NextEpisodeData = {
    airDate: string;
    airDateTime?: string | null; // exact ISO instant when MDL-sourced
    episodeNumber: number;
    seasonNumber: number;
    name?: string;
    seasonEpisodeCount?: number;
};

type WatchlistItem = {
    id: string;
    source: string;
    externalId: string;
    title: string | null;
    poster: string | null;
    backdrop: string | null;
    year: number | null;
    originCountry: string | null;
    status: string;
    progress: number;
    totalEp: number | null;
    score: number | null;
    mdlRating: number | null;
    notes: string | null;
    season: number;
    mediaType: string;
    genres: string | null;
    airingStatus: string | null;
    // Every episode of this season, or the film, is out (computed server-side, MDL dates first)
    seasonFinished?: boolean;
    nextEpisode?: NextEpisodeData | null;
    seasonAirDate?: string | null;
    mdlSlug?: string | null;
    tags?: string[];
    mdlGenres?: string[];
    createdAt?: Date | string;
};

interface WatchlistTableProps {
    items: WatchlistItem[];
    readOnly?: boolean;
    // View defaults from user preferences — URL params still win for a session
    initialThumbnailStyle?: "poster" | "backdrop";
    defaultSort?: string;
    // Cached next-episode data read server-side, so countdowns paint on first
    // render instead of after a client round-trip. Keyed by `${externalId}-${season}`.
    initialNextEpisodes?: Record<string, NextEpisodeData | null>;
}

type OptimisticUpdate = {
    id: string;
    progress?: number;
    status?: string;
    score?: number | null;
    notes?: string | null;
    poster?: string | null;
    backdrop?: string | null;
};

import { EditMediaDialog } from "./edit-media-dialog";
import { NextEpisodeIndicator } from "./next-episode-indicator";
import { listThumbUrl } from "@/lib/image-sizes";

// Up to this many episodes the progress is drawn one cell per episode.
const TICKED_EPISODES = 40;

// icon and color serve the admin refresh panels only. On the list itself the
// status is plain text and its hue lives in the progress cells (line), as on
// the media page's status bar.
const statusConfig = {
    Watching: { icon: Eye, color: "text-blue-400", line: "bg-watching" },
    Completed: { icon: CheckCircle, color: "text-emerald-400", line: "bg-watched" },
    "Plan to Watch": { icon: Clock, color: "text-slate-400", line: "bg-planned" },
    Dropped: { icon: XCircle, color: "text-rose-400", line: "bg-dropped" },
};

export function WatchlistTable({ items, readOnly = false, initialThumbnailStyle = "poster", defaultSort = "default", initialNextEpisodes = {} }: WatchlistTableProps) {
    const searchParams = useSearchParams();
    const router = useRouter();

    // Filter/sort: useState for instant UI updates, URL synced silently via
    // history.replaceState so back/forward navigation restores state without
    // triggering a server round-trip.
    const [filterStatuses, setFilterStatuses] = useState<string[]>(() => searchParams.get("status")?.split(",").filter(Boolean) ?? []);
    const [filterCountries, setFilterCountries] = useState<string[]>(() => searchParams.get("country")?.split(",").filter(Boolean) ?? []);
    const [filterGenres, setFilterGenres] = useState<string[]>(() => searchParams.get("genre")?.split(",").filter(Boolean) ?? []);
    // Genres to leave out. Same param name the browse page uses for the same
    // idea, so a link carrying one reads the same on either page.
    const [excludeGenres, setExcludeGenres] = useState<string[]>(() => searchParams.get("genre_exclude")?.split(",").filter(Boolean) ?? []);
    const [filterYear, setFilterYear] = useState<string>(() => searchParams.get("year") ?? "All");
    // Theme (MDL tag) filter — no dropdown UI; set via URL deep links (e.g. from /stats)
    const [filterTheme, setFilterTheme] = useState<string>(() => searchParams.get("theme") ?? "");
    // Score filter — no dropdown UI either; set via URL deep links (e.g. from /stats)
    const [filterScore, setFilterScore] = useState<string>(() => searchParams.get("score") ?? "");
    const [search, setSearch] = useState<string>(() => searchParams.get("q") ?? "");
    const [sortBy, setSortBy] = useState<string>(() => searchParams.get("sort") ?? defaultSort);
    const [filterAiringOnly, setFilterAiringOnly] = useState<boolean>(() => searchParams.get("airing") === "1");
    // Every episode out — the opposite of Airing, so turning one on turns the other off
    const [filterFinishedOnly, setFilterFinishedOnly] = useState<boolean>(() => searchParams.get("finished") === "1" && searchParams.get("airing") !== "1");
    // Persisted in user preferences (was localStorage — didn't survive devices)
    const [thumbnailStyle, setThumbnailStyle] = useState<"poster" | "backdrop">(initialThumbnailStyle);

    // Lazy-load next-episode data client-side after initial render to avoid
    // blocking SSR with 45+ external API calls. The API answers from its DB
    // cache instantly and refreshes misses in the background (kuryana scrapes
    // are slow) — so when keys are pending, poll again a couple of times to
    // pick up the freshly cached data within the same visit.
    const [nextEpisodeMap, setNextEpisodeMap] = useState<Record<string, NextEpisodeData | null>>(initialNextEpisodes);
    useEffect(() => {
        if (readOnly) return;
        const airingWatching = items.filter(
            (i) =>
                (i.status === "Watching" || i.status === "Plan to Watch") &&
                (i.airingStatus === "Returning Series" || i.airingStatus === "In Production") &&
                i.mediaType === "TV" &&
                i.source === "TMDB",
        );
        if (airingWatching.length === 0) return;

        let cancelled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const RETRY_DELAYS_MS = [8_000, 20_000];

        const load = (attempt: number) => {
            fetch("/api/next-episodes", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    items: airingWatching.map((i) => ({
                        tmdbId: i.externalId,
                        season: i.season,
                        title: i.title ?? "",
                    })),
                    // Lets the server compute "today" from the user's calendar, not UTC
                    tzOffsetMinutes: new Date().getTimezoneOffset(),
                }),
            })
                .then((r) => r.json())
                .then((data: { results?: Record<string, NextEpisodeData | null>; pending?: string[] }) => {
                    if (cancelled) return;
                    setNextEpisodeMap((prev) => ({ ...prev, ...(data.results ?? {}) }));
                    if ((data.pending?.length ?? 0) > 0 && attempt < RETRY_DELAYS_MS.length) {
                        timer = setTimeout(() => load(attempt + 1), RETRY_DELAYS_MS[attempt]);
                    }
                })
                .catch(() => {});
        };
        load(0);

        return () => {
            cancelled = true;
            if (timer) clearTimeout(timer);
        };
    }, [items, readOnly]);

    const syncUrl = useCallback((key: string, value: string | null) => {
        const params = new URLSearchParams(window.location.search);
        if (value === null || value === "") {
            params.delete(key);
        } else {
            params.set(key, value);
        }
        const qs = params.toString();
        window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
    }, []);

    const [editingItem, setEditingItem] = useState<WatchlistItem | null>(null);
    const [editOpen, setEditOpen] = useState(false);
    const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
    const [isBackfilling, setIsBackfilling] = useState(false);
    const [isRefreshingMedia, setIsRefreshingMedia] = useState(false);
    const [showTmdbRefreshModal, setShowTmdbRefreshModal] = useState(false);
    const [tmdbRefreshStatuses, setTmdbRefreshStatuses] = useState<string[]>([]);
    const [tmdbRefreshSelectedIds, setTmdbRefreshSelectedIds] = useState<Set<string>>(new Set());
    const [tmdbRefreshSearch, setTmdbRefreshSearch] = useState("");
    const [isRefreshingMdl, setIsRefreshingMdl] = useState(false);
    const [isClearingEpCache, setIsClearingEpCache] = useState(false);
    const [showEpCacheModal, setShowEpCacheModal] = useState(false);
    const [epCacheStatuses, setEpCacheStatuses] = useState<string[]>([]);
    const [epCacheSelectedIds, setEpCacheSelectedIds] = useState<Set<string>>(new Set());
    const [epCacheSearch, setEpCacheSearch] = useState("");
    const [showMdlRefreshModal, setShowMdlRefreshModal] = useState(false);
    const [mdlRefreshStatuses, setMdlRefreshStatuses] = useState<string[]>([]);
    const [mdlRefreshSelectedIds, setMdlRefreshSelectedIds] = useState<Set<string>>(new Set());
    const [mdlRefreshSearch, setMdlRefreshSearch] = useState("");
    // Export: the same status / checklist pattern as the MDL refresh, plus the format
    const [showExportModal, setShowExportModal] = useState(false);
    const [exportStatuses, setExportStatuses] = useState<string[]>([]);
    const [exportSelectedIds, setExportSelectedIds] = useState<Set<string>>(new Set());
    const [exportSearch, setExportSearch] = useState("");
    const [exportFormat, setExportFormat] = useState<"csv" | "json">("csv");
    const [showMobileStatusFilter, setShowMobileStatusFilter] = useState(false);
    const [showWhatsNext, setShowWhatsNext] = useState(false);
    const [recPayload, setRecPayload] = useState<RecommendationsPayload | null>(null);
    const [recLoading, setRecLoading] = useState(false);
    const [showCountryFilter, setShowCountryFilter] = useState(false);
    const [showGenreFilter, setShowGenreFilter] = useState(false);
    const [showSortFilter, setShowSortFilter] = useState(false);
    const [showYearFilter, setShowYearFilter] = useState(false);
    const [showActionsMenu, setShowActionsMenu] = useState(false);
    const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
    const [isImportingJSON, setIsImportingJSON] = useState(false);
    const importFileRef = useRef<HTMLInputElement>(null);
    

    // Infinite scroll
    const [displayCount, setDisplayCount] = useState(10);
    const observerRef = useRef<IntersectionObserver | null>(null);

    const loadMoreRef = useCallback((node: HTMLDivElement | null) => {
        if (observerRef.current) {
            observerRef.current.disconnect();
        }

        if (node) {
            observerRef.current = new IntersectionObserver(
                (entries) => {
                    if (entries[0].isIntersecting) {
                        setDisplayCount((prev) => prev + 10);
                    }
                },
                { threshold: 0.1 },
            );
            observerRef.current.observe(node);
        }
    }, []);

    // Optimistic updates: a plain override map (not useOptimistic) so writes can be
    // debounced — useOptimistic reverts unless the server call shares its transition.
    const [optimisticOverrides, setOptimisticOverrides] = useState<Record<string, OptimisticUpdate>>({});
    const setOptimisticItems = useCallback((update: OptimisticUpdate) => {
        setOptimisticOverrides((prev) => ({ ...prev, [update.id]: { ...prev[update.id], ...update } }));
    }, []);
    const clearOptimisticItem = useCallback((id: string) => {
        setOptimisticOverrides((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
        });
    }, []);
    const optimisticItems = useMemo(() => {
        if (Object.keys(optimisticOverrides).length === 0) return items;
        return items.map((item) => (optimisticOverrides[item.id] ? { ...item, ...optimisticOverrides[item.id] } : item));
    }, [items, optimisticOverrides]);

    const toggleGroup = (key: string) => {
        const newSet = new Set(expandedGroups);
        if (newSet.has(key)) {
            newSet.delete(key);
        } else {
            newSet.add(key);
        }
        setExpandedGroups(newSet);
    };

    const fuse = useMemo(
        () => new Fuse(optimisticItems, { keys: ["title"], threshold: 0.4, ignoreLocation: true, minMatchCharLength: 2 }),
        [optimisticItems],
    );

    // Recommendations are fetched lazily (first open of the dialog or first use of the
    // "Match" sort) and kept for the lifetime of the page.
    const ensureRecommendations = useCallback(async () => {
        if (recPayload || recLoading) return;
        setRecLoading(true);
        try {
            setRecPayload(await getRecommendations());
        } catch (error) {
            console.error("Failed to load recommendations:", error);
            toast.error("Failed to load recommendations");
        } finally {
            setRecLoading(false);
        }
    }, [recPayload, recLoading]);

    const recInfoById = useMemo(() => {
        if (!recPayload) return null;
        return new Map(recPayload.ranked.map((r) => [r.id, r]));
    }, [recPayload]);

    // Restore scores when the page loads with ?sort=recommended in the URL
    useEffect(() => {
        if (sortBy === "recommended" && !readOnly) ensureRecommendations();
    }, [sortBy, readOnly, ensureRecommendations]);

    const refetchRecommendations = useCallback(() => {
        getRecommendations().then(setRecPayload).catch(() => {});
    }, []);

    const handleDismissRec = useCallback(
        async (pick: RecommendationPick) => {
            // Optimistic removal from picks and sort scores
            setRecPayload((prev) =>
                prev
                    ? {
                          ...prev,
                          topPicks: prev.topPicks.filter((p) => p.id !== pick.id),
                          ranked: prev.ranked.filter((r) => r.id !== pick.id),
                      }
                    : prev,
            );
            try {
                await dismissRecommendation(pick.externalId, pick.season);
                refetchRecommendations(); // backfill the freed pick slot
                toast("Not interested", {
                    description: pick.title ?? undefined,
                    action: {
                        label: "Undo",
                        onClick: async () => {
                            try {
                                await undoDismissRecommendation(pick.externalId, pick.season);
                            } finally {
                                refetchRecommendations();
                            }
                        },
                    },
                });
            } catch (error) {
                console.error("Failed to dismiss recommendation:", error);
                toast.error("Failed to save feedback");
                refetchRecommendations(); // restore accurate state
            }
        },
        [refetchRecommendations],
    );

    const filteredItems = useMemo(() => {
        // Build id → rank map so we can both filter and sort by Fuse relevance
        const fuseRankMap = search.length >= 2
            ? new Map(fuse.search(search).map((r, i) => [r.item.id, i]))
            : null;

        const result = optimisticItems.filter((item) => {
            if (filterStatuses.length > 0 && !filterStatuses.includes(item.status)) return false;
            if (filterCountries.length > 0 && (!item.originCountry || !filterCountries.includes(item.originCountry))) return false;
            if (filterGenres.length > 0 || excludeGenres.length > 0) {
                // Match TMDB genres (row column) OR MDL genres — stats deep links use MDL names
                const itemGenres = [
                    ...(item.genres ? item.genres.split(",").map((g) => g.trim()) : []),
                    ...(item.mdlGenres ?? []),
                ];
                if (filterGenres.length > 0) {
                    if (itemGenres.length === 0) return false;
                    const hasMatchingGenre = filterGenres.some((fg) => itemGenres.includes(fg));
                    if (!hasMatchingGenre) return false;
                }
                // A row with no genres at all survives an exclusion: nothing says
                // it carries the unwanted one, and dropping it would hide entries
                // for missing data rather than for what they are. That is the
                // opposite of the include branch above, deliberately — there,
                // nothing says it carries the wanted one either.
                if (excludeGenres.some((eg) => itemGenres.includes(eg))) return false;
            }
            if (search) {
                if (fuseRankMap !== null) {
                    if (!fuseRankMap.has(item.id)) return false;
                } else {
                    if (!item.title?.toLowerCase().includes(search.toLowerCase())) return false;
                }
            }
            if (filterTheme && !(item.tags ?? []).includes(filterTheme)) return false;
            // Rounded, to match how the stats page buckets ratings
            if (filterScore && (item.score === null || Math.round(item.score) !== Number(filterScore))) return false;
            if (filterYear !== "All") {
                // Undated items can't match a year — without this they slipped through
                if (!item.year) return false;
                if (filterYear === "2010s" && (item.year < 2010 || item.year >= 2020)) return false;
                if (filterYear === "2000s" && (item.year < 2000 || item.year >= 2010)) return false;
                if (filterYear === "Older" && item.year >= 2000) return false;
                if (!["2010s", "2000s", "Older"].includes(filterYear) && item.year.toString() !== filterYear) return false;
            }
            if (filterAiringOnly && !(item.nextEpisode ?? nextEpisodeMap[`${item.externalId}-${item.season}`])) return false;
            if (filterFinishedOnly && !item.seasonFinished) return false;
            return true;
        });

        // When fuzzy search is active, sort by relevance score regardless of sortBy
        if (fuseRankMap) {
            return result.sort((a, b) => (fuseRankMap.get(a.id) ?? 999) - (fuseRankMap.get(b.id) ?? 999));
        }

        if (sortBy !== "default") {
            result.sort((a, b) => {
                switch (sortBy) {
                    case "recommended":
                        // Scored (Plan to Watch) items first by match, everything else after
                        return (recInfoById?.get(b.id)?.score ?? -1) - (recInfoById?.get(a.id)?.score ?? -1);
                    case "rating-high":
                        return (b.score || 0) - (a.score || 0);
                    case "rating-low":
                        return (a.score || 0) - (b.score || 0);
                    case "progress-high":
                        const aPercent = a.totalEp ? (a.progress / a.totalEp) * 100 : 0;
                        const bPercent = b.totalEp ? (b.progress / b.totalEp) * 100 : 0;
                        return bPercent - aPercent;
                    case "progress-low":
                        const aPercent2 = a.totalEp ? (a.progress / a.totalEp) * 100 : 0;
                        const bPercent2 = b.totalEp ? (b.progress / b.totalEp) * 100 : 0;
                        return aPercent2 - bPercent2;
                    case "title-az":
                        return (a.title || "").localeCompare(b.title || "");
                    case "title-za":
                        return (b.title || "").localeCompare(a.title || "");
                    case "year-new":
                        return (b.year || 0) - (a.year || 0);
                    case "year-old":
                        return (a.year || 0) - (b.year || 0);
                    case "added-new":
                        return new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime();
                    case "added-old":
                        return new Date(a.createdAt ?? 0).getTime() - new Date(b.createdAt ?? 0).getTime();
                    case "mdl-rating-high":
                        return (b.mdlRating || 0) - (a.mdlRating || 0);
                    case "mdl-rating-low":
                        return (a.mdlRating || 0) - (b.mdlRating || 0);
                    case "next-episode-asc": {
                        const aDate = (a.nextEpisode ?? nextEpisodeMap[`${a.externalId}-${a.season}`])?.airDate ?? null;
                        const bDate = (b.nextEpisode ?? nextEpisodeMap[`${b.externalId}-${b.season}`])?.airDate ?? null;
                        if (aDate && bDate) return aDate.localeCompare(bDate);
                        if (aDate) return -1;
                        if (bDate) return 1;
                        return 0;
                    }
                    case "next-episode-desc": {
                        const aDate = (a.nextEpisode ?? nextEpisodeMap[`${a.externalId}-${a.season}`])?.airDate ?? null;
                        const bDate = (b.nextEpisode ?? nextEpisodeMap[`${b.externalId}-${b.season}`])?.airDate ?? null;
                        if (aDate && bDate) return bDate.localeCompare(aDate);
                        if (aDate) return 1;
                        if (bDate) return -1;
                        return 0;
                    }
                    default:
                        return 0;
                }
            });
        }

        return result;
    }, [optimisticItems, filterStatuses, filterCountries, filterGenres, excludeGenres, search, filterYear, filterTheme, filterScore, sortBy, filterAiringOnly, filterFinishedOnly, fuse, recInfoById, nextEpisodeMap]);

    useEffect(() => {
        setDisplayCount(10);
    }, [filterStatuses, filterCountries, filterGenres, search, filterYear, filterTheme, filterScore, sortBy, filterAiringOnly, filterFinishedOnly]);

    // Airing also sorts by next episode, that's what you want to know
    const toggleAiring = (on: boolean) => {
        setFilterAiringOnly(on);
        syncUrl("airing", on ? "1" : null);
        if (on) {
            setFilterFinishedOnly(false);
            syncUrl("finished", null);
            setSortBy("next-episode-asc");
            syncUrl("sort", "next-episode-asc");
        } else if (sortBy === "next-episode-asc") {
            setSortBy("default");
            syncUrl("sort", null);
        }
    };

    const toggleFinished = (on: boolean) => {
        if (on && filterAiringOnly) toggleAiring(false);
        setFilterFinishedOnly(on);
        syncUrl("finished", on ? "1" : null);
    };

    const toggleStatus = (status: string) => {
        const next = filterStatuses.includes(status) ? filterStatuses.filter((s) => s !== status) : [...filterStatuses, status];
        setFilterStatuses(next);
        syncUrl("status", next.join(",") || null);
    };

    const toggleCountry = (country: string) => {
        const next = filterCountries.includes(country) ? filterCountries.filter((c) => c !== country) : [...filterCountries, country];
        setFilterCountries(next);
        syncUrl("country", next.join(",") || null);
    };

    // Three states, same cycle as the browse page: off → keep only → leave out →
    // off. The second click is the useful one — "everything except this" is
    // otherwise only reachable by ticking every other genre.
    const cycleGenre = (genre: string) => {
        if (filterGenres.includes(genre)) {
            const nextInclude = filterGenres.filter((g) => g !== genre);
            const nextExclude = [...excludeGenres, genre];
            setFilterGenres(nextInclude);
            setExcludeGenres(nextExclude);
            syncUrl("genre", nextInclude.join(",") || null);
            syncUrl("genre_exclude", nextExclude.join(",") || null);
        } else if (excludeGenres.includes(genre)) {
            const nextExclude = excludeGenres.filter((g) => g !== genre);
            setExcludeGenres(nextExclude);
            syncUrl("genre_exclude", nextExclude.join(",") || null);
        } else {
            const nextInclude = [...filterGenres, genre];
            setFilterGenres(nextInclude);
            syncUrl("genre", nextInclude.join(",") || null);
        }
    };

    // Chips drop a genre outright rather than advancing the cycle: the X on the
    // chip promises removal, and stepping include → exclude there would leave a
    // filter still on after clicking what looks like a delete.
    const clearGenre = (genre: string) => {
        setFilterGenres((prev) => {
            const next = prev.filter((g) => g !== genre);
            syncUrl("genre", next.join(",") || null);
            return next;
        });
        setExcludeGenres((prev) => {
            const next = prev.filter((g) => g !== genre);
            syncUrl("genre_exclude", next.join(",") || null);
            return next;
        });
    };

    const allStatuses = ["Watching", "Completed", "Plan to Watch", "Dropped"];
    // Shows tracked with more than one season row — for those, the next-episode
    // badge only renders on the row whose season matches the episode data
    const multiRowShows = useMemo(() => {
        const counts = new Map<string, number>();
        for (const item of items) {
            const key = `${item.source}-${item.externalId}`;
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        return new Set([...counts.entries()].filter(([, n]) => n > 1).map(([k]) => k));
    }, [items]);
    const allCountries = useMemo(() => {
        return Array.from(new Set(items.map((item) => item.originCountry).filter(Boolean))).sort() as string[];
    }, [items]);
    // Both vocabularies, because the filter matches on both — listing only the
    // TMDB column left every MDL-only genre (Historical, Wuxia, Melodrama)
    // filterable through a stats deep link but absent from the menu.
    //
    // Grouped rather than merged into one alphabetical run. Where the two agree
    // on a name they are already one entry, so what is left over is a handful of
    // TMDB-shaped labels — Action & Adventure, Sci-Fi & Fantasy — sitting among
    // MDL ones and reading like duplicates of them. They are not: they are the
    // only handle on the entries MDL has no genres for, so they are kept and
    // labelled instead of folded into their nearest MDL equivalent, which would
    // be a guess ("Action & Adventure" is not "Action").
    const genreSections = useMemo(() => {
        const mdl = new Set<string>();
        const tmdb = new Set<string>();
        items.forEach((item) => {
            item.genres
                ?.split(",")
                .map((g) => g.trim())
                .filter(Boolean)
                .forEach((g) => tmdb.add(g));
            item.mdlGenres?.forEach((g) => {
                const trimmed = g.trim();
                if (trimmed) mdl.add(trimmed);
            });
        });
        const sort = (s: Set<string>) => Array.from(s).sort();
        return [
            { label: "MDL", genres: sort(mdl) },
            // Only the names MDL never uses: a genre both sources spell the same
            // way belongs above, not repeated here.
            { label: "TMDB only", genres: sort(tmdb).filter((g) => !mdl.has(g)) },
        ].filter((s) => s.genres.length > 0);
    }, [items]);

    // A progress click writes immediately. It used to sit behind an 800ms debounce
    // so that rapid +/- taps became one request, but that delay was paid by every
    // single click, including the lone one that is the normal case — the row moved
    // at once and then nothing was actually saved for most of a second.
    //
    // Rapid taps are still collapsed, just on the other side: while a write is in
    // flight for an item, further taps replace a single pending value rather than
    // queueing up. So one tap costs one request, five fast taps cost two, and the
    // last value always wins because the writes are never in flight together.
    type PendingProgress = { value: number; title?: string };
    const progressWrites = useRef(new Map<string, { pending: PendingProgress | null }>());

    const commitProgress = useCallback(
        async (id: string, value: number, title?: string) => {
            try {
                await updateProgress(id, value);
                toast.success(`Episode ${value}`, {
                    id: `progress-${id}`,
                    description: title || "Progress updated",
                });
            } catch (error) {
                console.error("Failed to update progress:", error);
                toast.error("Failed to update progress", { id: `progress-${id}` });
                clearOptimisticItem(id); // roll back to the server value
            }
        },
        [clearOptimisticItem],
    );

    const handleProgress = useCallback(
        (id: string, newProgress: number, title?: string) => {
            setOptimisticItems({ id, progress: newProgress });

            const active = progressWrites.current.get(id);
            if (active) {
                // A write is already out; this becomes the value it goes back for.
                active.pending = { value: newProgress, title };
                return;
            }

            const entry: { pending: PendingProgress | null } = { pending: null };
            progressWrites.current.set(id, entry);
            void (async () => {
                let next: PendingProgress | null = { value: newProgress, title };
                while (next) {
                    await commitProgress(id, next.value, next.title);
                    next = entry.pending;
                    entry.pending = null;
                }
                progressWrites.current.delete(id);
            })();
        },
        [setOptimisticItems, commitProgress],
    );

    const handleStatusChange = useCallback(
        async (id: string, newStatus: string, title?: string) => {
            setOptimisticItems({ id, status: newStatus });
            try {
                await updateUserMedia(id, { status: newStatus });
                toast.success(`Status: ${newStatus}`, {
                    description: title || "Status updated",
                });
            } catch (error) {
                console.error("Failed to update status:", error);
                toast.error("Failed to update status");
                clearOptimisticItem(id);
            }
        },
        [setOptimisticItems, clearOptimisticItem],
    );

    const openEdit = useCallback((item: WatchlistItem) => {
        setEditingItem(item);
        setEditOpen(true);
    }, []);

    const handleEditClose = (isOpen: boolean) => {
        setEditOpen(isOpen);
        if (!isOpen) {
            setTimeout(() => setEditingItem(null), 100);
        }
    };

    const handleOptimisticEdit = (id: string, updates: Partial<WatchlistItem>) => {
        setOptimisticItems({ id, ...updates });
    };

    const handleBackfill = async () => {
        setIsBackfilling(true);
        const toastId = toast.loading("Refreshing backdrops...");
        try {
            await backfillBackdrops();
            const result = await refreshAllBackdrops();
            if (result.success) {
                toast.success(`Updated ${result.count} season backdrops`, { id: toastId });
                router.refresh();
            } else {
                toast.dismiss(toastId);
            }
        } catch (error) {
            console.error("Backfill failed:", error);
            toast.error("Failed to refresh backdrops", {
                id: toastId,
                description: "Check console for details",
            });
        } finally {
            setIsBackfilling(false);
        }
    };

    const handleClearEpisodeCache = async (ids: string[]) => {
        setIsClearingEpCache(true);
        setShowEpCacheModal(false);
        const toastId = toast.loading("Clearing episode cache...");
        try {
            const result = await clearNextEpisodeCache(ids);
            toast.success(`Cleared ${result.count} cached entries — refetching...`, { id: toastId });
            // New items prop identity re-runs the next-episodes effect, which
            // refetches the cleared shows (now misses) and re-polls for results
            router.refresh();
        } catch (error) {
            console.error("Failed to clear episode cache:", error);
            toast.error("Failed to clear episode cache", { id: toastId });
        } finally {
            setIsClearingEpCache(false);
        }
    };

    // Bulk refreshes run in small client-driven chunks: one big server action would
    // exceed serverless time limits (and give no progress feedback).
    const TMDB_REFRESH_CHUNK = 8;
    const MDL_REFRESH_CHUNK = 6;

    const handleRefreshMedia = async (ids: string[]) => {
        if (ids.length === 0) return;
        setIsRefreshingMedia(true);
        setShowTmdbRefreshModal(false);
        const toastId = toast.loading(`Refreshing TMDB data… 0/${ids.length}`);
        let refreshed = 0;
        try {
            for (let i = 0; i < ids.length; i += TMDB_REFRESH_CHUNK) {
                const chunk = ids.slice(i, i + TMDB_REFRESH_CHUNK);
                const result = await refreshMediaData(chunk);
                refreshed += result.count ?? 0;
                toast.loading(`Refreshing TMDB data… ${Math.min(i + TMDB_REFRESH_CHUNK, ids.length)}/${ids.length}`, { id: toastId });
            }
            toast.success(`Refreshed ${refreshed} item${refreshed !== 1 ? "s" : ""}`, { id: toastId });
            router.refresh();
        } catch (error) {
            console.error("Media refresh failed:", error);
            toast.error("Failed to refresh media data", {
                id: toastId,
                description: refreshed > 0 ? `${refreshed} item${refreshed !== 1 ? "s" : ""} were updated before the error` : "Check console for details",
            });
            if (refreshed > 0) router.refresh();
        } finally {
            setIsRefreshingMedia(false);
        }
    };

    const handleRefreshMdlRatings = async (ids: string[]) => {
        if (ids.length === 0) return;
        setIsRefreshingMdl(true);
        setShowMdlRefreshModal(false);
        const toastId = toast.loading(`Refreshing MDL ratings… 0/${ids.length}`);
        let refreshed = 0;
        try {
            for (let i = 0; i < ids.length; i += MDL_REFRESH_CHUNK) {
                const chunk = ids.slice(i, i + MDL_REFRESH_CHUNK);
                const result = await refreshWatchlistMdlRatings(chunk);
                refreshed += result.count ?? 0;
                toast.loading(`Refreshing MDL ratings… ${Math.min(i + MDL_REFRESH_CHUNK, ids.length)}/${ids.length}`, { id: toastId });
            }
            toast.success(`MDL ratings refreshed for ${refreshed} show${refreshed !== 1 ? "s" : ""}`, {
                id: toastId,
                description: refreshed > 0 ? undefined : "Everything is up to date.",
            });
            if (refreshed > 0) router.refresh();
        } catch (error) {
            console.error("MDL refresh failed:", error);
            toast.error("Failed to refresh MDL ratings", {
                id: toastId,
                description: refreshed > 0 ? `${refreshed} show${refreshed !== 1 ? "s" : ""} were updated before the error` : "Check console for details",
            });
            if (refreshed > 0) router.refresh();
        } finally {
            setIsRefreshingMdl(false);
        }
    };

    const applyTmdbRefreshStatuses = (statuses: string[]) => {
        setTmdbRefreshStatuses(statuses);
        const matching = statuses.length ? items.filter((i) => statuses.includes(i.status)) : items;
        setTmdbRefreshSelectedIds(new Set(matching.map((i) => i.id)));
        setTmdbRefreshSearch("");
    };

    const tmdbStatusMatchingItems = useMemo(
        () => (tmdbRefreshStatuses.length ? items.filter((i) => tmdbRefreshStatuses.includes(i.status)) : items),
        [items, tmdbRefreshStatuses]
    );

    const tmdbChecklistItems = useMemo(() => {
        const q = tmdbRefreshSearch.trim().toLowerCase();
        return q ? tmdbStatusMatchingItems.filter((i) => (i.title ?? "").toLowerCase().includes(q)) : tmdbStatusMatchingItems;
    }, [tmdbStatusMatchingItems, tmdbRefreshSearch]);

    const toggleTmdbRefreshItem = (id: string) => {
        setTmdbRefreshSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const allTmdbChecklistSelected = tmdbChecklistItems.length > 0 && tmdbChecklistItems.every((i) => tmdbRefreshSelectedIds.has(i.id));

    const toggleAllTmdbChecklist = () => {
        setTmdbRefreshSelectedIds((prev) => {
            const next = new Set(prev);
            if (allTmdbChecklistSelected) tmdbChecklistItems.forEach((i) => next.delete(i.id));
            else tmdbChecklistItems.forEach((i) => next.add(i.id));
            return next;
        });
    };

    const applyMdlRefreshStatuses = (statuses: string[]) => {
        setMdlRefreshStatuses(statuses);
        const matching = statuses.length ? items.filter((i) => statuses.includes(i.status)) : items;
        setMdlRefreshSelectedIds(new Set(matching.map((i) => i.id)));
        setMdlRefreshSearch("");
    };

    const mdlStatusMatchingItems = useMemo(
        () => (mdlRefreshStatuses.length ? items.filter((i) => mdlRefreshStatuses.includes(i.status)) : items),
        [items, mdlRefreshStatuses]
    );

    const mdlChecklistItems = useMemo(() => {
        const q = mdlRefreshSearch.trim().toLowerCase();
        return q ? mdlStatusMatchingItems.filter((i) => (i.title ?? "").toLowerCase().includes(q)) : mdlStatusMatchingItems;
    }, [mdlStatusMatchingItems, mdlRefreshSearch]);

    const toggleMdlRefreshItem = (id: string) => {
        setMdlRefreshSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const allMdlChecklistSelected = mdlChecklistItems.length > 0 && mdlChecklistItems.every((i) => mdlRefreshSelectedIds.has(i.id));

    const toggleAllMdlChecklist = () => {
        setMdlRefreshSelectedIds((prev) => {
            const next = new Set(prev);
            if (allMdlChecklistSelected) mdlChecklistItems.forEach((i) => next.delete(i.id));
            else mdlChecklistItems.forEach((i) => next.add(i.id));
            return next;
        });
    };

    const applyExportStatuses = (statuses: string[]) => {
        setExportStatuses(statuses);
        const matching = statuses.length ? items.filter((i) => statuses.includes(i.status)) : items;
        setExportSelectedIds(new Set(matching.map((i) => i.id)));
        setExportSearch("");
    };
    const exportStatusMatchingItems = useMemo(() => (exportStatuses.length ? items.filter((i) => exportStatuses.includes(i.status)) : items), [items, exportStatuses]);
    const exportChecklistItems = useMemo(() => {
        const q = exportSearch.trim().toLowerCase();
        return q ? exportStatusMatchingItems.filter((i) => (i.title ?? "").toLowerCase().includes(q)) : exportStatusMatchingItems;
    }, [exportStatusMatchingItems, exportSearch]);
    const toggleExportItem = (id: string) =>
        setExportSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    const allExportChecklistSelected = exportChecklistItems.length > 0 && exportChecklistItems.every((i) => exportSelectedIds.has(i.id));
    const toggleAllExportChecklist = () =>
        setExportSelectedIds((prev) => {
            const next = new Set(prev);
            if (allExportChecklistSelected) exportChecklistItems.forEach((i) => next.delete(i.id));
            else exportChecklistItems.forEach((i) => next.add(i.id));
            return next;
        });
    const runExport = () => {
        const list = items.filter((i) => exportSelectedIds.has(i.id));
        if (exportFormat === "csv") exportCSV(list);
        else exportJSON(list);
        setShowExportModal(false);
    };

    // Episode-cache clear modal — same status/checklist pattern; only TMDB TV
    // shows are listed since only those have next-episode cache entries
    const epCacheEligible = (list: WatchlistItem[]) => list.filter((i) => i.mediaType === "TV" && i.source === "TMDB");

    const applyEpCacheStatuses = (statuses: string[]) => {
        setEpCacheStatuses(statuses);
        const matching = epCacheEligible(statuses.length ? items.filter((i) => statuses.includes(i.status)) : items);
        setEpCacheSelectedIds(new Set(matching.map((i) => i.id)));
        setEpCacheSearch("");
    };

    const epCacheStatusMatchingItems = useMemo(
        () => epCacheEligible(epCacheStatuses.length ? items.filter((i) => epCacheStatuses.includes(i.status)) : items),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [items, epCacheStatuses]
    );

    const epCacheChecklistItems = useMemo(() => {
        const q = epCacheSearch.trim().toLowerCase();
        return q ? epCacheStatusMatchingItems.filter((i) => (i.title ?? "").toLowerCase().includes(q)) : epCacheStatusMatchingItems;
    }, [epCacheStatusMatchingItems, epCacheSearch]);

    const toggleEpCacheItem = (id: string) => {
        setEpCacheSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const allEpCacheChecklistSelected = epCacheChecklistItems.length > 0 && epCacheChecklistItems.every((i) => epCacheSelectedIds.has(i.id));

    const toggleAllEpCacheChecklist = () => {
        setEpCacheSelectedIds((prev) => {
            const next = new Set(prev);
            if (allEpCacheChecklistSelected) epCacheChecklistItems.forEach((i) => next.delete(i.id));
            else epCacheChecklistItems.forEach((i) => next.add(i.id));
            return next;
        });
    };

    const activeFilterCount = filterStatuses.length + filterCountries.length + filterGenres.length + excludeGenres.length + (filterYear !== "All" ? 1 : 0) + (filterAiringOnly ? 1 : 0) + (filterFinishedOnly ? 1 : 0) + (filterTheme ? 1 : 0) + (filterScore ? 1 : 0);

    const downloadFile = (content: string, filename: string, mimeType: string) => {
        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
    };

    const exportCSV = (list: WatchlistItem[]) => {
        const headers = ["Title", "Type", "Status", "Season", "Progress", "Total Episodes", "Score", "MDL Rating", "Country", "Year", "Genres", "Notes", "Airing Status"];
        const escape = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        const rows = list.map((item) => [
            item.title,
            item.mediaType,
            item.status,
            item.season,
            item.progress,
            item.totalEp ?? "",
            item.score ?? "",
            item.mdlRating ?? "",
            item.originCountry ?? "",
            item.year ?? "",
            item.genres ?? "",
            item.notes ?? "",
            item.airingStatus ?? "",
        ]);
        const csv = [headers, ...rows].map((row) => row.map(escape).join(",")).join("\n");
        downloadFile(csv, "watchlist.csv", "text/csv;charset=utf-8;");
    };

    const exportJSON = (list: WatchlistItem[]) => {
        const data = list.map((item) => ({
            title: item.title,
            type: item.mediaType,
            status: item.status,
            season: item.season,
            progress: item.progress,
            totalEpisodes: item.totalEp,
            score: item.score,
            mdlRating: item.mdlRating,
            country: item.originCountry,
            year: item.year,
            genres: item.genres,
            notes: item.notes,
            airingStatus: item.airingStatus,
            source: item.source,
            externalId: item.externalId,
        }));
        downloadFile(JSON.stringify(data, null, 2), "watchlist.json", "application/json");
    };

    const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        e.target.value = "";

        let parsed: unknown[];
        try {
            const text = await file.text();
            parsed = JSON.parse(text);
            if (!Array.isArray(parsed)) throw new Error("File must contain a JSON array.");
        } catch (err) {
            toast.error("Invalid JSON file", { description: err instanceof Error ? err.message : "Could not parse file." });
            return;
        }

        setIsImportingJSON(true);
        try {
            const result = await importWatchlist(parsed);
            if (result.imported > 0) {
                toast.success(`Imported ${result.imported} item${result.imported !== 1 ? "s" : ""}`, {
                    description: result.skipped > 0 ? `${result.skipped} already existed and were skipped.` : undefined,
                });
            } else {
                toast.info("Nothing new to import", {
                    description: `All ${result.skipped} item${result.skipped !== 1 ? "s" : ""} already exist in your watchlist.`,
                });
            }
            if (result.errors.length > 0) {
                console.warn("Import errors:", result.errors);
            }
        } catch {
            toast.error("Import failed", { description: "An unexpected error occurred." });
        } finally {
            setIsImportingJSON(false);
        }
    };

    return (
        <div className="watchlist-container relative">
            {!readOnly && <input ref={importFileRef} type="file" accept=".json" className="hidden" onChange={handleImportFile} />}
            {/* Filter Bar */}
            <div className="sticky top-20 z-30 -mx-4 px-4 py-2 filter-row">
                <div className="relative">
                    {/* Glass background */}
                    <div className="absolute inset-0 bg-panel/80 backdrop-blur-xl rounded-lg border border-line-soft" />

                    <div className="relative flex flex-wrap items-center gap-2 p-2.5">
                        {/* Search */}
                        <div className="w-full md:flex-1 md:min-w-60 relative group">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-fg-dim group-focus-within:text-blue-500 transition-colors" />
                            <Input
                                placeholder="Search your collection..."
                                value={search}
                                onChange={(e) => { setSearch(e.target.value); syncUrl("q", e.target.value || null); }}
                                className="w-full h-9 pl-9 pr-4 bg-surface-2 border-0 rounded-lg text-sm text-fg placeholder:text-fg-dim focus-visible:ring-1 focus-visible:ring-blue-500/50 focus-visible:bg-surface-3 transition-all"
                            />
                        </div>

                        {/* Filter Dropdowns */}
                        <div className="flex items-center gap-2 filter-dropdown-group w-full md:w-auto md:flex-wrap overflow-x-auto md:overflow-visible scrollbar-none pb-0.5 md:pb-0">
                            {/* Status — mobile dropdown */}
                            <div className="relative shrink-0 md:hidden">
                                <button
                                    onClick={() => setShowMobileStatusFilter(!showMobileStatusFilter)}
                                    className={`h-9 px-3 rounded-lg flex items-center gap-2 text-sm font-medium transition-all cursor-pointer shrink-0 ${
                                        filterStatuses.length > 0
                                            ? "bg-surface-4 text-fg"
                                            : "bg-surface-2 text-fg-muted hover:bg-surface-3 hover:text-fg"
                                    }`}
                                >
                                    <SlidersHorizontal className="h-4 w-4 shrink-0" />
                                    <span>Status</span>
                                    {filterStatuses.length > 0 && (
                                        <span className="text-xs text-fg-muted tabular-nums">{filterStatuses.length}</span>
                                    )}
                                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showMobileStatusFilter ? "rotate-180" : ""}`} />
                                </button>
                                {showMobileStatusFilter && (
                                    <>
                                        <div className="fixed inset-0 z-10" onClick={() => setShowMobileStatusFilter(false)} />
                                        <div className="absolute top-full mt-2 left-0 z-20 bg-panel/95 backdrop-blur-xl border border-line-strong rounded-lg shadow-2xl shadow-black/50 p-2 min-w-44 animate-in fade-in slide-in-from-top-2 duration-200">
                                            {allStatuses.map((status) => {
                                                const isSelected = filterStatuses.includes(status);
                                                return (
                                                    <button
                                                        key={status}
                                                        onClick={() => { toggleStatus(status); setShowMobileStatusFilter(false); }}
                                                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-all cursor-pointer ${
                                                            isSelected
                                                                ? "bg-surface-3 text-fg"
    : "text-fg-soft hover:bg-surface-3 hover:text-fg"
                                                        }`}
                                                    >
                                                        <span>{status}</span>
                                                        {isSelected && <Check className="h-3.5 w-3.5 ml-auto" />}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </>
                                )}
                            </div>

                            {/* Status — desktop: one segmented rail, text only, several can be on.
                                The hue a status carries shows on the rows, not here. */}
                            <div className="hidden md:flex shrink-0 gap-0.5 rounded-lg bg-surface-2 p-0.75">
                                {allStatuses.map((status) => {
                                    const isSelected = filterStatuses.includes(status);
                                    return (
                                        <button
                                            key={status}
                                            onClick={() => toggleStatus(status)}
                                            aria-pressed={isSelected}
                                            className={`h-7.5 px-2.5 rounded-md text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                                                isSelected ? "bg-surface-4 text-fg" : "text-fg-muted hover:text-fg"
                                            }`}
                                        >
                                            {status === "Plan to Watch" ? (
                                                <>
                                                    <span className="2xl:hidden">Plan</span>
                                                    <span className="hidden 2xl:inline">Plan to Watch</span>
                                                </>
                                            ) : (
                                                status
                                            )}
                                        </button>
                                    );
                                })}
                            </div>

                            {/* Country Filter */}
                            <div className="relative filter-dropdown">
                                <button
                                    onClick={() => {
                                        setShowCountryFilter(!showCountryFilter);

                                        setShowGenreFilter(false);
                                        setShowSortFilter(false);
                                        setShowYearFilter(false);
                                    }}
                                    className={`h-9 px-3 rounded-lg flex items-center gap-2 text-sm font-medium transition-all cursor-pointer ${
                                        filterCountries.length > 0
                                            ? "bg-surface-4 text-fg"
                                            : "bg-surface-2 text-fg-muted hover:bg-surface-3 hover:text-fg"
                                    }`}
                                >
                                    <span className="">Country</span>
                                    {filterCountries.length > 0 && (
                                        <span className="text-xs text-fg-muted tabular-nums">
                                            {filterCountries.length}
                                        </span>
                                    )}
                                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showCountryFilter ? "rotate-180" : ""}`} />
                                </button>
                                {showCountryFilter && (
                                    <>
                                        <div className="fixed inset-0 z-10" onClick={() => setShowCountryFilter(false)} />
                                        <div className="absolute top-full mt-2 left-0 z-20 bg-panel/95 backdrop-blur-xl border border-line-strong rounded-lg shadow-2xl shadow-black/50 p-2 min-w-40 max-h-72 overflow-y-auto animate-in fade-in slide-in-from-top-2 duration-200">
                                            {allCountries.map((country) => {
                                                const isSelected = filterCountries.includes(country);
                                                return (
                                                    <button
                                                        key={country}
                                                        onClick={() => toggleCountry(country)}
                                                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-all cursor-pointer ${
                                                            isSelected
                                                                ? "bg-surface-3 text-fg"
                                                                : "text-fg-muted hover:bg-surface-2 hover:text-fg"
                                                        }`}
                                                    >
                                                        <span className="flex-1 text-left">{countryName(country)}</span>
                                                        {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </>
                                )}
                            </div>

                            {/* Genre Filter */}
                            <div className="relative filter-dropdown">
                                <button
                                    onClick={() => {
                                        setShowGenreFilter(!showGenreFilter);

                                        setShowCountryFilter(false);
                                        setShowSortFilter(false);
                                        setShowYearFilter(false);
                                    }}
                                    className={`h-9 px-3 rounded-lg flex items-center gap-2 text-sm font-medium transition-all cursor-pointer ${
                                        filterGenres.length + excludeGenres.length > 0
                                            ? "bg-surface-4 text-fg"
                                            : "bg-surface-2 text-fg-muted hover:bg-surface-3 hover:text-fg"
                                    }`}
                                >
                                    <span className="">Genre</span>
                                    {filterGenres.length + excludeGenres.length > 0 && (
                                        <span className="text-xs text-fg-muted tabular-nums">
                                            {filterGenres.length + excludeGenres.length}
                                        </span>
                                    )}
                                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showGenreFilter ? "rotate-180" : ""}`} />
                                </button>
                                {showGenreFilter && (
                                    <>
                                        <div className="fixed inset-0 z-10" onClick={() => setShowGenreFilter(false)} />
                                        <div className="absolute top-full mt-2 left-0 z-20 bg-panel/95 backdrop-blur-xl border border-line-strong rounded-lg shadow-2xl shadow-black/50 p-2 min-w-40 max-h-72 overflow-y-auto animate-in fade-in slide-in-from-top-2 duration-200">
                                            {genreSections.map((section, sectionIndex) => (
                                                <div key={section.label}>
                                                    {/* Only worth naming once there is a second group to
                                                        tell it apart from */}
                                                    {genreSections.length > 1 && (
                                                        <div className={`px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-fg-dim ${sectionIndex > 0 ? "pt-3 mt-2 border-t border-line-soft" : "pt-1"}`}>
                                                            {section.label}
                                                        </div>
                                                    )}
                                            {section.genres.map((genre) => {
                                                const included = filterGenres.includes(genre);
                                                const excluded = excludeGenres.includes(genre);
                                                return (
                                                    <button
                                                        key={genre}
                                                        onClick={() => cycleGenre(genre)}
                                                        title={included ? "Click to exclude" : excluded ? "Click to clear" : "Click to include"}
                                                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-all cursor-pointer ${
                                                            included
                                                                ? "bg-surface-3 text-fg"
                                                                : excluded
                                                                  ? "text-fg-dim"
                                                                  : "text-fg-muted hover:bg-surface-2 hover:text-fg"
                                                        }`}
                                                    >
                                                        <span className={`flex-1 text-left ${excluded ? "line-through decoration-fg-dim" : ""}`}>
                                                            {genre}
                                                        </span>
                                                        {included && <Check className="h-3.5 w-3.5 shrink-0" />}
                                                        {excluded && <X className="h-3.5 w-3.5 shrink-0" />}
                                                    </button>
                                                );
                                            })}
                                                </div>
                                            ))}
                                        </div>
                                    </>
                                )}
                            </div>

                        {/* What to watch next */}
                        {!readOnly && (
                            <button
                                onClick={() => {
                                    setShowWhatsNext(true);
                                    ensureRecommendations();
                                }}
                                className="h-9 px-3 rounded-lg flex items-center gap-2 text-sm font-medium transition-all cursor-pointer shrink-0 bg-surface-2 text-fg-muted hover:bg-surface-3 hover:text-fg"
                            >
                                <span>What&apos;s next?</span>
                            </button>
                        )}

                        {/* Divider */}
                        <div className="w-px h-6 bg-surface-4 shrink-0" />

                        {/* Sort */}
                        {(() => {
                            const sortLabels: Record<string, string> = {
                                default: "Sort", "rating-high": "Rating ↓", "rating-low": "Rating ↑",
                                "progress-high": "Progress ↓", "progress-low": "Progress ↑",
                                "title-az": "Title A-Z", "title-za": "Title Z-A",
                                "year-new": "Year ↓", "year-old": "Year ↑",
                                "next-episode-asc": "Next Ep ↑", "next-episode-desc": "Next Ep ↓",
                                "mdl-rating-high": "MDL Rating ↓", "mdl-rating-low": "MDL Rating ↑",
                                "added-new": "Added ↓", "added-old": "Added ↑",
                                recommended: "Match ↓",
                            };
                            const sortGroups: { label: string; a: string; b: string; aLabel: string; bLabel: string }[] = [
                                { label: "Rating",       a: "rating-high",        b: "rating-low",         aLabel: "High", bLabel: "Low" },
                                { label: "MDL Rating",   a: "mdl-rating-high",    b: "mdl-rating-low",     aLabel: "High", bLabel: "Low" },
                                { label: "Progress",     a: "progress-high",      b: "progress-low",       aLabel: "High", bLabel: "Low" },
                                { label: "Title",        a: "title-az",           b: "title-za",           aLabel: "A-Z",  bLabel: "Z-A" },
                                { label: "Year",         a: "year-new",           b: "year-old",           aLabel: "New",  bLabel: "Old" },
                                { label: "Added",        a: "added-new",          b: "added-old",          aLabel: "New",  bLabel: "Old" },
                                { label: "Next Episode", a: "next-episode-asc",   b: "next-episode-desc",  aLabel: "Soon", bLabel: "Late" },
                            ];
                            const isActive = sortBy !== "default";
                            const pick = (v: string) => { setSortBy(v); syncUrl("sort", v === "default" ? null : v); setShowSortFilter(false); };
                            return (
                                <div className="relative filter-dropdown shrink-0">
                                    <button
                                        onClick={() => { setShowSortFilter(!showSortFilter); setShowYearFilter(false); setShowCountryFilter(false); setShowGenreFilter(false); }}
                                        className={`h-9 px-3 rounded-lg flex items-center gap-2 text-sm font-medium transition-all cursor-pointer ${isActive ? "bg-surface-4 text-fg" : "bg-surface-2 text-fg-muted hover:bg-surface-3 hover:text-fg"}`}
                                    >
                                        <SlidersHorizontal className="h-4 w-4" />
                                        <span>{sortLabels[sortBy] ?? "Sort"}</span>
                                        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showSortFilter ? "rotate-180" : ""}`} />
                                    </button>
                                    {showSortFilter && (
                                        <>
                                            <div className="fixed inset-0 z-10" onClick={() => setShowSortFilter(false)} />
                                            <div className="absolute top-full mt-2 left-0 z-20 bg-panel/95 backdrop-blur-xl border border-line-strong rounded-lg shadow-2xl shadow-black/50 p-3 w-56 animate-in fade-in slide-in-from-top-2 duration-200 space-y-1">
                                                <button
                                                    onClick={() => pick("default")}
                                                    className={`w-full text-left px-2 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${sortBy === "default" ? "bg-surface-3 text-fg" : "text-fg-dim hover:text-fg hover:bg-surface-2"}`}
                                                >
                                                    Default
                                                </button>
                                                {!readOnly && (
                                                    <button
                                                        onClick={() => { pick("recommended"); ensureRecommendations(); }}
                                                        className={`w-full text-left px-2 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 ${sortBy === "recommended" ? "bg-surface-3 text-fg" : "text-fg-dim hover:text-fg hover:bg-surface-2"}`}
                                                    >
                                                        Best match for you
                                                    </button>
                                                )}
                                                <div className="border-t border-line my-1" />
                                                {sortGroups.map((g) => (
                                                    <div key={g.label} className="flex items-center gap-2">
                                                        <span className="text-xs text-fg-dim w-24 shrink-0">{g.label}</span>
                                                        <div className="flex gap-1 flex-1">
                                                            {[{ v: g.a, lbl: g.aLabel }, { v: g.b, lbl: g.bLabel }].map(({ v, lbl }) => (
                                                                <button
                                                                    key={v}
                                                                    onClick={() => pick(v)}
                                                                    className={`flex-1 py-1 rounded text-xs font-medium transition-all cursor-pointer ${sortBy === v ? "bg-surface-4 text-fg" : "bg-surface-2 text-fg-muted hover:bg-surface-4 hover:text-fg"}`}
                                                                >
                                                                    {lbl}
                                                                </button>
                                                            ))}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </>
                                    )}
                                </div>
                            );
                        })()}

                        {/* Release: broadcast state and year, one menu so the bar stays short */}
                        {(() => {
                            const yearOptions = [
                                { value: "All", label: "All Years" },
                                ...Array.from({ length: new Date().getFullYear() - 2020 + 1 }, (_, i) => {
                                    const y = new Date().getFullYear() - i;
                                    return { value: String(y), label: String(y) };
                                }),
                                { value: "2010s", label: "2010-2019" },
                                { value: "2000s", label: "2000-2009" },
                            ];
                            const broadcastOptions = [
                                { label: "Airing", on: filterAiringOnly, toggle: toggleAiring, title: "Shows with an upcoming episode" },
                                { label: "Finished", on: filterFinishedOnly, toggle: toggleFinished, title: "Shows with every episode out, and released films" },
                            ];
                            // The button names what is on: "Finished · 2024"
                            const active = [
                                ...broadcastOptions.filter((o) => o.on).map((o) => o.label),
                                ...(filterYear !== "All" ? [yearOptions.find((o) => o.value === filterYear)?.label ?? filterYear] : []),
                            ];
                            const isActive = active.length > 0;
                            const label = isActive ? active.join(" · ") : "Release";
                            return (
                                <div className="relative filter-dropdown shrink-0">
                                    <button
                                        onClick={() => { setShowYearFilter(!showYearFilter); setShowSortFilter(false); setShowCountryFilter(false); setShowGenreFilter(false); }}
                                        className={`h-9 px-3 rounded-lg flex items-center gap-2 text-sm font-medium transition-all cursor-pointer ${isActive ? "bg-surface-4 text-fg" : "bg-surface-2 text-fg-muted hover:bg-surface-3 hover:text-fg"}`}
                                    >
                                        <span>{label}</span>
                                        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showYearFilter ? "rotate-180" : ""}`} />
                                    </button>
                                    {showYearFilter && (
                                        <>
                                            <div className="fixed inset-0 z-10" onClick={() => setShowYearFilter(false)} />
                                            <div className="absolute top-full mt-2 left-0 z-20 bg-panel/95 backdrop-blur-xl border border-line-strong rounded-lg shadow-2xl shadow-black/50 p-2 min-w-40 max-h-72 overflow-y-auto animate-in fade-in slide-in-from-top-2 duration-200">
                                                <div className="flex gap-1 pb-2 mb-2 border-b border-line-soft">
                                                    {broadcastOptions.map((opt) => (
                                                        <button
                                                            key={opt.label}
                                                            onClick={() => { opt.toggle(!opt.on); setShowYearFilter(false); }}
                                                            aria-pressed={opt.on}
                                                            title={opt.title}
                                                            className={`flex-1 px-2 py-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${opt.on ? "bg-surface-4 text-fg" : "bg-surface-2 text-fg-muted hover:bg-surface-4 hover:text-fg"}`}
                                                        >
                                                            {opt.label}
                                                        </button>
                                                    ))}
                                                </div>
                                                {yearOptions.map((opt) => {
                                                    const isSelected = filterYear === opt.value;
                                                    return (
                                                        <button
                                                            key={opt.value}
                                                            onClick={() => { setFilterYear(opt.value); syncUrl("year", opt.value === "All" ? null : opt.value); setShowYearFilter(false); }}
                                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-all cursor-pointer ${isSelected ? "bg-surface-3 text-fg" : "text-fg-muted hover:bg-surface-2 hover:text-fg"}`}
                                                        >
                                                            <span className="flex-1 text-left">{opt.label}</span>
                                                            {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </>
                                    )}
                                </div>
                            );
                        })()}

                        {/* Thumbnail Style Toggle */}
                        <TooltipProvider>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <button
                                        onClick={() => {
                                            const next = thumbnailStyle === "poster" ? "backdrop" : "poster";
                                            setThumbnailStyle(next);
                                            saveViewPreferences({ watchlistThumbnailStyle: next });
                                        }}
                                        className="hidden md:flex h-9 w-9 rounded-lg bg-surface-2 items-center justify-center text-fg-muted hover:bg-surface-3 hover:text-fg transition-all cursor-pointer shrink-0"
                                    >
                                        {thumbnailStyle === "poster"
                                            ? <GalleryVertical className="h-4 w-4" />
                                            : <GalleryHorizontal className="h-4 w-4" />
                                        }
                                    </button>
                                </TooltipTrigger>
                                <TooltipContent side="bottom">
                                    {thumbnailStyle === "poster" ? "Switch to backdrop thumbnails" : "Switch to poster thumbnails"}
                                </TooltipContent>
                            </Tooltip>
                        </TooltipProvider>

                        {/* Actions Menu */}
                        {!readOnly && <div className="relative filter-dropdown shrink-0">
                            <button
                                onClick={() => setShowActionsMenu(!showActionsMenu)}
                                className="h-9 w-9 rounded-lg bg-surface-2 flex items-center justify-center text-fg-muted hover:bg-surface-3 hover:text-fg transition-all cursor-pointer"
                            >
                                <MoreHorizontal className="h-5 w-5" />
                            </button>
                            {showActionsMenu && (
                                <>
                                    <div className="fixed inset-0 z-10" onClick={() => setShowActionsMenu(false)} />
                                    <div className="absolute top-full mt-2 right-0 z-20 bg-panel/95 backdrop-blur-xl border border-line-strong rounded-lg shadow-2xl shadow-black/50 p-2 min-w-52 animate-in fade-in slide-in-from-top-2 duration-200">
                                        <button
                                            onClick={() => {
                                                setShowActionsMenu(false);
                                                setConfirmAction("backfill");
                                            }}
                                            disabled={isBackfilling}
                                            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-fg-muted hover:bg-surface-2 hover:text-fg transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            <RefreshCw className={`h-4 w-4 ${isBackfilling ? "animate-spin" : ""}`} />
                                            {isBackfilling ? "Processing..." : "Refresh Backdrops"}
                                        </button>
                                        <button
                                            onClick={() => {
                                                setShowActionsMenu(false);
                                                applyTmdbRefreshStatuses([]);
                                                setShowTmdbRefreshModal(true);
                                            }}
                                            disabled={isRefreshingMedia}
                                            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-fg-muted hover:bg-surface-2 hover:text-fg transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            <RefreshCw className={`h-4 w-4 ${isRefreshingMedia ? "animate-spin" : ""}`} />
                                            {isRefreshingMedia ? "Refreshing..." : "Refresh TMDB Data"}
                                        </button>
                                        <button
                                            onClick={() => {
                                                setShowActionsMenu(false);
                                                applyMdlRefreshStatuses([]);
                                                setShowMdlRefreshModal(true);
                                            }}
                                            disabled={isRefreshingMdl}
                                            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-fg-muted hover:bg-surface-2 hover:text-fg transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            <RefreshCw className={`h-4 w-4 ${isRefreshingMdl ? "animate-spin" : ""}`} />
                                            {isRefreshingMdl ? "Refreshing..." : "Refresh MDL Ratings"}
                                        </button>
                                        <button
                                            onClick={() => {
                                                setShowActionsMenu(false);
                                                applyEpCacheStatuses([]);
                                                setShowEpCacheModal(true);
                                            }}
                                            disabled={isClearingEpCache}
                                            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-fg-muted hover:bg-surface-2 hover:text-fg transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            <TimerReset className={`h-4 w-4 ${isClearingEpCache ? "animate-spin" : ""}`} />
                                            {isClearingEpCache ? "Clearing..." : "Reset Episode Cache"}
                                        </button>
                                        <div className="my-1 border-t border-line-soft" />
                                        <button
                                            onClick={() => { setShowActionsMenu(false); applyExportStatuses([]); setShowExportModal(true); }}
                                            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-fg-muted hover:bg-surface-2 hover:text-fg transition-all cursor-pointer"
                                        >
                                            <Download className="h-4 w-4" />
                                            Export…
                                        </button>
                                        <button
                                            onClick={() => { setShowActionsMenu(false); importFileRef.current?.click(); }}
                                            disabled={isImportingJSON}
                                            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-fg-muted hover:bg-surface-2 hover:text-fg transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            <Upload className="h-4 w-4" />
                                            {isImportingJSON ? "Importing..." : "Import from JSON"}
                                        </button>
                                    </div>
                                </>
                            )}
                        </div>}
                        </div>
                    </div>
                </div>
            </div>

            {/* Active Filters */}
            {(activeFilterCount > 0 || search) && (
                <div className="flex flex-wrap items-center gap-1.5 mt-2 mb-1 active-filters animate-in fade-in slide-in-from-top-1 duration-300">
                    
                    <span className="text-[13px] text-fg-dim tabular-nums mr-1">
                        {filteredItems.length} result{filteredItems.length !== 1 ? "s" : ""}
                    </span>
                    {filterStatuses.map((status) => (
                        <button
                            key={status}
                            onClick={() => toggleStatus(status)}
                            className="inline-flex items-center gap-1.5 h-6.5 pl-2.5 pr-1.5 rounded-md text-[13px] bg-surface-3 text-fg-soft hover:text-fg transition-colors cursor-pointer group"
                        >
                            {status}
                            <X className="h-3 w-3 text-fg-dim group-hover:text-fg" />
                        </button>
                    ))}
                    {filterCountries.map((country) => (
                        <button
                            key={country}
                            onClick={() => toggleCountry(country)}
                            className="inline-flex items-center gap-1.5 h-6.5 pl-2.5 pr-1.5 rounded-md text-[13px] bg-surface-3 text-fg-soft hover:text-fg transition-colors cursor-pointer group"
                        >
                            {countryName(country)}
                            <X className="h-3 w-3 text-fg-dim group-hover:text-fg" />
                        </button>
                    ))}
                    {filterGenres.map((genre) => (
                        <button
                            key={genre}
                            onClick={() => clearGenre(genre)}
                            className="inline-flex items-center gap-1.5 h-6.5 pl-2.5 pr-1.5 rounded-md text-[13px] bg-surface-3 text-fg-soft hover:text-fg transition-colors cursor-pointer group"
                        >
                            {genre}
                            <X className="h-3 w-3 text-fg-dim group-hover:text-fg" />
                        </button>
                    ))}
                    {excludeGenres.map((genre) => (
                        <button
                            key={genre}
                            onClick={() => clearGenre(genre)}
                            className="inline-flex items-center gap-1.5 h-6.5 pl-2.5 pr-1.5 rounded-md text-[13px] bg-surface-3 text-fg-soft hover:text-fg transition-colors cursor-pointer group"
                        >
                            <span className="line-through decoration-fg-dim text-fg-muted">{genre}</span>
                            <X className="h-3 w-3 text-fg-dim group-hover:text-fg" />
                        </button>
                    ))}
                    {filterYear !== "All" && (
                        <button
                            onClick={() => { setFilterYear("All"); syncUrl("year", null); }}
                            className="inline-flex items-center gap-1.5 h-6.5 pl-2.5 pr-1.5 rounded-md text-[13px] bg-surface-3 text-fg-soft hover:text-fg transition-colors cursor-pointer group"
                        >
                            {filterYear}
                            <X className="h-3 w-3 text-fg-dim group-hover:text-fg" />
                        </button>
                    )}
                    {filterAiringOnly && (
                        <button
                            onClick={() => toggleAiring(false)}
                            className="inline-flex items-center gap-1.5 h-6.5 pl-2.5 pr-1.5 rounded-md text-[13px] bg-surface-3 text-fg-soft hover:text-fg transition-colors cursor-pointer group"
                        >
                            Airing
                            <X className="h-3 w-3 text-fg-dim group-hover:text-fg" />
                        </button>
                    )}
                    {filterFinishedOnly && (
                        <button
                            onClick={() => toggleFinished(false)}
                            className="inline-flex items-center gap-1.5 h-6.5 pl-2.5 pr-1.5 rounded-md text-[13px] bg-surface-3 text-fg-soft hover:text-fg transition-colors cursor-pointer group"
                        >
                            Finished airing
                            <X className="h-3 w-3 text-fg-dim group-hover:text-fg" />
                        </button>
                    )}
                    {filterTheme && (
                        <button
                            onClick={() => { setFilterTheme(""); syncUrl("theme", null); }}
                            className="inline-flex items-center gap-1.5 h-6.5 pl-2.5 pr-1.5 rounded-md text-[13px] bg-surface-3 text-fg-soft hover:text-fg transition-colors cursor-pointer group"
                        >
                            {filterTheme}
                            <X className="h-3 w-3 text-fg-dim group-hover:text-fg" />
                        </button>
                    )}
                    {filterScore && (
                        <button
                            onClick={() => { setFilterScore(""); syncUrl("score", null); }}
                            className="inline-flex items-center gap-1.5 h-6.5 pl-2.5 pr-1.5 rounded-md text-[13px] bg-surface-3 text-fg-soft hover:text-fg transition-colors cursor-pointer group"
                        >
                            Rated {filterScore}
                            <X className="h-3 w-3 text-fg-dim group-hover:text-fg" />
                        </button>
                    )}
                    <button
                        onClick={() => {
                            setFilterStatuses([]); setFilterCountries([]); setFilterGenres([]); setExcludeGenres([]);
                            setFilterYear("All"); setFilterAiringOnly(false); setFilterFinishedOnly(false); setSearch(""); setFilterTheme(""); setFilterScore("");
                            // The URL is fully wiped below, so the sort state must reset too
                            setSortBy("default");
                            window.history.replaceState(null, "", window.location.pathname);
                        }}
                        className="px-2 py-1 text-[13px] text-fg-dim hover:text-fg transition-colors cursor-pointer"
                    >
                        Clear all
                    </button>
                </div>
            )}

            {/* Items Grid */}
            <div className="mt-4 space-y-1.5 items-list">
                {(() => {
                    const showsWithWatchingSeason = new Set<string>();
                    filteredItems.forEach((item) => {
                        if (item.status === "Watching") {
                            showsWithWatchingSeason.add(`${item.source}-${item.externalId}`);
                        }
                    });

                    const groupedItems: { [key: string]: WatchlistItem[] } = {};
                    const groupOrder: string[] = [];

                    filteredItems.forEach((item) => {
                        const baseKey = `${item.source}-${item.externalId}`;
                        const hasWatching = showsWithWatchingSeason.has(baseKey);

                        let key: string;
                        if (hasWatching) {
                            if (item.status === "Completed") {
                                key = `${baseKey}-completed`;
                            } else {
                                key = `${baseKey}-${item.season}`;
                            }
                        } else {
                            key = baseKey;
                        }

                        if (!groupedItems[key]) {
                            groupedItems[key] = [];
                            groupOrder.push(key);
                        }
                        groupedItems[key].push(item);
                    });

                    const resultNodes: React.ReactNode[] = [];
                    let displayedCount = 0;

                    for (const groupKey of groupOrder) {
                        if (displayedCount >= displayCount) break;

                        const group = groupedItems[groupKey].toSorted((a, b) => a.season - b.season);
                        const first = group[0];
                        const isMultiSeason = group.length > 1;
                        const isExpanded = expandedGroups.has(groupKey);

                        const animationDelay = `${(displayedCount % 10) * 40}ms`;

                        if (isMultiSeason) {
                            resultNodes.push(
                                <div
                                    key={`group-${groupKey}`}
                                    className="group parent-card animate-in fade-in slide-in-from-bottom-2 duration-500 fill-mode-backwards"
                                    style={{ animationDelay }}
                                >
                                    <div
                                        className="item-card relative overflow-hidden rounded-lg bg-surface-1 cursor-pointer transition-all duration-300 hover:scale-[1.005]"
                                        onClick={() => toggleGroup(groupKey)}
                                    >
                                        <div className="absolute inset-0 -z-10">
                                            {(first.backdrop || first.poster) && (
                                                <>
                                                    <Image unoptimized={true}
                                                        src={first.backdrop || first.poster!}
                                                        alt=""
                                                        fill
                                                        sizes="100vw"
                                                        className="object-cover opacity-60"
                                                        {...(displayedCount === 0 ? { priority: true } : { loading: "lazy" as const })}
                                                    />
                                                    <div className="absolute inset-0 bg-linear-to-r from-panel via-panel/95 to-panel/80" />
                                                </>
                                            )}
                                        </div>
                                        <div className="relative flex items-center gap-3 p-2 parent-card-inner">
                                            {/* Thumbnail */}
                                            <div className={`relative shrink-0 rounded-lg overflow-hidden bg-surface-3 ${thumbnailStyle === "poster" ? "h-20 w-14" : "h-14 w-24"}`}>
                                                {(thumbnailStyle === "poster" ? first.poster || first.backdrop : first.backdrop || first.poster) ? (
                                                    <Image unoptimized={true}
                                                        src={listThumbUrl(thumbnailStyle === "poster" ? (first.poster || first.backdrop!) : (first.backdrop || first.poster!))!}
                                                        alt={first.title || ""}
                                                        fill
                                                        sizes="192px"
                                                        className="object-cover"
                                                        loading="lazy"
                                                    />
                                                ) : (
                                                    <div className="absolute inset-0 flex items-center justify-center text-fg-faint">
                                                        <ImageOff className="h-5 w-5" />
                                                    </div>
                                                )}
                                            </div>

                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2 mb-0.5">
                                                    <h3 className="text-base font-semibold text-fg line-clamp-1">{first.title}</h3>
                                                    <span className="text-xs font-medium text-fg-muted bg-surface-2 px-2 py-1 rounded flex items-center gap-1 shrink-0">
                                                        <Layers className="h-3 w-3" />{group.length} seasons
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-2 text-sm text-fg-dim">
                                                    <span>{first.originCountry ? countryName(first.originCountry) : "Unknown"}</span>
                                                    <span className="w-1 h-1 rounded-full bg-fg-dim" />
                                                    <span>{first.year || "N/A"}</span>
                                                </div>
                                            </div>

                                            <ChevronDown
                                                className={`h-5 w-5 text-fg-muted transition-transform duration-300 shrink-0 ${isExpanded ? "rotate-180" : ""}`}
                                            />
                                        </div>
                                    </div>

                                    {/* Expanded Seasons */}
                                    {isExpanded && (
                                        <div className="mt-1.5 ml-3 space-y-1.5">
                                            {group.map((item, index) => (
                                                <div
                                                    key={item.id}
                                                    className="animate-slide-down-row opacity-0"
                                                    style={{ animationDelay: `${index * 60}ms` }}
                                                >
                                                    <ItemCard
                                                        item={item}
                                                        handleProgress={handleProgress}
                                                        handleStatusChange={handleStatusChange}
                                                        openEdit={openEdit}
                                                        isChild={true}
                                                        readOnly={readOnly}
                                                        thumbnailStyle={thumbnailStyle}
                                                        nextEpisodeMap={nextEpisodeMap}
                                                        recInfo={sortBy === "recommended" ? recInfoById?.get(item.id) : undefined}
                                                        isOnlySeasonRow={!multiRowShows.has(`${item.source}-${item.externalId}`)}
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>,
                            );
                            displayedCount++;
                        } else {
                            resultNodes.push(
                                <div
                                    key={first.id}
                                    className="animate-in fade-in slide-in-from-bottom-2 duration-500 fill-mode-backwards"
                                    style={{ animationDelay }}
                                >
                                    <ItemCard
                                        item={first}
                                        handleProgress={handleProgress}
                                        handleStatusChange={handleStatusChange}
                                        openEdit={openEdit}
                                        readOnly={readOnly}
                                        thumbnailStyle={thumbnailStyle}
                                        nextEpisodeMap={nextEpisodeMap}
                                        recInfo={sortBy === "recommended" ? recInfoById?.get(first.id) : undefined}
                                        isOnlySeasonRow={!multiRowShows.has(`${first.source}-${first.externalId}`)}
                                    />
                                </div>,
                            );
                            displayedCount++;
                        }
                    }

                    return resultNodes;
                })()}

                {filteredItems.length === 0 && (
                    <div className="flex flex-col items-center justify-center py-24 text-center">
                        <div className="w-16 h-16 rounded-lg bg-surface-2 flex items-center justify-center mb-4">
                            <Search className="h-8 w-8 text-fg-faint" />
                        </div>
                        <p className="text-lg font-medium text-fg-muted">No items found</p>
                        <p className="text-sm text-fg-dim mt-1">Try adjusting your filters</p>
                    </div>
                )}

                {filteredItems.length > 0 && <div ref={loadMoreRef} className="h-10" />}
            </div>

            {!readOnly && editingItem && (
                <EditMediaDialog
                    key={editingItem.id}
                    item={editingItem}
                    open={editOpen}
                    onOpenChange={handleEditClose}
                    onOptimisticUpdate={handleOptimisticEdit}
                />
            )}

            {!readOnly && (
                <WhatsNextDialog
                    open={showWhatsNext}
                    onOpenChange={setShowWhatsNext}
                    payload={recPayload}
                    loading={recLoading}
                    onDismiss={handleDismissRec}
                    onSortByMatch={() => {
                        setShowWhatsNext(false);
                        setFilterStatuses(["Plan to Watch"]);
                        syncUrl("status", "Plan to Watch");
                        setSortBy("recommended");
                        syncUrl("sort", "recommended");
                    }}
                />
            )}

            {!readOnly && (
                <ConfirmDialog
                    open={confirmAction === "backfill"}
                    onOpenChange={(open) => !open && setConfirmAction(null)}
                    title="Refresh Backdrops"
                    description="This will refresh backdrops for all multi-season shows, assigning different images per season. Continue?"
                    confirmLabel="Refresh"
                    onConfirm={handleBackfill}
                />
            )}

            {!readOnly && (
                <Dialog open={showTmdbRefreshModal} onOpenChange={setShowTmdbRefreshModal}>
                    <DialogContent className="sm:max-w-lg bg-panel border-line-strong">
                        <DialogHeader>
                            <DialogTitle className="text-fg">Refresh TMDB Data</DialogTitle>
                            <DialogDescription className="text-fg-muted">
                                Select which statuses to refresh, then pick individual titles below.
                            </DialogDescription>
                        </DialogHeader>
                        <div className="flex flex-wrap gap-2 py-2">
                            <button
                                onClick={() => applyTmdbRefreshStatuses([])}
                                className={`px-3 py-1.5 rounded-full text-sm font-medium transition-all cursor-pointer ${
                                    tmdbRefreshStatuses.length === 0
                                        ? "bg-surface-4 text-fg"
                                        : "bg-surface-2 text-fg-muted hover:bg-surface-4 hover:text-fg"
                                }`}
                            >
                                All media
                            </button>
                            {allStatuses.map((status) => {
                                const cfg = statusConfig[status as keyof typeof statusConfig];
                                const Icon = cfg.icon;
                                const isSelected = tmdbRefreshStatuses.includes(status);
                                return (
                                    <button
                                        key={status}
                                        onClick={() =>
                                            applyTmdbRefreshStatuses(
                                                tmdbRefreshStatuses.includes(status)
                                                    ? tmdbRefreshStatuses.filter((s) => s !== status)
                                                    : [...tmdbRefreshStatuses, status]
                                            )
                                        }
                                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-all cursor-pointer ${
                                            isSelected
                                                ? `bg-surface-4 ${cfg.color}`
                                                : "bg-surface-2 text-fg-muted hover:bg-surface-4 hover:text-fg"
                                        }`}
                                    >
                                        <Icon className="h-3.5 w-3.5" />
                                        {status}
                                    </button>
                                );
                            })}
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="relative flex-1">
                                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-fg-dim" />
                                <input
                                    type="text"
                                    value={tmdbRefreshSearch}
                                    onChange={(e) => setTmdbRefreshSearch(e.target.value)}
                                    placeholder="Filter titles..."
                                    className="w-full pl-8 pr-2 py-1.5 rounded-lg bg-surface-2 border border-line-strong text-sm text-fg placeholder:text-fg-dim focus:outline-none focus:border-line-strong"
                                />
                            </div>
                            <button
                                onClick={toggleAllTmdbChecklist}
                                disabled={tmdbChecklistItems.length === 0}
                                className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-2 text-fg-muted hover:bg-surface-4 hover:text-fg transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {allTmdbChecklistSelected ? "Deselect all" : "Select all"}
                            </button>
                        </div>
                        <div className="max-h-64 overflow-y-auto rounded-lg border border-line-strong divide-y divide-line-soft">
                            {tmdbChecklistItems.length === 0 && (
                                <div className="text-sm text-fg-dim px-3 py-4 text-center">No matching titles</div>
                            )}
                            {tmdbChecklistItems.map((item) => {
                                const cfg = statusConfig[item.status as keyof typeof statusConfig];
                                return (
                                    <label
                                        key={item.id}
                                        className="flex items-center gap-2.5 px-3 py-2 hover:bg-surface-2 transition-colors cursor-pointer"
                                    >
                                        <input
                                            type="checkbox"
                                            checked={tmdbRefreshSelectedIds.has(item.id)}
                                            onChange={() => toggleTmdbRefreshItem(item.id)}
                                            className="h-4 w-4 rounded accent-blue-500 shrink-0 cursor-pointer"
                                        />
                                        {item.poster ? (
                                            <Image unoptimized src={listThumbUrl(item.poster)!} alt="" width={28} height={40} className="w-7 h-10 object-cover rounded shrink-0" />
                                        ) : (
                                            <div className="w-7 h-10 rounded bg-surface-4 shrink-0" />
                                        )}
                                        <span className="flex-1 min-w-0 truncate text-sm text-fg-soft">{item.title}</span>
                                        <span className={`text-xs shrink-0 ${cfg?.color ?? "text-fg-dim"}`}>{item.status}</span>
                                    </label>
                                );
                            })}
                        </div>
                        <div className="text-xs text-fg-dim">
                            {tmdbRefreshSelectedIds.size} of {tmdbStatusMatchingItems.length} selected
                        </div>
                        <DialogFooter className="gap-2 sm:gap-2">
                            <Button
                                variant="ghost"
                                onClick={() => setShowTmdbRefreshModal(false)}
                                disabled={isRefreshingMedia}
                                className="cursor-pointer text-fg-muted hover:text-fg hover:bg-surface-4"
                            >
                                Cancel
                            </Button>
                            <Button
                                onClick={() => handleRefreshMedia(Array.from(tmdbRefreshSelectedIds))}
                                disabled={isRefreshingMedia || tmdbRefreshSelectedIds.size === 0}
                                className="cursor-pointer bg-blue-600 hover:bg-blue-700 text-white"
                            >
                                Start Refresh
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            )}

            {!readOnly && (
                <Dialog open={showMdlRefreshModal} onOpenChange={setShowMdlRefreshModal}>
                    <DialogContent className="sm:max-w-md bg-panel border-line-strong">
                        <DialogHeader>
                            <DialogTitle className="text-fg">Refresh MDL Ratings</DialogTitle>
                            <DialogDescription className="text-fg-muted">
                                Select which statuses to refresh, then pick individual titles below.
                            </DialogDescription>
                        </DialogHeader>
                        <div className="flex flex-wrap gap-2 py-2">
                            <button
                                onClick={() => applyMdlRefreshStatuses([])}
                                className={`px-3 py-1.5 rounded-full text-sm font-medium transition-all cursor-pointer ${
                                    mdlRefreshStatuses.length === 0
                                        ? "bg-surface-4 text-fg"
                                        : "bg-surface-2 text-fg-muted hover:bg-surface-4 hover:text-fg"
                                }`}
                            >
                                All media
                            </button>
                            {allStatuses.map((status) => {
                                const cfg = statusConfig[status as keyof typeof statusConfig];
                                const Icon = cfg.icon;
                                const isSelected = mdlRefreshStatuses.includes(status);
                                return (
                                    <button
                                        key={status}
                                        onClick={() =>
                                            applyMdlRefreshStatuses(
                                                mdlRefreshStatuses.includes(status)
                                                    ? mdlRefreshStatuses.filter((s) => s !== status)
                                                    : [...mdlRefreshStatuses, status]
                                            )
                                        }
                                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-all cursor-pointer ${
                                            isSelected
                                                ? `bg-surface-4 ${cfg.color}`
                                                : "bg-surface-2 text-fg-muted hover:bg-surface-4 hover:text-fg"
                                        }`}
                                    >
                                        <Icon className="h-3.5 w-3.5" />
                                        {status}
                                    </button>
                                );
                            })}
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="relative flex-1">
                                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-fg-dim" />
                                <input
                                    type="text"
                                    value={mdlRefreshSearch}
                                    onChange={(e) => setMdlRefreshSearch(e.target.value)}
                                    placeholder="Filter titles..."
                                    className="w-full pl-8 pr-2 py-1.5 rounded-lg bg-surface-2 border border-line-strong text-sm text-fg placeholder:text-fg-dim focus:outline-none focus:border-line-strong"
                                />
                            </div>
                            <button
                                onClick={toggleAllMdlChecklist}
                                disabled={mdlChecklistItems.length === 0}
                                className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-2 text-fg-muted hover:bg-surface-4 hover:text-fg transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {allMdlChecklistSelected ? "Deselect all" : "Select all"}
                            </button>
                        </div>
                        <div className="max-h-64 overflow-y-auto rounded-lg border border-line-strong divide-y divide-line-soft">
                            {mdlChecklistItems.length === 0 && (
                                <div className="text-sm text-fg-dim px-3 py-4 text-center">No matching titles</div>
                            )}
                            {mdlChecklistItems.map((item) => {
                                const cfg = statusConfig[item.status as keyof typeof statusConfig];
                                return (
                                    <label
                                        key={item.id}
                                        className="flex items-center gap-2.5 px-3 py-2 hover:bg-surface-2 transition-colors cursor-pointer"
                                    >
                                        <input
                                            type="checkbox"
                                            checked={mdlRefreshSelectedIds.has(item.id)}
                                            onChange={() => toggleMdlRefreshItem(item.id)}
                                            className="h-4 w-4 rounded accent-blue-500 shrink-0 cursor-pointer"
                                        />
                                        {item.poster ? (
                                            <Image unoptimized src={listThumbUrl(item.poster)!} alt="" width={28} height={40} className="w-7 h-10 object-cover rounded shrink-0" />
                                        ) : (
                                            <div className="w-7 h-10 rounded bg-surface-4 shrink-0" />
                                        )}
                                        <span className="flex-1 min-w-0 truncate text-sm text-fg-soft">{item.title}</span>
                                        <span className={`text-xs shrink-0 ${cfg?.color ?? "text-fg-dim"}`}>{item.status}</span>
                                    </label>
                                );
                            })}
                        </div>
                        <div className="text-xs text-fg-dim">
                            {mdlRefreshSelectedIds.size} of {mdlStatusMatchingItems.length} selected
                        </div>
                        <DialogFooter className="gap-2 sm:gap-2">
                            <Button
                                variant="ghost"
                                onClick={() => setShowMdlRefreshModal(false)}
                                disabled={isRefreshingMdl}
                                className="cursor-pointer text-fg-muted hover:text-fg hover:bg-surface-4"
                            >
                                Cancel
                            </Button>
                            <Button
                                onClick={() => handleRefreshMdlRatings(Array.from(mdlRefreshSelectedIds))}
                                disabled={isRefreshingMdl || mdlRefreshSelectedIds.size === 0}
                                className="cursor-pointer bg-blue-600 hover:bg-blue-700 text-white"
                            >
                                Start Refresh
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            )}

            {!readOnly && (
                <Dialog open={showExportModal} onOpenChange={setShowExportModal}>
                    <DialogContent className="sm:max-w-md bg-panel border-line-strong">
                        <DialogHeader>
                            <DialogTitle className="text-fg">Export watchlist</DialogTitle>
                            <DialogDescription className="text-fg-muted">
                                Pick the statuses to export, untick any title to leave out, and choose the format.
                            </DialogDescription>
                        </DialogHeader>
                        <div className="flex flex-wrap gap-2 py-2">
                            <button
                                onClick={() => applyExportStatuses([])}
                                className={`px-3 py-1.5 rounded-full text-sm font-medium transition-all cursor-pointer ${
                                    exportStatuses.length === 0
                                        ? "bg-surface-4 text-fg"
                                        : "bg-surface-2 text-fg-muted hover:bg-surface-4 hover:text-fg"
                                }`}
                            >
                                All media
                            </button>
                            {allStatuses.map((status) => {
                                const cfg = statusConfig[status as keyof typeof statusConfig];
                                const Icon = cfg.icon;
                                const isSelected = exportStatuses.includes(status);
                                return (
                                    <button
                                        key={status}
                                        onClick={() =>
                                            applyExportStatuses(
                                                exportStatuses.includes(status)
                                                    ? exportStatuses.filter((s) => s !== status)
                                                    : [...exportStatuses, status]
                                            )
                                        }
                                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-all cursor-pointer ${
                                            isSelected
                                                ? `bg-surface-4 ${cfg.color}`
                                                : "bg-surface-2 text-fg-muted hover:bg-surface-4 hover:text-fg"
                                        }`}
                                    >
                                        <Icon className="h-3.5 w-3.5" />
                                        {status}
                                    </button>
                                );
                            })}
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="relative flex-1">
                                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-fg-dim" />
                                <input
                                    type="text"
                                    value={exportSearch}
                                    onChange={(e) => setExportSearch(e.target.value)}
                                    placeholder="Filter titles..."
                                    className="w-full pl-8 pr-2 py-1.5 rounded-lg bg-surface-2 border border-line-strong text-sm text-fg placeholder:text-fg-dim focus:outline-none focus:border-line-strong"
                                />
                            </div>
                            <button
                                onClick={toggleAllExportChecklist}
                                disabled={exportChecklistItems.length === 0}
                                className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-2 text-fg-muted hover:bg-surface-4 hover:text-fg transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {allExportChecklistSelected ? "Deselect all" : "Select all"}
                            </button>
                        </div>
                        <div className="max-h-64 overflow-y-auto rounded-lg border border-line-strong divide-y divide-line-soft">
                            {exportChecklistItems.length === 0 && (
                                <div className="text-sm text-fg-dim px-3 py-4 text-center">No matching titles</div>
                            )}
                            {exportChecklistItems.map((item) => {
                                const cfg = statusConfig[item.status as keyof typeof statusConfig];
                                return (
                                    <label
                                        key={item.id}
                                        className="flex items-center gap-2.5 px-3 py-2 hover:bg-surface-2 transition-colors cursor-pointer"
                                    >
                                        <input
                                            type="checkbox"
                                            checked={exportSelectedIds.has(item.id)}
                                            onChange={() => toggleExportItem(item.id)}
                                            className="h-4 w-4 rounded accent-blue-500 shrink-0 cursor-pointer"
                                        />
                                        {item.poster ? (
                                            <Image unoptimized src={listThumbUrl(item.poster)!} alt="" width={28} height={40} className="w-7 h-10 object-cover rounded shrink-0" />
                                        ) : (
                                            <div className="w-7 h-10 rounded bg-surface-4 shrink-0" />
                                        )}
                                        <span className="flex-1 min-w-0 truncate text-sm text-fg-soft">{item.title}</span>
                                        <span className={`text-xs shrink-0 ${cfg?.color ?? "text-fg-dim"}`}>{item.status}</span>
                                    </label>
                                );
                            })}
                        </div>
                        <div className="text-xs text-fg-dim">
                            {exportSelectedIds.size} of {exportStatusMatchingItems.length} selected
                        </div>
                        <div className="flex items-center gap-3">
                            <span className="text-xs text-fg-dim">Format</span>
                            <div className="inline-flex rounded-lg bg-surface-2 p-0.5">
                                {(["csv", "json"] as const).map((fmt) => (
                                    <button
                                        key={fmt}
                                        onClick={() => setExportFormat(fmt)}
                                        className={`px-3 py-1 rounded-md text-xs font-medium transition-all cursor-pointer ${exportFormat === fmt ? "bg-surface-4 text-fg" : "text-fg-muted hover:text-fg"}`}
                                    >
                                        {fmt.toUpperCase()}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <DialogFooter className="gap-2 sm:gap-2">
                            <Button
                                variant="ghost"
                                onClick={() => setShowExportModal(false)}
                                className="cursor-pointer text-fg-muted hover:text-fg hover:bg-surface-4"
                            >
                                Cancel
                            </Button>
                            <Button
                                onClick={runExport}
                                disabled={exportSelectedIds.size === 0}
                                className="cursor-pointer bg-blue-600 hover:bg-blue-700 text-white"
                            >
                                Export {exportSelectedIds.size} title{exportSelectedIds.size === 1 ? "" : "s"}
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            )}

            {!readOnly && (
                <Dialog open={showEpCacheModal} onOpenChange={setShowEpCacheModal}>
                    <DialogContent className="sm:max-w-md bg-panel border-line-strong">
                        <DialogHeader>
                            <DialogTitle className="text-fg">Reset Episode Cache</DialogTitle>
                            <DialogDescription className="text-fg-muted">
                                Force a refetch of the next-episode dates for the selected shows. The calendar schedules
                                are not affected.
                            </DialogDescription>
                        </DialogHeader>
                        <div className="flex flex-wrap gap-2 py-2">
                            <button
                                onClick={() => applyEpCacheStatuses([])}
                                className={`px-3 py-1.5 rounded-full text-sm font-medium transition-all cursor-pointer ${
                                    epCacheStatuses.length === 0
                                        ? "bg-surface-4 text-fg"
                                        : "bg-surface-2 text-fg-muted hover:bg-surface-4 hover:text-fg"
                                }`}
                            >
                                All media
                            </button>
                            {allStatuses.map((status) => {
                                const cfg = statusConfig[status as keyof typeof statusConfig];
                                const Icon = cfg.icon;
                                const isSelected = epCacheStatuses.includes(status);
                                return (
                                    <button
                                        key={status}
                                        onClick={() =>
                                            applyEpCacheStatuses(
                                                epCacheStatuses.includes(status)
                                                    ? epCacheStatuses.filter((s) => s !== status)
                                                    : [...epCacheStatuses, status]
                                            )
                                        }
                                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium transition-all cursor-pointer ${
                                            isSelected
                                                ? `bg-surface-4 ${cfg.color}`
                                                : "bg-surface-2 text-fg-muted hover:bg-surface-4 hover:text-fg"
                                        }`}
                                    >
                                        <Icon className="h-3.5 w-3.5" />
                                        {status}
                                    </button>
                                );
                            })}
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="relative flex-1">
                                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-fg-dim" />
                                <input
                                    type="text"
                                    value={epCacheSearch}
                                    onChange={(e) => setEpCacheSearch(e.target.value)}
                                    placeholder="Filter titles..."
                                    className="w-full pl-8 pr-2 py-1.5 rounded-lg bg-surface-2 border border-line-strong text-sm text-fg placeholder:text-fg-dim focus:outline-none focus:border-line-strong"
                                />
                            </div>
                            <button
                                onClick={toggleAllEpCacheChecklist}
                                disabled={epCacheChecklistItems.length === 0}
                                className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-2 text-fg-muted hover:bg-surface-4 hover:text-fg transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {allEpCacheChecklistSelected ? "Deselect all" : "Select all"}
                            </button>
                        </div>
                        <div className="max-h-64 overflow-y-auto rounded-lg border border-line-strong divide-y divide-line-soft">
                            {epCacheChecklistItems.length === 0 && (
                                <div className="text-sm text-fg-dim px-3 py-4 text-center">No matching titles</div>
                            )}
                            {epCacheChecklistItems.map((item) => {
                                const cfg = statusConfig[item.status as keyof typeof statusConfig];
                                return (
                                    <label
                                        key={item.id}
                                        className="flex items-center gap-2.5 px-3 py-2 hover:bg-surface-2 transition-colors cursor-pointer"
                                    >
                                        <input
                                            type="checkbox"
                                            checked={epCacheSelectedIds.has(item.id)}
                                            onChange={() => toggleEpCacheItem(item.id)}
                                            className="h-4 w-4 rounded accent-blue-500 shrink-0 cursor-pointer"
                                        />
                                        {item.poster ? (
                                            <Image unoptimized src={listThumbUrl(item.poster)!} alt="" width={28} height={40} className="w-7 h-10 object-cover rounded shrink-0" />
                                        ) : (
                                            <div className="w-7 h-10 rounded bg-surface-4 shrink-0" />
                                        )}
                                        <span className="flex-1 min-w-0 truncate text-sm text-fg-soft">{item.title}</span>
                                        <span className={`text-xs shrink-0 ${cfg?.color ?? "text-fg-dim"}`}>{item.status}</span>
                                    </label>
                                );
                            })}
                        </div>
                        <div className="text-xs text-fg-dim">
                            {epCacheSelectedIds.size} of {epCacheStatusMatchingItems.length} selected
                        </div>
                        <DialogFooter className="gap-2 sm:gap-2">
                            <Button
                                variant="ghost"
                                onClick={() => setShowEpCacheModal(false)}
                                disabled={isClearingEpCache}
                                className="cursor-pointer text-fg-muted hover:text-fg hover:bg-surface-4"
                            >
                                Cancel
                            </Button>
                            <Button
                                onClick={() => handleClearEpisodeCache(Array.from(epCacheSelectedIds))}
                                disabled={isClearingEpCache || epCacheSelectedIds.size === 0}
                                className="cursor-pointer bg-blue-600 hover:bg-blue-700 text-white"
                            >
                                Clear Cache
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            )}
        </div>
    );
}

const ItemCard = memo(function ItemCard({
    item,
    handleProgress,
    handleStatusChange,
    openEdit,
    isChild = false,
    readOnly = false,
    thumbnailStyle = "poster",
    nextEpisodeMap = {},
    recInfo,
    isOnlySeasonRow = true,
}: {
    item: WatchlistItem;
    handleProgress: (id: string, progress: number, title?: string) => void;
    handleStatusChange: (id: string, newStatus: string, title?: string) => void;
    openEdit: (item: WatchlistItem) => void;
    isChild?: boolean;
    readOnly?: boolean;
    thumbnailStyle?: "poster" | "backdrop";
    nextEpisodeMap?: Record<string, NextEpisodeData | null>;
    recInfo?: { score: number; reasons: string[] };
    isOnlySeasonRow?: boolean;
}) {
    const [showStatusDropdown, setShowStatusDropdown] = useState(false);
    const [dropdownPosition, setDropdownPosition] = useState({ top: 0, left: 0 });
    const [showCompletion, setShowCompletion] = useState(false);
    const [completionScore, setCompletionScore] = useState(0);
    const [completionSaving, setCompletionSaving] = useState(false);
    const statusButtonRef = useRef<HTMLButtonElement>(null);
    const statusInfo = statusConfig[item.status as keyof typeof statusConfig] || statusConfig["Plan to Watch"];
    
    const progressPercent = item.totalEp ? (item.progress / item.totalEp) * 100 : 0;
    const allStatuses = ["Watching", "Completed", "Plan to Watch", "Dropped"];

    const handleDropdownToggle = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (!showStatusDropdown) {
            const rect = statusButtonRef.current?.getBoundingClientRect();
            if (rect) {
                // Opens under the status word, kept on screen at the right edge.
                setDropdownPosition({
                    top: rect.bottom + 6,
                    left: Math.max(16, Math.min(rect.left, window.innerWidth - 196)),
                });
            }
        }
        setShowStatusDropdown(!showStatusDropdown);
    };

    return (
        <div
            className={`item-card group relative overflow-hidden rounded-lg transition-all duration-300 hover:scale-[1.005] ${
                isChild ? "bg-surface-1 border border-line-soft" : "bg-surface-1"
            }`}
        >
            {/* The show's own artwork, behind its row. This is the one place the
                pattern earns its keep: unlike the home cards, the image is not
                repeated beside itself here, and at this opacity it gives each row
                an identity that helps find a title in a list of hundreds. Kept
                deliberately after trying the list without it. */}
            <div className="absolute inset-0 -z-10">
                {(item.backdrop || item.poster) ? (
                    <>
                        <Image unoptimized={true}
                            src={item.backdrop || item.poster!}
                            alt=""
                            fill
                            sizes="100vw"
                            className="object-cover opacity-60 transition-opacity duration-500 group-hover:opacity-70"
                            loading="lazy"
                        />
                        <div className="absolute inset-0 bg-linear-to-r from-panel via-panel/95 to-panel/80" />
                    </>
                ) : null}
            </div>

            <div className="relative flex items-center gap-3 p-2 item-card-inner">
                {/* Thumbnail */}
                <Link
                    href={`/media/${item.source.toLowerCase()}-${item.externalId}${item.season > 1 ? `?season=${item.season}` : ""}`}
                    className={`card-image relative shrink-0 overflow-hidden rounded-lg transition-all duration-300 group-hover:ring-2 group-hover:ring-blue-500/30 ${
                        thumbnailStyle === "poster"
                            ? (isChild ? "h-14 w-10" : "h-20 w-14")
                            : (isChild ? "h-12 w-20" : "h-14 w-24")
                    } ${
                        (thumbnailStyle === "poster" ? item.poster || item.backdrop : item.backdrop || item.poster)
                            ? "bg-[linear-gradient(to_right,rgb(31,41,55),rgb(55,65,81),rgb(31,41,55))] bg-size-[200%_100%] animate-shimmer"
                            : "bg-surface-3 border border-dashed border-line-strong"
                    }`}
                >
                    {(thumbnailStyle === "poster" ? item.poster || item.backdrop : item.backdrop || item.poster) ? (
                        <Image unoptimized={true}
                            src={listThumbUrl(thumbnailStyle === "poster" ? (item.poster || item.backdrop!) : (item.backdrop || item.poster!))!}
                            alt={item.title || ""}
                            fill
                            sizes="112px"
                            className="object-cover transition-transform duration-500 group-hover:scale-105"
                            loading="lazy"
                            onLoad={(e) => {
                                const container = e.currentTarget.parentElement;
                                container?.classList.remove(
                                    "animate-shimmer",
                                    "bg-[linear-gradient(to_right,rgb(31,41,55),rgb(55,65,81),rgb(31,41,55))]",
                                    "bg-size-[200%_100%]",
                                );
                            }}
                        />
                    ) : (
                        <div className="absolute inset-0 flex flex-col items-center justify-center text-fg-faint">
                            <ImageOff className="h-5 w-5" />
                        </div>
                    )}
                </Link>

                {/* Info */}
                <div className="flex-1 min-w-0 card-info">
                    <div className="card-info-text">
                        <div className="flex items-center gap-2 mb-0.5">
                            <Link
                                href={`/media/${item.source.toLowerCase()}-${item.externalId}${item.season > 1 ? `?season=${item.season}` : ""}`}
                                className={`font-semibold text-fg hover:text-blue-400 transition-colors line-clamp-1 card-title ${
                                    isChild ? "text-sm" : "text-base"
                                }`}
                            >
                                {item.title}
                            </Link>
                            {/* Only worth showing when it disambiguates: a show tracked as a
                                single row owns its whole entry, so "S1" is noise there. */}
                            {item.mediaType === "TV" && item.season > 0 && !isOnlySeasonRow && (
                                <span className="text-xs font-medium text-fg-muted bg-surface-2 px-2 py-1 rounded">S{item.season}</span>
                            )}
                            {recInfo && (
                                <TooltipProvider delayDuration={300}>
                                    <Tooltip>
                                        <TooltipTrigger asChild>
                                            <span className="shrink-0 cursor-default text-xs text-fg-dim">
                                            <span className="font-medium text-fg-soft tabular-nums">{recInfo.score}%</span> match
                                        </span>
                                        </TooltipTrigger>
                                        <TooltipContent side="bottom" className="max-w-64">
                                            {recInfo.reasons.length > 0 ? (
                                                <ul className="space-y-0.5">
                                                    {recInfo.reasons.map((r) => (
                                                        <li key={r}>• {r}</li>
                                                    ))}
                                                </ul>
                                            ) : (
                                                "Matches your overall taste"
                                            )}
                                        </TooltipContent>
                                    </Tooltip>
                                </TooltipProvider>
                            )}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap text-sm text-fg-dim">
                            <span>{item.originCountry ? countryName(item.originCountry) : "Unknown"}</span>
                            <span className="w-1 h-1 rounded-full bg-fg-dim" />
                            <span>{item.year || "N/A"}</span>
                            {/* Mobile only — the ratings column is display:none below md
                                (globals.css). Only the user's own score makes the trip: two
                                numbers plus country, year and the episode badge do not fit a
                                phone line, and a lone MDL figure on an unrated show was the
                                one element that looked like debris. Sized like the rest of
                                the line so it reads as metadata, not as a second counter. */}
                            {/* Deliberately quieter than the desktop column, which lives in a
                                slot of its own where a white bold figure reads fine. Here it
                                joins a sentence — country, year, score — so it takes the
                                line's own separator and ink, and only the star keeps colour.
                                Matching the desktop treatment made it look like a badge
                                dropped mid-line. */}
                            {item.score ? (
                                <>
                                    <span className="md:hidden w-1 h-1 rounded-full bg-fg-dim" />
                                    <span className="md:hidden flex items-center gap-1 text-[13px] text-fg-soft">
                                        <Star className="h-3 w-3 text-amber-400/85 fill-amber-400/85" />
                                        <span className="tabular-nums">{item.score.toFixed(1)}</span>
                                    </span>
                                </>
                            ) : null}
                            {item.status !== "Completed" && (() => {
                                const nextEp = item.nextEpisode ?? nextEpisodeMap[`${item.externalId}-${item.season}`] ?? null;
                                // TVmaze numbers seasons with its own scheme (splits, "season 2026"…),
                                // so exact season matching only makes sense when the user tracks
                                // multiple rows of the show; a single-row show owns its next episode.
                                const relevant = nextEp && (nextEp.seasonNumber === item.season || isOnlySeasonRow) ? nextEp : null;
                                return (
                                    <NextEpisodeIndicator
                                        nextEpisode={relevant}
                                        totalEpisodes={item.totalEp}
                                        status={item.airingStatus}
                                        seasonAirDate={item.seasonAirDate}
                                    />
                                );
                            })()}
                        </div>
                    </div>

                    
                </div>

                {/* MDL Link - Desktop, KR/CN only */}
                {(item.originCountry === "KR" || item.originCountry === "CN" || item.originCountry === "JP") && (
                    <TooltipProvider delayDuration={300}>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <a
                                    href={item.mdlSlug ? `https://mydramalist.com/${item.mdlSlug}` : `https://mydramalist.com/search?q=${encodeURIComponent(item.title || "")}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="desktop-status-btn card-status cursor-pointer h-8 w-8 flex items-center justify-center rounded-lg text-fg-dim hover:text-fg hover:bg-surface-4 transition-all shrink-0"
                                >
                                    <ExternalLink className="h-4 w-4" />
                                </a>
                            </TooltipTrigger>
                            <TooltipContent side="top">{item.mdlSlug ? "View on MyDramaList" : "Search on MyDramaList"}</TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                )}

                

                {!readOnly && showStatusDropdown &&
                    typeof window !== "undefined" &&
                    createPortal(
                        <>
                            <div className="fixed inset-0 z-9998" onClick={() => setShowStatusDropdown(false)} />
                            <div
                                className="status-dropdown-portal fixed z-9999 bg-panel/95 backdrop-blur-xl border border-line-strong rounded-lg shadow-2xl shadow-black/50 p-2 min-w-44 animate-in fade-in zoom-in-95 duration-200"
                                style={{
                                    top: `${dropdownPosition.top}px`,
                                    left: `${dropdownPosition.left}px`,
                                }}
                            >
                                {allStatuses.map((status) => {
                                    const isSelected = item.status === status;
                                    return (
                                        <button
                                            key={status}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                handleStatusChange(item.id, status, item.title || undefined);
                                                setShowStatusDropdown(false);
                                            }}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-all cursor-pointer ${
                                                isSelected ? "bg-surface-3 text-fg" : "text-fg-muted hover:bg-surface-2 hover:text-fg"
                                            }`}
                                        >
                                            <span className="flex-1 text-left">{status}</span>
                                            {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                                        </button>
                                    );
                                })}
                            </div>
                        </>,
                        document.body,
                    )}

                {/* Completion dialog */}
                {showCompletion && typeof window !== "undefined" && createPortal(
                    <>
                        <div className="fixed inset-0 z-9998 bg-black/60 backdrop-blur-sm" onClick={() => setShowCompletion(false)} />
                        {/* Centred by a flex layer with a gutter, not by translate, so a
                            narrow screen keeps the card whole. */}
                        <div className="pointer-events-none fixed inset-0 z-9999 flex items-center justify-center p-4">
                        <div className="pointer-events-auto w-full max-w-sm max-h-full overflow-y-auto bg-panel border border-line-strong rounded-lg shadow-2xl shadow-black/60 p-4 sm:p-5 animate-in fade-in zoom-in-95 duration-200">
                            <p className="text-[15px] font-semibold text-fg">That was the last episode</p>
                            <p className="text-[13px] text-fg-dim truncate mb-4">{item.title}</p>

                            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-2">
                                <span className="text-[13px] text-fg-dim">Score before you mark it completed</span>
                                <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
                                    <button
                                        onClick={() =>
                                            setCompletionScore((prev) =>
                                                prev % 1 ? Math.floor(prev) : Math.floor(prev) >= 10 ? prev : Math.floor(prev) + 0.5,
                                            )
                                        }
                                        aria-pressed={completionScore % 1 !== 0}
                                        className={`cursor-pointer rounded px-1.5 py-0.5 text-xs transition-colors ${completionScore % 1 ? "bg-surface-3 text-fg" : "text-fg-dim hover:text-fg"}`}
                                    >
                                        + .5
                                    </button>
                                    <span className="flex items-center gap-1 text-sm font-semibold tabular-nums">
                                        {completionScore > 0 ? (
                                            <>
                                                <Star className="h-3.5 w-3.5 fill-current text-yellow-400" />
                                                <span className="text-fg">{completionScore % 1 === 0 ? completionScore : completionScore.toFixed(1)}</span>
                                            </>
                                        ) : (
                                            <span className="font-normal text-fg-faint">Not rated</span>
                                        )}
                                    </span>
                                </div>
                            </div>

                            {/* The same rail as the edit dialog's score. */}
                            <div className="grid grid-cols-10 gap-0.5 rounded-lg bg-surface-2 p-0.75 mb-5">
                                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((r) => (
                                    <button
                                        key={r}
                                        onClick={() =>
                                            setCompletionScore((prev) => {
                                                const half = prev % 1;
                                                if (Math.floor(prev) === r && !half) return 0;
                                                return r === 10 ? 10 : r + half;
                                            })
                                        }
                                        className={`cursor-pointer h-8 min-w-0 rounded-md text-xs sm:text-[13px] tabular-nums transition-colors ${
                                            Math.floor(completionScore) === r && completionScore > 0
                                                ? "bg-fg font-semibold text-page"
                                                : completionScore > r
                                                  ? "bg-surface-3 text-fg-soft"
                                                  : "text-fg-dim hover:bg-surface-3 hover:text-fg"
                                        }`}
                                    >
                                        {r}
                                    </button>
                                ))}
                            </div>

                            <div className="flex gap-2">
                                <button
                                    onClick={() => setShowCompletion(false)}
                                    className="cursor-pointer flex-1 h-9 rounded-lg text-sm text-fg-muted hover:text-fg hover:bg-surface-2 transition-colors"
                                >
                                    Skip
                                </button>
                                <button
                                    disabled={completionSaving}
                                    onClick={async () => {
                                        setCompletionSaving(true);
                                        try {
                                            await updateUserMedia(item.id, {
                                                status: "Completed",
                                                ...(completionScore > 0 ? { score: completionScore } : {}),
                                            });
                                            toast.success("Marked as completed", { description: item.title || undefined });
                                            setShowCompletion(false);
                                        } catch {
                                            toast.error("Failed to save");
                                        } finally {
                                            setCompletionSaving(false);
                                        }
                                    }}
                                    className="cursor-pointer flex-1 h-9 rounded-lg text-sm font-semibold text-page bg-fg hover:bg-fg/90 transition-colors disabled:opacity-50"
                                >
                                    {completionSaving ? "Saving…" : "Mark completed"}
                                </button>
                            </div>
                        </div>
                        </div>
                    </>,
                    document.body,
                )}

                {/* Status and progress. The status is a word that opens the menu, the
                    count beside it, the cells under both and only them: the - / +
                    sit apart, so the cells measure the words above them and nothing
                    else. The status hue is in the cells, as on the media page. */}
                <div className="card-progress flex items-center gap-2.5">
                    <div className="min-w-0 flex-1 space-y-1.5 md:w-40 md:flex-none">
                        <div className="flex items-center gap-2">
                            <button
                                ref={statusButtonRef}
                                onClick={readOnly ? undefined : handleDropdownToggle}
                                className={`-ml-1.5 min-w-0 truncate rounded-md px-1.5 py-0.5 text-left text-[13px] text-fg-soft transition-colors ${readOnly ? "cursor-default" : "cursor-pointer hover:bg-surface-3 hover:text-fg"}`}
                            >
                                {item.status}
                            </button>
                            <span className="ml-auto shrink-0 text-[13px] tabular-nums text-fg-dim">
                                <span className="font-semibold text-fg">{item.progress}</span> / {item.totalEp || "?"}
                            </span>
                        </div>
                        {/* One cell per episode, filled up to the last one watched —
                            the count made visible. Past forty episodes the cells get
                            too thin to read, and it falls back to a plain bar. */}
                        {item.totalEp && item.totalEp <= TICKED_EPISODES ? (
                            <div
                                className="grid h-1 gap-0.5 progress-bar"
                                style={{ gridTemplateColumns: `repeat(${item.totalEp}, minmax(0, 1fr))` }}
                                aria-hidden
                            >
                                {Array.from({ length: item.totalEp }, (_, i) => (
                                    <span key={i} className={`h-full rounded-[1px] transition-colors ${i < item.progress ? statusInfo.line : "bg-surface-3"}`} />
                                ))}
                            </div>
                        ) : (
                            <div className="relative h-0.75 bg-surface-3 rounded-full overflow-hidden progress-bar">
                                <div
                                    className={`absolute inset-y-0 left-0 rounded-full transition-all duration-500 ${statusInfo.line}`}
                                    style={{ width: `${Math.min(100, progressPercent)}%` }}
                                />
                            </div>
                        )}
                    </div>
                    {!readOnly && (
                        <div className="flex shrink-0 items-center gap-1">
                            {!readOnly && (
                                <button
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        handleProgress(item.id, Math.max(0, item.progress - 1), item.title || undefined);
                                    }}
                                    aria-label="One episode less"
                                    className="progress-btn cursor-pointer h-6 w-6 shrink-0 flex items-center justify-center rounded-md bg-surface-2 hover:bg-surface-4 text-fg-muted hover:text-fg transition-colors"
                                >
                                    <Minus className="h-3.5 w-3.5" />
                                </button>
                            )}
                            {!readOnly && (
                                <button
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        const next = item.progress + 1;
                                        handleProgress(item.id, next, item.title || undefined);
                                        if (item.totalEp && next >= item.totalEp) {
                                            setCompletionScore(0);
                                            setShowCompletion(true);
                                        }
                                    }}
                                    aria-label="One episode more"
                                    className="progress-btn cursor-pointer h-6 w-6 shrink-0 flex items-center justify-center rounded-md bg-surface-2 hover:bg-surface-4 text-fg-muted hover:text-fg transition-colors"
                                >
                                    <Plus className="h-3.5 w-3.5" />
                                </button>
                            )}
                        </div>
                    )}
                </div>

                {/* Rating */}
                <div className="card-rating flex flex-col items-center gap-0 w-16">
                    {item.score ? (
                        <div className="flex items-center gap-1">
                            <Star className="h-3.5 w-3.5 text-amber-400 fill-amber-400" />
                            <span className="text-fg font-semibold text-sm tabular-nums">{item.score.toFixed(1)}</span>
                        </div>
                    ) : (
                        <span className="text-fg-faint text-xs">--</span>
                    )}
                    {item.mdlRating ? (
                        <div className="flex items-center gap-1">
                            <span className="text-xs text-fg-muted">MDL</span>
                            <span className="text-blue-400 text-xs tabular-nums">{item.mdlRating.toFixed(1)}</span>
                        </div>
                    ) : null}
                </div>

                {/* Edit */}
                {!readOnly && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={(e) => {
                            e.stopPropagation();
                            openEdit(item);
                        }}
                        className="cursor-pointer card-edit-btn h-8 w-8 rounded-lg text-fg-dim hover:text-fg hover:bg-surface-4 transition-all"
                    >
                        <Pencil className="h-4 w-4" />
                    </Button>
                )}
            </div>
        </div>
    );
});
