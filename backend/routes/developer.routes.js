"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const router = express_1.default.Router();
const auth = require('../middlewares/auth.middleware');
const developerController = require('../controllers/developer.controller');
const mcpController = require('../controllers/mcp.controller');
// GET /api/v1/developer/ecosystem/info
router.get('/ecosystem/info', developerController.getEcosystemInfo);
// Webhook routes
router.get('/webhooks', auth, developerController.getWebhooks);
router.post('/webhooks', auth, developerController.registerWebhook);
router.delete('/webhooks/:id', auth, developerController.deleteWebhook);
router.post('/webhooks/:id/test', auth, developerController.testWebhook);
// API Keys routes (both /api-keys and /apikeys supported to prevent 404s)
router.get('/api-keys', auth, developerController.getApiKeys);
router.post('/api-keys', auth, developerController.generateApiKey);
router.delete('/api-keys/:id', auth, developerController.deleteApiKey);
router.get('/apikeys', auth, developerController.getApiKeys);
router.post('/apikeys', auth, developerController.generateApiKey);
router.delete('/apikeys/:id', auth, developerController.deleteApiKey);
// OAuth 2.0 RFC 6749 Authorization Code & Client Credentials Endpoints
router.get('/oauth/authorize', developerController.authorizeOAuth);
router.post('/oauth/authorize', developerController.authorizeOAuth);
router.post('/oauth/token', developerController.issueOAuthToken);
// RFC 8414 Authorization Server Metadata (OpenAI ChatGPT & MCP Discovery)
router.get('/.well-known/oauth-authorization-server', developerController.getOAuthMetadata);
router.get('/.well-known/openid-configuration', developerController.getOAuthMetadata);
router.get('/mcp/.well-known/oauth-authorization-server', developerController.getOAuthMetadata);
// =========================================================================
// Model Context Protocol (MCP) & AI Gateway Routes (ChatGPT, Gemini, Claude)
// =========================================================================
// MCP Configuration, Tools Metadata & Diagnostics
router.get('/mcp/config', mcpController.getMcpConfig);
router.get('/mcp/tools', mcpController.getMcpTools);
// ChatGPT OpenAPI 3.0 Spec & Gemini Function Calling Spec
router.get('/mcp/chatgpt-openapi.json', mcpController.getChatGptSpec);
router.get('/mcp/gemini-tools.json', mcpController.getGeminiSpec);
// Standard MCP Protocol Transports
router.post('/mcp', mcpController.handleJsonRpc); // JSON-RPC 2.0 over HTTP
router.get('/mcp/sse', mcpController.handleSse); // Remote MCP Server-Sent Events stream
router.post('/mcp/messages', mcpController.handleMessages); // MCP SSE Messages endpoint
// Fallback & Alias for user endpoints like /mcp/chat
router.all('/mcp/chat', (req, res) => {
    if (req.method === 'GET') {
        return mcpController.handleSse(req, res);
    }
    return mcpController.handleJsonRpc(req, res);
});
// Direct Tool Execution & ChatGPT Action Endpoints
router.post('/mcp/tools/execute', mcpController.executeToolDirect);
router.post('/mcp/tools/analyze-sales', mcpController.toolAnalyzeSales);
router.post('/mcp/tools/create-order-bill', mcpController.toolCreateOrderBill);
router.post('/mcp/tools/inventory-status', mcpController.toolInventoryStatus);
router.post('/mcp/tools/stock-balance-report', mcpController.toolStockBalanceReport);
router.get('/mcp/tools/stock-balance-report', mcpController.toolStockBalanceReport);
router.post('/mcp/tools/monthly-stock-closing-report', mcpController.toolMonthlyStockClosingReport);
router.get('/mcp/tools/monthly-stock-closing-report', mcpController.toolMonthlyStockClosingReport);
router.post('/mcp/tools/search-products', mcpController.toolSearchProducts);
module.exports = router;
exports.default = router;
