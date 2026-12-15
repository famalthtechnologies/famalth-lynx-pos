import { loadCurrency } from '../utils/currency';
/**
 * FAMALTH LYNX - Model Context Protocol (MCP) & AI Gateway Service
 * 
 * Strict Multi-Tenant Security Policy:
 * AI Models (ChatGPT, Gemini, Claude, Cursor) are strictly restricted to:
 * 1. Their particular assigned outlet, OR
 * 2. Authorized linked outlets (master outlet + child branches cluster).
 * Access to 'ALL' outlets or unauthorized tenant outlets is strictly blocked.
 */

const defaultDb = require('../db/models');
const {
    MCP_ERP_TOOL_DEFINITIONS,
    toolGetOutletProfile,
    toolGetAccountingReports,
    toolCreatePurchaseOrder,
    toolApprovePurchaseOrder,
    toolCreateTableOrder,
    toolCreateSupplier,
    toolCreateCustomer,
    toolGetAttendance,
    toolCreateEmployee,
    toolCreateMasterRecord,
    toolListMasterRecords,
    toolUpdateMasterRecord,
    toolManageLoyaltyProgram,
    toolManagePaymentMethods,
    toolManageLuckyDrawCampaign,
    toolManageBankAndCapital,
    toolRecordFinanceEntry,
    toolGetPartyLedgers,
    toolManagePricingAndPromos,
    toolCreateTaxGroup,
    toolCreateOutletBackup,
    toolManagePlugins,
    toolCreateSubscription,
    toolManageSalesSchemes,
    toolCreateReceiving,
    toolCreateStockDispatch,
    toolCreateMaterialRequisition,
    toolCreateDepartmentReturn,
    toolCreateDamageEntry,
    toolCreateVendorReturn,
    toolListSupplierBills,
    toolPaySupplierBill
} = require('./mcpErpTools.service');

export interface McpOutletScope {
    primaryOutletId: number;
    primaryOutletName?: string;
    isMaster?: boolean;
    allowedOutletIds: number[];
    linkedOutlets?: { id: number; code?: string; name: string; role?: string }[];
}

export function normalizeOutletScope(ctxOrId: any): McpOutletScope {
    const context = typeof ctxOrId === 'object' && ctxOrId ? ctxOrId : null;
    const outletId = Number(context ? context.primaryOutletId : ctxOrId);
    if (!Number.isSafeInteger(outletId) || outletId <= 0) {
        throw new Error('An authenticated MCP outlet is required.');
    }
    return {
        primaryOutletId: outletId,
        primaryOutletName: context?.primaryOutletName || `Outlet #${outletId}`,
        isMaster: Boolean(context?.isMaster),
        allowedOutletIds: [outletId],
        linkedOutlets: (context?.linkedOutlets || []).filter(outlet => Number(outlet.id) === outletId),
    };
}

export interface McpToolDefinition {
    name: string;
    description: string;
    inputSchema: {
        type: string;
        properties: Record<string, any>;
        required?: string[];
    };
}

export const MCP_TOOLS: McpToolDefinition[] = [
    {
        name: 'analyze_sales',
        description: 'Analyzes store sales revenue, order volumes, average order value, payment method breakdowns, peak selling hours, and top-performing products. Strictly isolated to your assigned outlet or linked branch cluster.',
        inputSchema: {
            type: 'object',
            properties: {
                timeframe: {
                    type: 'string',
                    enum: ['today', 'yesterday', 'this_week', 'last_7_days', 'this_month', 'last_month', 'custom'],
                    description: "Time range for analysis. Defaults to 'today'."
                },
                startDate: {
                    type: 'string',
                    description: "Start date in 'YYYY-MM-DD' format (required if timeframe is 'custom')"
                },
                endDate: {
                    type: 'string',
                    description: "End date in 'YYYY-MM-DD' format (required if timeframe is 'custom')"
                },
                groupBy: {
                    type: 'string',
                    enum: ['day', 'payment_mode', 'hourly', 'top_items'],
                    description: "Optional grouping dimension for granular breakdown"
                },
                outletId: {
                    type: 'number',
                    description: 'Specific outlet ID to analyze (must be your assigned outlet or one of your linked branches)'
                }
            }
        }
    },
    {
        name: 'create_order_bill',
        description: 'Creates and issues a live sales order / billing invoice in the POS system for your assigned outlet or linked branch. Matches catalog products, calculates item totals and discounts, records the transaction, updates inventory stock, and returns the official bill number and formatted receipt text.',
        inputSchema: {
            type: 'object',
            properties: {
                customerName: {
                    type: 'string',
                    description: "Customer full name (e.g. 'John Doe' or 'Walk-in Customer')"
                },
                customerPhone: {
                    type: 'string',
                    description: "Customer mobile number for SMS/WhatsApp receipt"
                },
                paymentMode: {
                    type: 'string',
                    enum: ['CASH', 'UPI', 'CARD', 'CREDIT', 'SPLIT'],
                    description: "Payment mode used for the bill. Default is 'CASH'."
                },
                items: {
                    type: 'array',
                    description: 'List of products/items to include in this bill',
                    items: {
                        type: 'object',
                        properties: {
                            name: {
                                type: 'string',
                                description: 'Product name or search keyword (e.g. Milk 1L, Cappuccino, Basmati Rice)'
                            },
                            quantity: {
                                type: 'number',
                                description: 'Quantity to purchase (must be greater than 0)'
                            },
                            unitPrice: {
                                type: 'number',
                                description: 'Unit selling price (optional; if omitted or 0, system fetches catalog price)'
                            },
                            itemCode: {
                                type: 'string',
                                description: 'Product item code or SKU (optional)'
                            },
                            barcode: {
                                type: 'string',
                                description: 'Product barcode (optional)'
                            },
                            discount: {
                                type: 'number',
                                description: 'Discount amount for this line item (optional)'
                            }
                        },
                        required: ['name', 'quantity']
                    }
                },
                discountAmount: {
                    type: 'number',
                    description: 'Overall flat bill discount amount (optional)'
                },
                notes: {
                    type: 'string',
                    description: "Special order remarks or AI billing note (e.g. 'Order generated via ChatGPT / Gemini Assistant')"
                },
                outletId: {
                    type: 'number',
                    description: 'Target Outlet ID (defaults to assigned primary outlet; must belong to your linked cluster)'
                }
            },
            required: ['items']
        }
    },
    {
        name: 'get_inventory_status',
        description: 'Queries store inventory for your designated outlet or linked cluster to check stock balances, identify low-stock items requiring reorder, out-of-stock items, and calculate inventory valuation.',
        inputSchema: {
            type: 'object',
            properties: {
                filter: {
                    type: 'string',
                    enum: ['all', 'low_stock', 'out_of_stock', 'negative'],
                    description: "Filter items: 'all', 'low_stock' (0 < stock <= threshold), 'out_of_stock' (stock <= 0, includes negative), or 'negative' (stock < 0)"
                },
                threshold: {
                    type: 'number',
                    description: 'Threshold quantity for low stock warning. Default is 10.'
                },
                search: {
                    type: 'string',
                    description: 'Optional filter by item name, SKU, or category'
                },
                limit: {
                    type: 'number',
                    description: 'Maximum items to return (default 50, max 200)'
                },
                outletId: {
                    type: 'number',
                    description: 'Filter by specific linked outlet ID'
                }
            }
        }
    },
    {
        name: 'get_monthly_stock_closing_report',
        description: 'Queries the Monthly Stock Closing Report (monthly_stock_closings table) — auto-closing any pending completed months first. Returns opening_qty, total_in, total_out, closing_qty (including negative balances), and closing_value per item for a given monthKey or the latest closed month.',
        inputSchema: {
            type: 'object',
            properties: {
                monthKey: {
                    type: 'string',
                    description: "Optional month in YYYY-MM format (e.g. '2026-11'). Omit for the latest closed month, or pass 'ALL' for all closed months."
                },
                filter: {
                    type: 'string',
                    enum: ['all', 'negative', 'zero', 'positive'],
                    description: "Optional closing_qty filter: 'all' (default), 'negative' (< 0), 'zero' (== 0), or 'positive' (> 0)"
                },
                search: {
                    type: 'string',
                    description: 'Optional search by item code, item name, or brand'
                },
                limit: {
                    type: 'number',
                    description: 'Maximum rows to return (default 200, max 1000)'
                },
                outletId: {
                    type: 'number',
                    description: 'Filter by specific linked outlet ID'
                }
            }
        }
    },
    {
        name: 'get_stock_balance_report',
        description: 'Full Stock Balance Report matching the ERP Stock Balance UI: returns opening balance, total qty in, total qty out, live current stock (including negative balances), reorder level, buy rate, selling price, and stock valuation per item.',
        inputSchema: {
            type: 'object',
            properties: {
                filter: {
                    type: 'string',
                    enum: ['all', 'negative', 'out_of_stock', 'low_stock', 'in_stock'],
                    description: "Filter items: 'all' (default), 'negative' (stock < 0), 'out_of_stock' (stock <= 0), 'low_stock' (0 < stock <= reorder_level), or 'in_stock' (stock > 0)"
                },
                search: {
                    type: 'string',
                    description: 'Optional filter by item name, item code, barcode, brand, or category'
                },
                category: {
                    type: 'string',
                    description: 'Optional filter by item_group / category'
                },
                brand: {
                    type: 'string',
                    description: 'Optional filter by brand'
                },
                limit: {
                    type: 'number',
                    description: 'Maximum rows to return (default 200, max 1000)'
                },
                outletId: {
                    type: 'number',
                    description: 'Filter by specific linked outlet ID'
                }
            }
        }
    },
    {
        name: 'get_monthly_stock_closing_report',
        description: 'Queries the Monthly Stock Closing Report (monthly_stock_closings table) — auto-closing any pending completed months first. Returns opening_qty, total_in, total_out, closing_qty (including negative balances), and closing_value per item for a given monthKey or the latest closed month.',
        inputSchema: {
            type: 'object',
            properties: {
                monthKey: {
                    type: 'string',
                    description: "Optional month in YYYY-MM format (e.g. '2026-11'). Omit for the latest closed month, or pass 'ALL' for all closed months."
                },
                filter: {
                    type: 'string',
                    enum: ['all', 'negative', 'zero', 'positive'],
                    description: "Optional closing_qty filter: 'all' (default), 'negative' (< 0), 'zero' (== 0), or 'positive' (> 0)"
                },
                search: {
                    type: 'string',
                    description: 'Optional search by item code, item name, or brand'
                },
                limit: {
                    type: 'number',
                    description: 'Maximum rows to return (default 200, max 1000)'
                },
                outletId: {
                    type: 'number',
                    description: 'Filter by specific linked outlet ID'
                }
            }
        }
    },
    {
        name: 'search_products',
        description: 'Searches product catalog of your assigned outlet and linked branches by name, barcode, SKU or category to verify pricing, unit of measure, and live stock levels before billing or answering customer queries.',
        inputSchema: {
            type: 'object',
            properties: {
                query: {
                    type: 'string',
                    description: 'Product name, barcode, code or category keyword'
                },
                limit: {
                    type: 'number',
                    description: 'Maximum results to return (default 20)'
                },
                outletId: {
                    type: 'number',
                    description: 'Filter by specific linked outlet ID'
                }
            },
            required: ['query']
        }
    },
    {
        name: 'get_order_details',
        description: 'Retrieves complete invoice details for a specific order by bill number or order ID within your authorized outlet cluster, including itemized lines, discounts, taxes, and customer details.',
        inputSchema: {
            type: 'object',
            properties: {
                billNumber: {
                    type: 'string',
                    description: "The sale bill/invoice number (e.g. 'BILL_1234' or 'INV-001')"
                },
                orderId: {
                    type: 'number',
                    description: 'The internal numeric order ID'
                }
            }
        }
    },
    {
        name: 'get_customer_insights',
        description: 'Fetches customer relationship metrics including total orders, lifetime expenditure, average order value, recent visits, and outstanding credit balance strictly within your authorized outlet cluster.',
        inputSchema: {
            type: 'object',
            properties: {
                phone: {
                    type: 'string',
                    description: 'Customer mobile phone number'
                },
                name: {
                    type: 'string',
                    description: 'Customer name (if phone number is unknown)'
                }
            }
        }
    },
    ...MCP_ERP_TOOL_DEFINITIONS
];

