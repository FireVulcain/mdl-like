import type { Metadata } from "next";
import { getDiscovery, type DiscoveryState } from "@/actions/discovery";
import { DiscoverShelves, type CountryFilter } from "@/components/discover/discover-shelves";

export const metadata: Metadata = {
    title: "Discover",
    description: "Korean and Chinese dramas you haven't added yet, ranked against what you've watched and rated.",
};

export const dynamic = "force-dynamic";

export default async function DiscoverPage({ searchParams }: { searchParams: Promise<{ country?: string }> }) {
    const { country } = await searchParams;
    const initialCountry: CountryFilter = country === "KR" || country === "CN" ? country : "all";
    let state: DiscoveryState = { data: null, computedAt: null, running: false };
    try {
        state = await getDiscovery();
    } catch (error) {
        if (!(error instanceof Error && error.message === "Unauthorized")) {
            console.error("[Discover] failed to load:", error);
        }
    }

    return (
        <div className="container py-6 md:py-10 mx-auto max-w-7xl px-4 relative z-10">
            <div className="mb-6 space-y-1">
                <h1 className="font-display text-3xl font-bold tracking-tight text-fg">Discover</h1>
                <p className="text-fg-muted">
                    Korean and Chinese dramas you haven&apos;t added yet, matched against what you&apos;ve watched and rated.
                </p>
            </div>
            <DiscoverShelves state={state} initialCountry={initialCountry} />
        </div>
    );
}
