"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { dismissDiscovery, refreshDiscovery, undoDismissDiscovery, type DiscoveryState } from "@/actions/discovery";
import type { DiscoveryBucket, DiscoveryItem } from "@/lib/discovery";
import { DiscoverCard } from "@/components/discover/discover-card";
import { Line, PosterGrid } from "@/components/skeleton-parts";
import { SegmentedRail } from "@/components/settings/settings-ui";

export type CountryFilter = "all" | "KR" | "CN";
const COUNTRY_OPTIONS: { value: CountryFilter; label: string }[] = [
    { value: "all", label: "All" },
    { value: "KR", label: "Korean" },
    { value: "CN", label: "Chinese" },
];
// The snapshot holds up to 12 picks per country and shelf, and every one of
// them is shown: "All" is both countries together, not the best 12 of the two.
// Cut to 12 it was all Korean — a Korean-leaning profile scores Korean shows
// higher across the board, so the country filter was the only way to see the
// Chinese picks at all.
//
// Best match first everywhere, except what is coming: that reads by date.
function shelfItems(items: DiscoveryItem[], bucket: DiscoveryBucket, country: CountryFilter): DiscoveryItem[] {
    const shown = items
        .filter((i) => country === "all" || i.country === country)
        .toSorted((a, b) => b.score - a.score);
    return bucket === "upcoming" ? shown.toSorted((a, b) => (a.startDate ?? "").localeCompare(b.startDate ?? "")) : shown;
}

const SHELVES: { bucket: DiscoveryBucket; title: string; empty: string }[] = [
    // Shelves only hold matches of 45% and up, so empty means "nothing good", not "nothing".
    { bucket: "missed", title: "You may have missed", empty: "No strong match here right now." },
    { bucket: "airing", title: "Airing now", empty: "Nothing on air is a strong match for you right now." },
    { bucket: "upcoming", title: "Coming soon", empty: "Nothing announced for the next three months is a strong match." },
];

// While a run is in progress the page re-reads the snapshot on this interval.
const POLL_MS = 8000;

function timeAgo(iso: string): string {
    const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours} h ago`;
    const days = Math.round(hours / 24);
    return `${days} ${days === 1 ? "day" : "days"} ago`;
}

export function DiscoverShelves({ state, initialCountry = "all" }: { state: DiscoveryState; initialCountry?: CountryFilter }) {
    const router = useRouter();
    const [hidden, setHidden] = useState<Set<string>>(new Set());
    const [refreshing, startRefresh] = useTransition();
    const [country, setCountry] = useState<CountryFilter>(initialCountry);
    const running = state.running;

    // Kept in the URL (?country=KR) rather than refetched: the snapshot already
    // holds both countries, so the switch is instant and the link shareable.
    const pickCountry = (next: CountryFilter) => {
        setCountry(next);
        const url = new URL(window.location.href);
        if (next === "all") url.searchParams.delete("country");
        else url.searchParams.set("country", next);
        window.history.replaceState(null, "", url);
    };

    useEffect(() => {
        if (!running) return;
        const id = setInterval(() => router.refresh(), POLL_MS);
        return () => clearInterval(id);
    }, [running, router]);

    const dismiss = async (item: DiscoveryItem) => {
        setHidden((prev) => new Set(prev).add(item.mdlId));
        try {
            await dismissDiscovery(item.mdlId, item.slug, item.title);
            toast("Not interested", {
                description: item.title,
                action: {
                    label: "Undo",
                    onClick: async () => {
                        await undoDismissDiscovery(item.mdlId);
                        setHidden((prev) => {
                            const next = new Set(prev);
                            next.delete(item.mdlId);
                            return next;
                        });
                    },
                },
            });
        } catch {
            setHidden((prev) => {
                const next = new Set(prev);
                next.delete(item.mdlId);
                return next;
            });
            toast.error("Failed to save feedback");
        }
    };

    const refresh = () =>
        startRefresh(async () => {
            await refreshDiscovery();
            router.refresh();
        });

    const data = state.data;

    return (
        <div className="space-y-10 md:space-y-14">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <p className="text-[13px] text-fg-dim">
                {running ? (
                    <span className="animate-pulse">
                        Looking through MDL{data ? " for fresh picks" : ""}… {data ? "" : "The first run takes a few minutes."}
                    </span>
                ) : (
                    <>
                        {state.computedAt && <>Updated {timeAgo(state.computedAt)}</>}
                        {data && data.seedCount > 0 && (
                            <>
                                {" "}· from your {data.seedCount} favourite {data.seedCount === 1 ? "show" : "shows"} and MDL&apos;s top lists
                            </>
                        )}
                        {" "}·{" "}
                        <button
                            type="button"
                            onClick={refresh}
                            disabled={refreshing}
                            className="text-fg-muted hover:text-fg underline-offset-2 hover:underline transition-colors cursor-pointer disabled:opacity-50"
                        >
                            Refresh
                        </button>
                    </>
                )}
            </p>
            {data && <SegmentedRail label="Country" options={COUNTRY_OPTIONS} value={country} onChange={pickCountry} />}
            </div>

            {data &&
                SHELVES.map(({ bucket, title, empty }) => {
                    const items = shelfItems(
                        data[bucket].filter((i) => !hidden.has(i.mdlId)),
                        bucket,
                        country,
                    );
                    return (
                        <section key={bucket} className="space-y-4 md:space-y-5">
                            <h2 className="font-display text-xl md:text-2xl font-bold tracking-tight text-fg">{title}</h2>
                            {items.length === 0 ? (
                                <p className="text-sm text-fg-dim">{empty}</p>
                            ) : (
                                <div className={SHELF_GRID}>
                                    {items.map((item) => (
                                        <DiscoverCard key={item.mdlId} item={item} onDismiss={dismiss} showCountry={country === "all"} />
                                    ))}
                                </div>
                            )}
                        </section>
                    );
                })}

            {!data && running && <DiscoverShelvesSkeleton />}

            {!data && !running && (
                <p className="text-sm text-fg-dim">Nothing to show yet — add and rate a few shows, then refresh.</p>
            )}

            {data && data.watchedCount < 5 && (
                <p className="text-xs text-fg-dim">
                    Based on only {data.watchedCount} watched {data.watchedCount === 1 ? "title" : "titles"} — picks will get
                    sharper as you watch and rate more.
                </p>
            )}
        </div>
    );
}

export const SHELF_GRID = "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-x-4 gap-y-6";

export function DiscoverShelvesSkeleton() {
    return (
        <>
            {[0, 1, 2].map((i) => (
                <section key={i} className="space-y-4 md:space-y-5">
                    <Line w={190} h={26} />
                    <PosterGrid count={6} className={SHELF_GRID} />
                </section>
            ))}
        </>
    );
}
