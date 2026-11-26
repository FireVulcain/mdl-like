// Types and geometry only — no server imports, since the chart component is
// a client component and pulls this in. The DB read lives in
// character-map-store.ts.

/**
 * A drama's character relationship chart — 인물관계도 — as stored in
 * CharacterMap.dataJson. Read from the MDL cast list and the drama's
 * Wikipedia character section; every link keeps the sentence it came from.
 *
 * Three things live in it, and the chart keeps them apart:
 * - people: the cast. Once met, a person stays on the chart to the end,
 *   whether or not any tie of theirs still holds.
 * - ties: what lasts between two people (a mother, a marriage, a rivalry),
 *   drawn as lines, each holding from `since` to `until`.
 * - moments: what happened between two people once (a rescue, a kiss, a
 *   betrayal), never drawn as a line — read in the panel of the pair, and in
 *   the list under the chart in the story's order. A moment is a link with
 *   `kind: "event"`; a tie has no `kind`, or `kind: "tie"`.
 */
export type LinkType = "family" | "romance" | "rivalry" | "work" | "friend" | "bond";

/** Every kind of tie, in the order the chart's filters and the editor list them. */
export const LINK_TYPES: LinkType[] = ["family", "romance", "rivalry", "work", "friend", "bond"];
export const TYPE_LABEL: Record<LinkType, string> = { family: "Family", romance: "Romance", rivalry: "Rivalry", work: "Work", friend: "Friends", bond: "Bond" };

// Colour follows meaning, the way it does across the app: family is the quiet
// one, romance rose, rivalry amber; teal for work and loyalty, lime for
// friendship, violet for the bonds a story invents (a soul in the wrong body).
// One table, read by the chart and by the editor that writes into it.
export const TYPE_CLASS: Record<LinkType, string> = {
    family: "text-slate-500 dark:text-slate-400",
    romance: "text-pink-600 dark:text-pink-400",
    rivalry: "text-amber-600 dark:text-amber-400",
    work: "text-teal-600 dark:text-teal-400",
    friend: "text-lime-600 dark:text-lime-400",
    bond: "text-violet-600 dark:text-violet-400",
};

/** A mark for a kind of tie, where a line of text cannot draw one. */
export const TYPE_GLYPH: Record<LinkType, string> = { family: "⌂", romance: "♡", rivalry: "⚔", work: "◆", friend: "●", bond: "↔" };

/**
 * Which stretch of a life an actor covers. MDL tags its own cast that way —
 * "Ha I Chan [Older]", "O Ae Sun [Child]" — so the vocabulary is theirs, and
 * it is what we can count on: an age or a year is only in the sources
 * sometimes, the bracket is always there when a role is cast twice.
 */
export type Era = "child" | "teen" | "young" | "adult" | "middle-aged" | "older";
export const ERA_LABEL: Record<Era, string> = {
    child: "as a child",
    teen: "as a teenager",
    young: "younger",
    adult: "as an adult",
    "middle-aged": "middle-aged",
    older: "older",
};

/** Another actor who plays the same character, at another age. */
export type MapActor = { name: string; image?: string | null; era?: Era; still?: string | null };

export type MapPerson = {
    id: string;
    name: string;
    /** the actor the chart draws — whoever the portrait belongs to */
    actor: string;
    /** the actor's headshot, from MDL's cast list */
    image: string | null;
    /**
     * The character in the show — a still from the drama, from asianwiki.
     * Drawn instead of the headshot when present: a face in costume is the one
     * a reader recognises. Fetched from the reader's own browser (the site
     * blocks servers), so it stays optional and the headshot stays behind it.
     */
    still?: string | null;
    group: string;
    /** the other actors of the same character, if the show casts it twice */
    alsoPlayedBy?: MapActor[];
    /** false for someone the text names but MDL's cast does not carry */
    inCast: boolean;
    note?: string;
};

/** The picture to draw for a person: the still if there is one, else the headshot. */
export function portrait(p: { image: string | null; still?: string | null }): string | null {
    return p.still || p.image;
}

/**
 * The mono line under a face. One other actor fits there and is worth having
 * in the picture — it is half of who plays this person. A list of three does
 * not: it widens the household to say what the panel below says better, so
 * past one the chart keeps the drawn actor alone.
 */
export function actorLine(p: MapPerson): string {
    const others = p.alsoPlayedBy ?? [];
    return others.length === 1 ? `${p.actor} · ${others[0].name}` : p.actor;
}

/**
 * A tie lasts and is drawn; a moment happened once and is read. Absent
 * means tie — every chart written before the distinction is all ties, and
 * `chartVersion` says whether a chart was ever sorted into the two.
 */
export type LinkKind = "tie" | "event";

export type MapLink = {
    from: string;
    to: string;
    /** a moment (`event`) or a lasting tie (absent, or `tie`) */
    kind?: LinkKind;
    type: LinkType;
    /** the full reading, for the detail line */
    label: string;
    /** a word or two, for the chart */
    short: string;
    /** the sentence it was read from, null when inferred */
    evidence: string | null;
    source: string | null;
    /** a twist the story keeps for later — hidden under hideSpoilers */
    reveal: boolean;
    /** no sentence backs it; drawn faded */
    inferred: boolean;
    directed: boolean;
    /**
     * The episode the tie is first seen in, when the chart was read with
     * episode recaps — the first episode of the recap it was read from,
     * since a recap of episodes 11-12 does not say which of the two. So the
     * "By episode" view only stops at the ends of the recaps' ranges
     * (`recaps.ranges`): at 10 the link is not there, at 12 it is. A link
     * without one — every chart read from the cast and Wikipedia alone — is
     * always shown.
     */
    since?: number | null;
    /**
     * The last episode the tie still holds, for one that stops holding. A
     * story that turns a bond into a romance is two links — the README's
     * rule — and this is what takes the first one off the chart when the
     * second arrives: `since: 1, until: 4` and `since: 5`. Absent means it
     * never stops. A moment has none: it is over the episode it happens.
     */
    until?: number | null;
    /**
     * `false` keeps the link out of the "Whole story" view — a tie that the
     * panorama would only clutter, the first reading of a pair that a later
     * one replaces. Absent means it is in. The slider does not read it: as
     * of an episode, the link is there when it holds.
     */
    wholeStory?: boolean;
};