export const MCP_RESOURCES = [
    {
        uri: 'inventory://catalog',
        name: 'Product Catalog Summary',
        description: 'Real-time overview of active catalog products, prices, and available stock units for authorized outlets.',
        mimeType: 'application/json'
    },
    {
        uri: 'reports://daily_summary',
        name: "Today's Sales & Cashflow Snapshot",
        description: 'Live executive snapshot of today revenue, order count, and payment method totals for authorized outlets.',
        mimeType: 'application/json'
    }
];

export const MCP_PROMPTS = [
    {
        name: 'retail_analyst',
        description: 'Role instruction for business intelligence, sales analysis, revenue trends, and inventory health auditing for assigned outlets.',
        arguments: [
            {
                name: 'timeframe',
                description: 'Timeframe to analyze (e.g. today, this_week, this_month)',
                required: false
            }
        ]
    },
    {
        name: 'pos_cashier',
        description: 'Role instruction for an automated POS cashier: checks stock, verifies item rates, builds order carts, and creates finalized sales bills for assigned outlets.',
        arguments: []
    }
];

/**
 * Helper to resolve database handle
 */
function resolveDb(dbOrReq: any) {
    if (!dbOrReq) return defaultDb;
    if (dbOrReq.query) return dbOrReq;
    if (dbOrReq.propertyDb && dbOrReq.propertyDb.query) return dbOrReq.propertyDb;
    return defaultDb;
}

/**
 * 1. Tool Implementation: analyze_sales
 * Strictly restricted to authorized outlet cluster.
 */
export async function toolAnalyzeSales(db: any, outletContext: any, args: any = {}) {
    const rawDb = resolveDb(db);
    const scope = normalizeOutletScope(outletContext);
    const timeframe = args.timeframe || 'today';
    const groupBy = args.groupBy || 'payment_mode';

    // Strict outlet scoping: never allow unrestricted or unauthorized queries
    let effectiveOutletIds: number[] = [];
    if (args.outletId !== undefined && args.outletId !== null && args.outletId !== '') {
        const requestedId = Number(args.outletId);
        if (!scope.allowedOutletIds.includes(requestedId)) {
            throw new Error(
                `Security Access Denied: You requested sales data for Outlet #${requestedId}, but your credentials only grant access to your designated outlet and linked cluster: [${scope.allowedOutletIds.join(', ')}].`
            );
        }
        effectiveOutletIds = [requestedId];
    } else {
        effectiveOutletIds = scope.allowedOutletIds;
    }

    const outletFilter = `AND outlet_id IN (${effectiveOutletIds.join(',')})`;
    const currency = await loadCurrency(rawDb, effectiveOutletIds.length === 1 ? effectiveOutletIds[0] : scope.primaryOutletId);

    let dateCondition = `sale_date >= CURRENT_DATE`;
    let periodName = "Today";

    if (timeframe === 'yesterday') {
        dateCondition = `sale_date >= CURRENT_DATE - INTERVAL '1 day' AND sale_date < CURRENT_DATE`;
        periodName = "Yesterday";
    } else if (timeframe === 'this_week' || timeframe === 'last_7_days') {
        dateCondition = `sale_date >= CURRENT_DATE - INTERVAL '7 days'`;
        periodName = "Past 7 Days";
    } else if (timeframe === 'this_month') {
        dateCondition = `sale_date >= DATE_TRUNC('month', CURRENT_DATE)`;
        periodName = "This Month";
    } else if (timeframe === 'last_month') {
        dateCondition = `sale_date >= DATE_TRUNC('month', CURRENT_DATE - INTERVAL '1 month') AND sale_date < DATE_TRUNC('month', CURRENT_DATE)`;
        periodName = "Last Month";
    } else if (timeframe === 'custom' && args.startDate) {
        const start = args.startDate;
        const end = args.endDate || args.startDate;
        dateCondition = `sale_date >= '${start} 00:00:00' AND sale_date <= '${end} 23:59:59'`;
        periodName = `${start} to ${end}`;
    }

    // Overall summary query
    const summarySql = `
        SELECT 
            COUNT(*) as total_orders,
            COALESCE(SUM(net_amount), 0) as total_revenue,
            COALESCE(SUM(sub_total), 0) as gross_subtotal,
            COALESCE(SUM(total_discount), 0) as total_discounts,
            COALESCE(AVG(net_amount), 0) as avg_order_value,
            COALESCE(SUM(total_qty), 0) as total_units_sold
        FROM sales_headers
        WHERE ${dateCondition} ${outletFilter} AND (is_deleted IS NULL OR is_deleted = FALSE)
    `;

    // Payment modes query
    const paymentSql = `
        SELECT 
            COALESCE(payment_mode, 'UNSPECIFIED') as mode,
            COUNT(*) as order_count,
            COALESCE(SUM(net_amount), 0) as total_amount
        FROM sales_headers
        WHERE ${dateCondition} ${outletFilter} AND (is_deleted IS NULL OR is_deleted = FALSE)
        GROUP BY payment_mode
        ORDER BY total_amount DESC
    `;

    // Top selling items query
    const topItemsSql = `
        SELECT 
            si.item_name,
            COALESCE(si.item_code, '') as item_code,
            COALESCE(SUM(si.qty), 0) as total_qty,
            COALESCE(SUM(si.net_amount), 0) as total_amount
        FROM sales_items si
        JOIN sales_headers sh ON si.sale_id = sh.id
        WHERE ${dateCondition.replace(/sale_date/g, 'sh.sale_date')} 
          ${outletFilter.replace(/outlet_id/g, 'sh.outlet_id')}
          AND (sh.is_deleted IS NULL OR sh.is_deleted = FALSE)
        GROUP BY si.item_name, si.item_code
        ORDER BY total_qty DESC
        LIMIT 5
    `;

    let summaryRow: any = {};
    let paymentRows: any[] = [];
    let topItemsRows: any[] = [];

    if (rawDb) {
        try {
            const sRes = await rawDb.query(summarySql);
            summaryRow = sRes[0]?.[0] || {};
            const pRes = await rawDb.query(paymentSql);
            paymentRows = pRes[0] || [];
            const tRes = await rawDb.query(topItemsSql);
            topItemsRows = tRes[0] || [];
        } catch (dbErr: any) {
            console.error('[MCP ANALYZE SALES DB ERROR]:', dbErr.message);
        }
    }

    const totalOrders = Number(summaryRow.total_orders || 0);
    const totalRevenue = Number(summaryRow.total_revenue || 0);
    const totalDiscounts = Number(summaryRow.total_discounts || 0);
    const avgOrderValue = Math.round(Number(summaryRow.avg_order_value || 0) * 100) / 100;
    const totalUnits = Number(summaryRow.total_units_sold || 0);

    const paymentBreakdown = paymentRows.map((p: any) => ({
        mode: p.mode,
        count: Number(p.order_count || 0),
        amount: Number(p.total_amount || 0),
        percent: totalRevenue > 0 ? Math.round((Number(p.total_amount || 0) / totalRevenue) * 100) : 0
    }));

    const topItems = topItemsRows.map((it: any) => ({
        name: it.item_name,
        code: it.item_code,
        quantity: Number(it.total_qty || 0),
        revenue: Number(it.total_amount || 0)
    }));

    const scopeLabel = effectiveOutletIds.length === 1
        ? `Outlet #${effectiveOutletIds[0]}`
        : `Linked Cluster [${effectiveOutletIds.map(id => `#${id}`).join(', ')}]`;

    const topItemSummary = topItems.length > 0
        ? topItems.map((i, idx) => `${idx + 1}. ${i.name} (${i.quantity} units, ${currency.format(i.revenue)})`).join('\n')
        : 'No line item details recorded for this period.';

    const paymentSummary = paymentBreakdown.length > 0
        ? paymentBreakdown.map(p => `• ${p.mode}: ${currency.format(p.amount)} (${p.percent}%, ${p.count} bills)`).join('\n')
        : 'No payments recorded.';

    const narrative = `📊 SALES REPORT [${periodName.toUpperCase()} - ${scopeLabel}]
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
• Total Revenue: ${currency.format(totalRevenue)}
• Total Orders: ${totalOrders}
• Average Bill Value: ${currency.format(avgOrderValue)}
• Total Units Sold: ${totalUnits}
• Total Discounts Given: ${currency.format(totalDiscounts)}
• Scoped Outlets: ${scopeLabel}

💳 PAYMENT BREAKDOWN:
${paymentSummary}

🏆 TOP PERFORMING ITEMS:
${topItemSummary}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`;

    return {
        period: periodName,
        timeframe,
        scopedOutlets: effectiveOutletIds,
        isMultiOutletCluster: effectiveOutletIds.length > 1,
        totalRevenue,
        totalOrders,
        averageOrderValue: avgOrderValue,
        totalUnitsSold: totalUnits,
        totalDiscounts,
        paymentBreakdown,
        topItems,
        narrative
    };
}

