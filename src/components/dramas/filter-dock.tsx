"use client";

import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { doneProgress, startProgress } from "@/lib/progress-events";
import {
    CATEGORIES,
    COUNTRIES,
    FIRST_YEAR,
    GENRES,
    GENRE_GROUPS,
    SORTS,
    clearedParams,
    countActiveFilters,
    dramasUrl,
    excludedTags,
    sameParams,
    selectedCountries,
    splitList,
    withParams,
    type DramasParams,
    type TagRef,
} from "@/lib/dramas-filters";
import { dockShell } from "@/components/dramas/dramas-layout";
import { RangeSlider } from "@/components/dramas/range-slider";
import { TagSearchFilter } from "@/components/dramas/tag-search-filter";

const PANES = ["category", "country", "genre", "tags", "year", "rating", "sort"] as const;
type Pane = (typeof PANES)[number];
const isMenu = (pane: Pane | null) => pane === "category" || pane === "sort";

// The panel leaves by folding into the bar, and is drawn until it has
const FOLD_MS = 260;

const PANE_TITLE: Record<Pane, string> = {
    category: "Category",
    country: "Country",
    genre: "Genre",
    tags: "Themes / Tags",
    year: "Year",
    rating: "Rating",
    sort: "Sort by",
};

// Genres and countries are ticked several at a time, and excluding a genre
// takes two clicks that pass through including it. Each URL is a scrape, so a
// run of clicks waits for its end and is sent as one.
const SEVERAL_CLICKS_MS = 350;

const labelOf = (options: readonly { value: string; label: string }[], value: string) =>
    options.find((o) => o.value === value)?.label ?? value;

/**
 * The filters as the visitor has set them, ahead of the page.
 *
 * The URL stays the source of truth, but the page behind it takes seconds to
 * come back, and a tick that shows up seconds after the click reads as a click
 * that failed. So from the click until the page answers, the dock shows what
 * was asked for, and the next click builds on that rather than on a URL that is
 * about to be replaced.
 */
function useFilterParams(current: DramasParams) {
    const router = useRouter();
    const [wanted, setWanted] = useState(current);
    const [waiting, setWaiting] = useState(false);
    const [navigating, startTransition] = useTransition();
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const latest = useRef({ current, navigating });

    useEffect(() => {
        latest.current = { current, navigating };
    }, [current, navigating]);

    useEffect(() => () => clearTimeout(timer.current), []);

    const busy = waiting || navigating;
    // The bar ends itself when the URL changes. A run of clicks that comes back
    // to where it began changes nothing, and has to end it by hand.
    useEffect(() => {
        if (!busy) doneProgress();
    }, [busy]);

    const go = (next: DramasParams, wait = 0) => {
        setWanted(next);
        setWaiting(true);
        startProgress();
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
            setWaiting(false);
            // Already there, unless something else is on its way and has to be
            // called back
            if (!latest.current.navigating && sameParams(next, latest.current.current)) return;
            startTransition(() => router.push(dramasUrl(next)));
        }, wait);
    };

    return { params: busy ? wanted : current, busy, go };
}

// One rule for everything that can be picked: the two colours trade places when
// it is in, ink for ground and ground for ink, and it is plain grey when not
const pick = (active: boolean) =>
    cn("cursor-pointer transition-colors duration-150", active ? "bg-fg text-(--dock)" : "text-fg-muted hover:bg-surface-3 hover:text-fg");

/**
 * For the filters that hold one of two or three values: a menu over their name
 * in the bar, not a panel across the dock, which would be mostly empty.
 */
