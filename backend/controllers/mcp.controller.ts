import { randomUUID } from 'crypto';
/**
 * FAMALTH LYNX - MCP & AI Gateway Controller
 * Handles JSON-RPC 2.0, SSE Transport, ChatGPT OpenAPI specs, and Gemini Tool calls
 * with strict particular outlet & linked outlet cluster security.
 */

const mcpService = require('../services/mcp.service');
const defaultDb = require('../db/models');

function getDb(req: any) {
    return req.propertyDb || defaultDb;
}

export interface McpOutletContext {
    primaryOutletId: number;
    primaryOutletName: string;
    isMaster: boolean;
    allowedOutletIds: number[];
    linkedOutlets: { id: number; code: string; name: string; role: string }[];
    authMethod: string;
    keyName?: string;
}

/**
 * Resolves caller identity, primary outlet ID, and the authorized linked outlets cluster.
 * Ensures an AI model can ONLY access its designated outlet and linked branches, NEVER all outlets.
 */
export async function resolveMcpOutletContext(db: any, req: any): Promise<McpOutletContext> {
    const rawDb = db?.query ? db : defaultDb;
    let outletId: number;
    let authMethod: string;
    let keyName: string | undefined;
    const apiKey = req.headers?.['x-api-key'] || req.query?.api_key;
    if (apiKey) {
        const [[key]] = await rawDb.query(
            'SELECT outlet_id, key_name FROM developer_api_keys WHERE api_key = $1 AND is_active = TRUE',
            { bind: [String(apiKey).trim()] },
        );
        if (!key) throw new Error('Valid MCP credentials are required.');
        outletId = Number(key.outlet_id);
        keyName = key.key_name;
        authMethod = 'API_KEY';
    } else {
        const authorization = req.headers?.authorization;
        if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) {
            throw new Error('Valid MCP credentials are required.');
        }
        const decoded = require('../utils/jwt.util').verify(authorization.slice(7).trim());
        if (decoded.type === 'authorization_code' || decoded.is_control_plane ||
            decoded.customer_id || decoded.driver_id || decoded.supplier_id || decoded.rider_id) {
            throw new Error('Valid MCP credentials are required.');
        }
        outletId = Number(decoded.outlet_id || decoded.outletId);
        authMethod = 'BEARER_TOKEN';
    }
    if (!Number.isSafeInteger(outletId) || outletId <= 0) {
        throw new Error('MCP credentials must be assigned to an outlet.');
    }
    const [[outlet]] = await rawDb.query(
        'SELECT id, outlet_code, outlet_name, is_master, outlet_role FROM outlets WHERE id = $1 AND is_active = TRUE',
        { bind: [outletId] },
    );
    if (!outlet) throw new Error('The MCP outlet is unavailable.');
    return {
        primaryOutletId: outletId,
        primaryOutletName: outlet.outlet_name,
        isMaster: Boolean(outlet.is_master),
        allowedOutletIds: [outletId],
        linkedOutlets: [{ id: outletId, code: outlet.outlet_code, name: outlet.outlet_name, role: outlet.outlet_role }],
        authMethod,
        keyName,
    };
}

function getBaseUrl(req: any) {
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    const host = req.headers['x-forwarded-host'] || req.headers['host'] || 'localhost:3000';
    return `${proto}://${host}`;
}

/**
 * POST /api/v1/developer/mcp
 * Standard MCP JSON-RPC 2.0 endpoint (initialize, tools/list, tools/call, etc.)
 */
export const handleJsonRpc = async (req: any, res: any) => {
    try {
        const db = getDb(req);
        const outletContext = await resolveMcpOutletContext(db, req);
        const response = await mcpService.handleJsonRpc(db, outletContext, req.body);
        if (response === null || response === undefined) {
            return res.status(204).send();
        }
        return res.json(response);
    } catch (err: any) {
        console.error('[MCP JSON-RPC ERROR]:', err.message);
        return res.status(500).json({
            jsonrpc: '2.0',
            id: req.body?.id || null,
            error: {
                code: -32603,
                message: `Internal server error: ${err.message}`
            }
        });
    }
};

/**
 * GET /api/v1/developer/mcp/sse
 * MCP Server-Sent Events (SSE) Transport for remote MCP clients
 */