/**
 * 2. Tool Implementation: create_order_bill
 * Strictly creates bill on authorized target outlet only.
 */
export async function toolCreateOrderBill(db: any, outletContext: any, args: any = {}) {
    const rawDb = resolveDb(db);
    const scope = normalizeOutletScope(outletContext);

    // Validate target outlet against authorized linked outlets
    let targetOutlet = scope.primaryOutletId;
    if (args.outletId !== undefined && args.outletId !== null && args.outletId !== '') {
        const requestedId = Number(args.outletId);
        if (!scope.allowedOutletIds.includes(requestedId)) {
            throw new Error(
                `Security Access Denied: Cannot create bill for Outlet #${requestedId}. Your credentials are strictly limited to your designated outlet and linked cluster: [${scope.allowedOutletIds.join(', ')}].`
            );
        }
        targetOutlet = requestedId;
    }

    const customerName = (args.customerName || 'Walk-in Customer').trim();
    const customerPhone = (args.customerPhone || '').trim();
    const paymentMode = (args.paymentMode || 'CASH').toUpperCase();
    const discountAmount = Number(args.discountAmount || 0);
    const notes = (args.notes || 'Created via MCP AI Tool (ChatGPT/Gemini)').trim();
    const inputItems = Array.isArray(args.items) ? args.items : [];

    if (inputItems.length === 0) {
        throw new Error('At least one item is required to create a bill.');
    }

    const saleDate = new Date();
    let saleNo = `BILL-${Date.now()}`;
    if (rawDb) {
        try {
            const numberingHelper = require('../controllers/inventory/numberingSettingsV2.controller');
            const resolved = await numberingHelper.allocateNextNumber({
                db: rawDb,
                module: 'SALES',
                date: saleDate,
                outlet_id: targetOutlet
            });
            if (resolved && resolved.number) {
                saleNo = String(resolved.number);
            }
        } catch (seqErr: any) {
            console.warn('[MCP SALES SEQ] Fallback warning:', seqErr?.message || seqErr);
        }
    }

    // Process line items & match catalog if needed (strictly scoped to linked outlets)
    const processedItems: any[] = [];
    let grossSubTotal = 0;
    let totalQty = 0;

    for (const item of inputItems) {
        const qty = Number(item.quantity || 1);
        if (qty <= 0) continue;

        let unitPrice = Number(item.unitPrice || 0);
        let itemName = (item.name || 'Product').trim();
        let itemCode = (item.itemCode || '').trim();
        let barcode = (item.barcode || '').trim();
        let unit = 'PCS';
        let matchedItemId = Number(item.itemId || 0);

        // Try catalog lookup within authorized outlets
        if (rawDb && (unitPrice === 0 || matchedItemId === 0)) {
            try {
                let matchQuery = '';
                let matchBind: any[] = [];

                if (barcode) {
                    matchQuery = `SELECT id, item_code, item_name, rate, unit FROM item_master WHERE barcode = $1 AND outlet_id IN (${scope.allowedOutletIds.join(',')}) ORDER BY CASE WHEN outlet_id = ${targetOutlet} THEN 1 ELSE 2 END LIMIT 1`;
                    matchBind = [barcode];
                } else if (itemCode) {
                    matchQuery = `SELECT id, item_code, item_name, rate, unit FROM item_master WHERE item_code = $1 AND outlet_id IN (${scope.allowedOutletIds.join(',')}) ORDER BY CASE WHEN outlet_id = ${targetOutlet} THEN 1 ELSE 2 END LIMIT 1`;
                    matchBind = [itemCode];
                } else if (itemName) {
                    matchQuery = `SELECT id, item_code, item_name, rate, unit FROM item_master WHERE item_name ILIKE $1 AND outlet_id IN (${scope.allowedOutletIds.join(',')}) ORDER BY CASE WHEN outlet_id = ${targetOutlet} THEN 1 ELSE 2 END, LENGTH(item_name) ASC LIMIT 1`;
                    matchBind = [`%${itemName}%`];
                }

                if (matchQuery) {
                    const matchRes = await rawDb.query(matchQuery, { bind: matchBind });
                    if (matchRes[0] && matchRes[0].length > 0) {
                        const found = matchRes[0][0];
                        matchedItemId = Number(found.id);
                        itemName = found.item_name || itemName;
                        itemCode = found.item_code || itemCode;
                        unit = found.unit || unit;
                        if (unitPrice === 0) {
                            unitPrice = Number(found.rate || 0);
                        }
                    }
                }
            } catch (err: any) {
                console.warn('[MCP CATALOG LOOKUP WARNING]:', err.message);
            }
        }

        const lineTotal = Math.round(qty * unitPrice * 100) / 100;
        grossSubTotal += lineTotal;
        totalQty += qty;

        processedItems.push({
            itemId: matchedItemId || 1,
            itemName,
            itemCode: itemCode || 'ITEM_AI',
            barcode,
            unit,
            quantity: qty,
            unitPrice,
            lineTotal
        });
    }

    const netAmount = Math.max(0, grossSubTotal - discountAmount);

    let createdSaleId = 0;

    if (rawDb) {
        // Insert Header strictly with authorized targetOutlet
        const insertHeaderSql = `
            INSERT INTO sales_headers (
                outlet_id, sale_no, sale_date, customer_name, customer_phone,
                payment_mode, total_qty, sub_total, total_discount, net_amount,
                status, sale_source, notes, is_latest, is_deleted, created_at, updated_at
            ) VALUES (
                $1, $2, CURRENT_TIMESTAMP, $3, $4,
                $5, $6, $7, $8, $9,
                'COMPLETED', 'AI_MCP', $10, TRUE, FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
            ) RETURNING id
        `;

        const headerRes = await rawDb.query(insertHeaderSql, {
            bind: [
                targetOutlet,
                saleNo,
                customerName,
                customerPhone,
                paymentMode,
                totalQty,
                grossSubTotal,
                discountAmount,
                netAmount,
                notes
            ]
        });

        createdSaleId = Number(headerRes[0]?.[0]?.id || 0);

        // Insert Line Items
        for (const it of processedItems) {
            const insertItemSql = `
                INSERT INTO sales_items (
                    sale_id, item_id, item_code, item_name, barcode, unit,
                    qty, rate, amount, taxable_amount, net_amount, created_at
                ) VALUES (
                    $1, $2, $3, $4, $5, $6,
                    $7, $8, $9, $10, $11, CURRENT_TIMESTAMP
                )
            `;

            await rawDb.query(insertItemSql, {
                bind: [
                    createdSaleId,
                    it.itemId,
                    it.itemCode,
                    it.itemName,
                    it.barcode,
                    it.unit,
                    it.quantity,
                    it.unitPrice,
                    it.lineTotal,
                    it.lineTotal,
                    it.lineTotal
                ]
            });

            // Update item stock strictly on targetOutlet
            if (it.itemId > 1) {
                try {
                    await rawDb.query(
                        `UPDATE item_master SET opening_balance = COALESCE(opening_balance, 0) - $1 WHERE id = $2 AND outlet_id = $3`,
                        { bind: [it.quantity, it.itemId, targetOutlet] }
                    );
                } catch (_) {}
            }
        }
    }

    // Format clean ASCII receipt
    const currency = await loadCurrency(rawDb, targetOutlet);
    const itemsTable = processedItems.map(it => {
        return `${it.itemName.padEnd(20).slice(0, 20)} ${String(it.quantity).padStart(3)} x ${currency.format(it.unitPrice)} = ${currency.format(it.lineTotal)}`;
    }).join('\n');

    const formattedReceipt = `🧾 ══════════════════════════════════════════
          FAMALTH LYNX RETAIL POS          
             AI ORDER & TAX INVOICE        
══════════════════════════════════════════
Invoice No : ${saleNo}
Date & Time: ${saleDate.toLocaleString()}
Customer   : ${customerName} ${customerPhone ? `(${customerPhone})` : ''}
Payment    : ${paymentMode}
Outlet     : #${targetOutlet} (${scope.primaryOutletName || 'Store'})
Security   : Verified Linked Outlet Cluster
──────────────────────────────────────────
ITEM DESCRIPTION     QTY     RATE     TOTAL
──────────────────────────────────────────
${itemsTable}
──────────────────────────────────────────
Subtotal (${totalQty} items)        : ${currency.format(grossSubTotal)}
Discount Applied           : ${currency.format(discountAmount)}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
GRAND TOTAL (NET PAYABLE)  : ${currency.format(netAmount)}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Notes: ${notes}
   Thank you for your business! Have a great day!
══════════════════════════════════════════`;

    return {
        success: true,
        orderId: createdSaleId,
        billNumber: saleNo,
        outletId: targetOutlet,
        authorizedCluster: scope.allowedOutletIds,
        saleDate: saleDate.toISOString(),
        customer: {
            name: customerName,
            phone: customerPhone
        },
        paymentMode,
        totalItems: processedItems.length,
        totalQuantity: totalQty,
        subTotal: grossSubTotal,
        discount: discountAmount,
        grandTotal: netAmount,
        status: 'COMPLETED',
        items: processedItems,
        formattedReceipt
    };
}