function Menu({
    title,
    options,
    value,
    className,
    onPick,
}: {
    title: string;
    options: readonly { value: string; label: string }[];
    value: string;
    className: string;
    onPick: (value: string) => void;
}) {
    return (
        <section
            aria-label={title}
            className={cn(
                "filter-dock absolute bottom-[calc(100%+0.375rem)] z-1 w-48 rounded-[1.125rem] p-1 animate-in fade-in slide-in-from-bottom-1 duration-150 motion-reduce:animate-none",
                className,
            )}
        >
            {options.map((o) => (
                <button
                    key={o.value}
                    type="button"
                    aria-pressed={o.value === value}
                    onClick={() => onPick(o.value)}
                    className={cn(
                        "flex h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-[0.875rem] px-3.5 text-left text-sm font-medium transition-colors hover:bg-surface-3 min-[56.25rem]:h-9 min-[56.25rem]:text-[13px]",
                        o.value === value ? "text-fg" : "text-fg-muted hover:text-fg",
                    )}
                >
                    {o.label}
                    {o.value === value && <Check className="h-4 w-4 shrink-0" />}
                </button>
            ))}
        </section>
    );
}

function CountryOption({
    label,
    native,
    lang,
    caption = label,
    active,
    onClick,
}: {
    label: string;
    native: string;
    lang?: string;
    caption?: string;
    active: boolean;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            aria-label={label}
            aria-pressed={active}
            onClick={onClick}
            className={cn("flex h-14 min-w-0 flex-col items-center justify-center gap-1.5 rounded-[0.875rem]", pick(active))}
        >
            <span lang={lang} className="text-[15px] font-semibold leading-none">
                {native}
            </span>
            <span className="text-[11px] font-medium leading-none opacity-75">{caption}</span>
        </button>
    );
}

function GenreOption({ label, state, onClick }: { label: string; state: "included" | "excluded" | null; onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            title={state === "included" ? "Click to exclude" : state === "excluded" ? "Click to clear" : "Click to include"}
            aria-label={state ? `${label}, ${state}` : label}
            className={cn(
                "flex h-9 w-full min-w-0 items-center justify-between gap-1 rounded-lg px-2.5 text-left text-[13px] font-medium min-[56.25rem]:h-7",
                pick(state === "included"),
                state === "excluded" && "bg-dropped text-(--dock) hover:bg-dropped hover:text-(--dock)",
            )}
        >
            <span className="truncate">{label}</span>
            {state === "included" && <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />}
            {state === "excluded" && <X className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} />}
        </button>
    );
}

/**
 * The folding part of the dock: as tall as what it holds, and it moves there
 * when that changes, so going from one filter to the next reads as one object
 * taking another shape.
 */
function Drawer({ open, children }: { open: boolean; children: React.ReactNode }) {
    const outer = useRef<HTMLDivElement>(null);
    const inner = useRef<HTMLDivElement>(null);

    // Written to the element rather than kept in state: it is a measurement of
    // what was just drawn, and nothing else depends on it
    useLayoutEffect(() => {
        const box = outer.current;
        const content = inner.current;
        if (!box || !content) return;
        const fit = () => {
            box.style.height = open ? `${content.offsetHeight}px` : "0px";
        };
        fit();
        const observer = new ResizeObserver(fit);
        observer.observe(content);
        return () => observer.disconnect();
    }, [open]);

    return (
        <div
            ref={outer}
            inert={!open}
            className="h-0 overflow-hidden transition-[height] duration-260 ease-[cubic-bezier(0.22,0.9,0.28,1)] motion-reduce:transition-none"
        >
            <div ref={inner}>{children}</div>
        </div>
    );
}

/**
 * Every filter of /dramas, in a bar that floats over the bottom of the screen.
 *
 * Each part of the bar is a filter and reads as its current value; it opens a
 * panel just above. The panel stays open while filters are changed, the page
 * updating behind it, and the bar moves from one filter to the next without
 * closing. Category and sort take one value, so theirs is a menu that closes on
 * the choice. Below 900px the closed bar spells out what is selected, on one line.
 */