const sseClients = new Map<string, { response: any; outletId: number }>();

export const handleSse = async (req: any, res: any) => {
    let outletId: number;
    try {
        outletId = (await resolveMcpOutletContext(getDb(req), req)).primaryOutletId;
    } catch {
        return res.status(401).json({ success: false, message: 'Valid MCP credentials are required.' });
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.flushHeaders?.();

    const sessionId = randomUUID();
    sseClients.set(sessionId, { response: res, outletId });

    const baseUrl = getBaseUrl(req);
    res.write(`event: endpoint\ndata: ${baseUrl}/api/v1/developer/mcp/messages?sessionId=${sessionId}\n\n`);

    req.on('close', () => {
        sseClients.delete(sessionId);
    });
};

/**
 * POST /api/v1/developer/mcp/messages
 * Post endpoint for SSE session messages
 */
export const handleMessages = async (req: any, res: any) => {
    const sessionId = req.query.sessionId as string;
    const clientRes = sseClients.get(sessionId);

    const db = getDb(req);

    try {
        const outletContext = await resolveMcpOutletContext(db, req);
        if (!clientRes || clientRes.outletId !== outletContext.primaryOutletId) {
            return res.status(404).json({ success: false, message: 'MCP session unavailable.' });
        }
        const response = await mcpService.handleJsonRpc(db, outletContext, req.body);
        if (clientRes && response !== null && response !== undefined) {
            clientRes.response.write(`event: message\ndata: ${JSON.stringify(response)}\n\n`);
        }
        return res.status(202).json({ success: true, delivered: Boolean(clientRes) });
    } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
    }
};

/**
 * GET /api/v1/developer/mcp/tools
 * List all available AI MCP tools
 */
export const getMcpTools = (req: any, res: any) => {
    return res.json({
        success: true,
        count: mcpService.MCP_TOOLS.length,
        tools: mcpService.MCP_TOOLS,
        resources: mcpService.MCP_RESOURCES,
        prompts: mcpService.MCP_PROMPTS
    });
};

/**
 * POST /api/v1/developer/mcp/tools/execute
 * Direct tool execution endpoint (used by ChatGPT Actions, Gemini scripts, or UI tester)
 */
export const executeToolDirect = async (req: any, res: any) => {
    try {
        const db = getDb(req);
        const outletContext = await resolveMcpOutletContext(db, req);
        const { tool, arguments: args = {} } = req.body;

        if (!tool) {
            return res.status(400).json({
                success: false,
                message: "Missing 'tool' parameter in request body."
            });
        }

        const result = await mcpService.executeTool(db, outletContext, tool, args);
        return res.json({
            success: true,
            tool,
            outletContext: {
                primaryOutletId: outletContext.primaryOutletId,
                primaryOutletName: outletContext.primaryOutletName,
                allowedOutletIds: outletContext.allowedOutletIds,
                securityPolicy: 'SINGLE_AUTHENTICATED_OUTLET'
            },
            result
        });
    } catch (err: any) {
        console.error('[MCP EXECUTE TOOL ERROR]:', err.message);
        return res.status(500).json({
            success: false,
            message: err.message
        });
    }
};

/**
 * Dedicated individual endpoints for ChatGPT OpenAPI Action mappings
 */
export const toolAnalyzeSales = async (req: any, res: any) => {
    try {
        const db = getDb(req);
        const outletContext = await resolveMcpOutletContext(db, req);
        const result = await mcpService.toolAnalyzeSales(db, outletContext, req.body || {});
        return res.json({ success: true, data: result });
    } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
    }
};

export const toolCreateOrderBill = async (req: any, res: any) => {
    try {
        const db = getDb(req);
        const outletContext = await resolveMcpOutletContext(db, req);
        const result = await mcpService.toolCreateOrderBill(db, outletContext, req.body || {});
        return res.status(201).json({ success: true, data: result });
    } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
    }
};

export const toolInventoryStatus = async (req: any, res: any) => {
    try {
        const db = getDb(req);
        const outletContext = await resolveMcpOutletContext(db, req);
        const result = await mcpService.toolGetInventoryStatus(db, outletContext, req.body || {});
        return res.json({ success: true, data: result });
    } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
    }
};

