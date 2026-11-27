"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

/**
 * Where this tab has been inside the site since it loaded — the one fact a
 * "Back" link needs. The pages used to link "Back to Home" whatever brought
 * the reader there: from a show's cast to an actor, the link led to the home
 * page instead of the show.
 */
let lastPath: string | null = null;
let moved = false;

/** Notes each page the tab reaches; mounted once, in the root layout. */
export function NavigationTracker() {
    const pathname = usePathname();
    useEffect(() => {
        if (lastPath !== null && lastPath !== pathname) moved = true;
        lastPath = pathname;
    }, [pathname]);
    return null;
}

const subscribe = () => () => {};

/**
 * A "Back" that goes where the reader came from, inside the site; on a page
 * opened directly (a link from elsewhere, a reload, a new tab) it is not
 * drawn at all — the header's navigation is there, and a back that leaves
 * the site is not one to offer.
 */
export function BackLink({ className, children }: { className?: string; children: ReactNode }) {
    const router = useRouter();
    const pathname = usePathname();
    // On this page's first render the tracker has not noted it yet: having
    // been somewhere else just before counts as well
    const canGoBack = useSyncExternalStore(
        subscribe,
        () => moved || (lastPath !== null && lastPath !== pathname),
        () => false,
    );
    if (!canGoBack) return null;
    return (
        <button type="button" onClick={() => router.back()} className={`${className ?? ""} cursor-pointer`}>
            {children}
        </button>
    );
}
