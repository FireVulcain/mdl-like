import Image from "next/image";
import Link from "next/link";
import { ImageOff, Star, X } from "lucide-react";
import { shortReason } from "@/lib/recommendation-reasons";
import type { DiscoveryItem } from "@/lib/discovery";

export function discoveryHref(item: DiscoveryItem): string {
    return item.tmdbId
        ? `/media/tmdb-${item.tmdbId}${item.season && item.season > 1 ? `?season=${item.season}` : ""}`
        : `/media/mdl-${item.slug.replace(/^\/+/, "")}`; // snapshots written before the slug was cleaned
}

function formatStart(iso: string): string {
    const d = new Date(iso);
    // A date read from a month alone lands on the 1st, and saying "Dec 1"
    // would claim a day MDL never gave. Month-only reads as the month.
    return d.getDate() === 1
        ? d.toLocaleDateString("en-US", { month: "short", year: "numeric" })
        : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// Poster with its text stacked underneath and no frame, the composition of the
// home rows. The match figure sits in ink with the reasons, as in the What's
// next dialog: no tinted chip on the artwork.
export function DiscoverCard({
    item,
    onDismiss,
    showCountry = true,
    className = "",
}: {
    item: DiscoveryItem;
    onDismiss?: (item: DiscoveryItem) => void;
    // Off when the page is already filtered to one country
    showCountry?: boolean;
    className?: string;
}) {
    const reasons = item.reasons.map(shortReason);
    return (
        <Link href={discoveryHref(item)} className={`group block whitespace-normal ${className}`}>
            <div className="relative aspect-2/3 w-full rounded-md overflow-hidden bg-surface-2">
                {item.poster ? (
                    <Image
                        unoptimized
                        src={item.poster}
                        alt={item.title}
                        fill
                        sizes="(min-width: 1280px) 200px, (min-width: 768px) 25vw, 50vw"
                        className="object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                ) : (
                    <div className="absolute inset-0 flex items-center justify-center text-fg-faint">
                        <ImageOff className="h-4 w-4" />
                    </div>
                )}
                {onDismiss && (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            onDismiss(item);
                        }}
                        aria-label="Not interested"
                        title="Not interested"
                        className="absolute top-1.5 right-1.5 h-7 w-7 rounded-md flex items-center justify-center bg-black/60 text-white/80 hover:text-white hover:bg-black/80 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity cursor-pointer"
                    >
                        <X className="h-4 w-4" />
                    </button>
                )}
            </div>

            <div className="pt-1.5 space-y-0.5">
                <p className="text-sm font-semibold text-fg leading-snug line-clamp-2 group-hover:text-violet-300 transition-colors">
                    {item.title}
                </p>
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-fg-muted">
                    {/* Plain text, first in the line: which industry it comes
                        from is the first thing a mixed shelf needs to say. */}
                    {showCountry && (
                        <>
                            <span className="font-medium text-fg-soft" title={item.country === "KR" ? "Korean" : "Chinese"}>
                                {item.country}
                            </span>
                            <span className="text-fg-faint">·</span>
                        </>
                    )}
                    {item.bucket === "upcoming" && item.startDate ? (
                        <span className="text-amber-400 font-medium">{formatStart(item.startDate)}</span>
                    ) : (
                        item.year && <span>{item.year}</span>
                    )}
                    {item.rating !== null && item.rating > 0 && (
                        <>
                            <span className="text-fg-faint">·</span>
                            <span className="flex items-center gap-0.5 text-sky-400 font-semibold">
                                <Star className="h-2.5 w-2.5 fill-current" />
                                {item.rating.toFixed(1)}
                            </span>
                        </>
                    )}
                    {item.mediaType === "MOVIE" ? (
                        <>
                            <span className="text-fg-faint">·</span>
                            <span>Movie</span>
                        </>
                    ) : (
                        item.episodes && (
                            <>
                                <span className="text-fg-faint">·</span>
                                <span>{item.episodes} eps</span>
                            </>
                        )
                    )}
                </div>
                <p className="text-[11px] leading-snug text-fg-dim line-clamp-2" title={item.reasons.join("\n") || undefined}>
                    <span className="font-semibold text-fg tabular-nums">{item.score}%</span>
                    {reasons.length > 0 && <> · {reasons.slice(0, 2).join(" · ")}</>}
                </p>
            </div>
        </Link>
    );
}
