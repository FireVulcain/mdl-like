// What /dramas can be filtered by, and how a set of filters is written in the
// URL. Shared by the page, which reads the URL to run the query, and by the
// filter dock, which writes the next one: the two must agree on what a missing
// parameter means, so the rules live here once.

export const CATEGORIES = [
    // value stays "popular" (it's in shared/bookmarked URLs); the scraper call
    // behind it only returns finished dramas, so the label says so
    { value: "popular", label: "Completed" },
    { value: "airing", label: "Airing Now" },
    { value: "upcoming", label: "Coming Soon" },
] as const;

// `native` is how the place writes its own name, and `lang` picks the right face
// for it: the same character is drawn differently in China, Japan and Taiwan.
export const COUNTRIES = [
    { value: "KR", label: "Korean", native: "한국", lang: "ko" },
    { value: "CN", label: "Chinese", native: "中国", lang: "zh-Hans" },
    { value: "JP", label: "Japanese", native: "日本", lang: "ja" },
    { value: "TH", label: "Thai", native: "ไทย", lang: "th" },
    { value: "TW", label: "Taiwanese", native: "台灣", lang: "zh-Hant" },
    { value: "HK", label: "Hong Kong", native: "香港", lang: "zh-Hant-HK" },
    { value: "PH", label: "Philippine", native: "Pilipinas", lang: "fil" },
    { value: "SG", label: "Singaporean", native: "新加坡", lang: "zh-Hans" },
];

export const SORTS = [
    { value: "top", label: "Top Rated" },
    { value: "popular", label: "Most Popular" },
];

// In families, since 44 names in a row are a list nobody reads to the end. The
// families are ours; MDL only knows the values.
export const GENRE_GROUPS = [
    {
        label: "Everyday life",
        genres: [
            { value: "comedy", label: "Comedy" },
            { value: "drama", label: "Drama" },
            { value: "family", label: "Family" },
            { value: "friendship", label: "Friendship" },
            { value: "life", label: "Life" },
            { value: "melodrama", label: "Melodrama" },
            { value: "romance", label: "Romance" },
            { value: "sitcom", label: "Sitcom" },
            { value: "tragedy", label: "Tragedy" },
            { value: "youth", label: "Youth" },
        ],
    },
    {
        label: "Suspense",
        genres: [
            { value: "crime", label: "Crime" },
            { value: "detective", label: "Detective" },
            { value: "horror", label: "Horror" },
            { value: "investigation", label: "Investigation" },
            { value: "mystery", label: "Mystery" },
            { value: "psychological", label: "Psychological" },
            { value: "suspense", label: "Suspense" },
            { value: "thriller", label: "Thriller" },
        ],
    },
    {
        label: "Action",
        genres: [
            { value: "action", label: "Action" },
            { value: "adventure", label: "Adventure" },
            { value: "martial_arts", label: "Martial Arts" },
            { value: "military", label: "Military" },
            { value: "tokusatsu", label: "Tokusatsu" },
            { value: "war", label: "War" },
            { value: "western", label: "Western" },
            { value: "wuxia", label: "Wuxia" },
        ],
    },
    {
        label: "Imaginary",
        genres: [
            { value: "fantasy", label: "Fantasy" },
            { value: "manga", label: "Manga" },
            { value: "sci_fi", label: "Sci-Fi" },
            { value: "supernatural", label: "Supernatural" },
            { value: "vampire", label: "Vampire" },
            { value: "zombies", label: "Zombies" },
        ],
    },
    {
        label: "Other",
        genres: [
            { value: "documentary", label: "Documentary" },
            { value: "mature", label: "Mature" },
        ],
    },
    {
        label: "Setting",
        genres: [
            { value: "animals", label: "Animals" },
            { value: "business", label: "Business" },
            { value: "food", label: "Food" },
            { value: "historical", label: "Historical" },
            { value: "law", label: "Law" },
            { value: "medical", label: "Medical" },
            { value: "music", label: "Music" },
            { value: "political", label: "Political" },
            { value: "school", label: "School" },
            { value: "sports", label: "Sports" },
        ],
    },
];

export const GENRES = GENRE_GROUPS.flatMap((group) => group.genres);

export const FIRST_YEAR = 1990;

/** The query string as a plain record, holding only the parameters that are set. */
export type DramasParams = Record<string, string>;

export type TagRef = { id: string; name: string };

/** `null` removes a parameter; anything else sets it. */
export function withParams(base: DramasParams, overrides: Record<string, string | null | undefined>): DramasParams {
    const params = { ...base };
    for (const [key, value] of Object.entries(overrides)) {
        if (value === null || value === undefined) delete params[key];
        else params[key] = value;
    }
    return params;
}

export function dramasUrl(params: DramasParams): string {
    return `/dramas?${new URLSearchParams(params).toString()}`;
}

export function sameParams(a: DramasParams, b: DramasParams): boolean {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

export function splitList(value: string | undefined): string[] {
    return (value ?? "")
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);
}

/** Several countries at once, comma-separated. "all" is the absence of a selection. */
export function selectedCountries(params: DramasParams): string[] {
    return splitList(params.country).filter((c) => c !== "all");
}

// tag_exclude is a comma-separated id list; names travel in tag_exclude_name
// joined with "|" (tag names can contain commas — legacy ", " links still parse
// as long as no name contains a comma, else ids stand in as labels).
function parseTags(ids: string, names: string | undefined): TagRef[] {
    const idList = splitList(ids);
    let nameList = names?.split("|").filter(Boolean) ?? [];
    if (nameList.length !== idList.length && names?.includes(", ")) {
        nameList = names.split(", ").filter(Boolean);
    }
    return idList.map((id, i) => ({ id, name: nameList[i]?.trim() || `#${id}` }));
}

/**
 * The excluded tags in force. An explicit URL list always wins; otherwise the
 * Settings exclusions apply, unless the visitor lifted them (no_defaults=1).
 * `defaults` is empty when Settings does not apply them to this page.
 */
export function excludedTags(params: DramasParams, defaults: TagRef[]): { tags: TagRef[]; fromSettings: boolean } {
    if (params.tag_exclude) return { tags: parseTags(params.tag_exclude, params.tag_exclude_name), fromSettings: false };
    if (params.no_defaults === "1" || defaults.length === 0) return { tags: [], fromSettings: false };
    return { tags: defaults, fromSettings: true };
}

/**
 * How many filters "Clear filters" would lift. Category, country and sort are
 * not counted: they always hold a value, and clearing leaves them alone. Nor are
 * the Settings exclusions, which clearing puts back rather than removes — they
 * used to light the button up for a click that changed nothing.
 */
export function countActiveFilters(params: DramasParams): number {
    return (
        splitList(params.genre).length +
        splitList(params.genre_exclude).length +
        (params.tag ? 1 : 0) +
        splitList(params.tag_exclude).length +
        (params.year_from || params.year_to ? 1 : 0) +
        (params.rating_min || params.rating_max ? 1 : 0)
    );
}

export function clearedParams(params: DramasParams): DramasParams {
    const { category, country, sort, view } = params;
    return { category, country, sort, view, page: "1" };
}
