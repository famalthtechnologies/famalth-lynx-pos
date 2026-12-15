"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.diningOrderNetworkError = diningOrderNetworkError;
const node_net_1 = require("node:net");
const proxyAddress = require('proxy-addr');
function diningOrderNetworkError(req, outletId) {
    try {
        const networks = JSON.parse(process.env.DINING_ORDER_NETWORKS || '{}')[String(outletId)];
        if (!Array.isArray(networks) || networks.length === 0) {
            return 'Table ordering is unavailable for this outlet. Please ask a staff member to take your order.';
        }
        const allowed = proxyAddress.compile(networks);
        const proxies = (process.env.DINING_TRUSTED_PROXIES || '').split(',').map(value => value.trim()).filter(Boolean);
        const isTrustedProxy = proxyAddress.compile(proxies);
        const address = proxyAddress(req, isTrustedProxy);
        if ((0, node_net_1.isIP)(address) && !isTrustedProxy(address) && allowed(address)) {
            return null;
        }
    }
    catch {
        return 'The restaurant network could not be verified. Please ask a staff member to take your order.';
    }
    return 'Connect to the restaurant guest Wi-Fi, then try placing your order again.';
}
