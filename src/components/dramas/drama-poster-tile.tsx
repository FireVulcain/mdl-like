import Link from "next/link";
import Image from "next/image";
import { ImageOff } from "lucide-react";
import { WatchlistMark } from "@/components/watchlist-mark";
import type { WatchMark } from "@/lib/watch-mark";
import type { UnifiedMedia } from "@/services/media.service";
import { LinkToTmdbButton } from "@/components/media/link-to-tmdb-button";

// One poster of the wall. No card around it: the title, year and score sit on
// the artwork, over a fade, so the posters can touch. The type is white in both
// themes because it is read against the picture, never against the page.
export function DramaPosterTile({
    media,
    href,
    mark,
    unlinkedSlug,
}: {
    media: UnifiedMedia;
    href: string;
    mark?: WatchMark;
    unlinkedSlug?: string;
}) {
    return (
        <div className="group relative aspect-2/3 overflow-hidden rounded-md bg-surface-3">
            <Link
                href={href}
                className="absolute inset-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
            >
                {media.poster ? (
                    <Image
                        unoptimized
                        src={media.poster}
                        alt=""
                        fill
                        sizes="(max-width: 640px) 50vw, 220px"
                        className="object-cover transition-transform duration-500 group-hover:scale-104 motion-reduce:transition-none"
                    />
                ) : (
                    <span className="absolute inset-0 flex items-center justify-center text-fg-faint">
                        <ImageOff className="h-5 w-5" />
                    </span>
                )}
                <span className="absolute inset-x-0 bottom-0 top-[45%] bg-linear-to-t from-[rgb(8_10_16/0.92)] to-transparent" />
                <span className="absolute inset-x-0 bottom-0 grid gap-0.5 p-3">
                    <span className="line-clamp-2 text-sm font-semibold leading-tight text-white">{media.title}</span>
                    <span className="flex items-baseline gap-2 text-xs text-white/75">
                        {[media.year, media.originCountry].filter(Boolean).join(" · ")}
                        {media.rating > 0 && (
                            <span className="ml-auto text-sm font-semibold tabular-nums text-white">{media.rating.toFixed(1)}</span>
                        )}
                    </span>
                </span>
            </Link>
            {/* Outside the link: the button opens a dialog of its own */}
            {unlinkedSlug ? (
                <div className="absolute right-2 top-2 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                    <LinkToTmdbButton mdlSlug={unlinkedSlug} defaultQuery={media.title} compact />
                </div>
            ) : mark ? (
                <WatchlistMark mark={mark} className="pointer-events-none absolute right-2 top-2" />
            ) : null}
        </div>
    );
}