/** Whether a link is in the "Whole story" view. */
export function inWholeStory(l: Pick<MapLink, "wholeStory">): boolean {
    return l.wholeStory !== false;
}

/** A moment — something that happened once between two people, never drawn as a line. */
export function isEvent(l: Pick<MapLink, "kind">): boolean {
    return l.kind === "event";
}

/**
 * Whether a link is on the chart as of an episode. An undated link is always
 * there; a dated tie from `since` until `until`, both inclusive; a moment
 * only in the episode it happens.
 */
export function linkActiveAt(l: MapLink, episode: number): boolean {
    if (isEvent(l)) return l.since == null || l.since === episode;
    return (l.since ?? 0) <= episode && (l.until == null || episode <= l.until);
}

/**
 * Whether a link has begun by an episode: a tie that has started, held or
 * ended, a moment that has happened. What the list under the chart shows as
 * of a stop, and what says a person has been met.
 */
export function linkBegunBy(l: MapLink, episode: number): boolean {
    return (l.since ?? 0) <= episode;
}

/**
 * Whether a person is on the chart as of an episode: yes from the first
 * episode one of their links begins, and from then on — a mentor who dies
 * in episode 6 is still on the chart in episode 16, his tie ended. Someone
 * with no dated link at all is always there.
 */
export function personMetBy(links: MapLink[], id: string, episode: number): boolean {
    const own = links.filter((l) => l.from === id || l.to === id);
    return own.length === 0 || own.some((l) => linkBegunBy(l, episode));
}

/** Whether a person has a tie that still holds as of an episode — drawn full when so, faded when not. */
export function personActiveAt(links: MapLink[], id: string, episode: number): boolean {
    const own = links.filter((l) => (l.from === id || l.to === id) && !isEvent(l));
    return own.length === 0 || own.some((l) => linkActiveAt(l, episode));
}

/** The moments between two people, in the story's order. */
export function pairEvents(links: MapLink[], a: string, b: string): { link: MapLink; index: number }[] {
    return links
        .map((link, index) => ({ link, index }))
        .filter(({ link }) => isEvent(link) && ((link.from === a && link.to === b) || (link.from === b && link.to === a)))
        .sort((x, y) => (x.link.since ?? 0) - (y.link.since ?? 0));
}

/** The last episode any link names — the far end of the "By episode" slider. */
export function lastDatedEpisode(links: MapLink[]): number {
    return Math.max(0, ...links.flatMap((l) => [l.since ?? 0, l.until ?? 0]));
}

/* ---------------------------------------------------------- the view */

/**
 * Where the "By episode" slider stops: the end of each recap's range, or
 * every episode up to the last dated link when the chart does not say;
 * none when no link is dated. Where the links begin, not where they end:
 * an `until` past the recaps says a tie stopped holding, and needs no stop
 * of its own — it must not cost the slider the recaps' granularity.
 */
export function episodeStops(map: Pick<CharacterMapData, "links" | "recaps">): [number, number][] {
    const last = Math.max(0, ...map.links.map((l) => l.since ?? 0));
    if (last === 0) return [];
    const ranges = map.recaps?.ranges?.filter((r) => r[1] >= r[0]).sort((a, b) => a[0] - b[0]) ?? [];
    if (ranges.length && ranges[ranges.length - 1][1] >= last) return ranges;
    const end = Math.max(last, map.recaps?.episodes ?? 0);
    return Array.from({ length: end }, (_, i) => [i + 1, i + 1]);
}

/** Whether a link's source names this recap: its site and its exact episodes ("dramabeans ep. 3-4"). */
function citesRecap(source: string | null | undefined, r: { source: string; fromEp: number; toEp: number }): boolean {
    const s = (source ?? "").toLowerCase();
    if (!s.includes(r.source.toLowerCase())) return false;
    const m = s.match(/ep\.?\s*(\d+)(?:\s*[-–]\s*(\d+))?/);
    if (!m) return false;
    const lo = +m[1], hi = m[2] ? +m[2] : lo;
    return lo === r.fromEp && hi === r.toEp;
}

/**
 * The chart's `recaps` block from the recaps a run read. One site's ranges
 * are its recaps', as they come. Two sites cut the story differently —
 * Dramabeans by pairs of episodes, TheReviewGeek one by one — and a link is
 * dated no finer than the recap it was read in, so the slider stops only
 * where no recap straddles: with "Episodes 1-2" read beside "Episode 1" and
 * "Episode 2", the stop is 1–2, since a line from the pair's recap may be
 * about episode 2. Past the episodes the coarser site covers, the finer
 * one's stops come back.
 *
 * Only a recap some link cites can straddle, when the links are given: a
 * Dramabeans review of episodes 1-10 read beside TheReviewGeek's ten, and
 * cited by nothing, left Take Charge of My Heart one stop for the whole
 * show while every link was dated to its episode.
 */
export function recapsBlock(recaps: { source: string; fromEp: number; toEp: number }[], links?: Pick<MapLink, "source">[]): NonNullable<CharacterMapData["recaps"]> {
    const ordered = [...recaps].sort((a, b) => a.fromEp - b.fromEp || a.toEp - b.toEp);
    const sources = [...new Set(ordered.map((r) => r.source))];
    const episodes = Math.max(0, ...ordered.map((r) => r.toEp));
    let ranges: [number, number][];
    if (sources.length < 2) {
        ranges = ordered.map((r) => [r.fromEp, r.toEp]);
    } else {
        const cited = links ? ordered.filter((r) => links.some((l) => citesRecap(l.source, r))) : [];
        const dating = cited.length ? cited : ordered;
        const ends = [...new Set(ordered.map((r) => r.toEp))].sort((a, b) => a - b).filter((e) => !dating.some((r) => r.fromEp <= e && e < r.toEp));
        const first = Math.min(...ordered.map((r) => r.fromEp));
        ranges = ends.map((e, i) => [i === 0 ? first : ends[i - 1] + 1, e]);
    }
    return { source: sources.join(","), episodes, count: ordered.length, ranges };
}

/** The stop a reader opens on: the last one they have passed, or the end for a show they have finished. */
export function initialStop(stops: [number, number][], completed: boolean, progress: number | null): number {
    if (completed || progress == null) return Math.max(0, stops.length - 1);
    const passed = stops.filter((r) => r[1] <= progress).length;
    return Math.max(0, passed - 1);
}

