import { Line } from "@/components/skeleton-parts";
import { DiscoverShelvesSkeleton } from "@/components/discover/discover-shelves";

export default function Loading() {
    return (
        <div className="container py-6 md:py-10 mx-auto max-w-7xl px-4 relative z-10">
            <div className="mb-6 space-y-2">
                <Line w={160} h={30} />
                <Line w={420} h={14} />
            </div>
            <div className="space-y-10 md:space-y-14">
                <Line w={300} h={12} />
                <DiscoverShelvesSkeleton />
            </div>
        </div>
    );
}
