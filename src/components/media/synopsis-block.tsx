"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { stripSourceCredit } from "@/lib/source-credit";

// A first guess, for the server's render: more characters than five lines hold, or more than four newlines
const COLLAPSE_THRESHOLD = 300;

interface Props {
    text: string;
    /** Off in the media page's lede, where the position already says what it is. */
    heading?: boolean;
}

export function SynopsisBlock({ text: raw, heading = true }: Props) {
    const text = stripSourceCredit(raw);
    const [expanded, setExpanded] = useState(false);
    // Whether the five clamped lines hide anything, measured once the text is
    // laid out and again when its width changes. Counting characters offered
    // "Read more" over a synopsis that already showed in full — 380 characters
    // fit five lines on a wide screen — and the button opened nothing.
    const [isLong, setIsLong] = useState(() => text.length > COLLAPSE_THRESHOLD || text.split("\n").length > 4);
    const ref = useRef<HTMLParagraphElement>(null);
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const ro = new ResizeObserver(() => {
            // Expanded, the clamp is off and there is nothing to measure: keep the button
            if (el.classList.contains("line-clamp-5")) setIsLong(el.scrollHeight > el.clientHeight + 1);
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, [text]);

    return (
        <div className="prose prose-invert max-w-none">
            {heading && <h3 className="font-display text-lg font-semibold mb-2">Synopsis</h3>}
            <p ref={ref} className={`leading-relaxed text-muted-foreground whitespace-pre-line ${!expanded ? "line-clamp-5" : ""}`}>
                {text}
            </p>
            {(isLong || expanded) && (
                // Text, not a filled capsule. Every other expander on this page —
                // the episode synopses, the reviews, the comments — is already a
                // plain coloured toggle; this one was the odd button out.
                <button
                    onClick={() => setExpanded((v) => !v)}
                    className="mt-2 inline-flex items-center gap-1 text-sm text-sky-400 hover:text-sky-300 transition-colors cursor-pointer"
                >
                    {expanded ? "Show less" : "Read more"}
                    {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
            )}
        </div>
    );
}
