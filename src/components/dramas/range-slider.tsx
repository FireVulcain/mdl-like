"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Two handles on a ruler, for the year and the rating.
 *
 * Built from two overlaid native range inputs rather than a slider library: the
 * native inputs come with keyboard control and screen-reader semantics for free.
 * The marks are the track: those between the handles light up.
 *
 * The value is reported on release, never while dragging. Each one is a new URL,
 * which is a fresh scrape — a navigation per pixel would hammer the scraper and
 * make the page unusable.
 */
export function RangeSlider({
    label,
    min,
    max,
    step,
    value,
    format,
    ends,
    mark,
    numbered,
    ink,
    aside,
    onCommit,
}: {
    /** Lower case, read as "Minimum year" / "Maximum year" */
    label: string;
    min: number;
    max: number;
    step: number;
    value: [number, number];
    format: (low: number, high: number) => string;
    /** How the two extreme stops are read out */
    ends: [string, string];
    /** Distance between two marks, and between two that carry a number */
    mark: number;
    numbered: number;
    /** Background class of the marks between the handles */
    ink: string;
    /** Sits across from the value */
    aside?: React.ReactNode;
    onCommit: (low: number, high: number) => void;
}) {
    // Only held between the first move and the release. The rest of the time the
    // value shown is the caller's, so Clear and the back button need no reset.
    const [dragged, setDragged] = useState<[number, number] | null>(null);
    const [low, high] = dragged ?? value;

    const commit = () => {
        if (!dragged) return;
        setDragged(null);
        if (dragged[0] !== value[0] || dragged[1] !== value[1]) onCommit(dragged[0], dragged[1]);
    };

    // Counted in whole marks: adding 0.2 fifty times does not land on 10
    const marks = Array.from({ length: Math.round((max - min) / mark) + 1 }, (_, i) => Number((min + i * mark).toFixed(2)));
    const hasNumber = (v: number) => Number.isInteger(v / numbered);
    const pct = (v: number) => ((v - min) / (max - min)) * 100;
    // At full stretch nothing is filtered, and nothing is lit
    const narrowed = low > min || high < max;
    // Each input is transparent and only its thumb takes pointer events, so
    // whichever handle is under the cursor is the one that moves. Where both
    // meet, the one on top must be the one that still has room to move.
    const lowOnTop = low > (min + max) / 2;

    return (
        <div className="px-3.5 pb-2.5 pt-2">
            <div className="-mr-2 flex h-9 items-center justify-between gap-4">
                <p className="text-base font-semibold tabular-nums text-fg">{format(low, high)}</p>
                {aside}
            </div>
            <div className="relative -mx-2 h-10">
                {/* A thumb stops half its width short of the ends, and so do the marks */}
                <div className="absolute inset-x-3 inset-y-0 flex items-center">
                    {marks.map((v) => (
                        <span
                            key={v}
                            style={{ left: `${pct(v)}%` }}
                            className={cn(
                                "absolute w-px -translate-x-1/2 transition-colors duration-200",
                                hasNumber(v) ? "h-3.5" : "h-2",
                                narrowed && v >= low && v <= high ? ink : "bg-fg/30",
                            )}
                        />
                    ))}
                </div>
                {[
                    { name: `Minimum ${label}`, at: low, move: (v: number) => setDragged([Math.min(v, high), high]), top: lowOnTop },
                    { name: `Maximum ${label}`, at: high, move: (v: number) => setDragged([low, Math.max(v, low)]), top: !lowOnTop },
                ].map((handle, i) => (
                    <input
                        key={handle.name}
                        type="range"
                        aria-label={handle.name}
                        aria-valuetext={i === 0 && low === min ? ends[0] : i === 1 && high === max ? ends[1] : handle.at.toString()}
                        min={min}
                        max={max}
                        step={step}
                        value={handle.at}
                        onChange={(e) => handle.move(parseFloat(e.target.value))}
                        onPointerUp={commit}
                        onPointerCancel={commit}
                        onKeyUp={commit}
                        onBlur={commit}
                        className={cn("ruler-thumb absolute inset-0 h-full w-full appearance-none bg-transparent", handle.top && "z-1")}
                    />
                ))}
            </div>
            <div aria-hidden className="relative mx-1 h-4 text-[11px] tabular-nums text-fg-dim">
                {marks.filter(hasNumber).map((v) => (
                    <span key={v} style={{ left: `${pct(v)}%` }} className="absolute -translate-x-1/2">
                        {v}
                    </span>
                ))}
            </div>
        </div>
    );
}
