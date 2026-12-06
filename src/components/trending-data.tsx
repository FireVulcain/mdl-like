import { mediaService } from "@/services/media.service";
import { getWatchlistMarks } from "@/actions/user-media";
import { TrendingSection } from "@/components/trending-section";

export async function TrendingData() {
    // Trending items are TMDB-sourced, so their externalId matches the watchlist
    // ids directly — none of the slug resolution the MDL rows need.
    const [trending, watchlistMarks] = await Promise.all([
        mediaService.getTrending(),
        getWatchlistMarks(),
    ]);
    return <TrendingSection items={trending} watchlistMarks={watchlistMarks} />;
}