/**
 * 3. Tool Implementation: get_inventory_status
 * Strictly restricted to authorized outlet cluster.
 */
export async function toolGetInventoryStatus(db: any, outletContext: any, args: any = {}) {
    const rawDb = resolveDb(db);
    const scope = normalizeOutletScope(outletContext);
    const filter = args.filter || 'all';
    const threshold = Number(args.threshold || 10);
    const limit = Math.min(Number(args.limit || 50), 200);
    const search = (args.search || '').trim();

    // Determine target outlets
    let targetIds = scope.allowedOutletIds;
    if (args.outletId !== undefined && args.outletId !== null && args.outletId !== '') {
        const reqId = Number(args.outletId);
        if (!scope.allowedOutletIds.includes(reqId)) {
            throw new Error(`Security Access Denied: Outlet #${reqId} is outside your authorized cluster [${scope.allowedOutletIds.join(', ')}].`);
        }
        targetIds = [reqId];
    }

    const currency = await loadCurrency(rawDb, targetIds.length === 1 ? targetIds[0] : scope.primaryOutletId);
    let searchFilter = '';
    const binds: any[] = [];
    if (search) {
        binds.push(`%${search}%`);
        searchFilter = ` AND (im.item_name ILIKE $${binds.length} OR im.item_code ILIKE $${binds.length} OR im.barcode ILIKE $${binds.length})`;
    }

    let stockHaving = '';
    if (filter === 'low_stock') {
        binds.push(threshold);
        stockHaving = ` HAVING (COALESCE(im.opening_balance, 0) + COALESCE(SUM(sl.qty_in - sl.qty_out), 0)) <= $${binds.length} AND (COALESCE(im.opening_balance, 0) + COALESCE(SUM(sl.qty_in - sl.qty_out), 0)) > 0`;
    } else if (filter === 'out_of_stock') {
        stockHaving = ` HAVING (COALESCE(im.opening_balance, 0) + COALESCE(SUM(sl.qty_in - sl.qty_out), 0)) <= 0`;
    } else if (filter === 'negative') {
        stockHaving = ` HAVING (COALESCE(im.opening_balance, 0) + COALESCE(SUM(sl.qty_in - sl.qty_out), 0)) < 0`;
    }

    const itemsSql = `
        SELECT
            im.id, im.item_code, im.item_name, im.barcode, im.item_group, im.sub_category, im.unit, im.rate, im.outlet_id,
            (COALESCE(im.opening_balance, 0) + COALESCE(SUM(sl.qty_in - sl.qty_out), 0)) AS current_stock
        FROM item_master im
        LEFT JOIN stock_ledger sl ON sl.item_code = im.item_code AND sl.outlet_id = im.outlet_id
        WHERE im.is_active = TRUE AND im.outlet_id IN (${targetIds.join(',')})${searchFilter}
        GROUP BY im.id, im.item_code, im.item_name, im.barcode, im.item_group, im.sub_category, im.unit, im.rate, im.opening_balance, im.outlet_id
        ${stockHaving}
        ORDER BY current_stock ASC, im.item_name ASC
        LIMIT ${limit}
    `;

    // Overview statistics for authorized outlets only using live stock_ledger balance
    const statsSql = `
        WITH live_stock AS (
            SELECT
                im.id,
                im.rate,
                (COALESCE(im.opening_balance, 0) + COALESCE(SUM(sl.qty_in - sl.qty_out), 0)) AS current_stock
            FROM item_master im
            LEFT JOIN stock_ledger sl ON sl.item_code = im.item_code AND sl.outlet_id = im.outlet_id
            WHERE im.is_active = TRUE AND im.outlet_id IN (${targetIds.join(',')})
            GROUP BY im.id, im.rate, im.opening_balance
        )
        SELECT
            COUNT(*) as total_items,
            COUNT(*) FILTER (WHERE current_stock <= ${threshold} AND current_stock > 0) as low_stock_count,
            COUNT(*) FILTER (WHERE current_stock <= 0) as out_of_stock_count,
            COUNT(*) FILTER (WHERE current_stock < 0) as negative_stock_count,
            COALESCE(SUM(current_stock * COALESCE(rate, 0)), 0) as total_valuation
        FROM live_stock
    `;

    let items: any[] = [];
    let stats: any = {};

    if (rawDb) {
        try {
            const itemRes = await rawDb.query(itemsSql, { bind: binds });
            items = itemRes[0] || [];
            const statsRes = await rawDb.query(statsSql);
            stats = statsRes[0]?.[0] || {};
        } catch (err: any) {
            console.error('[MCP INVENTORY DB ERROR]:', err.message);
        }
    }

    const totalItems = Number(stats.total_items || items.length);
    const lowStockCount = Number(stats.low_stock_count || 0);
    const outOfStockCount = Number(stats.out_of_stock_count || 0);
    const negativeStockCount = Number(stats.negative_stock_count || 0);
    const totalValuation = Number(stats.total_valuation || 0);

    const mappedItems = items.map((it: any) => {
        const curStock = Number(it.current_stock ?? 0);
        return {
            id: it.id,
            outletId: it.outlet_id,
            code: it.item_code,
            name: it.item_name,
            barcode: it.barcode || '',
            category: it.item_group || it.sub_category || 'General',
            unit: it.unit || 'PCS',
            sellingPrice: Number(it.rate || 0),
            currentStock: curStock,
            status: curStock < 0 ? 'NEGATIVE_STOCK' : (curStock === 0 ? 'OUT_OF_STOCK' : (curStock <= threshold ? 'LOW_STOCK' : 'IN_STOCK'))
        };
    });

    const summaryText = `📦 INVENTORY HEALTH SNAPSHOT (Outlets: ${targetIds.map(i => `#${i}`).join(', ')})
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
• Total Active Catalog SKUs: ${totalItems}
• Low Stock Alert (<= ${threshold} units): ${lowStockCount} items
• Out of Stock (<= 0 stock): ${outOfStockCount} items (${negativeStockCount} negative)
• Total Inventory Value: ${currency.format(totalValuation)}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Showing ${mappedItems.length} items (Filter: ${filter}):
${mappedItems.slice(0, 10).map(i => `• [${i.status}] ${i.name} — Stock: ${i.currentStock} ${i.unit} (Price: ${currency.format(i.sellingPrice)}, Outlet #${i.outletId})`).join('\n')}${mappedItems.length > 10 ? `\n...and ${mappedItems.length - 10} more items.` : ''}`;

    return {
        scopedOutlets: targetIds,
        summary: {
            totalItems,
            lowStockCount,
            outOfStockCount,
            negativeStockCount,
            totalValuation
        },
        count: mappedItems.length,
        items: mappedItems,
        narrative: summaryText
    };
}

export async function toolGetStockBalanceReport(db: any, outletContext: any, args: any = {}) {
    const rawDb = resolveDb(db);
    const scope = normalizeOutletScope(outletContext);
    const filter = String(args.filter || 'all').toLowerCase();
    const limit = Math.min(Math.max(Number(args.limit || 200), 1), 1000);
    const search = (args.search || '').trim();
    const category = (args.category || '').trim();
    const brand = (args.brand || '').trim();

    let targetIds = scope.allowedOutletIds;
    if (args.outletId !== undefined && args.outletId !== null && args.outletId !== '') {
        const reqId = Number(args.outletId);
        if (!scope.allowedOutletIds.includes(reqId)) {
            throw new Error(`Security Access Denied: Outlet #${reqId} is outside your authorized cluster [${scope.allowedOutletIds.join(', ')}].`);
        }
        targetIds = [reqId];
    }

    const currency = await loadCurrency(rawDb, targetIds.length === 1 ? targetIds[0] : scope.primaryOutletId);
    const binds: any[] = [];
    let extraWhere = '';

    if (search) {
        binds.push(`%${search}%`);
        extraWhere += ` AND (im.item_name ILIKE $${binds.length} OR im.item_code ILIKE $${binds.length} OR im.barcode ILIKE $${binds.length} OR im.brand ILIKE $${binds.length} OR im.item_group ILIKE $${binds.length})`;
    }
    if (category) {
        binds.push(`%${category}%`);
        extraWhere += ` AND im.item_group ILIKE $${binds.length}`;
    }
    if (brand) {
        binds.push(`%${brand}%`);
        extraWhere += ` AND im.brand ILIKE $${binds.length}`;
    }

    const hasClosingTable = await rawDb?.query(`SELECT to_regclass('public.monthly_stock_closings') AS tbl`).then((r: any) => Boolean(r?.[0]?.[0]?.tbl)).catch(() => false);
    if (hasClosingTable) {
        try {
            const { closeCompletedMonthsForOutlet } = require('../jobs/monthlyStockClosingJob');
            for (const oid of targetIds) {
                await closeCompletedMonthsForOutlet(rawDb, Number(oid)).catch(() => {});
            }
        } catch (_) {}
    }

    const now = new Date();
    const currentMonthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;

    // Anchor live stock on latest monthly_stock_closings (if available) + current month stock_ledger movements
    const stockExpr = hasClosingTable
        ? `(CASE WHEN lm.month_key IS NOT NULL THEN COALESCE(lm.closing_qty, 0) + COALESCE(SUM(CASE WHEN sl.created_at >= '${currentMonthStart}' THEN (sl.qty_in - sl.qty_out) ELSE 0 END), 0) ELSE COALESCE(im.opening_balance, 0) + COALESCE(SUM(sl.qty_in - sl.qty_out), 0) END)`
        : `(COALESCE(im.opening_balance, 0) + COALESCE(SUM(sl.qty_in - sl.qty_out), 0))`;

    const closingJoin = hasClosingTable
        ? `LEFT JOIN LATERAL (
            SELECT msc.month_key, msc.closing_qty
            FROM monthly_stock_closings msc
            WHERE msc.outlet_id = im.outlet_id AND msc.item_code = im.item_code
            ORDER BY msc.month_key DESC
            LIMIT 1
        ) lm ON TRUE`
        : '';

    let havingClause = '';
    if (filter === 'negative') {
        havingClause = ` HAVING ${stockExpr} < 0`;
    } else if (filter === 'out_of_stock') {
        havingClause = ` HAVING ${stockExpr} <= 0`;
    } else if (filter === 'low_stock') {
        havingClause = ` HAVING ${stockExpr} > 0 AND ${stockExpr} <= COALESCE(im.min_level, 10)`;
    } else if (filter === 'in_stock') {
        havingClause = ` HAVING ${stockExpr} > 0`;
    }

    const reportSql = `
        SELECT
            im.id,
            im.outlet_id,
            im.item_code AS code,
            im.barcode,
            im.item_name AS name,
            im.brand,
            im.item_group AS category,
            im.unit,
            COALESCE(im.min_level, 0) AS reorder_level,
            COALESCE(im.rate, 0) AS rate,
            COALESCE(im.retail_sale_price, 0) AS selling_price,
            ${hasClosingTable ? 'lm.month_key AS last_closed_month, lm.closing_qty AS last_closing_qty,' : 'NULL AS last_closed_month, NULL AS last_closing_qty,'}
            COALESCE(im.opening_balance, 0) AS opening_balance,
            COALESCE(SUM(sl.qty_in), 0) AS qty_in,
            COALESCE(SUM(sl.qty_out), 0) AS qty_out,
            ${stockExpr} AS current_stock
        FROM item_master im
        ${closingJoin}
        LEFT JOIN stock_ledger sl
            ON sl.item_code = im.item_code
           AND sl.outlet_id = im.outlet_id
        WHERE im.is_active = TRUE
          AND im.outlet_id IN (${targetIds.join(',')})${extraWhere}
        GROUP BY
            im.id, im.outlet_id, im.item_code, im.barcode, im.item_name,
            im.brand, im.item_group, im.unit, im.min_level,
            im.rate, im.retail_sale_price, im.opening_balance${hasClosingTable ? ', lm.month_key, lm.closing_qty' : ''}
        ${havingClause}
        ORDER BY current_stock ASC, im.item_name ASC
        LIMIT ${limit}
    `;

    const summarySql = `
        WITH live_stock AS (
            SELECT
                im.id,
                COALESCE(im.min_level, 10) AS reorder_level,
                COALESCE(im.rate, 0) AS rate,
                COALESCE(im.retail_sale_price, 0) AS selling_price,
                ${stockExpr} AS current_stock
            FROM item_master im
            ${closingJoin}
            LEFT JOIN stock_ledger sl ON sl.item_code = im.item_code AND sl.outlet_id = im.outlet_id
            WHERE im.is_active = TRUE AND im.outlet_id IN (${targetIds.join(',')})
            GROUP BY im.id, im.min_level, im.rate, im.retail_sale_price, im.opening_balance${hasClosingTable ? ', lm.month_key, lm.closing_qty' : ''}
        )
        SELECT
            COUNT(*) AS total_items,
            COUNT(*) FILTER (WHERE current_stock > 0) AS in_stock_count,
            COUNT(*) FILTER (WHERE current_stock > 0 AND current_stock <= reorder_level) AS low_stock_count,
            COUNT(*) FILTER (WHERE current_stock = 0) AS zero_stock_count,
            COUNT(*) FILTER (WHERE current_stock < 0) AS negative_stock_count,
            COALESCE(SUM(current_stock * rate), 0) AS total_stock_value,
            COALESCE(SUM(current_stock * selling_price), 0) AS total_selling_value
        FROM live_stock
    `;

    let rows: any[] = [];
    let summaryRow: any = {};
    if (rawDb) {
        try {
            const [rRes, sRes] = await Promise.all([
                rawDb.query(reportSql, { bind: binds }),
                rawDb.query(summarySql)
            ]);
            rows = rRes[0] || [];
            summaryRow = sRes[0]?.[0] || {};
        } catch (err: any) {
            console.error('[MCP STOCK BALANCE REPORT ERROR]:', err.message);
        }
    }

    const items = rows.map((r: any) => {
        const cur = Number(r.current_stock ?? 0);
        const reorder = Number(r.reorder_level ?? 0);
        const rate = Number(r.rate ?? 0);
        return {
            id: r.id,
            outletId: r.outlet_id,
            code: r.code,
            barcode: r.barcode || '',
            name: r.name,
            brand: r.brand || '',
            category: r.category || 'General',
            unit: r.unit || 'PCS',
            reorderLevel: reorder,
            rate,
            sellingPrice: Number(r.selling_price ?? 0),
            openingBalance: Number(r.opening_balance ?? 0),
            lastClosedMonth: r.last_closed_month || null,
            lastClosingQty: r.last_closing_qty !== null && r.last_closing_qty !== undefined ? Number(r.last_closing_qty) : null,
            qtyIn: Number(r.qty_in ?? 0),
            qtyOut: Number(r.qty_out ?? 0),
            currentStock: cur,
            stockValue: Number((cur * rate).toFixed(2)),
            status: cur < 0 ? 'NEGATIVE_STOCK' : (cur === 0 ? 'OUT_OF_STOCK' : (cur <= (reorder || 10) ? 'LOW_STOCK' : 'IN_STOCK'))
        };
    });

    const narrative = `📊 STOCK BALANCE REPORT (Outlets: ${targetIds.map(i => `#${i}`).join(', ')}, Filter: ${filter})
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
• Total Active SKUs: ${Number(summaryRow.total_items || items.length)}
• In Stock: ${Number(summaryRow.in_stock_count || 0)} | Low Stock: ${Number(summaryRow.low_stock_count || 0)}
• Zero Stock: ${Number(summaryRow.zero_stock_count || 0)} | Negative Stock: ${Number(summaryRow.negative_stock_count || 0)}
• Cost Valuation: ${currency.format(Number(summaryRow.total_stock_value || 0))} | Retail Valuation: ${currency.format(Number(summaryRow.total_selling_value || 0))}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Showing ${items.length} items (sorted lowest stock first):
${items.slice(0, 15).map(i => `• [${i.status}] ${i.name} (${i.code}${i.brand ? ` | ${i.brand}` : ''}) — Stock: ${i.currentStock} ${i.unit} (In: ${i.qtyIn}, Out: ${i.qtyOut})`).join('\n')}${items.length > 15 ? `\n...and ${items.length - 15} more items.` : ''}`;

    return {
        scopedOutlets: targetIds,
        filter,
        summary: {
            totalItems: Number(summaryRow.total_items || items.length),
            inStockCount: Number(summaryRow.in_stock_count || 0),
            lowStockCount: Number(summaryRow.low_stock_count || 0),
            zeroStockCount: Number(summaryRow.zero_stock_count || 0),
            negativeStockCount: Number(summaryRow.negative_stock_count || 0),
            totalStockValue: Number(summaryRow.total_stock_value || 0),
            totalSellingValue: Number(summaryRow.total_selling_value || 0)
        },
        count: items.length,
        items,
        narrative
    };
}

export async function toolGetMonthlyStockClosingReport(db: any, outletContext: any, args: any = {}) {
    const rawDb = resolveDb(db);
    const scope = normalizeOutletScope(outletContext);
    const filter = String(args.filter || 'all').toLowerCase();
    const limit = Math.min(Math.max(Number(args.limit || 200), 1), 1000);
    const search = (args.search || '').trim();
    const requestedMonth = String(args.monthKey || '').trim();

    let targetIds = scope.allowedOutletIds;
    if (args.outletId !== undefined && args.outletId !== null && args.outletId !== '') {
        const reqId = Number(args.outletId);
        if (!scope.allowedOutletIds.includes(reqId)) {
            throw new Error(`Security Access Denied: Outlet #${reqId} is outside your authorized cluster [${scope.allowedOutletIds.join(', ')}].`);
        }
        targetIds = [reqId];
    }

    const currency = await loadCurrency(rawDb, targetIds.length === 1 ? targetIds[0] : scope.primaryOutletId);
    if (rawDb) {
        try {
            const { closeCompletedMonthsForOutlet } = require('../jobs/monthlyStockClosingJob');
            for (const oid of targetIds) {
                await closeCompletedMonthsForOutlet(rawDb, Number(oid)).catch(() => {});
            }
        } catch (_) {}
    }

    let availableMonths: string[] = [];
    if (rawDb) {
        try {
            const mRes = await rawDb.query(
                `SELECT DISTINCT month_key FROM monthly_stock_closings WHERE outlet_id IN (${targetIds.join(',')}) ORDER BY month_key DESC`
            );
            availableMonths = (mRes[0] || []).map((m: any) => String(m.month_key));
        } catch (_) {}
    }

    const effectiveMonth = requestedMonth
        ? requestedMonth
        : (availableMonths.length > 0 ? availableMonths[0] : '');

    const binds: any[] = [];
    let whereSql = `msc.outlet_id IN (${targetIds.join(',')})`;
    if (effectiveMonth && effectiveMonth.toUpperCase() !== 'ALL') {
        binds.push(effectiveMonth);
        whereSql += ` AND msc.month_key = $${binds.length}`;
    }
    if (search) {
        binds.push(`%${search}%`);
        whereSql += ` AND (msc.item_code ILIKE $${binds.length} OR im.item_name ILIKE $${binds.length} OR im.brand ILIKE $${binds.length})`;
    }
    if (filter === 'negative') {
        whereSql += ` AND COALESCE(msc.closing_qty, 0) < 0`;
    } else if (filter === 'zero') {
        whereSql += ` AND COALESCE(msc.closing_qty, 0) = 0`;
    } else if (filter === 'positive') {
        whereSql += ` AND COALESCE(msc.closing_qty, 0) > 0`;
    }

    const sql = `
        SELECT
            msc.id,
            msc.outlet_id,
            msc.item_code AS code,
            COALESCE(im.item_name, msc.item_code) AS name,
            COALESCE(im.brand, '') AS brand,
            COALESCE(im.unit, 'PCS') AS unit,
            COALESCE(im.item_group, 'General') AS category,
            msc.month_key,
            COALESCE(msc.opening_qty, 0) AS opening_qty,
            COALESCE(msc.total_in, 0) AS total_in,
            COALESCE(msc.total_out, 0) AS total_out,
            COALESCE(msc.closing_qty, 0) AS closing_qty,
            COALESCE(msc.closing_value, 0) AS closing_value,
            msc.closed_at
        FROM monthly_stock_closings msc
        LEFT JOIN item_master im
            ON im.item_code = msc.item_code
           AND im.outlet_id = msc.outlet_id
        WHERE ${whereSql}
        ORDER BY msc.closing_qty ASC, msc.month_key DESC, COALESCE(im.item_name, msc.item_code) ASC
        LIMIT ${limit}
    `;

    let rows: any[] = [];
    if (rawDb) {
        try {
            const res = await rawDb.query(sql, { bind: binds });
            rows = res[0] || [];
        } catch (err: any) {
            console.error('[MCP MONTHLY CLOSING REPORT ERROR]:', err.message);
        }
    }

    const items = rows.map((r: any) => {
        const closingQty = Number(r.closing_qty ?? 0);
        return {
            id: r.id,
            outletId: r.outlet_id,
            monthKey: r.month_key,
            code: r.code,
            name: r.name,
            brand: r.brand,
            category: r.category,
            unit: r.unit,
            openingQty: Number(r.opening_qty ?? 0),
            totalIn: Number(r.total_in ?? 0),
            totalOut: Number(r.total_out ?? 0),
            closingQty,
            closingValue: Number(r.closing_value ?? 0),
            status: closingQty < 0 ? 'NEGATIVE_STOCK' : (closingQty === 0 ? 'ZERO_STOCK' : 'IN_STOCK'),
            closedAt: r.closed_at
        };
    });

    const negativeCount = items.filter(i => i.closingQty < 0).length;
    const totalValue = items.reduce((s, i) => s + i.closingValue, 0);

    return {
        scopedOutlets: targetIds,
        monthKey: effectiveMonth || 'NONE',
        availableMonths,
        filter,
        summary: {
            totalRows: items.length,
            negativeCount,
            totalClosingValue: Number(totalValue.toFixed(2))
        },
        items,
        narrative: `📅 MONTHLY STOCK CLOSING REPORT (Month: ${effectiveMonth || 'N/A'}, Outlets: ${targetIds.map(i => `#${i}`).join(', ')})
• Rows: ${items.length} | Negative Closing Items: ${negativeCount} | Total Closing Value: ${currency.format(totalValue)}
${items.slice(0, 15).map(i => `• [${i.monthKey}] ${i.name} (${i.code}) — Opening: ${i.openingQty}, In: ${i.totalIn}, Out: ${i.totalOut}, Closing: ${i.closingQty} ${i.unit}`).join('\n')}`
    };
}

/**
 * 4. Tool Implementation: search_products
 * Strictly restricted to authorized outlet cluster.
 */
export async function toolSearchProducts(db: any, outletContext: any, args: any = {}) {
    const rawDb = resolveDb(db);
    const scope = normalizeOutletScope(outletContext);
    const query = (args.query || '').trim();
    const limit = Math.min(Number(args.limit || 20), 50);

    if (!query) {
        throw new Error('Search query is required.');
    }

    let targetIds = scope.allowedOutletIds;
    if (args.outletId !== undefined && args.outletId !== null && args.outletId !== '') {
        const reqId = Number(args.outletId);
        if (!scope.allowedOutletIds.includes(reqId)) {
            throw new Error(`Security Access Denied: Outlet #${reqId} is outside your authorized cluster [${scope.allowedOutletIds.join(', ')}].`);
        }
        targetIds = [reqId];
    }

    const searchSql = `
        SELECT
            im.id, im.item_code, im.item_name, im.barcode, im.item_group, im.sub_category, im.unit, im.rate, im.outlet_id,
            (COALESCE(im.opening_balance, 0) + COALESCE(SUM(sl.qty_in - sl.qty_out), 0)) AS available_stock
        FROM item_master im
        LEFT JOIN stock_ledger sl ON sl.item_code = im.item_code AND sl.outlet_id = im.outlet_id
        WHERE im.is_active = TRUE
          AND im.outlet_id IN (${targetIds.join(',')})
          AND (im.item_name ILIKE $1 OR im.item_code ILIKE $1 OR im.barcode ILIKE $1 OR im.item_group ILIKE $1)
        GROUP BY im.id, im.item_code, im.item_name, im.barcode, im.item_group, im.sub_category, im.unit, im.rate, im.opening_balance, im.outlet_id
        ORDER BY 
          CASE WHEN im.item_name ILIKE $1 THEN 1 ELSE 2 END,
          im.item_name ASC
        LIMIT ${limit}
    `;

    let rows: any[] = [];
    if (rawDb) {
        try {
            const res = await rawDb.query(searchSql, { bind: [`%${query}%`] });
            rows = res[0] || [];
        } catch (err: any) {
            console.error('[MCP SEARCH PRODUCTS ERROR]:', err.message);
        }
    }

    const results = rows.map((r: any) => ({
        id: r.id,
        outletId: r.outlet_id,
        code: r.item_code,
        name: r.item_name,
        barcode: r.barcode || '',
        category: r.item_group || r.sub_category || 'General',
        unit: r.unit || 'PCS',
        sellingPrice: Number(r.rate || 0),
        availableStock: Number(r.available_stock ?? 0)
    }));

    const currency = await loadCurrency(rawDb, targetIds.length === 1 ? targetIds[0] : scope.primaryOutletId);
    const textOutput = results.length > 0
        ? results.map(r => `• ID #${r.id} | ${r.name} (${r.code}) | ${currency.format(r.sellingPrice)} / ${r.unit} | In Stock: ${r.availableStock} (Outlet #${r.outletId})`).join('\n')
        : `No products found matching '${query}' in authorized outlets [${targetIds.join(', ')}].`;

    return {
        query,
        scopedOutlets: targetIds,
        count: results.length,
        products: results,
        formattedList: textOutput
    };
}