/**
 * Whether a link is on the chart as of the stop: a tie that holds, a moment
 * in its episode. On an undated chart, or in the whole-story view
 * (`byEpisode` false), every link is.
 */
export function linkHappened(l: MapLink, byEpisode: boolean, episode: number): boolean {
    return !byEpisode || linkActiveAt(l, episode);
}

/** Whether a link is in the list as of the stop: begun by then, whether or not it still holds. */
export function linkListed(l: MapLink, byEpisode: boolean, episode: number): boolean {
    return !byEpisode || linkBegunBy(l, episode);
}

/**
 * Whether the reveals toggle decides this link. On a dated chart a dated
 * reveal is the slider's: it has happened or it has not, and a reader at
 * episode 10 has seen episode 7's twist. Only the undated ones — the
 * organisation chart's — still answer to the toggle, as does every reveal
 * on an undated chart, where there is no episode to have passed.
 */
export function doorGoverns(l: MapLink, byEpisode: boolean): boolean {
    return l.reveal && !(byEpisode && l.since != null);
}

export type CharacterMapData = {
    /** 1: every link is a tie; 2: the links are sorted into ties and moments (`kind`) */
    version: 1 | 2;
    mdlSlug: string;
    title: string;
    /** the asianwiki page, when its title is not the MDL one ("W - Two Worlds" for "W") */
    asianwiki?: string;
    native?: string;
    year?: number | null;
    /** KR / CN / JP… — the stills run only looks at Korean and Japanese charts */
    country?: string;
    /**
     * The episode recaps the chart was read with, when it was: how far they
     * go, and the episodes each one covers ([from, to], in order) — the
     * stops of the "By episode" slider, since a link is dated no finer than
     * the recap it comes from. `source` is the site, or the sites joined by
     * a comma when the chart read two ("dramabeans,thereviewgeek").
     */
    recaps?: { source: string; episodes: number; count: number; ranges?: [number, number][] };
    sources: string[];
    /** the leads — drawn in the middle */
    main: string[];
    people: MapPerson[];
    links: MapLink[];
    /** the cut the page draws: which people, and where each household sits on a 3x3 grid */
    compact: { people: string[]; blocks: Record<string, [number, number]>; center?: string[] };
};

/** The most leads the middle row holds: MDL's main roles up to this many all sit there. */
export const MAX_CENTER = 4;

/**
 * Who sits in the middle when `compact.center` does not say: every main role
 * when MDL lists up to MAX_CENTER of them, the first two of an ensemble —
 * seven "main" roles in a row is no centre at all.
 */
export const defaultCenter = (main: string[]) => (main.length <= MAX_CENTER ? main : main.slice(0, 2));

/* ------------------------------------------------------------------ layout */

export const PORTRAIT_R = 28;
/** A lead's portrait: a size up, so the two faces the story turns on anchor the chart before the reader finds the blue rings */
export const LEAD_R = PORTRAIT_R + 6;

export type LaidOutPerson = MapPerson & { x: number; y: number; lead: boolean; captions: Caption[] };
/** A tie written under the face that carries it: what it is, and to whom. */
export type Caption = { text: string; target: string; type: LinkType; reveal: boolean; linkIndex: number; since: number };

/**
 * The captions under a face are a small legend, not a stack of chips: a dot
 * in the tie's colour, then the words. Rows this far apart, and a caption this
 * wide — the dot, its gap, the words and the two spaces before the name. The
 * chart draws them and the layout sizes its blocks from the same numbers.
 */
export const CAPTION_STEP = 16;
export const CAPTION_DOT = 11;
export const captionWidth = (c: Caption) => (c.text.length + 2 + c.target.length) * 5.9 + CAPTION_DOT;
export type LaidOutLink = MapLink & {
    index: number;
    x1: number; y1: number; x2: number; y2: number;
    /** control point of the quadratic, when several links share a pair */
    cx: number; cy: number;
    /** where its label sits, if it carries one: on the line, which goes under it */
    lx: number; ly: number;
    onLine: boolean;
};
export type Block = { name: string; x: number; y: number; w: number; h: number };
export type Layout = { width: number; height: number; people: LaidOutPerson[]; links: LaidOutLink[]; blocks: Block[] };

export type LayoutOptions = {
    /** the narrowest the chart will be; it grows past this when the households need it */
    width: number;
    /** every person the chart knows, not just the compact cut */
    everyone?: boolean;
    /** link types to draw; all of them when absent */
    types?: Set<LinkType>;
    /** draw links no sentence backs (faded); a reveal answers to hideLink instead */
    inferred?: boolean;
    /** draw people the text names but MDL's cast does not carry */
    ghosts?: boolean;
    /** links to leave out entirely (hidden reveals, say) */
    hideLink?: (l: MapLink) => boolean;
    /** people to leave out entirely, by id (those not yet met, as of an episode) */
    hidePerson?: (id: string) => boolean;
    /** "file" places the households where the file's grid puts them, without the search (`planOf`); for measuring */
    plan?: "best" | "file";
};

/** The name the leads' row goes by among the households */
const CENTER = "__center";
/**
 * The room between two households, and round the chart. Once the
 * households lost their boxes, this gap and the title's rule say where one
 * ends and the next begins: at 28 the chart read as one crowd. It is two
 * and a half times the room between two faces of one household (INNER) —
 * the gap between groups has to be plainly wider than the gap inside one,
 * or a face looks like it has wandered off.
 */
const GAP = 56, PAD = 24;
type Region = "left" | "right" | "top" | "bottom";
const REGIONS: Region[] = ["left", "right", "top", "bottom"];
type Regions = Record<Region, string[]>;
/**
 * Where the households go: the leads left to right, and each region's
 * blocks in order. Worked out once per chart (`planOf`), so a block keeps
 * its place at every stop of the slider.
 */
export type Plan = { leads: string[]; regions: Regions };
type Shape = { name: string; members: LaidOutPerson[]; perRow: number; rows: number; colW: number[]; inner: number; dy: number; w: number; h: number; x: number; y: number };
type IndexedLink = { l: MapLink; index: number };

/**
 * Where each link's words go. Only a link between the two leads keeps a
 * label on its line; every other link is written under a face — under the
 * outer end for a link to a lead, under the `from` end otherwise. Text on
 * a short line lands on whatever face is nearest, and that was the case
 * for every collision left.
 */
