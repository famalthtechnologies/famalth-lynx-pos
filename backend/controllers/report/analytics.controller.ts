const analyticsService = require('../../services/analytics.service');

function resolveOutletId(req: any) {
    const outletId = Number(req.user?.outlet_id);
    if (!Number.isSafeInteger(outletId) || outletId <= 0) {
        throw new Error('An authenticated outlet is required.');
    }
    return outletId;
}

exports.getRfmSegments = async (req: any, res: any) => {
    try {
        const outletId = resolveOutletId(req);
        const data = await analyticsService.getRfmSegments(req.propertyDb, outletId);
        return res.json({ success: true, data });
    } catch (error: any) {
        console.error('[ANALYTICS] rfm-segments failed:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Failed to load RFM segments'
        });
    }
};

exports.getSalesTrend = async (req: any, res: any) => {
    try {
        const outletId = resolveOutletId(req);
        const data = await analyticsService.getSalesTrend(req.propertyDb, outletId);
        return res.json({ success: true, data });
    } catch (error: any) {
        console.error('[ANALYTICS] sales-trend failed:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Failed to load sales trend'
        });
    }
};

exports.getMarketBasket = async (req: any, res: any) => {
    try {
        const outletId = resolveOutletId(req);
        const data = await analyticsService.getMarketBasket(req.propertyDb, outletId);
        return res.json({ success: true, data });
    } catch (error: any) {
        console.error('[ANALYTICS] market-basket failed:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Failed to load market basket analytics'
        });
    }
};

exports.getTopCustomerItems = async (req: any, res: any) => {
    try {
        const outletId = resolveOutletId(req);
        const data = await analyticsService.getTopCustomerItems(req.propertyDb, outletId);
        return res.json({ success: true, data });
    } catch (error: any) {
        console.error('[ANALYTICS] top-customer-items failed:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Failed to load top customer item analytics'
        });
    }
};

// ---------------- TEXT-TO-QUERY AI ANALYTICS ENGINE (Phase 3) ----------------

const crypto = require('crypto');
const aiService = require('../../services/ai.service');
const pdfService = require('../../services/analyticsReportPdf.service');

// Memory cache Map for full dataset exports (10 min TTL)
const queryCache = new Map();

function setCachedData(key: string, data: any, ttlSeconds = 600) {
    queryCache.set(key, {
        data,
        expiresAt: Date.now() + (ttlSeconds * 1000)
    });
}

function getCachedData(key: string, req: any) {
    const entry = queryCache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
        queryCache.delete(key);
        return null;
    }
    return entry.data.outletId === resolveOutletId(req) && entry.data.db === req.propertyDb
        ? entry.data : null;
}

exports.executeNaturalLanguageQuery = async (req: any, res: any) => {
    try {
        const { question, aiProvider, aiModelName, aiBaseUrl, aiApiKey } = req.body;
        const outletId = resolveOutletId(req);

        if (!question || String(question).trim() === '') {
            return res.status(400).json({ success: false, message: 'Question prompt is required' });
        }

        const aiConfig = { aiProvider, aiModelName, aiBaseUrl, aiApiKey };

        // Only execute predefined reports. Model output cannot supply SQL.
        const prompt = String(question).trim();
        const reports = [
            { pattern: /market basket|bought together|item pair/i, name: 'Market basket', load: analyticsService.getMarketBasket },
            { pattern: /top customer items|customer purchases/i, name: 'Top customer items', load: analyticsService.getTopCustomerItems },
            { pattern: /rfm|customer segment|loyalty segment/i, name: 'Customer segments', load: analyticsService.getRfmSegments },
            { pattern: /sales|revenue|turnover|trend/i, name: 'Sales trend', load: analyticsService.getSalesTrend },
        ];
        const report = reports.find(candidate => candidate.pattern.test(prompt));
        if (!report) {
            return res.status(400).json({
                success: false,
                message: 'Choose a report on sales trends, customer segments, market basket, or top customer items.',
            });
        }
        const data = await report.load(req.propertyDb, outletId);
        const results = Array.isArray(data) ? data : (data?.rows ?? data?.trend ?? [data]);
        // 3. Narrative analysis summary on top 100 rows
        const sampleRows = results.slice(0, 100);
        const summaryText = await aiService.analyzeDatasetSummary(question, JSON.stringify(sampleRows), aiConfig);

        // 4. Cache full result
        const cacheId = crypto.randomUUID();
        setCachedData(cacheId, {
            results,
            outletId,
            db: req.propertyDb,
            summaryText,
            question
        });

        res.json({
            success: true,
            cacheId,
            summaryText,
            sampleRows,
            totalRows: results.length,
            query: report.name
        });

    } catch (error: any) {
        console.error('[AI ANALYTICS ENGINE CRASH]:', error.message);
        res.status(500).json({ success: false, error: error.message });
    }
};

exports.exportQueryCsv = async (req: any, res: any) => {
    try {
        const cacheId = req.query.cacheId;
        const cached = getCachedData(cacheId, req);

        if (!cached || !cached.results) {
            return res.status(404).send('Cache expired or invalid report session.');
        }

        const data = cached.results;
        if (data.length === 0) {
            return res.status(200).send('No data records available');
        }

        const keys = Object.keys(data[0]);
        const csvRows = [];
        csvRows.push(keys.join(',')); // headers

        for (const row of data) {
            const values = keys.map(k => {
                const val = row[k] != null ? String(row[k]) : '';
                // Escape double quotes and commas
                const escaped = val.replace(/"/g, '""');
                return `"${escaped}"`;
            });
            csvRows.push(values.join(','));
        }

        const csvContent = csvRows.join('\n');
        
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename="ai_analytics_report.csv"');
        res.status(200).send(csvContent);

    } catch (error: any) {
        console.error('[CSV EXPORT ERROR]:', error.message);
        res.status(500).send('Failed to compile CSV file');
    }
};

exports.exportQueryPdf = async (req: any, res: any) => {
    try {
        const cacheId = req.query.cacheId;
        const cached = getCachedData(cacheId, req);

        if (!cached || !cached.results) {
            return res.status(404).send('Cache expired or invalid report session.');
        }

        const pdfBuffer = await pdfService.generateAnalyticsReportPdf(
            cached.summaryText || 'AI summary analysis dataset report.',
            cached.results
        );

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'attachment; filename="ai_analytics_report.pdf"');
        res.setHeader('Content-Length', pdfBuffer.length);
        
        res.end(pdfBuffer);

    } catch (error: any) {
        console.error('[PDF REPORT ERROR]:', error.message);
        res.status(500).send('Failed to compile PDF document');
    }
};


module.exports = exports;
export default exports;