/**
 * 5. Tool Implementation: get_order_details
 * Strictly restricted to authorized outlet cluster.
 */
export async function toolGetOrderDetails(db: any, outletContext: any, args: any = {}) {
    const rawDb = resolveDb(db);
    const scope = normalizeOutletScope(outletContext);
    const billNumber = args.billNumber;
    const orderId = Number(args.orderId);

    if (!billNumber && !orderId) {
        throw new Error('Either billNumber or orderId must be provided.');
    }

    let querySql = `SELECT * FROM sales_headers WHERE `;
    const binds: any[] = [];

    if (billNumber) {
        binds.push(billNumber);
        querySql += `sale_no = $1`;
    } else {
        binds.push(orderId);
        querySql += `id = $1`;
    }

    querySql += ` AND outlet_id IN (${scope.allowedOutletIds.join(',')})`;

    let header: any = null;
    let items: any[] = [];

    if (rawDb) {
        const headerRes = await rawDb.query(querySql, { bind: binds });
        if (headerRes[0] && headerRes[0].length > 0) {
            header = headerRes[0][0];
            const itemsRes = await rawDb.query(
                `SELECT * FROM sales_items WHERE sale_id = $1 ORDER BY id ASC`,
                { bind: [header.id] }
            );
            items = itemsRes[0] || [];
        }
    }

    if (!header) {
        throw new Error(`Order not found or not accessible within your authorized outlets [${scope.allowedOutletIds.join(', ')}].`);
    }

    return {
        orderId: header.id,
        billNumber: header.sale_no,
        outletId: header.outlet_id,
        date: header.sale_date,
        customerName: header.customer_name || 'Walk-in',
        customerPhone: header.customer_phone || '',
        paymentMode: header.payment_mode,
        totalQuantity: Number(header.total_qty || 0),
        subTotal: Number(header.sub_total || 0),
        discount: Number(header.total_discount || 0),
        grandTotal: Number(header.net_amount || 0),
        status: header.status,
        notes: header.notes,
        items: items.map((it: any) => ({
            itemId: it.item_id,
            name: it.item_name,
            code: it.item_code,
            quantity: Number(it.qty || 0),
            unitPrice: Number(it.rate || 0),
            totalPrice: Number(it.net_amount || 0)
        }))
    };
}