function writeCaptions(people: LaidOutPerson[], links: IndexedLink[], center: Set<string>) {
    const byId = new Map(people.map((p) => [p.id, p]));
    const spoke = (l: MapLink) => center.has(l.from) !== center.has(l.to);
    const onLine = (l: MapLink) => center.has(l.from) && center.has(l.to);
    const firstName = (p: MapPerson) => {
        const words = p.name.split(" / ")[0].replace(/ \(.*\)$/, "").split(" ");
        return (words.length >= 3 ? words.slice(1) : words).join(" ");
    };
    for (const { l, index } of links) {
        if (onLine(l)) continue;
        const a = byId.get(l.from)!, b = byId.get(l.to)!;
        const carrier = spoke(l) ? (center.has(l.from) ? b : a) : a;
        const other = carrier === a ? b : a;
        carrier.captions.push({ text: l.short, target: firstName(other), type: l.type, reveal: l.reveal, linkIndex: index, since: l.since ?? 0 });
    }
    // Under a face, the story's order: what was there from the start first,
    // then each tie the episode it appears — "her father" above "his other
    // attacker", not after it because the file lists it later. Links from
    // one episode keep the file's order.
    for (const p of people) p.captions.sort((a, b) => a.since - b.since);
}

const textWidth = (p: LaidOutPerson) => Math.max(p.name.length * 6.8, actorLine(p).length * 5.7, ...p.captions.map(captionWidth));

/**
 * A household sized to what it holds: as many faces across as its count
 * suggests, each column as wide as its own widest text and INNER apart, a
 * line taller for every caption past two. A block is never smaller than its
 * text, which is what let text from one block run into the next. One or two
 * faces stand in a column at the side, in a row above or below the leads.
 *
 * Columns used to share one pitch, the widest caption's: one long "senior
 * who looks out for her" spaced every face of the lab 240 apart. With a box
 * round each household that only cost room; without one, faces of one
 * household stood as far apart as faces of two, and the groups dissolved.
 */
const INNER = 22;
/** The narrowest column: a face and a short name */
const MIN_COL = 112;
function shapeOf(name: string, members: LaidOutPerson[], side: boolean): Shape {
    // The search places the same households a few thousand times: their sizes are read once
    const cached = shapes.get(members)?.[side ? "side" : "band"];
    if (cached) return cached;
    const shape = measureShape(name, members, side);
    shapes.set(members, { ...shapes.get(members), [side ? "side" : "band"]: shape });
    return shape;
}
const shapes = new WeakMap<LaidOutPerson[], { side?: Shape; band?: Shape }>();
function measureShape(name: string, members: LaidOutPerson[], side: boolean): Shape {
    const n = members.length;
    const perRow = name === CENTER ? n : n <= 2 ? (side ? 1 : n) : n === 4 ? 2 : n >= 10 ? 5 : n >= 7 ? 4 : 3;
    const rows = Math.ceil(n / perRow);
    // The leads keep one wide pitch: the words between them sit on their line
    const colW = Array.from({ length: perRow }, (_, c) => (name === CENTER ? 210 : Math.max(MIN_COL, ...members.filter((_, i) => i % perRow === c).map(textWidth))));
    const inner = name === CENTER ? 0 : INNER;
    // Room for two captions under every face, and one more row for each caption past that.
    const dy = 129 + CAPTION_STEP * Math.max(0, Math.max(...members.map((m) => m.captions.length)) - 2);
    // The leads' row is as much taller as their portraits are
    const lift = name === CENTER ? 2 * (LEAD_R - PORTRAIT_R) : 0;
    return { name, members, perRow, rows, colW, inner, dy, w: rowWidth(colW, inner, perRow) + 12, h: rows * dy + 44 + lift, x: 0, y: 0 };
}
/** The width of a row of the first `k` columns */
const rowWidth = (colW: number[], inner: number, k: number) => colW.slice(0, k).reduce((t, w) => t + w, 0) + Math.max(0, k - 1) * inner;

const colHeight = (col: Shape[]) => col.reduce((t, sh) => t + sh.h, 0) + Math.max(0, col.length - 1) * GAP;

/**
 * Four regions around the leads instead of a grid of cells: the left and
 * right columns stack their households, the top and bottom bands lay
 * theirs side by side, and the chart takes whatever size that comes to.
 * Three columns, each centred on the canvas's vertical middle: the side
 * columns stack their households; the middle column stacks the top band,
 * the leads and the bottom band, tight against each other — so a tall side
 * column never pushes the bottom band away from the leads. Sets every
 * shape's place, and every member's.
 */
function arrange(centerShape: Shape | undefined, region: Record<Region, Shape[]>, minWidth: number): { width: number; height: number } {
    const bandWidth = (band: Shape[]) => band.reduce((t, sh) => t + sh.w, 0) + Math.max(0, band.length - 1) * GAP;
    const colWidth = (col: Shape[]) => Math.max(0, ...col.map((sh) => sh.w));
    const bandHeight = (band: Shape[]) => Math.max(0, ...band.map((sh) => sh.h));

    const leftW = colWidth(region.left), rightW = colWidth(region.right);
    const centerW = centerShape?.w ?? 0, centerH = centerShape?.h ?? 0;
    const topW = bandWidth(region.top), bottomW = bandWidth(region.bottom);
    const topH = bandHeight(region.top), bottomH = bandHeight(region.bottom);
    const midColW = Math.max(centerW, topW, bottomW);
    const midColH = topH + (topH ? GAP : 0) + centerH + (bottomH ? GAP : 0) + bottomH;
    const leftH = colHeight(region.left), rightH = colHeight(region.right);
    const contentW = leftW + (leftW ? GAP : 0) + midColW + (rightW ? GAP : 0) + rightW;
    const width = Math.max(minWidth, contentW + 2 * PAD);
    const height = Math.round(Math.max(leftH, rightH, midColH, 320) + 2 * PAD);
    const contentLeft = (width - contentW) / 2;

    const placeColumn = (col: Shape[], x0: number, w: number) => {
        let y = (height - colHeight(col)) / 2;
        for (const sh of col) { sh.x = x0 + (w - sh.w) / 2; sh.y = y; y += sh.h + GAP; }
    };
    placeColumn(region.left, contentLeft, leftW);
    placeColumn(region.right, contentLeft + contentW - rightW, rightW);

    const midX = contentLeft + leftW + (leftW ? GAP : 0);
    let y = (height - midColH) / 2;
    let x = midX + (midColW - topW) / 2;
    for (const sh of region.top) { sh.x = x; sh.y = y + (topH - sh.h) / 2; x += sh.w + GAP; }
    y += topH + (topH ? GAP : 0);
    if (centerShape) { centerShape.x = midX + (midColW - centerW) / 2; centerShape.y = y; }
    y += centerH + (bottomH ? GAP : 0);
    x = midX + (midColW - bottomW) / 2;
    for (const sh of region.bottom) { sh.x = x; sh.y = y + (bottomH - sh.h) / 2; x += sh.w + GAP; }

    for (const sh of [...REGIONS.flatMap((r) => region[r]), ...(centerShape ? [centerShape] : [])]) {
        const { members, perRow, rows, colW, inner, dy } = sh;
        // The leads' bigger portraits take half their extra height above, half below
        const lift = sh.name === CENTER ? LEAD_R - PORTRAIT_R : 0;
        const cy = sh.y + 16 + lift + (rows * dy) / 2;
        const full = rowWidth(colW, inner, perRow);
        members.forEach((p, i) => {
            const row = Math.floor(i / perRow), col = i % perRow;
            // A short last row keeps the columns' widths and sits centred under the full ones
            const inRow = Math.min(perRow, members.length - row * perRow);
            const left = sh.x + 6 + (full - rowWidth(colW, inner, inRow)) / 2;
            p.x = left + rowWidth(colW, inner, col) + (col ? inner : 0) + colW[col] / 2;
            p.y = cy + (row - (rows - 1) / 2) * dy;
        });
    }
    return { width, height };
}

