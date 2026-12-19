/**
 * Browse: the heading, then the results, with the filter dock over the bottom.
 *
 * Both result shapes are rendered and CSS keeps one, rather than the server
 * picking the right one: a loading.tsx is a Suspense fallback, so it must not
 * suspend, so it cannot read the preference itself. The layout writes the saved
 * view onto <html> once per document and the switch updates it at click time,
 * which leaves the choice readable from a plain selector here.
 */
import { Line, MediaRows } from "@/components/skeleton-parts";
import { barWidth, dockShell, headingBar, listWidth, wallBar, wallGrid } from "@/components/dramas/dramas-layout";

// Uneven on purpose, like the filter names they stand in for.
const FILTER_WIDTHS = [82, 50, 44, 98, 32, 46, 70];

function Heading({ width }: { width: string }) {
    return (
        <div className={`mb-5 flex items-end justify-between gap-4 ${width}`}>
            <div className="space-y-2.5">
                <Line w={204} h={30} />
                <Line w={190} h={14} />
            </div>
            <Line w={72} h={30} />
        </div>
    );
}

export default function Loading() {
    return (
        <div className="relative min-h-screen pt-6 pb-28 md:pt-10">
            <div className="[[data-dramas-view=list]_&]:hidden">
                <div className={headingBar}>
                    <Heading width={barWidth} />
                </div>
                <div className={wallBar}>
                    <div className={`${barWidth} ${wallGrid}`}>
                        {Array.from({ length: 20 }, (_, i) => (
                            <div key={i} className="aspect-2/3 animate-pulse rounded-md bg-surface-2" />
                        ))}
                    </div>
                </div>
            </div>
            <div className="hidden [[data-dramas-view=list]_&]:block">
                <Heading width={`${listWidth} px-4`} />
                <div className={`${listWidth} px-4`}>
                    <MediaRows count={6} />
                </div>
            </div>

            <div className={`${dockShell} z-40`}>
                <div className="flex h-13 items-center justify-between px-5 min-[56.25rem]:h-11.5">
                    {FILTER_WIDTHS.map((w, i) => (
                        <div key={i} className={i > 1 ? "hidden min-[56.25rem]:block" : undefined}>
                            <Line w={w} h={12} />
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}