export const toolStockBalanceReport = async (req: any, res: any) => {
    try {
        const db = getDb(req);
        const outletContext = await resolveMcpOutletContext(db, req);
        const result = await mcpService.toolGetStockBalanceReport(db, outletContext, req.body || req.query || {});
        return res.json({ success: true, data: result });
    } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
    }
};

export const toolMonthlyStockClosingReport = async (req: any, res: any) => {
    try {
        const db = getDb(req);
        const outletContext = await resolveMcpOutletContext(db, req);
        const result = await mcpService.toolGetMonthlyStockClosingReport(db, outletContext, req.body || req.query || {});
        return res.json({ success: true, data: result });
    } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
    }
};

export const toolSearchProducts = async (req: any, res: any) => {
    try {
        const db = getDb(req);
        const outletContext = await resolveMcpOutletContext(db, req);
        const result = await mcpService.toolSearchProducts(db, outletContext, req.body || {});
        return res.json({ success: true, data: result });
    } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
    }
};

/**
 * GET /api/v1/developer/mcp/chatgpt-openapi.json
 * Dynamic OpenAPI 3.0.1 spec for direct import in ChatGPT Custom GPT Action
 */
export const getChatGptSpec = (req: any, res: any) => {
    const baseUrl = getBaseUrl(req);
    const spec = mcpService.getChatGptOpenApiSpec(baseUrl);
    return res.json(spec);
};

/**
 * GET /api/v1/developer/mcp/gemini-tools.json
 * Ready-to-use function declarations spec for Google Gemini API
 */
export const getGeminiSpec = (req: any, res: any) => {
    const spec = mcpService.getGeminiToolsSpec();
    return res.json(spec);
};

/**
 * GET /api/v1/developer/mcp/config
 * Returns all connection details, ready configurations, and active outlet security context
 */
export const getMcpConfig = async (req: any, res: any) => {
    const baseUrl = getBaseUrl(req);
    const db = getDb(req);
    let outletContext: McpOutletContext;
    try {
        outletContext = await resolveMcpOutletContext(db, req);
    } catch {
        return res.status(401).json({ success: false, message: 'Valid MCP credentials are required.' });
    }

    return res.json({
        success: true,
        data: {
            serverName: 'FAMALTH LYNX Model Context Protocol (MCP) Server',
            version: '2.0.0-ENTERPRISE',
            status: 'ONLINE',
            securityPolicy: 'SINGLE_AUTHENTICATED_OUTLET',
            activeOutlet: {
                primaryId: outletContext.primaryOutletId,
                primaryName: outletContext.primaryOutletName,
                isMaster: outletContext.isMaster,
                allowedOutletIds: outletContext.allowedOutletIds,
                linkedOutlets: outletContext.linkedOutlets
            },
            endpoints: {
                mcpJsonRpc: `${baseUrl}/api/v1/developer/mcp`,
                mcpSse: `${baseUrl}/api/v1/developer/mcp/sse`,
                mcpMessages: `${baseUrl}/api/v1/developer/mcp/messages`,
                toolExecute: `${baseUrl}/api/v1/developer/mcp/tools/execute`,
                chatGptOpenApiSpec: `${baseUrl}/api/v1/developer/mcp/chatgpt-openapi.json`,
                geminiToolsSpec: `${baseUrl}/api/v1/developer/mcp/gemini-tools.json`,
            },
            claudeConfig: mcpService.getClaudeConfigSnippet(baseUrl, 'YOUR_API_KEY_HERE'),
            toolsCount: mcpService.MCP_TOOLS.length,
            tools: mcpService.MCP_TOOLS,
            prompts: mcpService.MCP_PROMPTS
        }
    });
};

module.exports = {
    resolveMcpOutletContext,
    handleJsonRpc,
    handleSse,
    handleMessages,
    getMcpTools,
    executeToolDirect,
    toolAnalyzeSales,
    toolCreateOrderBill,
    toolInventoryStatus,
    toolStockBalanceReport,
    toolMonthlyStockClosingReport,
    toolSearchProducts,
    getChatGptSpec,
    getGeminiSpec,
    getMcpConfig
};

export default module.exports;
