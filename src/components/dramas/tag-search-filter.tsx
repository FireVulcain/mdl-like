"use client";

import { useState, useEffect } from "react";
import { Loader2, Minus, Search, X } from "lucide-react";
import type { TagRef } from "@/lib/dramas-filters";

interface TagResult {
    id: number;
    name: string;
    description: string;
}

/**
 * One theme to include, any number to exclude.
 *
 * Holds the search only. The selection belongs to the dock, which writes it to
 * the URL: every change here hands over the whole new selection.
 */
export function TagSearchFilter({
    include,
    excluded,
    fromSettings,
    aside,
    onChange,
}: {
    include: TagRef | null;
    excluded: TagRef[];
    /** The exclusions come from Settings, not from the URL */
    fromSettings: boolean;
    /** Sits across from the selection */
    aside?: React.ReactNode;
    onChange: (include: TagRef | null, excluded: TagRef[]) => void;
}) {
    const [query, setQuery] = useState("");
    const [results, setResults] = useState<TagResult[] | null>(null);
    const [loading, setLoading] = useState(false);

    const search = (text: string) => {
        setQuery(text);
        if (text.length < 2) {
            setResults(null);
            setLoading(false);
        }
    };

    // Debounced fetch. An answer that comes back after the text has moved on is
    // dropped, or a slow first search would overwrite a fast second one.
    useEffect(() => {
        if (query.length < 2) return;
        let stale = false;
        const timer = setTimeout(async () => {
            setLoading(true);
            let found: TagResult[] = [];
            try {
                const res = await fetch(`/api/tags/search?q=${encodeURIComponent(query)}`);
                found = await res.json();
            } catch {
                // An unreachable scraper reads as no match
            }
            if (stale) return;
            setResults(found);
            setLoading(false);
        }, 300);
        return () => {
            stale = true;
            clearTimeout(timer);
        };
    }, [query]);

    const without = (id: string) => excluded.filter((t) => t.id !== id);

    const includeTag = (tag: TagRef) => {
        onChange(tag, without(tag.id));
        search("");
    };
    // Appends to the list; an excluded tag can't stay included
    const excludeTag = (tag: TagRef) => {
        onChange(include?.id === tag.id ? null : include, [...without(tag.id), tag]);
        search("");
    };

    const word = "inline-flex h-9 max-w-full items-center rounded-lg text-sm font-medium min-[56.25rem]:h-7.5 min-[56.25rem]:text-[13px]";
    const name = "h-full min-w-0 cursor-pointer truncate pl-2.5";
    const side = "flex h-full shrink-0 cursor-pointer items-center pl-1.5 pr-2.5 opacity-60 transition-opacity hover:opacity-100";
    const icon = "h-3.5 w-3.5";

    return (
        <div className="px-1 pb-1.5">
            {/* 16px on phones: below that, iOS zooms the page into the field */}
            <label className="flex h-11 items-center gap-2.5 px-2.5 min-[56.25rem]:h-10">
                {loading ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-fg-dim" />
                ) : (
                    <Search className="h-4 w-4 shrink-0 text-fg-dim" />
                )}
                <input
                    type="text"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                    onKeyDown={(e) => {
                        // First Escape empties the search, the next closes the dock
                        if (e.key === "Escape" && query) {
                            e.stopPropagation();
                            search("");
                        }
                    }}
                    placeholder="Search tags…"
                    aria-label="Search tags"
                    autoComplete="off"
                    className="w-full min-w-0 bg-transparent text-base text-fg outline-none placeholder:text-fg-dim min-[56.25rem]:text-sm"
                />
                {query && (
                    <button
                        type="button"
                        onClick={() => search("")}
                        aria-label="Clear search"
                        className="-mr-2 shrink-0 cursor-pointer p-2 text-fg-dim transition-colors hover:text-fg"
                    >
                        <X className="h-4 w-4" />
                    </button>
                )}
            </label>

            {results && (
                <div className="mt-1 max-h-[min(13rem,calc(var(--visible,100dvh)_-_9.75rem))] overflow-y-auto overscroll-contain">
                    {results.length === 0 ? (
                        <p className="flex h-10 items-center px-2.5 text-sm text-fg-dim">No tags found</p>
                    ) : (
                        <ul aria-label="Matching tags" className="flex flex-wrap gap-y-0.5">
                            {results.map((tag) => {
                                const ref = { id: String(tag.id), name: tag.name };
                                return (
                                    <li key={tag.id} className={`${word} text-fg-soft transition-colors hover:bg-surface-3 hover:text-fg`}>
                                        <button type="button" onClick={() => includeTag(ref)} title="Click to include" className={`${name} capitalize`}>
                                            {tag.name}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => excludeTag(ref)}
                                            title="Exclude this tag"
                                            aria-label={`Exclude ${tag.name}`}
                                            className={`${side} hover:text-dropped`}
                                        >
                                            <Minus className={icon} />
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
            )}

            {/* Click a name to flip include/exclude, × to drop it. The grounds are
                those of the genres; what Settings leaves out was not picked here
                and goes without one. Out of the way during a search: over a
                phone's keyboard there is room for one or the other. */}
            {!results && (include || excluded.length > 0) && (
                <div className="mt-1 flex items-end justify-between gap-4 border-t border-line pt-1.5">
                    <div className="flex min-w-0 flex-wrap items-center gap-1">
                        {include && (
                            <span className={`${word} bg-fg text-(--dock)`}>
                                <button type="button" onClick={() => excludeTag(include)} title="Click to exclude" className={name}>
                                    {include.name}
                                </button>
                                <button type="button" onClick={() => onChange(null, excluded)} aria-label={`Remove ${include.name}`} className={side}>
                                    <X className={icon} />
                                </button>
                            </span>
                        )}
                        {fromSettings && <span className="px-2.5 text-[13px] text-fg-dim">Left out in Settings</span>}
                        {excluded.map((tag) => (
                            <span key={tag.id} className={`${word} ${fromSettings ? "text-dropped" : "bg-dropped text-(--dock)"}`}>
                                <button
                                    type="button"
                                    onClick={() => includeTag(tag)}
                                    title={fromSettings ? "Default from Settings, click to include" : "Click to include"}
                                    className={name}
                                >
                                    {tag.name}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => onChange(include, without(tag.id))}
                                    title={fromSettings ? "Remove for this visit (Settings unchanged)" : undefined}
                                    aria-label={`Remove ${tag.name}`}
                                    className={side}
                                >
                                    <X className={icon} />
                                </button>
                            </span>
                        ))}
                    </div>
                    {aside}
                </div>
            )}
        </div>
    );
}