/** The households of a list of people, by group, the leads under CENTER — in the people's order */
function householdsOf(people: LaidOutPerson[]): Map<string, LaidOutPerson[]> {
    const groups = new Map<string, LaidOutPerson[]>();
    for (const p of people) {
        const g = p.lead ? CENTER : p.group;
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g)!.push(p);
    }
    return groups;
}

/** Places the leads, every household and every face by the plan; a household the plan does not know goes to the shorter column. */
function placeHouseholds(people: LaidOutPerson[], plan: Plan, minWidth: number, groups = householdsOf(people)): { width: number; height: number; blocks: Block[] } {
    const leads = groups.get(CENTER);
    if (leads) leads.sort((a, b) => plan.leads.indexOf(a.id) - plan.leads.indexOf(b.id));
    const region: Record<Region, Shape[]> = { left: [], right: [], top: [], bottom: [] };
    const placed = new Set<string>();
    for (const r of REGIONS)
        for (const g of plan.regions[r])
            if (groups.has(g)) {
                region[r].push(shapeOf(g, groups.get(g)!, r === "left" || r === "right"));
                placed.add(g);
            }
    for (const [g, members] of groups) {
        if (g === CENTER || placed.has(g)) continue;
        (colHeight(region.left) <= colHeight(region.right) ? region.left : region.right).push(shapeOf(g, members, true));
    }
    const { width, height } = arrange(leads ? shapeOf(CENTER, leads, false) : undefined, region, minWidth);
    const blocks = REGIONS.flatMap((r) => region[r]).map((sh) => ({ name: sh.name, x: sh.x, y: sh.y, w: sh.w, h: sh.h }));
    return { width, height, blocks };
}

type Seg = { x1: number; y1: number; x2: number; y2: number; a: string; b: string; ga: string; gb: string };
const orient = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
/** Whether two segments cross in their interiors */
function crosses(s: Seg, t: Seg): boolean {
    // Most pairs are nowhere near each other: their boxes say so for four comparisons
    if (Math.max(s.x1, s.x2) < Math.min(t.x1, t.x2) || Math.max(t.x1, t.x2) < Math.min(s.x1, s.x2)) return false;
    if (Math.max(s.y1, s.y2) < Math.min(t.y1, t.y2) || Math.max(t.y1, t.y2) < Math.min(s.y1, s.y2)) return false;
    const d1 = orient(s.x1, s.y1, s.x2, s.y2, t.x1, t.y1), d2 = orient(s.x1, s.y1, s.x2, s.y2, t.x2, t.y2);
    const d3 = orient(t.x1, t.y1, t.x2, t.y2, s.x1, s.y1), d4 = orient(t.x1, t.y1, t.x2, t.y2, s.x2, s.y2);
    return d1 * d2 < 0 && d3 * d4 < 0;
}
/** Whether a segment runs through a rectangle (Liang–Barsky clipping), the rectangle as its two corners */
function throughRect(s: Seg, x0: number, y0: number, x1: number, y1: number): boolean {
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
    let t0 = 0, t1 = 1;
    const ps = [-dx, dx, -dy, dy], qs = [s.x1 - x0, x1 - s.x1, s.y1 - y0, y1 - s.y1];
    for (let k = 0; k < 4; k++) {
        const p = ps[k], q = qs[k];
        if (p === 0) {
            if (q < 0) return false;
            continue;
        }
        const t = q / p;
        if (p < 0) {
            if (t > t1) return false;
            if (t > t0) t0 = t;
        } else {
            if (t < t0) return false;
            if (t < t1) t1 = t;
        }
    }
    return t1 > t0;
}

/**
 * What a placement costs the reader, as straight lines between the faces
 * would draw it: their length, the times two cross, the times one runs
 * through a household it has nothing to do with, and the canvas's size (a
 * bigger canvas is a smaller chart once it is fitted to the frame). One
 * crossing weighs as much as 300 units of line, one block run through 400,
 * a tenth more canvas a hundred.
 */
