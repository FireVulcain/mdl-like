"use server";

import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/session";
import { isRunning, kickDiscovery, type DiscoveryData } from "@/lib/discovery";

export type { DiscoveryBucket, DiscoveryData, DiscoveryItem } from "@/lib/discovery";

export type DiscoveryState = {
    data: DiscoveryData | null;
    computedAt: string | null;
    running: boolean;
};

/**
 * The last snapshot, minus anything dismissed since it was taken. Never waits
 * on MDL: a missing or day-old snapshot starts a run in the background and the
 * page shows what it has meanwhile.
 */
export async function getDiscovery(): Promise<DiscoveryState> {
    const userId = await getCurrentUserId();
    const started = await kickDiscovery(userId);
    const [snapshot, dismissals] = await Promise.all([
        prisma.discoverySnapshot.findUnique({ where: { userId } }),
        prisma.discoveryDismissal.findMany({ where: { userId }, select: { mdlId: true } }),
    ]);
    const dismissed = new Set(dismissals.map((d) => d.mdlId));
    const raw = (snapshot?.dataJson as unknown as DiscoveryData | null) ?? null;
    // Dismissals are applied here rather than written into the snapshot, so
    // Undo only has to delete the row.
    const data = raw && {
        ...raw,
        missed: raw.missed.filter((i) => !dismissed.has(i.mdlId)),
        airing: raw.airing.filter((i) => !dismissed.has(i.mdlId)),
        upcoming: raw.upcoming.filter((i) => !dismissed.has(i.mdlId)),
    };
    return {
        data,
        computedAt: snapshot?.computedAt?.toISOString() ?? null,
        running: started || isRunning(snapshot),
    };
}

export async function refreshDiscovery(): Promise<{ started: boolean }> {
    const userId = await getCurrentUserId();
    return { started: await kickDiscovery(userId, true) };
}

export async function dismissDiscovery(mdlId: string, slug: string, title: string | null) {
    const userId = await getCurrentUserId();
    await prisma.discoveryDismissal.upsert({
        where: { userId_mdlId: { userId, mdlId } },
        create: { userId, mdlId, slug, title },
        update: {},
    });
    return { success: true };
}

export async function undoDismissDiscovery(mdlId: string) {
    const userId = await getCurrentUserId();
    await prisma.discoveryDismissal.deleteMany({ where: { userId, mdlId } });
    return { success: true };
}
