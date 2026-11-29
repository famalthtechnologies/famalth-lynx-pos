"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const aiService = require('../services/ai.service');
async function resolveOutletIdAsync(req) {
    const bodyOutletId = Number(req?.body?.outletId ?? req?.body?.outlet_id);
    if (!isNaN(bodyOutletId) && bodyOutletId > 0) {
        return bodyOutletId;
    }
    const headerOutletId = Number(req?.headers?.['x-outlet-id'] ?? req?.headers?.['outlet_id'] ?? req?.headers?.['outlet-id']);
    if (!isNaN(headerOutletId) && headerOutletId > 0) {
        return headerOutletId;
    }
    const queryOutletId = Number(req?.query?.outlet_id ?? req?.query?.outletId);
    if (!isNaN(queryOutletId) && queryOutletId > 0) {
        return queryOutletId;
    }
    const rawCode = req?.body?.outletCode ?? req?.body?.outlet_code ??
        req?.headers?.['x-outlet-code'] ?? req?.headers?.['outlet_code'] ??
        req?.query?.outlet_code;
    if (rawCode && req?.propertyDb) {
        try {
            const cleanCode = String(rawCode).trim();
            const outRes = await req.propertyDb.query(`
                SELECT id FROM outlets WHERE outlet_code = :cleanCode OR outlet_name ILIKE :cleanCode LIMIT 1
            `, {
                replacements: { cleanCode },
                type: req.propertyDb.QueryTypes.SELECT
            });
            if (outRes && outRes.length > 0 && outRes[0].id) {
                return Number(outRes[0].id);
            }
        }
        catch (_) { }
    }
    const userOutletId = Number(req?.user?.outlet_id ?? req?.user?.outletId ?? req?.user?.property_id ?? req?.user?.propertyId);
    if (!isNaN(userOutletId) && userOutletId > 0) {
        return userOutletId;
    }
    return 1;
}
async function loadOutletAiConfig(propertyDb, outletId) {
    try {
        const model = propertyDb?.models?.outlet_settings;
        if (!model)
            return {};
        const row = await model.findOne({ where: { outlet_id: outletId } });
        const s = row?.settings || {};
        return {
            aiApiKey: (s.ai_api_key || '').toString().trim(),
            aiProvider: (s.ai_provider || 'gemini').toString().trim(),
            aiModelName: (s.ai_model_name || '').toString().trim(),
            aiBaseUrl: (s.ai_base_url || '').toString().trim()
        };
    }
    catch (_) {
        return {};
    }
}
exports.getAiSettings = async (req, res) => {
    try {
        const outletId = await resolveOutletIdAsync(req);
        const cfg = await loadOutletAiConfig(req.propertyDb, outletId);
        return res.json({
            success: true,
            data: {
                has_key: Boolean(cfg.aiApiKey || process.env.GEMINI_API_KEY),
                ai_provider: cfg.aiProvider || 'gemini',
                ai_model_name: cfg.aiModelName || 'gemini-2.5-flash',
                ai_base_url: cfg.aiBaseUrl || 'https://generativelanguage.googleapis.com'
            }
        });
    }
    catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};
exports.saveAiSettings = async (req, res) => {
    try {
        const outletId = await resolveOutletIdAsync(req);
        const { ai_api_key, aiApiKey, ai_provider, aiProvider, ai_model_name, aiModelName, ai_base_url, aiBaseUrl } = req.body || {};
        const model = req.propertyDb?.models?.outlet_settings;
        if (!model) {
            return res.status(500).json({ success: false, message: 'outlet_settings model unavailable' });
        }
        const [row] = await model.findOrCreate({
            where: { outlet_id: outletId },
            defaults: { outlet_id: outletId, settings: {}, meta_data: {} }
        });
        const prev = row.settings && typeof row.settings === 'object' ? { ...row.settings } : {};
        const nextKey = (ai_api_key ?? aiApiKey ?? '').toString().trim();
        if (nextKey)
            prev.ai_api_key = nextKey;
        const nextProvider = (ai_provider ?? aiProvider ?? '').toString().trim();
        if (nextProvider)
            prev.ai_provider = nextProvider;
        const nextModel = (ai_model_name ?? aiModelName ?? '').toString().trim();
        if (nextModel)
            prev.ai_model_name = nextModel;
        const nextUrl = (ai_base_url ?? aiBaseUrl ?? '').toString().trim();
        if (nextUrl)
            prev.ai_base_url = nextUrl;
        await row.update({ settings: prev });
        return res.json({ success: true, has_key: Boolean(prev.ai_api_key), message: 'AI settings saved to database' });
    }
    catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};
exports.chatWithLynxAssist = async (req, res) => {
    try {
        const { message, history, aiProvider, aiModelName, aiBaseUrl, aiApiKey, maxRows, imageBase64, image_base64 } = req.body;
        const effectiveMsg = (message && typeof message === 'string' && message.trim().length > 0)
            ? message.trim()
            : (imageBase64 || image_base64 ? 'Extract invoice items from image' : '');
        if (!effectiveMsg) {
            return res.status(400).json({
                success: false,
                message: 'User message or image is required.'
            });
        }
        const outletId = await resolveOutletIdAsync(req);
        const dbCfg = await loadOutletAiConfig(req.propertyDb, outletId);
        const aiConfig = {
            aiProvider: aiProvider || dbCfg.aiProvider,
            aiModelName: aiModelName || dbCfg.aiModelName,
            aiBaseUrl: aiBaseUrl || dbCfg.aiBaseUrl,
            aiApiKey: (aiApiKey && String(aiApiKey).trim()) || dbCfg.aiApiKey,
            maxRows,
            imageBase64: imageBase64 || image_base64
        };
        const result = await aiService.processLynxAssist(effectiveMsg, [], aiConfig, req.propertyDb, outletId);
        return res.json({
            success: true,
            data: result
        });
    }
    catch (error) {
        console.error('[LYNX ASSIST CONTROLLER ERROR]:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to process LYNX Assist message.'
        });
    }
};
exports.handleVoiceCommand = async (req, res) => {
    try {
        const { transcript, history, aiProvider, aiModelName, aiBaseUrl, aiApiKey, maxRows } = req.body;
        if (!transcript || typeof transcript !== 'string' || transcript.trim().length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Speech transcript is required.'
            });
        }
        const outletId = await resolveOutletIdAsync(req);
        const dbCfg = await loadOutletAiConfig(req.propertyDb, outletId);
        const aiConfig = {
            aiProvider: aiProvider || dbCfg.aiProvider,
            aiModelName: aiModelName || dbCfg.aiModelName,
            aiBaseUrl: aiBaseUrl || dbCfg.aiBaseUrl,
            aiApiKey: (aiApiKey && String(aiApiKey).trim()) || dbCfg.aiApiKey,
            maxRows
        };
        const result = await aiService.processLynxAssist(transcript, [], aiConfig, req.propertyDb, outletId);
        return res.json({
            success: true,
            isVoice: true,
            transcript,
            data: result
        });
    }
    catch (error) {
        console.error('[LYNX ASSIST VOICE CONTROLLER ERROR]:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to process voice command.'
        });
    }
};
module.exports = exports;
exports.default = exports;
