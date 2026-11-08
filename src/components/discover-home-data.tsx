import Link from "next/link";
import { getDiscovery } from "@/actions/discovery";
import type { DiscoveryItem } from "@/lib/discovery";
import { HomeSectionHeader } from "@/components/home-section-header";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { DragScroll } from "@/components/drag-scroll";
import { DiscoverCard } from "@/components/discover/discover-card";

const HOME_ITEMS = 14;

// One row from the three shelves, taken in turn so the row is not all one
// kind: the best you missed, the best on air, the best coming, and again.
function interleave(shelves: DiscoveryItem[][], n: number): DiscoveryItem[] {
    const out: DiscoveryItem[] = [];
    for (let i = 0; out.length < n && shelves.some((s) => i < s.length); i++) {
        for (const shelf of shelves) if (i < shelf.length && out.length < n) out.push(shelf[i]);
    }
    return out;
}

// Paints from the stored snapshot only: no MDL request is made on the home page.
// A stale snapshot is refreshed in the background by getDiscovery.
export async function DiscoverHomeData() {
    let state;
    try {
        state = await getDiscovery();
    } catch (error) {
        if (!(error instanceof Error && error.message === "Unauthorized")) {
            console.error("[Discover] home row failed:", error);
        }
        return null;
    }
    const byScore = (list: DiscoveryItem[]) => list.toSorted((x, y) => y.score - x.score);
    const items = state.data
        ? interleave([byScore(state.data.missed), byScore(state.data.airing), byScore(state.data.upcoming)], HOME_ITEMS)
        : [];
    if (items.length === 0) return null;

    return (
        <section className="relative space-y-6 md:space-y-10">
            <HomeSectionHeader
                title="Picked for You"
                accent="emerald"
                right={
                    <Link href="/discover" className="text-sm font-medium text-fg-muted hover:text-fg transition-colors pb-1">
                        See all
                    </Link>
                }
            />
            <DragScroll>
                <ScrollArea className="w-full whitespace-nowrap -mx-2 md:-mx-4 px-2 md:px-4" viewportStyle={{ overflowY: "hidden" }}>
                    <div className="flex gap-3 md:gap-4 py-2 md:py-3">
                        {items.map((item) => (
                            <DiscoverCard key={item.mdlId} item={item} className="shrink-0 w-28 sm:w-32 md:w-36" />
                        ))}
                    </div>
                    <ScrollBar orientation="horizontal" className="opacity-50" />
                </ScrollArea>
            </DragScroll>
        </section>
    );
}
