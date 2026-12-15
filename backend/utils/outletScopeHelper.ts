// Included for callers that expect a list of outlets. An outlet session owns one ID.
export async function getLinkedOutletIds(req: any, sessionOutletId: any): Promise<number[]> {
    const id = Number(sessionOutletId);
    return Number.isSafeInteger(id) && id > 0 ? [id] : [];
}

export async function resolveOutletScope(req: any, queryOutletId?: any) {
    const sessionOutletId = Number(req.user?.outlet_id || 0);

    const isAll = (
        queryOutletId === 'ALL' ||
        queryOutletId === 'all' ||
        queryOutletId === '-1' ||
        queryOutletId === -1 ||
        queryOutletId === 'true'
    );

    const outletIds = await getLinkedOutletIds(req, sessionOutletId);
    if (!outletIds.length) throw new Error('An authenticated outlet is required.');
    return {
        isAll,
        targetOutletId: sessionOutletId,
        outlet_id: sessionOutletId,
        outletWhere: { outlet_id: sessionOutletId },
        outletIds
    };
}

export default {
    resolveOutletScope,
    getLinkedOutletIds
};
