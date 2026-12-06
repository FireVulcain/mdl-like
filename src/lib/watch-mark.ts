// What a poster's watchlist mark says about a tracked show: where the viewer is
// in it. Kept apart from the component so the server action that builds these
// can import the type and the ranking without pulling in any JSX.
export type WatchMark = { status: string; progress: number; totalEp: number | null };

// One show can be tracked as several rows (a season each, or the same show
// under its TMDB id and its MDL slug), while a poster has room for one mark.
// The most active row speaks for the show: a season being watched outranks one
// finished, which outranks one only planned.
const RANK: Record<string, number> = { Watching: 5, "On Hold": 4, Completed: 3, Dropped: 2, "Plan to Watch": 1 };

export function strongerMark(a: WatchMark | undefined, b: WatchMark | undefined): WatchMark | undefined {
    if (!a) return b;
    if (!b) return a;
    const ra = RANK[a.status] ?? 0;
    const rb = RANK[b.status] ?? 0;
    if (ra !== rb) return ra > rb ? a : b;
    return b.progress > a.progress ? b : a;
}