export function FilterDock({ params: current, defaultExcluded }: { params: DramasParams; defaultExcluded: TagRef[] }) {
    const { params, busy, go } = useFilterParams(current);
    const [open, setOpen] = useState<Pane | null>(null);
    const [lastOpen, setLastOpen] = useState<Pane>("genre");
    const panel = isMenu(open) ? null : open;
    // What the panel holds. Outlives `panel` by the time it takes to fold.
    const [drawn, setDrawn] = useState<Pane | null>(null);
    const dock = useRef<HTMLDivElement>(null);
    const tabs = useRef<HTMLDivElement>(null);
    const marker = useRef<HTMLSpanElement>(null);

    const change = (overrides: Record<string, string | null>, wait?: number) => go(withParams(params, { ...overrides, page: "1" }), wait);
    const show = (pane: Pane) => {
        setOpen(open === pane ? null : pane);
        if (isMenu(pane)) return;
        setDrawn(pane);
        setLastOpen(pane);
    };

    /* What is selected ---------------------------------------------------- */

    const category = CATEGORIES.find((c) => c.value === params.category) ?? CATEGORIES[0];
    const sort = params.sort === "popular" ? "popular" : "top";
    const countries = selectedCountries(params);
    const included = splitList(params.genre);
    const excluded = splitList(params.genre_exclude);
    const tag: TagRef | null = params.tag ? { id: params.tag, name: params.tag_name || `#${params.tag}` } : null;
    const tagsOut = excludedTags(params, defaultExcluded);
    const { year_from, year_to, rating_min, rating_max } = params;
    const activeCount = countActiveFilters(params);

    /* What each filter writes --------------------------------------------- */

    // "All" clears rather than toggles; every other one adds or removes itself,
    // and emptying the list lands back on All. Rebuilt in COUNTRIES order so the
    // same selection always produces the same URL, whatever order it was
    // clicked.
    const toggleCountry = (value: string) => {
        const next = COUNTRIES.map((c) => c.value).filter((c) => (c === value) !== countries.includes(c));
        change({ country: next.join(",") || "all" }, SEVERAL_CLICKS_MS);
    };

    // Three states: neutral, include, exclude, then neutral again
    const cycleGenre = (value: string) => {
        const without = (list: string[]) => list.filter((g) => g !== value);
        const nextIn = included.includes(value) || excluded.includes(value) ? without(included) : [...included, value];
        const nextOut = included.includes(value) ? [...excluded, value] : without(excluded);
        change({ genre: nextIn.join(",") || null, genre_exclude: nextOut.join(",") || null }, SEVERAL_CLICKS_MS);
    };

    const setTags = (include: TagRef | null, list: TagRef[]) =>
        change({
            tag: include?.id ?? null,
            tag_name: include?.name ?? null,
            tag_exclude: list.map((t) => t.id).join(",") || null,
            tag_exclude_name: list.map((t) => t.name).join("|") || null,
            // Pin the empty list, otherwise the Settings exclusions would reapply
            no_defaults: list.length === 0 && defaultExcluded.length > 0 ? "1" : null,
        });

    // One stop past each end of the list stands for no limit, so that every
    // year stays a choice of its own: "until this year" is not "any", it leaves
    // out what is announced for the next.
    const thisYear = new Date().getFullYear();
    const anyFrom = FIRST_YEAR - 1;
    const anyTo = thisYear + 1;
    const yearStop = (raw: string | undefined, fallback: number) => {
        const year = parseInt(raw ?? "", 10);
        return Number.isNaN(year) ? fallback : Math.min(anyTo, Math.max(anyFrom, year));
    };
    const ratingStop = (raw: string | undefined, fallback: number) => {
        const score = parseFloat(raw ?? "");
        return Number.isNaN(score) ? fallback : Math.min(10, Math.max(0, score));
    };

    /* How each one reads --------------------------------------------------- */

    const formatYears = (from: string | number | undefined, to: string | number | undefined) =>
        from && to ? (String(from) === String(to) ? `${from}` : `${from} – ${to}`) : from ? `From ${from}` : to ? `Until ${to}` : null;
    const formatRating = (low: number, high: number) => (low > 0 || high < 10 ? `${low.toFixed(1)} – ${high.toFixed(1)}` : null);
    const signed = (plus: number, minus: number) => [plus ? `+${plus}` : "", minus ? `−${minus}` : ""].filter(Boolean).join(" ");

    const allGenres = [...included, ...excluded];
    const countryText =
        countries.length === 0
            ? "All countries"
            : // One goes by its name, a few by the codes the posters carry, and past
              // that the count reads better than a cut list
              countries.length === 1
              ? labelOf(COUNTRIES, countries[0])
              : countries.length <= 3
                ? countries.join(", ")
                : `${countries.length} countries`;
    const tagCount = signed(tag ? 1 : 0, tagsOut.tags.length);

    // `set` is what turns a label from grey to white: the visitor chose it
    const years = formatYears(year_from, year_to);
    const rating = formatRating(ratingStop(rating_min, 0), ratingStop(rating_max, 10));
    const reads: Record<Pane, { text: React.ReactNode; set: boolean }> = {
        category: { text: category.label, set: true },
        country: { text: countryText, set: countries.length > 0 },
        genre: {
            text:
                allGenres.length === 0 ? (
                    "Genre"
                ) : allGenres.length === 1 ? (
                    <span className={cn(excluded.length > 0 && "line-through")}>{labelOf(GENRES, allGenres[0])}</span>
                ) : (
                    `Genre ${signed(included.length, excluded.length)}`
                ),
            set: allGenres.length > 0,
        },
        tags: { text: tagCount ? `Themes ${tagCount}` : "Themes / Tags", set: !!tag || (tagsOut.tags.length > 0 && !tagsOut.fromSettings) },
        year: { text: years ?? "Year", set: !!years },
        rating: { text: rating ?? "Rating", set: !!rating },
        sort: { text: labelOf(SORTS, sort), set: true },
    };
    const spelledOut = [
        countryText,
        ...included.map((g) => labelOf(GENRES, g)),
        ...excluded.map((g) => `no ${labelOf(GENRES, g)}`),
        tag?.name,
        ...(tagsOut.fromSettings ? [] : tagsOut.tags.map((t) => `no ${t.name}`)),
        years,
        rating,
    ].filter(Boolean);

    const clearPane: Partial<Record<Pane, () => void>> = {
        genre: allGenres.length > 0 ? () => change({ genre: null, genre_exclude: null }) : undefined,
        tags: tag || tagsOut.tags.length > 0 ? () => setTags(null, []) : undefined,
        year: years ? () => change({ year_from: null, year_to: null }) : undefined,
        rating: rating ? () => change({ rating_min: null, rating_max: null }) : undefined,
    };

    /* Opening and closing -------------------------------------------------- */

    // Closing from inside takes the focused control away. Hand focus to the
    // button that is still on screen once the bar has closed.
    const close = (from: Pane) => {
        const inside = dock.current?.contains(document.activeElement);
        setOpen(null);
        if (!inside) return;
        requestAnimationFrame(() => {
            const buttons = dock.current?.querySelectorAll<HTMLElement>(`[data-opens="${from}"], [data-opens="last"]`) ?? [];
            [...buttons].find((b) => b.offsetParent !== null)?.focus();
        });
    };

    useEffect(() => {
        if (!open) return;
        // On window, not document: a field in the panel can keep an Escape for
        // itself by stopping it on the way up
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            close(open);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open]);

    useEffect(() => {
        if (panel) return;
        const timer = setTimeout(() => setDrawn(null), FOLD_MS);
        return () => clearTimeout(timer);
    }, [panel]);

    // The white ground under the open filter is one element that slides along the
    // row. Placed after every render, since a label changes width with its value.
    useLayoutEffect(() => {
        const row = tabs.current;
        const ground = marker.current;
        if (!row || !ground) return;
        const place = () => {
            const tab = open && row.querySelector<HTMLElement>(`[data-opens="${open}"]`);
            if (!tab) {
                ground.style.opacity = "0";
                return;
            }
            // It slides between filters, and simply appears on the first one
            const appears = ground.style.opacity !== "1";
            if (appears) ground.style.transition = "none";
            ground.style.width = `${tab.offsetWidth}px`;
            ground.style.transform = `translateX(${tab.offsetLeft}px)`;
            ground.style.opacity = "1";
            if (appears) {
                void ground.offsetWidth;
                ground.style.transition = "";
            }
        };
        place();
        const observer = new ResizeObserver(place);
        observer.observe(row);
        return () => observer.disconnect();
    });

    // Below 900px the row of filters is wider than the bar and scrolls
    useEffect(() => {
        const row = tabs.current;
        const tab = open && row?.querySelector<HTMLElement>(`[data-opens="${open}"]`);
        if (row && tab) row.scrollTo({ left: tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2, behavior: "smooth" });
    }, [open]);

    // A phone's keyboard slides over whatever is fixed to the bottom, and the
    // tag search is fixed to the bottom. Lift the dock by what it covers, and
    // hold the panel to what is left above, or a long list of matches would push
    // the field it was typed in off the top.
    useEffect(() => {
        const viewport = window.visualViewport;
        const el = dock.current;
        if (open !== "tags" || !viewport || !el) return;
        const lower = () => {
            el.style.removeProperty("--keyboard");
            el.style.removeProperty("--visible");
        };
        const lift = () => {
            // A pinch zoom shrinks the visual viewport too. Nothing here tells a
            // keyboard from none: iOS may shrink innerHeight along with it, and
            // then nothing looks covered while half the screen is gone.
            if (viewport.scale > 1.01) return lower();
            const covered = window.innerHeight - viewport.height - viewport.offsetTop;
            el.style.setProperty("--keyboard", `${Math.max(0, Math.round(covered))}px`);
            el.style.setProperty("--visible", `${Math.round(viewport.height)}px`);
        };
        lift();
        viewport.addEventListener("resize", lift);
        viewport.addEventListener("scroll", lift);
        return () => {
            viewport.removeEventListener("resize", lift);
            viewport.removeEventListener("scroll", lift);
            lower();
        };
    }, [open]);

    const closedOnly = open ? "hidden" : "flex min-[56.25rem]:hidden";
    const pane = panel ?? drawn;
    const clear = pane && clearPane[pane] && (
        <button
            type="button"
            onClick={clearPane[pane]}
            className="h-9 shrink-0 cursor-pointer px-2.5 text-[13px] font-medium text-fg-muted transition-colors hover:text-fg min-[56.25rem]:h-7.5"
        >
            Clear
        </button>
    );

    return (
        <>
            {open && (
                <div
                    aria-hidden
                    onClick={() => setOpen(null)}
                    className="fixed inset-0 z-50 bg-black/45 animate-in fade-in duration-150 motion-reduce:animate-none sm:bg-transparent"
                />
            )}
            <div ref={dock} role="group" aria-label="Filters" data-busy={busy || undefined} className={cn(dockShell, open ? "z-50" : "z-40")}>
                {/* The bar comes first so that Tab goes from a filter into its
                    panel; the column is reversed to draw the panel above it */}
                <div className="relative flex h-13 items-center p-1 min-[56.25rem]:h-11.5">
                    <button
                        type="button"
                        data-opens="category"
                        aria-expanded={false}
                        onClick={() => show("category")}
                        className={cn("h-full min-w-0 flex-1 cursor-pointer items-center gap-2 pl-3.5 pr-3 text-sm font-semibold", closedOnly)}
                    >
                        <span className="shrink-0">{category.label}</span>
                        <span className="truncate font-medium text-fg-muted">{spelledOut.join(", ")}</span>
                    </button>
                    <button
                        type="button"
                        data-opens="last"
                        aria-expanded={false}
                        onClick={() => show(lastOpen)}
                        className={cn("h-full shrink-0 cursor-pointer items-center gap-2 rounded-[0.875rem] bg-fg px-4 text-sm font-semibold text-(--dock)", closedOnly)}
                    >
                        Filters
                        {busy ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                            activeCount > 0 && <span className="tabular-nums opacity-55">{activeCount}</span>
                        )}
                    </button>

                    <div
                        ref={tabs}
                        className={cn(
                            "relative h-full min-w-0 flex-1 overflow-x-auto overscroll-x-contain scrollbar-hide max-[56.25rem]:mask-[linear-gradient(to_right,transparent,black_0.75rem,black_calc(100%-1.5rem),transparent)] min-[56.25rem]:justify-between",
                            // Room for the fade past the first and the last name
                            "max-[56.25rem]:pl-3 max-[56.25rem]:after:w-6 max-[56.25rem]:after:shrink-0 max-[56.25rem]:after:content-['']",
                            open ? "flex" : "hidden min-[56.25rem]:flex",
                        )}
                    >
                        <span
                            ref={marker}
                            aria-hidden
                            className="absolute inset-y-0 left-0 rounded-[0.875rem] bg-fg opacity-0 transition-[transform,width] duration-260 ease-[cubic-bezier(0.22,0.9,0.28,1)] motion-reduce:transition-none"
                        />
                        {PANES.map((p) => (
                            <button
                                key={p}
                                type="button"
                                data-opens={p}
                                aria-expanded={open === p}
                                title={PANE_TITLE[p]}
                                onClick={() => show(p)}
                                className={cn(
                                    "relative h-full shrink-0 cursor-pointer whitespace-nowrap rounded-[0.875rem] px-3.5 text-sm font-semibold tabular-nums transition-colors duration-200 min-[56.25rem]:text-[13px]",
                                    open === p ? "text-(--dock)" : reads[p].set ? "text-fg" : "text-fg-dim hover:text-fg",
                                )}
                            >
                                {reads[p].text}
                            </button>
                        ))}
                    </div>

                    {activeCount > 0 && (
                        <button
                            type="button"
                            onClick={() => go(clearedParams(params))}
                            aria-label="Reset filters"
                            className={cn(
                                "h-full shrink-0 cursor-pointer items-center px-3 text-[13px] font-medium text-fg-muted transition-colors hover:text-fg min-[56.25rem]:px-3.5",
                                open ? "flex" : "hidden min-[56.25rem]:flex",
                            )}
                        >
                            Reset
                        </button>
                    )}
                    {open && (
                        <button
                            type="button"
                            onClick={() => setOpen(null)}
                            aria-label="Close filters"
                            className="flex h-full w-10 shrink-0 cursor-pointer items-center justify-center text-fg-muted transition-colors hover:text-fg min-[56.25rem]:hidden"
                        >
                            <ChevronDown className="h-4.5 w-4.5" />
                        </button>
                    )}

                    {/* Each lines up with its name, which begins the bar for one and
                        ends it for the other, short of Reset when that is there */}
                    {open === "category" && (
                        <Menu
                            title={PANE_TITLE.category}
                            options={CATEGORIES}
                            value={category.value}
                            className="left-0"
                            onPick={(value) => {
                                change({ category: value });
                                close("category");
                            }}
                        />
                    )}
                    {open === "sort" && (
                        <Menu
                            title={PANE_TITLE.sort}
                            options={SORTS}
                            value={sort}
                            className={cn("right-0", activeCount > 0 && "min-[56.25rem]:right-16")}
                            onPick={(value) => {
                                change({ sort: value });
                                close("sort");
                            }}
                        />
                    )}
                </div>

                <Drawer open={!!panel}>
                    {pane && (
                        // Same inset as the bar, so the white grounds of the two line up;
                        // what has no ground is set in to where the bar's labels begin
                        <section
                            key={pane}
                            aria-label={PANE_TITLE[pane]}
                            className={cn(
                                "max-h-[min(28rem,calc(var(--visible,calc(100dvh_-_4rem))_-_6rem))] overflow-y-auto overscroll-contain px-1 pt-1 animate-in fade-in duration-200 motion-reduce:animate-none",
                                // The one long list: it fades into the bar rather than being cut by it
                                pane === "genre" && "mask-[linear-gradient(to_bottom,black_calc(100%-0.75rem),transparent)]",
                            )}
                        >
                            {pane === "country" && (
                                <div className="grid grid-cols-3 gap-1 min-[56.25rem]:grid-cols-9">
                                    <CountryOption label="All" native="All" caption="countries" active={countries.length === 0} onClick={() => change({ country: "all" })} />
                                    {COUNTRIES.map((c) => (
                                        <CountryOption
                                            key={c.value}
                                            label={c.label}
                                            native={c.native}
                                            lang={c.lang}
                                            active={countries.includes(c.value)}
                                            onClick={() => toggleCountry(c.value)}
                                        />
                                    ))}
                                </div>
                            )}
                            {pane === "genre" && (
                                <div className="px-1 pt-2">
                                    <div className="space-y-3 min-[56.25rem]:columns-5 min-[56.25rem]:gap-1 min-[56.25rem]:space-y-0">
                                        {GENRE_GROUPS.map((group) => (
                                            <div key={group.label} role="group" aria-label={group.label} className="break-inside-avoid min-[56.25rem]:pb-1.5">
                                                <p className="px-2.5 pb-1 text-xs text-fg-dim">{group.label}</p>
                                                <div className="grid grid-cols-[repeat(auto-fill,minmax(6.75rem,1fr))] gap-x-1 gap-y-px min-[56.25rem]:grid-cols-1">
                                                    {group.genres.map((g) => (
                                                        <GenreOption
                                                            key={g.value}
                                                            label={g.label}
                                                            state={included.includes(g.value) ? "included" : excluded.includes(g.value) ? "excluded" : null}
                                                            onClick={() => cycleGenre(g.value)}
                                                        />
                                                    ))}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                    <div className="flex h-9 items-center justify-between gap-4">
                                        <p className="px-2.5 text-xs text-fg-dim">Click to include, click again to exclude</p>
                                        {clear}
                                    </div>
                                </div>
                            )}
                            {pane === "tags" && (
                                <TagSearchFilter include={tag} excluded={tagsOut.tags} fromSettings={tagsOut.fromSettings} aside={clear} onChange={setTags} />
                            )}
                            {pane === "year" && (
                                <RangeSlider
                                    label="year"
                                    min={anyFrom}
                                    max={anyTo}
                                    step={1}
                                    value={[yearStop(year_from, anyFrom), yearStop(year_to, anyTo)]}
                                    format={(from, to) => formatYears(from > anyFrom ? from : undefined, to < anyTo ? to : undefined) ?? "Any year"}
                                    ends={["Any", "Any"]}
                                    mark={1}
                                    numbered={10}
                                    ink="bg-fg"
                                    aside={clear}
                                    onCommit={(from, to) =>
                                        change({ year_from: from > anyFrom ? `${from}` : null, year_to: to < anyTo ? `${to}` : null }, SEVERAL_CLICKS_MS)
                                    }
                                />
                            )}
                            {pane === "rating" && (
                                <RangeSlider
                                    label="rating"
                                    min={0}
                                    max={10}
                                    step={0.1}
                                    value={[ratingStop(rating_min, 0), ratingStop(rating_max, 10)]}
                                    format={(low, high) => formatRating(low, high) ?? "Any rating"}
                                    ends={["0", "10"]}
                                    mark={0.2}
                                    numbered={1}
                                    ink="bg-mdl"
                                    aside={clear}
                                    // At the extremes the filter is not applied at all, so the
                                    // parameter is dropped rather than pinned at 0 or 10
                                    onCommit={(low, high) =>
                                        change({ rating_min: low > 0 ? low.toFixed(1) : null, rating_max: high < 10 ? high.toFixed(1) : null }, SEVERAL_CLICKS_MS)
                                    }
                                />
                            )}
                        </section>
                    )}
                </Drawer>
            </div>
        </>
    );
}