export type LayoutScore = { length: number; crossings: number; throughBlocks: number; width: number; height: number; cost: number };
export function scoreLayout(layout: Pick<Layout, "people" | "blocks" | "width" | "height">, links: Pick<MapLink, "from" | "to">[]): LayoutScore {
    const byId = new Map(layout.people.map((p) => [p.id, p]));
    const groupOf = (p: LaidOutPerson) => (p.lead ? CENTER : p.group);
    const segs: Seg[] = [];
    for (const l of links) {
        const a = byId.get(l.from), b = byId.get(l.to);
        if (a && b) segs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, a: a.id, b: b.id, ga: groupOf(a), gb: groupOf(b) });
    }
    // A block a line only grazes is not one it runs through: ten units in from each edge
    const rects = layout.blocks.map((r) => ({ name: r.name, x0: r.x + 10, y0: r.y + 10, x1: r.x + r.w - 10, y1: r.y + r.h - 10 }));
    let length = 0, crossings = 0, throughBlocks = 0;
    for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        length += Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
        for (let j = i + 1; j < segs.length; j++) {
            const t = segs[j];
            if (s.a === t.a || s.a === t.b || s.b === t.a || s.b === t.b) continue;
            if (crosses(s, t)) crossings++;
        }
        for (const r of rects) if (r.name !== s.ga && r.name !== s.gb && throughRect(s, r.x0, r.y0, r.x1, r.y1)) throughBlocks++;
    }
    const cost = length / 100 + 3 * crossings + 4 * throughBlocks + 10 * Math.max(layout.width / 1600, layout.height / 1000);
    return { length: Math.round(length), crossings, throughBlocks, width: layout.width, height: layout.height, cost };
}

/**
 * The best regions near a start, by local search: move one block anywhere
 * (another region, or another place in its own), or swap two, and take the
 * change that lowers the cost most, until none does. Always in the same
 * order, so a chart is drawn the same way every time. Taking the first
 * change that helped instead was quicker and settled worse: Sunshine
 * through the Rain kept ten lines through other households instead of
 * three. It runs in the reader's browser, so it stops after EVALS
 * placements whatever happens; no chart written so far reaches that, and
 * the slowest (Hospital Playlist 2) takes under 40 ms on a desktop.
 */
const EVALS = 1500;
function improveRegions(start: Regions, cost: (r: Regions) => number): { regions: Regions; cost: number } {
    const clone = (r: Regions): Regions => ({ left: [...r.left], right: [...r.right], top: [...r.top], bottom: [...r.bottom] });
    let best = clone(start), bestCost = cost(best), evals = 1;
    // Every change of a placement, one at a time
    function* changes(r: Regions): Generator<Regions> {
        const names = REGIONS.flatMap((reg) => r[reg]);
        for (const g of names) {
            const from = REGIONS.find((reg) => r[reg].includes(g))!;
            const at = r[from].indexOf(g);
            for (const to of REGIONS) {
                const rest = r[to].filter((h) => h !== g);
                for (let i = 0; i <= rest.length; i++) {
                    if (to === from && i === at) continue;
                    const cand = clone(r);
                    cand[from] = cand[from].filter((h) => h !== g);
                    cand[to] = [...rest.slice(0, i), g, ...rest.slice(i)];
                    yield cand;
                }
            }
        }
        for (let i = 0; i < names.length; i++)
            for (let j = i + 1; j < names.length; j++) {
                const cand = clone(r);
                for (const reg of REGIONS) cand[reg] = cand[reg].map((h) => (h === names[i] ? names[j] : h === names[j] ? names[i] : h));
                yield cand;
            }
    }
    while (evals < EVALS) {
        let next: { regions: Regions; cost: number } | null = null;
        for (const cand of changes(best)) {
            if (evals++ >= EVALS) break;
            const c = cost(cand);
            if (c < (next?.cost ?? bestCost) - 1e-6) next = { regions: cand, cost: c };
        }
        if (!next) break;
        best = next.regions;
        bestCost = next.cost;
    }
    return { regions: best, cost: bestCost };
}

const plans = new Map<string, Plan>();

/**
 * Where the households go, for the whole chart. The file's grid is where it
 * starts — the cell each block was written into, then two corrections the
 * page used to make at every stop (the leads' order, and a block tied
 * mostly to the far lead changing sides) — and the local search then moves
 * blocks while the score (`scoreLayout`) drops, keeping its answer only
 * when it beats the start by 3%: a chart placed well stays as it was
 * written. `mode: "file"` stops before the search, for measuring.
 *
 * It reads every tie but the reveals, and every person: the plan is the
 * same at every stop of the slider, so a block never jumps from one stop to
 * the next, and a hidden tie never moves a block — a household drawn
 * beside the lead it is secretly kin to would give the secret away.
 *
 * Kept by what decides it — who is in which household, which ties join
 * whom, the grid, the leads — not by the chart object: the relationship
 * editor makes a new chart on every keystroke, and rewording a caption
 * should not search the placement again.
 */
