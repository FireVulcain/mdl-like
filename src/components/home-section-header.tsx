import React from "react";

// Unified header for home-page sections: the title, a short rule in ink, and
// an optional slot on the right. Usable from server and client.
//
// It used to open with a small coloured label above the title — "South Korea"
// over "K-Drama Universe", "Worldwide" over "Trending Worldwide", "For You" over
// "From Actors You Watch". In every case the label was contained in the title's
// own meaning, and a floating tag above every heading is one of the things that
// makes a page read as generated. The subtitle went the same way: eight sections
// carried the same sentence with the city swapped, and none of them said
// anything the title had not.
//
// The rule under the title lost its colour (2026-11-27), and the dot
// before a row's label went: ten accent colours for ten sections, saying nothing
// the words did not. The size says which is a section and which a row.

/** Still passed by the sections, and no longer drawn */
export type HomeAccent = "violet" | "sky" | "rose" | "orange" | "fuchsia" | "emerald" | "teal" | "indigo" | "lime" | "cyan";

export function HomeSectionHeader({
    title,
    right,
}: {
    title: string;
    accent?: HomeAccent;
    right?: React.ReactNode;
}) {
    return (
        <div className="flex items-end justify-between gap-4 flex-wrap">
            <div className="min-w-0">
                {/* Semibold rather than black: a serif this size carries a heading
                    on its contrast, and the heaviest weights close its counters. */}
                <h2 className="font-display text-2xl md:text-4xl font-black tracking-tight text-fg">{title}</h2>
                {/* The short rule stays, in ink: without it the title sat loose over the rows */}
                <span className="block h-0.5 w-11 rounded-full mt-2.5 bg-fg" />
            </div>
            {right}
        </div>
    );
}

// Sub-row label used inside sections ("Popular Right Now", "Airing Now", …).
//
// Display face, like the section title above it: the rule across the page is
// that headings naming a part of it are set in the serif, while everything that
// is data — show titles, dates, ratings — stays in the sans. Leaving this one
// level in the sans put a seam in the middle of the hierarchy.
export function HomeRowLabel({ label }: { dotClass?: string; label: string }) {
    return <h3 className="font-display text-base font-bold text-fg-soft">{label}</h3>;
}
