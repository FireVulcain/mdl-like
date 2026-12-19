// Class strings shared by the page and its loading state, so the skeleton holds
// the same shape as what replaces it. Apart from the components because one of
// those is a client module, and a server file cannot read a constant out of it.

/** Posters edge to edge, as many as fit: two on a phone, seven at 1280. */
export const wallGrid = "grid grid-cols-2 gap-1.5 sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))]";

// The wall and its heading end where the site header does, at every width. The
// header is a container inside a padded bar, so these are the same two boxes;
// on a narrow screen the wall goes a little further out than the text.
export const headingBar = "px-4";
export const wallBar = "px-2.5";
export const barWidth = "container mx-auto";

/** The list is read, not looked at: it keeps the width of the other pages. */
export const listWidth = "container mx-auto max-w-7xl";

/**
 * The filter dock: a dark blue bar at the other end of the screen from the header.
 * Full width below 900px. From there its width is fixed, so that it does not
 * shift under the pointer each time a filter reads longer or shorter.
 * --keyboard is set while an on-screen keyboard covers the bottom.
 */
export const dockShell =
    "filter-dock fixed inset-x-3 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+var(--keyboard,0px))] flex flex-col-reverse rounded-[1.125rem] min-[56.25rem]:inset-x-auto min-[56.25rem]:left-1/2 min-[56.25rem]:w-[min(50rem,calc(100vw-1.5rem))] min-[56.25rem]:-translate-x-1/2";