export function planOf(map: CharacterMapData, minWidth: number, mode: "best" | "file" = "best"): Plan {
    const key = JSON.stringify([
        minWidth,
        mode,
        map.compact.center ?? map.main,
        map.compact.blocks,
        map.people.map((p) => [p.id, p.group]),
        map.links.filter((l) => !isEvent(l) && !l.reveal).map((l) => [l.from, l.to]),
    ]);
    const cached = plans.get(key);
    if (cached) return cached;

    const center = new Set(map.compact.center ?? defaultCenter(map.main));
    const people: LaidOutPerson[] = map.people.map((p) => ({ ...p, x: 0, y: 0, lead: center.has(p.id), captions: [] }));
    const byId = new Map(people.map((p) => [p.id, p]));
    const links: IndexedLink[] = map.links
        .map((l, index) => ({ l, index }))
        .filter(({ l }) => !isEvent(l) && !l.reveal && byId.has(l.from) && byId.has(l.to));
    writeCaptions(people, links, center);
    const groups = householdsOf(people);

    // The leads, left to right, in the order that brings each side block
    // nearest the leads it is tied to. The block's side is the generator's
    // choice, but it never knew which lead would be drawn on the left: that
    // was only the file's order, and a family on the left of the lead on the
    // right sent all its lines across the chart (38% of a side block's ties
    // went to the far lead). The file's order stands unless another is
    // strictly better.
    let order = groups.get(CENTER) ?? [];
    if (order.length >= 2 && order.length <= 6) {
        const ties: { col: number; lead: string }[] = [];
        for (const { l } of links) {
            const a = byId.get(l.from)!, b = byId.get(l.to)!;
            if (a.lead === b.lead) continue;
            const [member, lead] = a.lead ? [b, a] : [a, b];
            const col = map.compact.blocks[member.group]?.[0];
            if (col === 0 || col === 2) ties.push({ col, lead: lead.id });
        }
        const cost = (o: LaidOutPerson[]) =>
            ties.reduce((sum, t) => {
                const i = o.findIndex((p) => p.id === t.lead);
                return sum + (t.col === 0 ? i : o.length - 1 - i);
            }, 0);
        const orders = (list: LaidOutPerson[]): LaidOutPerson[][] =>
            list.length <= 1 ? [list] : list.flatMap((p, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [p, ...rest]));
        let best = order, bestCost = cost(order);
        for (const o of orders(order)) {
            const c = cost(o);
            if (c < bestCost) [best, bestCost] = [o, c];
        }
        order = best;
    }

    // With three leads or more, a side block tied mostly to a lead between
    // the two ends has no good side: whichever it takes, its lines pass in
    // front of an end lead. It goes to the band above or below the leads
    // instead — at least two such ties and more than half of its own; it
    // keeps its band if it had one, else takes the emptier.
    //
    // A side block tied mostly to the far lead changes sides, once the
    // leads' order has done what it can: two households of one lead's, one
    // on each side, cannot both be fixed by ordering. Only a clear case moves
    // — at least two ties, twice as many to the far half of the leads as to
    // the near one — and only while the two sides stay within two blocks of
    // each other. The strongest cases go first.
    const slots: Record<string, [number, number]> = { ...map.compact.blocks };
    if (order.length >= 2) {
        const pull = new Map<string, { near: number; far: number; mid: number }>();
        for (const { l } of links) {
            const a = byId.get(l.from)!, b = byId.get(l.to)!;
            if (a.lead === b.lead) continue;
            const [member, lead] = a.lead ? [b, a] : [a, b];
            const col = slots[member.group]?.[0];
            if (col !== 0 && col !== 2) continue;
            // Where the lead sits, from -1 (the left end) to 1 (the right end)
            const at = (2 * order.findIndex((p) => p.id === lead.id)) / (order.length - 1) - 1;
            const toward = col === 0 ? -at : at;
            const c = pull.get(member.group) ?? { near: 0, far: 0, mid: 0 };
            // A lead between the ends is neither side's
            if (Math.abs(at) < 1) c.mid++;
            else if (toward > 0) c.near++;
            else c.far++;
            pull.set(member.group, c);
        }
        for (const [g, c] of pull) {
            if (c.mid < 2 || 2 * c.mid <= c.near + c.far + c.mid) continue;
            const row = slots[g][1];
            const inBand = (r: number) => Object.entries(slots).filter(([h, sl]) => sl[0] === 1 && sl[1] === r && groups.has(h)).length;
            slots[g] = [1, row === 0 || row === 2 ? row : inBand(0) <= inBand(2) ? 0 : 2];
            pull.delete(g);
        }
        const count = (col: number) => Object.entries(slots).filter(([g, sl]) => sl[0] === col && groups.has(g)).length;
        const movers = [...pull.entries()]
            .filter(([, c]) => c.far >= 2 && c.far >= 2 * c.near)
            .sort((x, y) => y[1].far - y[1].near - (x[1].far - x[1].near));
        for (const [g] of movers) {
            const [col, row] = slots[g];
            const to = 2 - col;
            if (Math.abs(count(to) + 1 - (count(col) - 1)) > 2) continue;
            slots[g] = [to, row];
        }
    }

    // The grid read as regions: a side column stacks its cells top to
    // bottom, a band lays its own left to right, and a block with no cell
    // goes to whichever column is shorter.
    const start: Regions = { left: [], right: [], top: [], bottom: [] };
    const columnHeight = (names: string[]) => colHeight(names.map((g) => shapeOf(g, groups.get(g)!, true)));
    const ordered = [...groups.keys()].filter((g) => g !== CENTER).sort((a, b) => {
        const sa = slots[a] ?? [9, 9], sb = slots[b] ?? [9, 9];
        return sa[1] - sb[1] || sa[0] - sb[0];
    });
    for (const g of ordered) {
        const slot = slots[g];
        if (slot && slot[0] === 0) start.left.push(g);
        else if (slot && slot[0] === 2) start.right.push(g);
        else if (slot && slot[1] === 0) start.top.push(g);
        else if (slot && slot[1] === 2) start.bottom.push(g);
        else (columnHeight(start.left) <= columnHeight(start.right) ? start.left : start.right).push(g);
    }
    let plan: Plan = { leads: order.map((p) => p.id), regions: start };

    if (mode === "best" && ordered.length >= 2) {
        const leads = plan.leads;
        const tieLinks = links.map(({ l }) => l);
        const cost = (regions: Regions) => {
            const placed = placeHouseholds(people, { leads, regions }, minWidth, groups);
            return scoreLayout({ people, ...placed }, tieLinks).cost;
        };
        const startCost = cost(start);
        const found = improveRegions(start, cost);
        if (found.cost < 0.97 * startCost) plan = { leads, regions: found.regions };
    }

    // A handful is plenty: one chart, its views, and the editor's last few states
    if (plans.size >= 24) plans.delete(plans.keys().next().value!);
    plans.set(key, plan);
    return plan;
}

/**
 * The chart: the leads in the middle, households in blocks to their left and
 * right, above and below, straight links between them. No simulation — a
 * chart that is read, not explored, and that draws the same way every time.
 * The canvas takes the size the households need; a wide one scrolls.
 *
 * A link between a lead and someone else is not written on the line; it
 * becomes a caption under that someone ("mother · Ae Sun"). Only lead↔lead
 * and outer↔outer links keep a label on the line. That is what keeps the
 * middle of the chart — where a dozen links converge — free of text.
 */