/**
 * 6. Tool Implementation: get_customer_insights
 * Strictly restricted to authorized outlet cluster.
 */
export async function toolGetCustomerInsights(db: any, outletContext: any, args: any = {}) {
    const rawDb = resolveDb(db);
    const scope = normalizeOutletScope(outletContext);
    const phone = (args.phone || '').trim();
    const name = (args.name || '').trim();

    if (!phone && !name) {
        throw new Error('Please provide customer phone number or customer name.');
    }

    let whereClause = phone ? `customer_phone = $1` : `customer_name ILIKE $1`;
    const bindVal = phone ? phone : `%${name}%`;

    const summarySql = `
        SELECT 
            COUNT(*) as visit_count,
            COALESCE(SUM(net_amount), 0) as lifetime_spend,
            COALESCE(AVG(net_amount), 0) as avg_bill_value,
            MAX(sale_date) as last_visit,
            customer_name,
            customer_phone
        FROM sales_headers
        WHERE ${whereClause} 
          AND outlet_id IN (${scope.allowedOutletIds.join(',')})
          AND (is_deleted IS NULL OR is_deleted = FALSE)
        GROUP BY customer_name, customer_phone
        ORDER BY visit_count DESC
        LIMIT 1
    `;

    let customerRow: any = null;
    let recentOrders: any[] = [];

    if (rawDb) {
        try {
            const res = await rawDb.query(summarySql, { bind: [bindVal] });
            if (res[0] && res[0].length > 0) {
                customerRow = res[0][0];

                const ordersRes = await rawDb.query(
                    `SELECT id, sale_no, sale_date, net_amount, payment_mode, outlet_id 
                     FROM sales_headers 
                     WHERE ${whereClause} AND outlet_id IN (${scope.allowedOutletIds.join(',')})
                     ORDER BY sale_date DESC LIMIT 5`,
                    { bind: [bindVal] }
                );
                recentOrders = ordersRes[0] || [];
            }
        } catch (err: any) {
            console.error('[MCP CUSTOMER INSIGHTS ERROR]:', err.message);
        }
    }

    if (!customerRow) {
        return {
            found: false,
            scopedOutlets: scope.allowedOutletIds,
            message: `No purchase records found for customer '${phone || name}' within authorized outlets [${scope.allowedOutletIds.join(', ')}].`
        };
    }

    return {
        found: true,
        scopedOutlets: scope.allowedOutletIds,
        customerName: customerRow.customer_name,
        customerPhone: customerRow.customer_phone,
        totalVisits: Number(customerRow.visit_count || 0),
        lifetimeSpend: Number(customerRow.lifetime_spend || 0),
        averageSpendPerVisit: Math.round(Number(customerRow.avg_bill_value || 0) * 100) / 100,
        lastVisitDate: customerRow.last_visit,
        recentOrders: recentOrders.map((o: any) => ({
            billNo: o.sale_no,
            outletId: o.outlet_id,
            date: o.sale_date,
            amount: Number(o.net_amount || 0),
            paymentMode: o.payment_mode
        }))
    };
}

