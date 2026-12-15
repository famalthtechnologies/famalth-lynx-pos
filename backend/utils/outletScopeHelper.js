"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getLinkedOutletIds = getLinkedOutletIds;
exports.resolveOutletScope = resolveOutletScope;
// Included for callers that expect a list of outlets. An outlet session owns one ID.
async function getLinkedOutletIds(req, sessionOutletId) {
    const id = Number(sessionOutletId);
    return Number.isSafeInteger(id) && id > 0 ? [id] : [];
}
async function resolveOutletScope(req, queryOutletId) {
    const sessionOutletId = Number(req.user?.outlet_id || 0);
    const isAll = (queryOutletId === 'ALL' ||
        queryOutletId === 'all' ||
        queryOutletId === '-1' ||
        queryOutletId === -1 ||
        queryOutletId === 'true');
    const outletIds = await getLinkedOutletIds(req, sessionOutletId);
    if (!outletIds.length)
        throw new Error('An authenticated outlet is required.');
    return {
        isAll,
        targetOutletId: sessionOutletId,
        outlet_id: sessionOutletId,
        outletWhere: { outlet_id: sessionOutletId },
        outletIds
    };
}
exports.default = {
    resolveOutletScope,
    getLinkedOutletIds
};
