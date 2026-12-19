"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveServerPort = resolveServerPort;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
function validPort(value) {
    if (typeof value !== 'string' || !/^\d+$/.test(value.trim()))
        return undefined;
    const port = Number(value);
    return port > 0 && port <= 65535 ? port : undefined;
}
function resolveServerPort(dataDirectory, env = process.env) {
    const envPort = validPort(env.PORT);
    if (envPort && (env.RENDER || env.IS_CLOUD === 'true' || env.CLOUD_MODE === 'true')) {
        return envPort;
    }
    const portFile = node_path_1.default.join(dataDirectory, 'server_port.txt');
    if (node_fs_1.default.existsSync(portFile)) {
        const installedPort = validPort(node_fs_1.default.readFileSync(portFile, 'utf8'));
        if (installedPort === undefined)
            throw new Error('Invalid API port in server_port.txt.');
        return installedPort;
    }
    if (envPort !== undefined)
        return envPort;
    try {
        const { baseUrl } = JSON.parse(node_fs_1.default.readFileSync(node_path_1.default.join(dataDirectory, 'server_config.json'), 'utf8'));
        const { hostname, port } = new URL(baseUrl);
        if (['localhost', '127.0.0.1', '0.0.0.0', '[::1]'].includes(hostname)) {
            return validPort(port) ?? 3000;
        }
    }
    catch (_) { }
    return 3000;
}
