/**
 * The external id of a TMDB title, as stored in the database and put in urls.
 *
 * TMDB numbers films and series separately, so one number can name one of each:
 * 299534 is both Avengers: Endgame and an unrelated Japanese series. A series
 * keeps its bare number, which is what every row and url already used; a film
 * is "movie-299534". The id is opaque to everything else — keys, joins and
 * /media/tmdb-<externalId> links — and only turned back into a number here, to
 * call TMDB.
 */
const FILM_PREFIX = "movie-";

export function toTmdbExternalId(type: "movie" | "tv", id: number | string): string {
    return type === "movie" ? `${FILM_PREFIX}${id}` : String(id);
}

/** Whether an external id names a film outright. A bare number may still be a film written before films were prefixed. */
export function isTmdbFilm(externalId: string): boolean {
    return externalId.startsWith(FILM_PREFIX);
}

/** The TMDB path of a title: "movie/299534", "tv/1396". The prefix outranks `type`, which some callers take from MDL. */
export function tmdbPath(type: "movie" | "tv", externalId: string): string {
    return isTmdbFilm(externalId) ? `movie/${externalId.slice(FILM_PREFIX.length)}` : `${type}/${externalId}`;
}
