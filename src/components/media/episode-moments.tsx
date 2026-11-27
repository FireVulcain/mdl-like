import Image from "next/image";
import Link from "next/link";
import { getCharacterMap, watchState } from "@/lib/character-map-store";
import { isEvent, portrait, TYPE_CLASS, type MapLink, type MapPerson } from "@/lib/character-map";

/**
 * What the relationship chart knows about one episode, on that episode's
 * page: the moments it dates there (a kiss, a betrayal, a reveal) and the
 * ties that begin with it ("the couple", from episode 21). The chart's
 * recaps decide the episodes a stop covers — a Dramabeans recap of episodes
 * 11-12 dates its moments 11, and both pages show them, under "Episodes
 * 11–12" — so a chart read without recaps, which dates nothing, shows
 * nothing here.
 *
 * The page is the episode itself, but a reader who has not reached it yet
 * gets the list folded, behind a line they choose to open: the moments are
 * the episode's plot, told in one sentence each.
 */
export async function EpisodeMoments({ id, mdlSlug, episode }: { id: string; mdlSlug: string; episode: number }) {
    const map = await getCharacterMap(mdlSlug);
    const range = map?.recaps?.ranges?.find(([a, b]) => a <= episode && episode <= b);
    if (!map || !range) return null;
    const [from, to] = range;
    const within = (l: MapLink) => l.since != null && l.since >= from && l.since <= to;

    const moments = map.links.filter((l) => isEvent(l) && within(l));
    // Ties read from the recaps only: the cast list's "her mother" is dated
    // episode 1 too, and is no news on the first episode's page
    const begins = map.links.filter((l) => !isEvent(l) && within(l) && /ep\.?\s*\d/i.test(l.source ?? ""));
    if (moments.length === 0 && begins.length === 0) return null;

    const byId = new Map(map.people.map((p) => [p.id, p]));
    const { completed, progress } = await watchState(id, 1);
    const seen = completed || (progress ?? 0) >= episode;
    const span = from === to ? `Episode ${from}` : `Episodes ${from}–${to}`;

    const body = (
        <div className="space-y-5">
            {moments.length > 0 && (
                <ul className="space-y-3">
                    {moments.map((l, i) => (
                        <Row key={`m${i}`} link={l} a={byId.get(l.from)} b={byId.get(l.to)} text={l.label} />
                    ))}
                </ul>
            )}
            {begins.length > 0 && (
                <div className="space-y-2.5">
                    <h3 className="text-[13px] font-medium text-fg-dim">From here on</h3>
                    <ul className="space-y-3">
                        {begins.map((l, i) => (
                            <Row key={`t${i}`} link={l} a={byId.get(l.from)} b={byId.get(l.to)} text={l.short} />
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );

    return (
        <section className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <div className="flex items-baseline gap-2">
                    <h2 className="font-display text-lg font-semibold text-fg">In this episode</h2>
                    {from !== to && <span className="text-sm text-fg-dim">{span}</span>}
                </div>
                <Link href={`/media/${id}/relationships`} className="text-sm text-sky-400 hover:text-sky-300 transition-colors">
                    Open the map →
                </Link>
            </div>
            <div className="rounded-lg bg-box p-4">
                {seen ? (
                    body
                ) : (
                    <details className="group">
                        <summary className="cursor-pointer list-none text-sm text-fg-muted hover:text-fg transition-colors">
                            {moments.length + begins.length} {moments.length + begins.length === 1 ? "thing happens" : "things happen"} between the characters here — you have not reached this episode.{" "}
                            <span className="text-sky-400 group-open:hidden">Show</span>
                        </summary>
                        <div className="pt-4">{body}</div>
                    </details>
                )}
            </div>
        </section>
    );
}

/** One moment or tie: the two faces, their names, the words, in the tie's colour by its dot */
function Row({ link, a, b, text }: { link: MapLink; a?: MapPerson; b?: MapPerson; text: string }) {
    if (!a || !b) return null;
    return (
        <li className="flex items-start gap-3">
            <div className="flex shrink-0 -space-x-2 pt-0.5">
                <Face person={a} />
                <Face person={b} />
            </div>
            <div className="min-w-0 text-sm leading-relaxed">
                <div className="flex items-center gap-1.5 text-xs text-fg-muted">
                    <span className={`inline-block h-1.5 w-1.5 rounded-full bg-current ${TYPE_CLASS[link.type]}`} />
                    <span>
                        {a.name.split(" / ")[0]} · {b.name.split(" / ")[0]}
                    </span>
                </div>
                <p className="text-fg-soft">{text.charAt(0).toUpperCase() + text.slice(1)}</p>
            </div>
        </li>
    );
}

function Face({ person }: { person: MapPerson }) {
    const src = portrait(person);
    return (
        <span className="relative block size-8 overflow-hidden rounded-full bg-surface-3 ring-2 ring-box">
            {src && <Image unoptimized src={src} alt={person.name} fill sizes="32px" className="object-cover" />}
        </span>
    );
}
