import type { WatchMark } from "@/lib/watch-mark";

// The mark a poster carries when its show is in the watchlist: a dark disc
// ringed in the status colour, the ring filled as far as the viewer has got.
// The centre says the rest — a tick once watched, the episode reached while
// watching, a bookmark when only planned, a pause when on hold.
//
// It replaces a green square with a bookmark in it, which said the same thing
// for every status. The status colour stays in a progress line, the rule the
// rest of the site follows; here that line is curled into a ring. Round and at
// the bottom, it can't be mistaken for the rating badges (rectangles, on top).
//
// The colours are the dark theme's status hues in both themes: the mark sits on
// artwork, on its own dark disc, never on the page.
const STROKE: Record<string, string> = {
    Completed: "stroke-emerald-400",
    Watching: "stroke-blue-400",
    "On Hold": "stroke-amber-400",
    Dropped: "stroke-rose-400",
    "Plan to Watch": "stroke-slate-400",
};

const R = 11.5;
const CIRCUMFERENCE = 2 * Math.PI * R;

function describe({ status, progress, totalEp }: WatchMark): string {
    if (status === "Watching" || status === "On Hold" || status === "Dropped") {
        const where = totalEp ? `Ep ${progress} of ${totalEp}` : `Ep ${progress}`;
        return progress > 0 ? `${status} · ${where}` : status;
    }
    return status;
}

function Centre({ status, progress }: WatchMark) {
    if (status === "Completed") {
        return (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" className="stroke-emerald-400">
                <path d="M20 6 9 17l-5-5" />
            </svg>
        );
    }
    if (status === "Watching") {
        if (progress <= 0) return null;
        return <span className={`font-semibold tabular-nums text-white ${progress >= 100 ? "text-[9px]" : "text-[11px]"}`}>{progress}</span>;
    }
    if (status === "On Hold") {
        return (
            <svg width="10" height="10" viewBox="0 0 10 10" fill="#fff">
                <rect x="1.5" y="1" width="2.4" height="8" rx="1" />
                <rect x="6.1" y="1" width="2.4" height="8" rx="1" />
            </svg>
        );
    }
    if (status === "Dropped") {
        return (
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round">
                <path d="M18 6 6 18M6 6l12 12" />
            </svg>
        );
    }
    return (
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinejoin="round">
            <path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
        </svg>
    );
}

export function WatchlistMark({ mark, className = "" }: { mark: WatchMark; className?: string }) {
    const planned = mark.status === "Plan to Watch";
    const share =
        mark.status === "Completed" || planned
            ? 1
            : mark.totalEp && mark.totalEp > 0
              ? Math.min(1, mark.progress / mark.totalEp)
              : 0;
    const label = describe(mark);

    return (
        // The caller places it (absolute, in a poster corner); the disc inside
        // is its own positioning context for the ring drawn over it.
        <span className={`block ${className}`} title={label} aria-label={label} role="img">
            <span className="relative flex h-7.5 w-7.5 items-center justify-center rounded-full bg-[rgb(10_12_18/0.72)]">
                <svg viewBox="0 0 30 30" className="absolute inset-0" aria-hidden="true">
                    <g transform="rotate(-90 15 15)">
                        <circle cx="15" cy="15" r={R} fill="none" stroke="rgb(255 255 255 / 0.18)" strokeWidth="2.4" />
                        {share > 0 && (
                            <circle
                                cx="15"
                                cy="15"
                                r={R}
                                fill="none"
                                strokeWidth="2.4"
                                className={STROKE[mark.status] ?? "stroke-slate-400"}
                                // Planned is a dotted ring (twelve dashes all round):
                                // nothing is filled yet, the show is only kept.
                                strokeDasharray={planned ? "2.6 3.42" : `${(CIRCUMFERENCE * share).toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`}
                                strokeLinecap={planned ? "butt" : "round"}
                            />
                        )}
                    </g>
                </svg>
                <span className="relative flex items-center justify-center">
                    <Centre {...mark} />
                </span>
            </span>
        </span>
    );
}