/**
 * Unified Tool Dispatcher with Strict Outlet Scoping
 */
export async function executeTool(db: any, outletContext: any, toolName: string, args: any = {}) {
    const scope = normalizeOutletScope(outletContext);
    for (const requested of [args?.outletId, args?.outlet_id]) {
        if (requested != null && requested !== '' && Number(requested) !== scope.primaryOutletId) {
            throw new Error('MCP tool access is limited to the authenticated outlet.');
        }
    }
    switch (toolName) {
        case 'analyze_sales':
            return await toolAnalyzeSales(db, outletContext, args);
        case 'create_order_bill':
            return await toolCreateOrderBill(db, outletContext, args);
        case 'get_inventory_status':
            return await toolGetInventoryStatus(db, outletContext, args);
        case 'get_stock_balance_report':
            return await toolGetStockBalanceReport(db, outletContext, args);
        case 'get_monthly_stock_closing_report':
            return await toolGetMonthlyStockClosingReport(db, outletContext, args);
        case 'search_products':
            return await toolSearchProducts(db, outletContext, args);
        case 'get_order_details':
            return await toolGetOrderDetails(db, outletContext, args);
        case 'get_customer_insights':
            return await toolGetCustomerInsights(db, outletContext, args);
        case 'get_outlet_profile':
            return await toolGetOutletProfile(db, normalizeOutletScope(outletContext), args);
        case 'get_accounting_reports':
            return await toolGetAccountingReports(db, normalizeOutletScope(outletContext), args);
        case 'create_purchase_order':
            return await toolCreatePurchaseOrder(db, normalizeOutletScope(outletContext), args);
        case 'approve_purchase_order':
            return await toolApprovePurchaseOrder(db, normalizeOutletScope(outletContext), args);
        case 'create_table_order':
            return await toolCreateTableOrder(db, normalizeOutletScope(outletContext), args);
        case 'create_supplier':
            return await toolCreateSupplier(db, normalizeOutletScope(outletContext), args);
        case 'create_customer':
            return await toolCreateCustomer(db, normalizeOutletScope(outletContext), args);
        case 'get_attendance':
            return await toolGetAttendance(db, normalizeOutletScope(outletContext), args);
        case 'create_employee':
            return await toolCreateEmployee(db, normalizeOutletScope(outletContext), args);
        case 'create_master_record':
            return await toolCreateMasterRecord(db, normalizeOutletScope(outletContext), args);
        case 'list_master_records':
            return await toolListMasterRecords(db, normalizeOutletScope(outletContext), args);
        case 'update_master_record':
            return await toolUpdateMasterRecord(db, normalizeOutletScope(outletContext), args);
        case 'manage_loyalty_program':
            return await toolManageLoyaltyProgram(db, normalizeOutletScope(outletContext), args);
        case 'manage_payment_methods':
            return await toolManagePaymentMethods(db, normalizeOutletScope(outletContext), args);
        case 'manage_lucky_draw_campaign':
            return await toolManageLuckyDrawCampaign(db, normalizeOutletScope(outletContext), args);
        case 'manage_bank_and_capital':
            return await toolManageBankAndCapital(db, normalizeOutletScope(outletContext), args);
        case 'record_finance_entry':
            return await toolRecordFinanceEntry(db, normalizeOutletScope(outletContext), args);
        case 'get_party_ledgers':
            return await toolGetPartyLedgers(db, normalizeOutletScope(outletContext), args);
        case 'manage_pricing_and_promos':
            return await toolManagePricingAndPromos(db, normalizeOutletScope(outletContext), args);
        case 'create_tax_group':
            return await toolCreateTaxGroup(db, normalizeOutletScope(outletContext), args);
        case 'create_outlet_backup':
            return await toolCreateOutletBackup(db, normalizeOutletScope(outletContext), args);
        case 'manage_plugins':
            return await toolManagePlugins(db, normalizeOutletScope(outletContext), args);
        case 'create_subscription':
            return await toolCreateSubscription(db, normalizeOutletScope(outletContext), args);
        case 'manage_sales_schemes':
            return await toolManageSalesSchemes(db, normalizeOutletScope(outletContext), args);
        case 'create_receiving':
            return await toolCreateReceiving(db, normalizeOutletScope(outletContext), args);
        case 'create_stock_dispatch':
            return await toolCreateStockDispatch(db, normalizeOutletScope(outletContext), args);
        case 'create_material_requisition':
            return await toolCreateMaterialRequisition(db, normalizeOutletScope(outletContext), args);
        case 'create_department_return':
            return await toolCreateDepartmentReturn(db, normalizeOutletScope(outletContext), args);
        case 'create_damage_entry':
            return await toolCreateDamageEntry(db, normalizeOutletScope(outletContext), args);
        case 'create_vendor_return':
            return await toolCreateVendorReturn(db, normalizeOutletScope(outletContext), args);
        case 'list_supplier_bills':
            return await toolListSupplierBills(db, normalizeOutletScope(outletContext), args);
        case 'pay_supplier_bill':
            return await toolPaySupplierBill(db, normalizeOutletScope(outletContext), args);
        default:
            throw new Error(`Unknown MCP Tool: '${toolName}'. Available tools: ${MCP_TOOLS.map(t => t.name).join(', ')}`);
    }
}

/**
 * Standard MCP JSON-RPC 2.0 Protocol Handler with Multi-Tenant Enforcement
 */