export function layoutCompact(map: CharacterMapData, opts: LayoutOptions): Layout {
    const keep = new Set(opts.everyone ? map.people.map((p) => p.id) : map.compact.people);
    const center = new Set(map.compact.center ?? defaultCenter(map.main));

    const people: LaidOutPerson[] = map.people
        .filter((p) => keep.has(p.id) && ((opts.ghosts ?? true) || p.inCast) && !(opts.hidePerson?.(p.id) ?? false))
        .map((p) => ({ ...p, x: 0, y: 0, lead: center.has(p.id), captions: [] }));
    const byId = new Map(people.map((p) => [p.id, p]));

    // Moments are never lines: the chart draws what lasts, and a rescue in
    // episode 3 is read in the panel of the pair, not hung between two faces.
    const links = map.links
        .map((l, index) => ({ l, index }))
        .filter(({ l }) => !isEvent(l))
        .filter(({ l }) => byId.has(l.from) && byId.has(l.to) && !(opts.hideLink?.(l) ?? false))
        .filter(({ l }) => !opts.types || opts.types.has(l.type))
        // A link that is both a reveal and inferred is a reveal first: the
        // spoiler gate decides it alone, or a reader who opened the reveals
        // would still be missing one, and one who opened the inferred links
        // could not see it at all when the reveals had nothing else to count.
        .filter(({ l }) => (opts.inferred ?? false) || !l.inferred || l.reveal);

    writeCaptions(people, links, center);
    const onLine = (l: MapLink) => center.has(l.from) && center.has(l.to);

    const { width, height, blocks } = placeHouseholds(people, planOf(map, opts.width, opts.plan), opts.width);

    // Several links between one pair fan out as arcs.
    const pairCount = new Map<string, number>();
    const pairIdx = new Map<number, number>();
    for (const { l, index } of links) {
        const k = [l.from, l.to].sort().join("|");
        pairIdx.set(index, pairCount.get(k) ?? 0);
        pairCount.set(k, (pairCount.get(k) ?? 0) + 1);
    }

    // How far above the row a lead↔lead link rises when a third lead sits
    // between its ends: enough for its line and its word to clear that face.
    const OVER = LEAD_R + 28;
    // How close a line that is not a lead's own may pass to a lead's face
    const CLEAR = LEAD_R + 26;

    const laid: LaidOutLink[] = links.map(({ l, index }) => {
        const a = byId.get(l.from)!, b = byId.get(l.to)!;
        const k = [l.from, l.to].sort().join("|");
        const n = pairCount.get(k)!, i = pairIdx.get(index)!;
        // Bent as seen from the pair's first face, whichever end the link is
        // written from: measured along each link's own direction, one written
        // A→B and one B→A took the same side and their arcs lay on each other.
        const bend = n > 1 ? (i - (n - 1) / 2) * 34 * (l.from < l.to ? 1 : -1) : 0;
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
        // A link between two faces of one row runs straight through every
        // face between them — three leads in a row, or, on the full chart, a
        // father two seats left of the lead his daughter sits beside. That
        // one arcs over the row instead, and its word sits at the apex.
        const over = people.some((p) => p !== a && p !== b && Math.abs(p.y - a.y) < 1 && Math.abs(p.y - b.y) < 1 && (p.x - a.x) * (p.x - b.x) < 0);
        let cx = (a.x + b.x) / 2 + (-dy / len) * bend * 2;
        let cy = (a.y + b.y) / 2 + (dx / len) * bend * 2 - (over ? OVER * 2 : 0);
        // A line that is not a lead's own runs round the leads instead of
        // through them: where it passes closer than CLEAR to a lead's face,
        // its bend is pushed away from that face until it clears. The leads'
        // row is where the story is read, and a support role's line crossing
        // it read as one more tie of theirs.
        if (!over) {
            for (let pass = 0; pass < 3; pass++) {
                let worst: { p: LaidOutPerson; d: number; t: number } | null = null;
                for (const p of people) {
                    if (!p.lead || p === a || p === b) continue;
                    for (let t = 0.1; t <= 0.9; t += 0.05) {
                        const u = 1 - t;
                        const x = u * u * a.x + 2 * u * t * cx + t * t * b.x, y = u * u * a.y + 2 * u * t * cy + t * t * b.y;
                        const d = Math.hypot(p.x - x, p.y - y);
                        if (d < CLEAR && (!worst || d < worst.d)) worst = { p, d, t };
                    }
                }
                if (!worst) break;
                // away from the face, across the line's own direction
                const nx = -dy / len, ny = dx / len;
                const side = Math.sign((worst.p.x - (a.x + b.x) / 2) * nx + (worst.p.y - (a.y + b.y) / 2) * ny) || 1;
                const move = Math.min((CLEAR - worst.d + 4) / (2 * worst.t * (1 - worst.t)), CLEAR * 3);
                cx -= side * nx * move;
                cy -= side * ny * move;
            }
        }
        // The word sits at the line's middle: a straight line's midpoint, or an
        // arc's apex — between two faces on the compact chart, that is the one
        // spot with no face under it.
        const lx = (a.x + 2 * cx + b.x) / 4, ly = (a.y + 2 * cy + b.y) / 4;
        return { ...l, index, x1: a.x, y1: a.y, x2: b.x, y2: b.y, cx, cy, lx, ly, onLine: onLine(l) };
    });

    return { width, height, people, links: laid, blocks };
}

/**
 * The link's line, from face centre to face centre — or, with `trimEnd`,
 * stopping that far short of the second face, on the curve itself. An arrow
 * hung on the end of a curve cannot be pushed back by the marker's own
 * offset: that moves it along the tangent, which leaves the curve, so the
 * arrow of a bent link floated beside its line. Cutting the curve where it
 * crosses the ring puts the arrow's tip on the line and pointing along it.
 */
export function linkPath(l: LaidOutLink, trimEnd = 0): string {
    const straight = Math.abs(l.cx - (l.x1 + l.x2) / 2) < 0.01 && Math.abs(l.cy - (l.y1 + l.y2) / 2) < 0.01;
    if (straight) {
        const len = Math.hypot(l.x2 - l.x1, l.y2 - l.y1);
        const k = len > trimEnd ? (len - trimEnd) / len : 0;
        return `M${l.x1},${l.y1}L${l.x1 + (l.x2 - l.x1) * k},${l.y1 + (l.y2 - l.y1) * k}`;
    }
    if (trimEnd <= 0) return `M${l.x1},${l.y1}Q${l.cx},${l.cy} ${l.x2},${l.y2}`;
    // The t where the curve is `trimEnd` from its end, by halving: the
    // distance only grows walking back from the end along a single bend.
    const at = (t: number) => {
        const u = 1 - t;
        return [u * u * l.x1 + 2 * u * t * l.cx + t * t * l.x2, u * u * l.y1 + 2 * u * t * l.cy + t * t * l.y2];
    };
    let lo = 0, hi = 1;
    for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        const [x, y] = at(mid);
        if (Math.hypot(l.x2 - x, l.y2 - y) > trimEnd) lo = mid;
        else hi = mid;
    }
    // The first part of the curve, cut at t: same start, control pulled in, end on the curve
    const [ex, ey] = at(lo);
    const qx = l.x1 + (l.cx - l.x1) * lo, qy = l.y1 + (l.cy - l.y1) * lo;
    return `M${l.x1},${l.y1}Q${qx},${qy} ${ex},${ey}`;
}