export async function handleJsonRpc(db: any, outletContext: any, request: any) {
    const { jsonrpc, id, method, params } = request;

    if (jsonrpc !== '2.0') {
        return {
            jsonrpc: '2.0',
            id: id || null,
            error: { code: -32600, message: 'Invalid Request: jsonrpc must be "2.0"' }
        };
    }

    const scope = normalizeOutletScope(outletContext);

    // JSON-RPC 2.0 Notifications (e.g. notifications/initialized) must not receive an error response
    if (method && String(method).startsWith('notifications/')) {
        return null;
    }

    switch (method) {
        case 'initialize':
            return {
                jsonrpc: '2.0',
                id,
                result: {
                    protocolVersion: '2024-11-05',
                    capabilities: {
                        tools: { listChanged: true },
                        resources: { subscribe: false, listChanged: true },
                        prompts: { listChanged: true }
                    },
                    serverInfo: {
                        name: 'famalth-lynx-mcp-server',
                        version: '2.0.0-ENTERPRISE',
                        description: `Model Context Protocol server for Famalth Lynx POS (Outlet #${scope.primaryOutletId}: ${scope.primaryOutletName}, Linked: [${scope.allowedOutletIds.join(', ')}])`
                    }
                }
            };

        case 'ping':
            return { jsonrpc: '2.0', id, result: {} };

        case 'tools/list':
            return {
                jsonrpc: '2.0',
                id,
                result: {
                    tools: MCP_TOOLS
                }
            };

        case 'tools/call': {
            const toolName = params?.name;
            const args = params?.arguments || {};
            try {
                const result = await executeTool(db, scope, toolName, args);
                return {
                    jsonrpc: '2.0',
                    id,
                    result: {
                        content: [
                            {
                                type: 'text',
                                text: typeof result === 'string' ? result : JSON.stringify(result, null, 2)
                            }
                        ]
                    }
                };
            } catch (toolErr: any) {
                return {
                    jsonrpc: '2.0',
                    id,
                    result: {
                        isError: true,
                        content: [
                            {
                                type: 'text',
                                text: `Error executing tool '${toolName}': ${toolErr.message}`
                            }
                        ]
                    }
                };
            }
        }

        case 'resources/list':
            return {
                jsonrpc: '2.0',
                id,
                result: {
                    resources: MCP_RESOURCES
                }
            };

        case 'resources/read': {
            const uri = params?.uri;
            if (uri === 'inventory://catalog') {
                const data = await toolGetInventoryStatus(db, scope, { filter: 'all', limit: 100 });
                return {
                    jsonrpc: '2.0',
                    id,
                    result: {
                        contents: [
                            {
                                uri,
                                mimeType: 'application/json',
                                text: JSON.stringify(data, null, 2)
                            }
                        ]
                    }
                };
            } else if (uri === 'reports://daily_summary') {
                const data = await toolAnalyzeSales(db, scope, { timeframe: 'today' });
                return {
                    jsonrpc: '2.0',
                    id,
                    result: {
                        contents: [
                            {
                                uri,
                                mimeType: 'application/json',
                                text: JSON.stringify(data, null, 2)
                            }
                        ]
                    }
                };
            }
            return {
                jsonrpc: '2.0',
                id,
                error: { code: -32602, message: `Resource not found: ${uri}` }
            };
        }

        case 'prompts/list':
            return {
                jsonrpc: '2.0',
                id,
                result: {
                    prompts: MCP_PROMPTS
                }
            };

        case 'prompts/get': {
            const promptName = params?.name;
            if (promptName === 'retail_analyst') {
                return {
                    jsonrpc: '2.0',
                    id,
                    result: {
                        description: `Retail Business Analyst Persona (Authorized Outlets: ${scope.allowedOutletIds.join(', ')})`,
                        messages: [
                            {
                                role: 'user',
                                content: {
                                    type: 'text',
                                    text: `You are an expert retail analyst for outlet #${scope.primaryOutletId} (${scope.primaryOutletName}) and its linked branches [${scope.allowedOutletIds.join(', ')}]. Always use \`analyze_sales\` to examine sales and provide actionable summaries with revenue, top-selling items, and margin recommendations.`
                                }
                            }
                        ]
                    }
                };
            } else if (promptName === 'pos_cashier') {
                return {
                    jsonrpc: '2.0',
                    id,
                    result: {
                        description: `Smart POS Cashier Persona (Outlet #${scope.primaryOutletId})`,
                        messages: [
                            {
                                role: 'user',
                                content: {
                                    type: 'text',
                                    text: `You are an automated POS cashier for outlet #${scope.primaryOutletId}. When creating an order, first check stock with \`search_products\`, then issue the bill using \`create_order_bill\` and show the formatted receipt.`
                                }
                            }
                        ]
                    }
                };
            }
            return {
                jsonrpc: '2.0',
                id,
                error: { code: -32602, message: `Prompt not found: ${promptName}` }
            };
        }

        default:
            return {
                jsonrpc: '2.0',
                id,
                error: { code: -32601, message: `Method not found: ${method}` }
            };
    }
}

/**
 * Generate ChatGPT Custom GPT Action OpenAPI 3.0.1 Specification
 */
export function getChatGptOpenApiSpec(baseUrl: string) {
    return {
        openapi: '3.0.1',
        info: {
            title: 'FAMALTH LYNX POS & Retail ERP - AI Agent Gateway',
            description: 'Action OpenAPI Specification enabling ChatGPT Custom GPTs to perform deep retail data analysis, stock inquiries, product search, and live sales order/billing invoice creation with strict outlet tenant isolation.',
            version: '2.0.0'
        },
        servers: [
            {
                url: baseUrl,
                description: 'Famalth Lynx Store Server'
            }
        ],
        paths: {
            '/api/v1/developer/mcp/tools/execute': {
                post: {
                    operationId: 'executeMcpTool',
                    summary: 'Execute any retail business tool (Sales Analysis, Bill Creation, Inventory Check)',
                    description: 'Unified action endpoint for AI models to invoke analyze_sales, create_order_bill, get_inventory_status, search_products, get_order_details, or get_customer_insights.',
                    requestBody: {
                        required: true,
                        content: {
                            'application/json': {
                                schema: {
                                    type: 'object',
                                    required: ['tool', 'arguments'],
                                    properties: {
                                        tool: {
                                            type: 'string',
                                            enum: ['analyze_sales', 'create_order_bill', 'get_inventory_status', 'search_products', 'get_order_details', 'get_customer_insights'],
                                            description: 'Name of the tool to execute'
                                        },
                                        arguments: {
                                            type: 'object',
                                            description: 'Tool input parameters'
                                        }
                                    }
                                }
                            }
                        }
                    },
                    responses: {
                        '200': {
                            description: 'Tool executed successfully',
                            content: {
                                'application/json': {
                                    schema: {
                                        type: 'object',
                                        properties: {
                                            success: { type: 'boolean' },
                                            tool: { type: 'string' },
                                            result: { type: 'object' }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            },
            '/api/v1/developer/mcp/tools/analyze-sales': {
                post: {
                    operationId: 'analyzeSales',
                    summary: 'Analyze Store Revenue & Sales Performance',
                    description: 'Get deep revenue analytics, payment method breakdowns, top 5 selling items, and order volume for today, yesterday, this week, or custom date range.',
                    requestBody: {
                        content: {
                            'application/json': {
                                schema: MCP_TOOLS.find(t => t.name === 'analyze_sales')?.inputSchema
                            }
                        }
                    },
                    responses: {
                        '200': { description: 'Sales analytics report' }
                    }
                }
            },
            '/api/v1/developer/mcp/tools/create-order-bill': {
                post: {
                    operationId: 'createOrderBill',
                    summary: 'Create POS Order & Generate Bill/Invoice',
                    description: 'Issue a live retail sales bill directly in the POS with item lines, customer info, payment method, tax, and discount. Returns generated bill number and printable receipt text.',
                    requestBody: {
                        required: true,
                        content: {
                            'application/json': {
                                schema: MCP_TOOLS.find(t => t.name === 'create_order_bill')?.inputSchema
                            }
                        }
                    },
                    responses: {
                        '200': { description: 'Invoice created successfully' }
                    }
                }
            },
            '/api/v1/developer/mcp/tools/inventory-status': {
                post: {
                    operationId: 'getInventoryStatus',
                    summary: 'Check Stock Levels & Low Stock Alerts',
                    description: 'Query store inventory valuation, low stock warnings, and out-of-stock products.',
                    requestBody: {
                        content: {
                            'application/json': {
                                schema: MCP_TOOLS.find(t => t.name === 'get_inventory_status')?.inputSchema
                            }
                        }
                    },
                    responses: {
                        '200': { description: 'Inventory stock report' }
                    }
                }
            },
            '/api/v1/developer/mcp/tools/search-products': {
                post: {
                    operationId: 'searchProducts',
                    summary: 'Search Products & Catalog Pricing',
                    description: 'Search catalog items by name, barcode, or code to check unit price and live stock before billing.',
                    requestBody: {
                        required: true,
                        content: {
                            'application/json': {
                                schema: MCP_TOOLS.find(t => t.name === 'search_products')?.inputSchema
                            }
                        }
                    },
                    responses: {
                        '200': { description: 'Matching products list' }
                    }
                }
            }
        },
        components: {
            securitySchemes: {
                ApiKeyAuth: {
                    type: 'apiKey',
                    in: 'header',
                    name: 'X-API-Key'
                }
            }
        },
        security: [
            {
                ApiKeyAuth: []
            }
        ]
    };
}

/**
 * Generate Google Gemini Function Declarations Spec
 */
export function getGeminiToolsSpec() {
    return {
        tools: [
            {
                function_declarations: MCP_TOOLS.map(t => ({
                    name: t.name,
                    description: t.description,
                    parameters: t.inputSchema
                }))
            }
        ]
    };
}

/**
 * Generate Claude Desktop / Cursor mcpServers JSON snippet
 */
export function getClaudeConfigSnippet(baseUrl: string, apiKey: string = 'YOUR_API_KEY_HERE') {
    return {
        mcpServers: {
            'famalth-lynx': {
                command: 'node',
                args: ['backend/mcp/server.js'],
                env: {
                    LYNX_API_URL: baseUrl,
                    LYNX_API_KEY: apiKey
                }
            }
        }
    };
}

module.exports = {
    MCP_TOOLS,
    MCP_RESOURCES,
    MCP_PROMPTS,
    normalizeOutletScope,
    toolAnalyzeSales,
    toolCreateOrderBill,
    toolGetInventoryStatus,
    toolGetStockBalanceReport,
    toolGetMonthlyStockClosingReport,
    toolSearchProducts,
    toolGetOrderDetails,
    toolGetCustomerInsights,
    executeTool,
    handleJsonRpc,
    getChatGptOpenApiSpec,
    getGeminiToolsSpec,
    getClaudeConfigSnippet
};

export default module.exports;
