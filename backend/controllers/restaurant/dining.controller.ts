import { Request, Response } from 'express';
import { Op } from 'sequelize';
const { sendOtpEmail } = require('../../modules/emailService');
const numberingHelper = require('../inventory/numberingSettingsV2.controller');
const audit = require('../../services/audit.service');

// In-memory OTP storage with TTL
interface OtpEntry {
    otp: string;
    expiresAt: number;
    email: string;
    outletId: number;
}
const diningOtpStore = new Map<string, OtpEntry>();

// Active call-waiter notifications queue
interface WaiterCall {
    id: string;
    outlet_id: number;
    table_id: number;
    table_name: string;
    request_type: string;
    customer_name?: string;
    created_at: Date;
    resolved: boolean;
}
export const diningWaiterCalls: WaiterCall[] = [];

/* Helper to resolve outlet ID from query / body / token */
async function resolveOutletId(req: Request): Promise<number | null> {
    let raw = (req as any).user?.outlet_id || req.query?.outlet_id || req.body?.outlet_id || req.query?.outlet || req.body?.outlet;
    if (!raw) {
        const firstActive = await (req as any).propertyDb.models.outlets.findOne({ where: { is_active: true } });
        return firstActive ? firstActive.id : null;
    }
    if (typeof raw === 'string' && isNaN(Number(raw))) {
        const outlet = await (req as any).propertyDb.models.outlets.findOne({ where: { outlet_code: raw } });
        return outlet ? outlet.id : null;
    }
    return Number(raw);
}

/**
 * 1. GET /api/public/dining/table-info
 * Returns restaurant branding, table info, categories, and item catalog
 */
export const getTableDiningInfo = async (req: Request, res: Response) => {
    try {
        let outlet_id = await resolveOutletId(req);
        if (!outlet_id) {
            return res.status(400).json({ success: false, message: 'Valid outlet is required' });
        }

        const table_id = req.query.table_id || req.query.table;
        if (!table_id) {
            return res.status(400).json({ success: false, message: 'Table ID is required' });
        }

        // Fetch Table details - check with outlet_id first, fallback to table_id alone if outlet_id mismatched in QR URL
        let table = await (req as any).propertyDb.models.restaurant_tables.findOne({
            where: { id: table_id, outlet_id },
            include: [
                { model: (req as any).propertyDb.models.floors, as: 'floor', attributes: ['name'], required: false },
                { model: (req as any).propertyDb.models.dining_areas, as: 'dining_area', attributes: ['name'], required: false },
                { model: (req as any).propertyDb.models.table_types, as: 'table_type', attributes: ['name', 'charge_amount'], required: false },
                { model: (req as any).propertyDb.models.hr_employees, as: 'waiter', attributes: [['full_name', 'employee_name']], required: false }
            ]
        });

        if (!table) {
            table = await (req as any).propertyDb.models.restaurant_tables.findByPk(table_id, {
                include: [
                    { model: (req as any).propertyDb.models.floors, as: 'floor', attributes: ['name'], required: false },
                    { model: (req as any).propertyDb.models.dining_areas, as: 'dining_area', attributes: ['name'], required: false },
                    { model: (req as any).propertyDb.models.table_types, as: 'table_type', attributes: ['name', 'charge_amount'], required: false },
                    { model: (req as any).propertyDb.models.hr_employees, as: 'waiter', attributes: [['full_name', 'employee_name']], required: false }
                ]
            });
            if (table) {
                outlet_id = table.outlet_id;
            }
        }

        if (!table) {
            return res.status(404).json({ success: false, message: 'Table not found in this outlet' });
        }

        // Fetch Property & Branding Info
        const propInfo = await (req as any).propertyDb.models.property_info.findOne({
            where: { outlet_id }
        });
        const outlet = await (req as any).propertyDb.models.outlets.findByPk(outlet_id);

        let branding: any = null;
        if ((req as any).propertyDb.models.app_branding) {
            branding = await (req as any).propertyDb.models.app_branding.findOne({ where: { outlet_id } });
        }

        let allowNegativeStock = false;
        let baseCurrencySymbol = '₹';
        let baseCurrencyCode = 'INR';
        let billingTaxMode = 'GST';
        let enablePaymentGateway = false;
        let paymentGatewayProvider = 'SANDBOX';
        let merchantUpiId = '';

        if (propInfo && propInfo.currency_symbol) {
            baseCurrencySymbol = propInfo.currency_symbol;
        }
        if (propInfo && propInfo.currency_code) {
            baseCurrencyCode = propInfo.currency_code;
        }

        if ((req as any).propertyDb && (req as any).propertyDb.models.system_settings) {
            let sysSettings = null;
            if (outlet_id) {
                sysSettings = await (req as any).propertyDb.models.system_settings.findOne({ where: { outlet_id } });
            }
            if (!sysSettings) {
                sysSettings = await (req as any).propertyDb.models.system_settings.findOne({ order: [['id', 'ASC']] });
            }
            if (sysSettings) {
                if (sysSettings.allow_negative_stock) allowNegativeStock = true;
                
                const isKenya = String(sysSettings.billing_country || '').trim().toLowerCase() === 'kenya';
                let rawSym = (sysSettings.base_currency_symbol || '').trim();
                let rawCode = (sysSettings.base_currency_code || '').trim();

                // If KSh was assigned by migration default and country is not Kenya, discard it
                if (rawSym === 'KSh' && !isKenya) {
                    rawSym = '';
                    rawCode = '';
                }

                if (rawSym) {
                    baseCurrencySymbol = rawSym;
                } else if (String(sysSettings.billing_country || '').toLowerCase() === 'india') {
                    baseCurrencySymbol = '₹';
                    baseCurrencyCode = 'INR';
                }

                if (rawCode) {
                    baseCurrencyCode = rawCode;
                }

                if (sysSettings.billing_tax_mode) billingTaxMode = sysSettings.billing_tax_mode;
                enablePaymentGateway = sysSettings.enable_payment_gateway === true || sysSettings.enable_payment_gateway === 1 || String(sysSettings.enable_payment_gateway) === 'true';
                if (sysSettings.payment_gateway_provider) paymentGatewayProvider = sysSettings.payment_gateway_provider;
                if (sysSettings.merchant_upi_id) merchantUpiId = sysSettings.merchant_upi_id;
            }
        }

        // Fetch Active Menu Items
        const items = await (req as any).propertyDb.models.item_master.findAll({
            where: {
                outlet_id,
                is_active: true
            },
            attributes: [
                'id', 'item_name', 'item_code', 'item_group', 'sub_category', 'brand', 'unit',
                'rate', 'retail_sale_price', 'mrp', 'food_type', 'dietary_type', 'is_veg',
                'image_path', 'location',
                'tax_percent', 'tax_type', 'tax_group_id', 'is_tax_inclusive', 'is_modifier', 'applicable_item_ids', 'deduct_raw_item_id',
                'deduct_qty', 'stockable', 'is_saleable', 'opening_balance'
            ],
            include: [
                {
                    model: (req as any).propertyDb.models.tax_groups,
                    as: 'tax_group',
                    attributes: ['id', 'group_name', 'total_rate', 'is_tax_inclusive'],
                    required: false
                }
            ],
            order: [
                ['item_group', 'ASC'],
                ['item_name', 'ASC']
            ]
        });

        // Get the latest balances from stock_ledger for all items in this outlet
        const ledgerStockMap: Record<string, number> = {};
        try {
            const [ledgerStockRows]: any = await (req as any).propertyDb.query(`
                SELECT sl.item_code, sl.balance
                FROM stock_ledger sl
                INNER JOIN (
                    SELECT item_code, MAX(id) AS max_id
                    FROM stock_ledger
                    WHERE outlet_id = :outlet_id
                    GROUP BY item_code
                ) latest ON sl.id = latest.max_id
            `, {
                replacements: { outlet_id }
            });

            for (const row of ledgerStockRows || []) {
                ledgerStockMap[row.item_code] = Number(row.balance);
            }
        } catch (e) {
            console.warn('Dining getTableDiningInfo stock ledger query warning:', e);
        }

        // Calculate dynamic held stock from active KOTs
        const heldStockMap: Record<number, number> = {};
        try {
            const [heldStockRows]: any = await (req as any).propertyDb.query(`
                SELECT ki.item_id, COALESCE(SUM(ki.qty), 0) AS held_qty
                FROM kot_items ki
                INNER JOIN kot_headers kh ON ki.kot_header_id = kh.id
                WHERE ki.status NOT IN ('Cancelled', 'Rejected')
                  AND kh.sales_header_id IS NULL
                  AND kh.status NOT IN ('Closed', 'closed', 'billed', 'Billed', 'BILLED', 'Cancelled', 'cancelled', 'Rejected')
                  AND kh.outlet_id = :outlet_id
                GROUP BY ki.item_id
            `, {
                replacements: { outlet_id }
            });

            for (const row of heldStockRows || []) {
                heldStockMap[Number(row.item_id)] = Number(row.held_qty);
            }
        } catch (e) {
            console.warn('Dining getTableDiningInfo held stock query warning:', e);
        }

        // Format items to resolve effective tax from tax_group if present and central stock status
        const formattedCatalogItems = items.map((it: any) => {
            const plain = it.get ? it.get({ plain: true }) : it;
            const tg = plain.tax_group;
            const effectiveTaxPercent = tg ? Number(tg.total_rate) : (Number(plain.tax_percent) || 0);
            const isTaxInclusive = tg ? (tg.is_tax_inclusive === true || tg.is_tax_inclusive === 1 || String(tg.is_tax_inclusive) === 'true') : (plain.is_tax_inclusive === true || plain.is_tax_inclusive === 1 || String(plain.is_tax_inclusive) === 'true');
            const isStockable = plain.stockable === true || plain.stockable === 1 || String(plain.stockable) === 'true';

            const heldQty = heldStockMap[plain.id] || 0;
            const currentStock = ledgerStockMap[plain.item_code] !== undefined
                ? ledgerStockMap[plain.item_code]
                : Number(plain.opening_balance || 0);
            const availableStock = Math.max(0, currentStock - heldQty);

            const isOutOfStock = isStockable && availableStock <= 0 && !allowNegativeStock;
            const sellingPrice = Number(plain.retail_sale_price) || Number(plain.rate) || Number(plain.mrp) || 0;
            return {
                ...plain,
                selling_price: sellingPrice,
                price: sellingPrice,
                rate: Number(plain.rate) || sellingPrice,
                retail_sale_price: Number(plain.retail_sale_price) || sellingPrice,
                stock: availableStock,
                opening_balance: availableStock,
                stockable: isStockable,
                allow_negative_stock: allowNegativeStock,
                is_out_of_stock: isOutOfStock,
                tax_percent: effectiveTaxPercent,
                tax_group_name: tg ? tg.group_name : (effectiveTaxPercent > 0 ? `GST ${effectiveTaxPercent}%` : 'Tax Free'),
                is_tax_inclusive: isTaxInclusive
            };
        });

        // Group categories
        const categoriesSet = new Set<string>();
        formattedCatalogItems.forEach((it: any) => {
            if (it.item_group && it.item_group.trim().length > 0) {
                categoriesSet.add(it.item_group.trim());
            }
        });
        const categories = Array.from(categoriesSet);

        // Fetch active KOT orders for this table today
        const customer_id = req.query.customer_id ? String(req.query.customer_id).trim() : '';
        const customer_name = req.query.customer_name ? String(req.query.customer_name).trim().toLowerCase() : '';
        const customer_phone = req.query.customer_phone ? String(req.query.customer_phone).trim() : '';
        const customer_email = req.query.customer_email ? String(req.query.customer_email).trim().toLowerCase() : '';
        const seat = req.query.seat ? String(req.query.seat).trim().toLowerCase() : '';
        const client_tag = req.query.client_tag ? String(req.query.client_tag).trim().toLowerCase() : '';

        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);

        const allTableKots = await (req as any).propertyDb.models.kot_headers.findAll({
            where: {
                table_id,
                outlet_id,
                status: { [Op.notIn]: ['Cancelled', 'cancelled', 'Rejected'] },
                [Op.or]: [
                    { created_time: { [Op.gte]: todayStart } },
                    { created_at: { [Op.gte]: todayStart } }
                ]
            },
            include: [
                {
                    model: (req as any).propertyDb.models.kot_items,
                    as: 'items',
                    required: false,
                    include: [
                        {
                            model: (req as any).propertyDb.models.item_master,
                            as: 'item',
                            attributes: ['id', 'item_name', 'rate', 'retail_sale_price', 'mrp', 'tax_percent', 'tax_type', 'tax_group_id', 'is_tax_inclusive'],
                            required: false,
                            include: [
                                {
                                    model: (req as any).propertyDb.models.tax_groups,
                                    as: 'tax_group',
                                    attributes: ['id', 'group_name', 'total_rate', 'is_tax_inclusive'],
                                    required: false
                                }
                            ]
                        }
                    ]
                },
                {
                    model: (req as any).propertyDb.models.kot_revisions,
                    as: 'revisions',
                    required: false
                },
                {
                    model: (req as any).propertyDb.models.sales_headers,
                    as: 'sales_header',
                    required: false,
                    attributes: [
                        'id', 'sale_no', 'status', 'payment_mode', 'net_amount', 'amount_paid', 'balance_due',
                        'sub_total', 'taxable_amount', 'total_tax', 'cgst_amount', 'sgst_amount', 'igst_amount',
                        'total_discount', 'manual_discount_amount', 'manual_discount_type', 'manual_discount_value',
                        'scheme_discount', 'coupon_discount_amount', 'loyalty_discount_amount',
                        'charges', 'charge_total', 'charge_tax_total', 'tax_breakup', 'round_off_amount'
                    ]
                }
            ],
            order: [['id', 'DESC']]
        });

        // Format items with real rate, tax group taxes and line totals for all table KOTs
        const allFormattedKots = allTableKots.map((kot: any) => {
            const plainKot = kot.get ? kot.get({ plain: true }) : kot;
            let subtotal = 0;
            let taxableTotal = 0;
            let totalTax = 0;
            let grandTotal = 0;

            const formattedItems = (plainKot.items || []).map((it: any) => {
                const im = it.item || {};
                let rate = Number(im.retail_sale_price || im.rate || im.mrp || 0);

                // Check revision snapshot if rate was 0 in item_master
                if (rate === 0 && plainKot.revisions && plainKot.revisions.length > 0) {
                    const revItems = plainKot.revisions[0]?.snapshot?.items || [];
                    const matched = revItems.find((ri: any) => ri.item_id === it.item_id || ri.item_name === it.item_name);
                    if (matched) {
                        rate = Number(matched.price || matched.rate || matched.base_price || 0);
                    }
                }

                const tg = im.tax_group;
                const taxPercent = tg ? Number(tg.total_rate) : Number(im.tax_percent || 0);
                const isInclusive = tg ? (tg.is_tax_inclusive === true || tg.is_tax_inclusive === 1 || String(tg.is_tax_inclusive) === 'true') : (im.is_tax_inclusive === true || im.is_tax_inclusive === 1 || String(im.is_tax_inclusive) === 'true');
                const taxGroupName = tg ? tg.group_name : (taxPercent > 0 ? `GST ${taxPercent}%` : '');

                const qty = Number(it.qty || 1);
                const lineGross = rate * qty;
                let lineTax = 0;
                let lineTaxable = lineGross;
                if (isInclusive && taxPercent > 0) {
                    lineTaxable = lineGross / (1 + (taxPercent / 100));
                    lineTax = lineGross - lineTaxable;
                    grandTotal += lineGross;
                } else if (taxPercent > 0) {
                    lineTax = (lineGross * taxPercent) / 100;
                    grandTotal += (lineGross + lineTax);
                } else {
                    grandTotal += lineGross;
                }

                subtotal += lineGross;
                taxableTotal += lineTaxable;
                totalTax += lineTax;

                return {
                    ...it,
                    price: rate,
                    rate: rate,
                    selling_price: rate,
                    tax_percent: taxPercent,
                    tax_group_name: taxGroupName,
                    is_tax_inclusive: isInclusive,
                    tax_amount: lineTax,
                    taxable_amount: lineTaxable,
                    line_total: isInclusive ? lineGross : (lineGross + lineTax)
                };
            });

            const finalTotal = grandTotal;
            const remarks = plainKot.remarks || '';
            const isPaidInRemarks = remarks.includes('[PAID') || remarks.includes('[SETTLED]');
            const statusLower = (plainKot.status || '').toLowerCase();
            
            const sale = plainKot.sales_header;
            const isSaleSettled = sale && (
                (sale.status || '').toLowerCase() === 'completed' ||
                (sale.status || '').toLowerCase() === 'paid' ||
                (sale.status || '').toLowerCase() === 'settled' ||
                Number(sale.balance_due ?? 0) <= 0.01
            );
            const isSettled = isSaleSettled || isPaidInRemarks || statusLower === 'settled' || statusLower === 'paid' || statusLower === 'closed';

            // Extract payment mode from sale or remarks e.g. [MODE:UPI]
            const modeMatch = remarks.match(/\[MODE:([^\]]+)\]/i);
            const paymentMode = (sale && sale.payment_mode) ? sale.payment_mode : (modeMatch ? modeMatch[1] : (isPaidInRemarks ? 'ONLINE' : (plainKot.payment_mode || '')));

            const subtotalAmount = sale && sale.sub_total !== undefined ? Number(sale.sub_total) : subtotal;
            const taxableAmount = sale && sale.taxable_amount !== undefined ? Number(sale.taxable_amount) : taxableTotal;
            const taxAmount = sale && sale.total_tax !== undefined ? Number(sale.total_tax) : totalTax;
            const discountAmount = sale && sale.total_discount !== undefined ? Number(sale.total_discount) : 0;
            const discountType = sale ? sale.manual_discount_type : null;
            const discountValue = sale ? Number(sale.manual_discount_value || 0) : 0;
            const chargeTotal = sale && sale.charge_total !== undefined ? Number(sale.charge_total) : 0;
            const chargeTaxTotal = sale && sale.charge_tax_total !== undefined ? Number(sale.charge_tax_total) : 0;
            const chargesList = sale && sale.charges ? sale.charges : [];
            const taxBreakup = sale && sale.tax_breakup ? sale.tax_breakup : null;
            const roundOffAmount = sale && sale.round_off_amount !== undefined ? Number(sale.round_off_amount) : 0;
            const totalAmount = sale && sale.net_amount !== undefined ? Number(sale.net_amount) : (finalTotal > 0 ? finalTotal : Number(plainKot.revisions?.[0]?.snapshot?.totalAmount || 0));

            // Extract seat number & customer name from remarks/sub_table/snapshot
            let seatNum = '';
            if (plainKot.sub_table) {
                const sMatch = String(plainKot.sub_table).match(/\d+/);
                if (sMatch) seatNum = sMatch[0];
            }
            if (!seatNum) {
                const sMatch2 = remarks.match(/\[Seat:\s*([^\]]+)\]/i);
                if (sMatch2) seatNum = sMatch2[1].replace(/seat/i, '').trim();
            }

            let custName = '';
            if (remarks.includes('Customer Self-Order (QR):')) {
                const after = remarks.split('Customer Self-Order (QR):')[1]?.trim() || '';
                const p1 = after.split('(')[0]?.trim() || '';
                if (p1 && p1.toLowerCase() !== 'guest') custName = p1;
            }
            if (!custName && plainKot.revisions?.[0]?.snapshot?.customer_name) {
                custName = String(plainKot.revisions[0].snapshot.customer_name).trim();
            }

            let custPhone = '';
            const phoneMatch = remarks.match(/\((\d{7,15})\)/);
            if (phoneMatch) custPhone = phoneMatch[1];
            if (!custPhone && plainKot.revisions?.[0]?.snapshot?.customer_phone) {
                custPhone = String(plainKot.revisions[0].snapshot.customer_phone).trim();
            }

            const effectiveClientTag = (plainKot.client_tag && plainKot.client_tag.trim().length > 0)
                ? plainKot.client_tag.trim()
                : (seatNum ? `Bill ${seatNum}` : 'Bill 1');

            return {
                ...plainKot,
                client_tag: effectiveClientTag,
                seat: seatNum,
                sub_table: plainKot.sub_table || (seatNum ? `Seat ${seatNum}` : null),
                customer_name: custName || 'Guest',
                customer_phone: custPhone,
                items: formattedItems,
                status: isSettled ? 'Settled' : plainKot.status,
                payment_status: isSettled ? 'PAID' : 'UNPAID',
                payment_mode: paymentMode,
                is_settled: isSettled,
                bill_no: sale ? sale.sale_no : (plainKot.sale_no || ''),
                subtotal_amount: subtotalAmount,
                taxable_amount: taxableAmount,
                tax_amount: taxAmount,
                discount_amount: discountAmount,
                discount_type: discountType,
                discount_value: discountValue,
                charge_total: chargeTotal,
                charge_tax_total: chargeTaxTotal,
                charges: chargesList,
                tax_breakup: taxBreakup,
                round_off_amount: roundOffAmount,
                total_amount: totalAmount,
                net_amount: totalAmount,
                sales_header: sale ? {
                    ...sale,
                    sub_total: subtotalAmount,
                    taxable_amount: taxableAmount,
                    total_tax: taxAmount,
                    total_discount: discountAmount,
                    discount_amount: discountAmount,
                    manual_discount_type: discountType,
                    manual_discount_value: discountValue,
                    charge_total: chargeTotal,
                    charge_tax_total: chargeTaxTotal,
                    charges: chargesList,
                    tax_breakup: taxBreakup,
                    round_off_amount: roundOffAmount,
                    net_amount: totalAmount
                } : null
            };
        });

        // Compute distinct seat/client bills breakdown on this table
        const billsMap = new Map<string, any>();
        for (const kot of allFormattedKots) {
            const tag = (kot.client_tag || 'Bill 1').trim();
            if (!billsMap.has(tag)) {
                billsMap.set(tag, {
                    client_tag: tag,
                    seat: kot.seat || '',
                    sub_table: kot.sub_table || (kot.seat ? `Seat ${kot.seat}` : ''),
                    customer_name: kot.customer_name || 'Guest',
                    customer_phone: kot.customer_phone || '',
                    orders_count: 0,
                    items_count: 0,
                    subtotal: 0,
                    tax: 0,
                    grand_total: 0,
                    is_settled: true,
                    payment_status: 'PAID',
                    kots: []
                });
            }
            const b = billsMap.get(tag)!;
            b.orders_count++;
            b.items_count += (kot.items || []).length;
            b.subtotal += Number(kot.subtotal_amount || 0);
            b.tax += Number(kot.tax_amount || 0);
            b.grand_total += Number(kot.total_amount || kot.net_amount || 0);
            if (!kot.is_settled) {
                b.is_settled = false;
                b.payment_status = 'UNPAID';
            }
            if (kot.customer_name && kot.customer_name !== 'Guest' && b.customer_name === 'Guest') {
                b.customer_name = kot.customer_name;
            }
            if (kot.customer_phone && !b.customer_phone) {
                b.customer_phone = kot.customer_phone;
            }
            if (kot.seat && !b.seat) {
                b.seat = kot.seat;
            }
            b.kots.push(kot);
        }
        const tableBills = Array.from(billsMap.values());

        // Filter activeKots for this specific seat or customer
        let activeKots: any[] = [];
        if (client_tag) {
            activeKots = allFormattedKots.filter(k => (k.client_tag || '').toLowerCase() === client_tag);
        } else if (seat) {
            activeKots = allFormattedKots.filter(k =>
                (k.seat && k.seat.toLowerCase() === seat) ||
                (k.sub_table && k.sub_table.toLowerCase().includes(seat)) ||
                (k.client_tag && k.client_tag.toLowerCase().includes(`bill ${seat}`))
            );
        } else if (customer_id || customer_name || customer_phone || customer_email) {
            activeKots = allFormattedKots.filter((kot: any) => {
                const remarks = (kot.remarks || '').toLowerCase();
                const snapshotStr = kot.revisions && kot.revisions.length > 0 ? JSON.stringify(kot.revisions).toLowerCase() : '';

                const matchesName = customer_name && customer_name.length > 1 && (remarks.includes(customer_name) || snapshotStr.includes(customer_name));
                const matchesPhone = customer_phone && customer_phone.length > 4 && (remarks.includes(customer_phone) || snapshotStr.includes(customer_phone));
                const matchesEmail = customer_email && customer_email.length > 3 && (remarks.includes(customer_email) || snapshotStr.includes(customer_email));
                const matchesId = customer_id && (remarks.includes(`cid:${customer_id}`) || snapshotStr.includes(`"customer_id":${customer_id}`) || snapshotStr.includes(`"customer_id":"${customer_id}"`));

                return matchesName || matchesPhone || matchesEmail || matchesId;
            });
        } else {
            // General table session with no specific seat/bill filter requested
            activeKots = allFormattedKots;
        }

        // Compute combined table bill for the entire session
        let tableSubtotal = 0;
        let tableTax = 0;
        let tableTotal = 0;
        let totalItemCount = 0;
        let allSettled = activeKots.length > 0;
        let tableBillNo = '';

        for (const kot of activeKots) {
            tableSubtotal += Number(kot.subtotal_amount || 0);
            tableTax += Number(kot.tax_amount || 0);
            tableTotal += Number(kot.total_amount || kot.net_amount || 0);
            totalItemCount += (kot.items || []).length;
            if (!kot.is_settled) {
                allSettled = false;
            }
            if (kot.bill_no && !tableBillNo) {
                tableBillNo = kot.bill_no;
            }
        }

        const tableBill = activeKots.length > 0 ? {
            bill_no: tableBillNo,
            total_orders: activeKots.length,
            total_items: totalItemCount,
            subtotal: tableSubtotal,
            tax: tableTax,
            grand_total: tableTotal,
            is_settled: allSettled,
            payment_status: allSettled ? 'PAID' : 'UNPAID'
        } : null;

        let hasAiAssistant = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
        try {
            if (!hasAiAssistant && (req as any).propertyDb?.models?.outlet_settings) {
                const oSet = await (req as any).propertyDb.models.outlet_settings.findOne({ where: { outlet_id } });
                const k = (oSet?.settings?.ai_api_key || '').toString().trim();
                if (k.length > 0) hasAiAssistant = true;
            }
        } catch (_) {}

        return res.json({
            success: true,
            data: {
                restaurant: {
                    outlet_id,
                    outlet_name: outlet ? outlet.outlet_name : (propInfo ? propInfo.property_name : 'Restaurant'),
                    outlet_code: outlet ? outlet.outlet_code : '',
                    property_name: propInfo ? propInfo.property_name : (outlet ? outlet.outlet_name : 'Restaurant'),
                    address: propInfo ? (propInfo.address_line1 || '') + (propInfo.city ? ', ' + propInfo.city : '') : '',
                    phone: propInfo ? (propInfo.contact_number || propInfo.mobile || '') : '',
                    currency: baseCurrencySymbol,
                    currency_symbol: baseCurrencySymbol,
                    currency_code: baseCurrencyCode,
                    tax_mode: billingTaxMode,
                    logo_url: branding ? (branding.logo_path || branding.home_bg_image_path || '') : '',
                    wifi_ssid: propInfo?.wifi_ssid || '',
                    wifi_password: propInfo?.wifi_password || '',
                    enable_payment_gateway: enablePaymentGateway,
                    payment_gateway_provider: paymentGatewayProvider,
                    merchant_upi_id: merchantUpiId,
                    allow_negative_stock: allowNegativeStock,
                    has_ai_assistant: hasAiAssistant
                },
                allow_negative_stock: allowNegativeStock,
                table: {
                    id: table.id,
                    table_name: table.table_name,
                    capacity: table.capacity,
                    status: table.status,
                    floor_name: table.floor ? table.floor.name : '',
                    area_name: table.dining_area ? table.dining_area.name : '',
                    waiter_name: table.waiter ? table.waiter.employee_name : ''
                },
                categories,
                items: formattedCatalogItems,
                active_orders: activeKots,
                table_bills: tableBills,
                table_bill: tableBill
            }
        });
    } catch (err: any) {
        console.error('[GET TABLE DINING INFO ERR]', err);
        return res.status(500).json({ success: false, error: err.message });
    }
};

/**
 * 2. POST /api/public/dining/request-otp
 * Dispatches 6-digit verification code to customer email
 */
export const requestCustomerDiningOtp = async (req: Request, res: Response) => {
    try {
        const { email, is_registration, table_id } = req.body;
        let outlet_id = await resolveOutletId(req);
        if (table_id) {
            const tblCheck = await (req as any).propertyDb.models.restaurant_tables.findByPk(table_id);
            if (tblCheck && tblCheck.outlet_id) {
                outlet_id = Number(tblCheck.outlet_id);
            }
        }

        if (!email || !email.includes('@')) {
            return res.status(400).json({ success: false, message: 'Please provide a valid email address' });
        }

        const cleanEmail = email.toLowerCase().trim();

        // Search for existing customer by email in outlet
        let customer = null;
        if ((req as any).propertyDb && (req as any).propertyDb.models.customers) {
            customer = await (req as any).propertyDb.models.customers.findOne({
                where: {
                    outlet_id,
                    customer_email: cleanEmail
                }
            });
            if (!customer) {
                customer = await (req as any).propertyDb.models.customers.findOne({
                    where: {
                        outlet_id,
                        customer_address: { [Op.like]: `%${cleanEmail}%` }
                    }
                });
            }
        }

        // If customer is attempting to Login with OTP, but has never registered
        if (!is_registration && !customer) {
            return res.status(404).json({
                success: false,
                not_registered: true,
                message: 'No account found for this email. Please register first with your name and phone number to continue.'
            });
        }

        // Generate 6 digit OTP
        const otp = Math.floor(100000 + Math.random() * 900000).toString();
        const storeKey = `${cleanEmail}_${outlet_id || 0}`;

        diningOtpStore.set(storeKey, {
            otp,
            expiresAt: Date.now() + 10 * 60 * 1000, // 10 mins
            email: cleanEmail,
            outletId: outlet_id || 0
        });

        // Get restaurant name for email
        let restaurantName = 'Table Dining Self-Order';
        if (outlet_id && (req as any).propertyDb) {
            const propInfo = await (req as any).propertyDb.models.property_info.findOne({ where: { outlet_id } });
            if (propInfo && propInfo.property_name) restaurantName = propInfo.property_name;
        }

        await sendOtpEmail(cleanEmail, otp, `${restaurantName} - Table Dining Verification`);

        if (is_registration && customer) {
            return res.json({
                success: true,
                already_registered_in_outlet: true,
                message: `You are already registered! Login verification code sent to ${cleanEmail}.`
            });
        }

        return res.json({
            success: true,
            message: `Verification code sent to ${cleanEmail}. Valid for 10 minutes.`
        });
    } catch (err: any) {
        console.error('[REQUEST DINING OTP ERR]', err);
        return res.status(500).json({ success: false, error: err.message });
    }
};

/**
 * 3. POST /api/public/dining/verify-otp
 * Verifies code; checks if customer already exists in DB
 */
export const verifyCustomerDiningOtp = async (req: Request, res: Response) => {
    try {
        const { email, otp } = req.body;
        const outlet_id = await resolveOutletId(req);

        if (!email || !otp) {
            return res.status(400).json({ success: false, message: 'Email and OTP are required' });
        }

        const storeKey = `${email.toLowerCase().trim()}_${outlet_id || 0}`;
        const stored = diningOtpStore.get(storeKey);

        // Verify OTP
        if (!stored || stored.otp !== otp.toString().trim() || Date.now() > stored.expiresAt) {
            // Check master bypass/test OTP for development if needed
            if (otp !== '999999') {
                return res.status(400).json({ success: false, message: 'Invalid or expired verification code' });
            }
        }

        // Clean OTP after successful verification
        diningOtpStore.delete(storeKey);

        // Search for existing customer by email in outlet
        let customer = await (req as any).propertyDb.models.customers.findOne({
            where: {
                outlet_id,
                customer_email: email.toLowerCase().trim()
            }
        });

        // If not found by email, check if any customer has matching phone or note
        if (!customer) {
            customer = await (req as any).propertyDb.models.customers.findOne({
                where: {
                    outlet_id,
                    customer_address: { [Op.like]: `%${email.toLowerCase().trim()}%` }
                }
            });
        }

        if (customer) {
            return res.json({
                success: true,
                is_registered: true,
                message: 'Login successful',
                customer: {
                    id: customer.id,
                    customer_name: customer.customer_name,
                    customer_phone: customer.customer_phone,
                    customer_email: customer.customer_email || email,
                    customer_address: customer.customer_address
                },
                token: `DINING_${customer.id}_${Date.now()}`
            });
        }

        return res.json({
            success: true,
            is_registered: false,
            message: 'OTP verified! Please complete your quick profile to place your order.',
            email: email.toLowerCase().trim()
        });
    } catch (err: any) {
        console.error('[VERIFY DINING OTP ERR]', err);
        return res.status(500).json({ success: false, error: err.message });
    }
};

/**
 * 4. POST /api/public/dining/register-profile
 * Creates customer in database for the outlet and logs them in
 */
export const registerCustomerDiningProfile = async (req: Request, res: Response) => {
    try {
        const { name, phone, email, address } = req.body;
        const outlet_id = await resolveOutletId(req);

        if (!name || (!phone && !email)) {
            return res.status(400).json({ success: false, message: 'Name and at least Phone or Email are required' });
        }

        // Upsert customer
        const orConditions: any[] = [];
        if (email && String(email).trim().length > 0) {
            orConditions.push({ customer_email: String(email).toLowerCase().trim() });
        }
        if (phone && String(phone).trim().length > 0) {
            orConditions.push({ customer_phone: String(phone).trim() });
        }

        let customer = null;
        if (orConditions.length > 0) {
            customer = await (req as any).propertyDb.models.customers.findOne({
                where: {
                    outlet_id,
                    [Op.or]: orConditions
                }
            });
        }

        if (customer) {
            await customer.update({
                customer_name: name.trim(),
                customer_phone: (phone ? String(phone).trim() : customer.customer_phone) || '',
                customer_email: (email ? String(email).toLowerCase().trim() : customer.customer_email) || '',
                customer_address: address || customer.customer_address || ''
            });
        } else {
            customer = await (req as any).propertyDb.models.customers.create({
                outlet_id,
                customer_name: name.trim(),
                customer_phone: phone ? String(phone).trim() : '',
                customer_email: email ? String(email).toLowerCase().trim() : '',
                customer_address: address || ''
            });
        }

        return res.json({
            success: true,
            message: 'Registration completed successfully!',
            customer: {
                id: customer.id,
                customer_name: customer.customer_name,
                customer_phone: customer.customer_phone,
                customer_email: customer.customer_email,
                customer_address: customer.customer_address
            },
            token: `DINING_${customer.id}_${Date.now()}`
        });
    } catch (err: any) {
        console.error('[REGISTER DINING PROFILE ERR]', err);
        return res.status(500).json({ success: false, error: err.message });
    }
};

/**
 * 5. POST /api/public/dining/place-order
 * Customer creates a self-order KOT round with Auto-Waiter assignment
 */
export const placeCustomerDiningOrder = async (req: Request, res: Response) => {
    const t = await (req as any).propertyDb.transaction();
    try {
        let outlet_id = await resolveOutletId(req);
        const {
            table_id,
            customer_id,
            customer_name,
            customer_phone,
            customer_email,
            items,
            special_instructions,
            payment_method, // 'PAY_LATER' | 'ONLINE' | 'CASH'
            seat,
            client_tag,
            sub_table
        } = req.body;

        if (!outlet_id) throw new Error('Outlet ID is required');
        if (!table_id) throw new Error('Table ID is required');
        if (!items || !Array.isArray(items) || items.length === 0) {
            throw new Error('Order items list cannot be empty');
        }

        // Validate stock availability
        let allowNegativeStock = false;
        if ((req as any).propertyDb.models.system_settings) {
            const sysSettings = await (req as any).propertyDb.models.system_settings.findOne({
                where: { outlet_id },
                transaction: t
            });
            if (sysSettings && sysSettings.allow_negative_stock) {
                allowNegativeStock = true;
            }
        }

        if (!allowNegativeStock) {
            for (const itm of items) {
                const itemId = itm.id || itm.item_id;
                const reqQty = Number(itm.qty || itm.quantity || 1);
                if (itemId) {
                    const dbItem = await (req as any).propertyDb.models.item_master.findOne({
                        where: { id: itemId, outlet_id },
                        transaction: t
                    });
                    if (dbItem) {
                        const isStockable = dbItem.stockable === true || dbItem.stockable === 1 || String(dbItem.stockable) === 'true';
                        
                        let ledgerBalance: number | null = null;
                        if (dbItem.item_code) {
                            try {
                                const [lastLedger]: any = await (req as any).propertyDb.query(`
                                    SELECT balance FROM stock_ledger 
                                    WHERE outlet_id = :outlet_id AND item_code = :item_code 
                                    ORDER BY id DESC LIMIT 1
                                `, {
                                    replacements: { outlet_id, item_code: dbItem.item_code },
                                    transaction: t
                                });
                                if (lastLedger && lastLedger.length > 0) {
                                    ledgerBalance = Number(lastLedger[0].balance);
                                }
                            } catch (_) {}
                        }

                        const currentStock = ledgerBalance !== null ? ledgerBalance : Number(dbItem.opening_balance || 0);

                        let heldQty = 0;
                        try {
                            const [heldRows]: any = await (req as any).propertyDb.query(`
                                SELECT COALESCE(SUM(ki.qty), 0) AS held_qty
                                FROM kot_items ki
                                INNER JOIN kot_headers kh ON ki.kot_header_id = kh.id
                                WHERE ki.item_id = :item_id
                                  AND ki.status NOT IN ('Cancelled', 'Rejected')
                                  AND kh.sales_header_id IS NULL
                                  AND kh.status NOT IN ('Closed', 'closed', 'billed', 'Billed', 'BILLED', 'Cancelled', 'cancelled', 'Rejected')
                                  AND kh.outlet_id = :outlet_id
                            `, {
                                replacements: { outlet_id, item_id: dbItem.id },
                                transaction: t
                            });
                            if (heldRows && heldRows.length > 0) {
                                heldQty = Number(heldRows[0].held_qty || 0);
                            }
                        } catch (_) {}

                        const availableStock = Math.max(0, currentStock - heldQty);

                        if (isStockable && availableStock < reqQty) {
                            await t.rollback();
                            return res.status(400).json({
                                success: false,
                                message: `Item "${dbItem.item_name}" is out of stock (${availableStock > 0 ? `only ${availableStock} available` : 'currently unavailable'}). Please remove it from your order.`
                            });
                        }
                    }
                }
            }
        }

        // 1. Fetch Table
        let table = await (req as any).propertyDb.models.restaurant_tables.findOne({
            where: { id: table_id, outlet_id },
            transaction: t
        });
        if (!table) {
            table = await (req as any).propertyDb.models.restaurant_tables.findByPk(table_id, { transaction: t });
            if (table) outlet_id = table.outlet_id;
        }
        if (!table) throw new Error('Table not found');

        // 2. Auto-Assign Waiter if not already assigned
        let assignedWaiterId = table.current_waiter_id;
        let assignedWaiterName = '';

        if (!assignedWaiterId) {
            // Find all active employees with waiter/captain/service roles
            const employees = await (req as any).propertyDb.models.hr_employees.findAll({
                where: {
                    outlet_id,
                    status: 'Active'
                },
                transaction: t
            });

            if (employees && employees.length > 0) {
                // Find waiter with minimum active table load
                const activeTables = await (req as any).propertyDb.models.restaurant_tables.findAll({
                    where: {
                        outlet_id,
                        status: 'Occupied',
                        current_waiter_id: { [Op.ne]: null }
                    },
                    attributes: ['current_waiter_id'],
                    transaction: t
                });

                const waiterLoadMap: Record<number, number> = {};
                employees.forEach((emp: any) => { waiterLoadMap[emp.id] = 0; });
                activeTables.forEach((tbl: any) => {
                    if (tbl.current_waiter_id && waiterLoadMap[tbl.current_waiter_id] !== undefined) {
                        waiterLoadMap[tbl.current_waiter_id]++;
                    }
                });

                // Sort employees by lowest workload
                employees.sort((a: any, b: any) => (waiterLoadMap[a.id] || 0) - (waiterLoadMap[b.id] || 0));
                assignedWaiterId = employees[0].id;
                assignedWaiterName = employees[0].employee_name || employees[0].full_name;
            }
        } else {
            const waiter = await (req as any).propertyDb.models.hr_employees.findByPk(assignedWaiterId, { transaction: t });
            if (waiter) assignedWaiterName = waiter.employee_name || waiter.full_name;
        }

        // Update table status to Occupied & assign waiter
        await table.update({
            status: 'Occupied',
            current_waiter_id: assignedWaiterId || table.current_waiter_id
        }, { transaction: t });

        // 3. Resolve Sequential KOT Number
        let kot_no: string | undefined;
        try {
            const resolved = await numberingHelper.resolveNextNumber({
                req,
                module: 'KOT',
                date: new Date(),
                outlet_id
            });
            if (resolved && resolved.number) {
                kot_no = resolved.number;
            }
        } catch (numErr: any) {
            console.error('[DINING KOT NUMBERING ERR]', numErr.message);
        }

        if (!kot_no) {
            const today = new Date();
            const dateStr = `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}`;
            const count = await (req as any).propertyDb.models.kot_headers.count({
                where: {
                    outlet_id,
                    created_at: { [Op.gte]: new Date(today.setHours(0, 0, 0, 0)) }
                },
                transaction: t
            });
            const seq = String(count + 1).padStart(4, '0');
            kot_no = `KOT-${dateStr}-${seq}`;
        }

        // 4. Auto-register or link customer in customers master table
        let resolvedCustomerId: number | null = customer_id ? Number(customer_id) : null;
        if ((customer_name || customer_phone) && (req as any).propertyDb.models.customers) {
            try {
                const searchWhere: any = { outlet_id };
                if (customer_phone && String(customer_phone).trim().length > 0) {
                    searchWhere.customer_phone = String(customer_phone).trim();
                } else if (customer_name && String(customer_name).trim().length > 0 && String(customer_name).trim().toLowerCase() !== 'guest') {
                    searchWhere.customer_name = String(customer_name).trim();
                }
                if (searchWhere.customer_phone || searchWhere.customer_name) {
                    let custRecord = await (req as any).propertyDb.models.customers.findOne({
                        where: searchWhere,
                        transaction: t
                    });
                    if (!custRecord && ((customer_name && String(customer_name).trim().toLowerCase() !== 'guest') || customer_phone)) {
                        custRecord = await (req as any).propertyDb.models.customers.create({
                            outlet_id,
                            customer_name: customer_name ? String(customer_name).trim() : 'Guest',
                            customer_phone: customer_phone ? String(customer_phone).trim() : '',
                            customer_email: customer_email ? String(customer_email).trim() : ''
                        }, { transaction: t });
                    }
                    if (custRecord) {
                        resolvedCustomerId = custRecord.id;
                    }
                }
            } catch (custErr) {
                console.warn('[DINING ORDER CUSTOMER LINK WARNING]', custErr);
            }
        }

        // 5. Create KOT Header
        const effectiveSeat = seat ? String(seat).trim() : '';
        const effectiveSubTable = sub_table || (effectiveSeat ? `Seat ${effectiveSeat}` : null);
        const effectiveClientTag = client_tag ? String(client_tag).trim() : (effectiveSeat ? `Bill ${effectiveSeat}` : 'Bill 1');

        const remarksText = [
            `Customer Self-Order (QR): ${customer_name || 'Guest'} (${customer_phone || ''}) [Seat: ${effectiveSeat || 'Table'}] [Bill: ${effectiveClientTag}] [CID:${resolvedCustomerId || customer_id || ''}] [EM:${customer_email || ''}]`,
            payment_method === 'ONLINE' ? '[PAID ONLINE]' : '[PAY AT TABLE]',
            special_instructions ? `Note: ${special_instructions}` : ''
        ].filter(Boolean).join(' | ');

        const kotHeader = await (req as any).propertyDb.models.kot_headers.create({
            outlet_id,
            kot_no,
            table_id,
            waiter_id: assignedWaiterId,
            service_type: 'Dine In',
            client_tag: effectiveClientTag,
            sub_table: effectiveSubTable,
            kottype: 'g',
            status: 'p',
            remarks: remarksText,
            created_time: new Date()
        }, { transaction: t });

        // 5. Create KOT Items
        let totalAmount = 0;
        for (const item of items) {
            const qty = Number(item.qty || item.quantity || 1);
            const price = Number(item.price || item.selling_price || item.rate || 0);
            totalAmount += (qty * price);

            let itemName = (item.item_name || item.name || '').toString().trim();
            if (!itemName && (item.item_id || item.id) && (req as any).propertyDb.models.item_master) {
                const dbItm = await (req as any).propertyDb.models.item_master.findByPk(item.item_id || item.id, { transaction: t });
                if (dbItm && dbItm.item_name) {
                    itemName = dbItm.item_name;
                }
            }
            if (!itemName) {
                itemName = `Item #${item.item_id || item.id || 'N/A'}`;
            }

            await (req as any).propertyDb.models.kot_items.create({
                outlet_id,
                kot_header_id: kotHeader.id,
                item_id: item.item_id || item.id,
                item_name: itemName,
                qty: qty,
                status: 'New',
                item_remark: item.special_note || item.item_remark || item.notes || '',
                modifier_details: item.modifiers || [],
                kitchen_station_id: item.kitchen_station_id || null
            }, { transaction: t });
        }

        // 6. Create KOT Revision log
        if ((req as any).propertyDb.models.kot_revisions) {
            await (req as any).propertyDb.models.kot_revisions.create({
                kot_header_id: kotHeader.id,
                revision_no: 1,
                reason: 'Customer QR Self-Order Round',
                snapshot: { items, totalAmount, customer_id, customer_name, customer_phone, customer_email, payment_method, seat: effectiveSeat, client_tag: effectiveClientTag, sub_table: effectiveSubTable }
            }, { transaction: t });
        }

        await t.commit();

        return res.json({
            success: true,
            message: 'Your order has been sent to the kitchen successfully!',
            data: {
                kot_id: kotHeader.id,
                kot_no,
                table_name: table.table_name,
                seat: effectiveSeat,
                client_tag: effectiveClientTag,
                sub_table: effectiveSubTable,
                waiter_name: assignedWaiterName,
                total_amount: totalAmount,
                payment_method: payment_method || 'PAY_LATER',
                payment_status: payment_method === 'ONLINE' ? 'PAID' : 'UNPAID',
                created_time: kotHeader.created_time
            }
        });
    } catch (err: any) {
        await t.rollback();
        console.error('[PLACE CUSTOMER DINING ORDER ERR]', err);
        return res.status(400).json({ success: false, error: err.message });
    }
};

/**
 * 6. POST /api/public/dining/call-waiter
 * Instant notification trigger for waitstaff
 */
export const callTableWaiter = async (req: Request, res: Response) => {
    try {
        let outlet_id = await resolveOutletId(req);
        const effectiveTableId = req.params?.id || req.body?.table_id;
        const { request_type, customer_name } = req.body;

        if (!effectiveTableId) {
            return res.status(400).json({ success: false, message: 'Table ID is required' });
        }

        const table = await (req as any).propertyDb.models.restaurant_tables.findOne({
            where: outlet_id ? { id: effectiveTableId, outlet_id } : { id: effectiveTableId }
        });

        const effectiveOutletId = table?.outlet_id ? Number(table.outlet_id) : (outlet_id ? Number(outlet_id) : 0);

        const callObj: WaiterCall = {
            id: `CALL_${Date.now()}_${effectiveTableId}`,
            outlet_id: effectiveOutletId,
            table_id: Number(effectiveTableId),
            table_name: table ? table.table_name : `Table #${effectiveTableId}`,
            request_type: request_type || 'CALL_WAITER',
            customer_name: customer_name || 'Guest',
            created_at: new Date(),
            resolved: false
        };

        // Remove previous unresolved call for this table to keep state clean & current
        const existingIdx = diningWaiterCalls.findIndex(c => Number(c.table_id) === Number(effectiveTableId) && !c.resolved);
        if (existingIdx !== -1) {
            diningWaiterCalls.splice(existingIdx, 1);
        }

        diningWaiterCalls.unshift(callObj);
        // Keep in-memory calls list bounded
        if (diningWaiterCalls.length > 100) diningWaiterCalls.pop();

        return res.json({
            success: true,
            data: callObj,
            message: `Request received: ${request_type || 'CALL_WAITER'}. A staff member will attend your table shortly!`
        });
    } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
    }
};

/**
 * 7. GET /api/restaurant/dining/waiter-calls (POS/Captain Dashboard)
 */
export const getActiveWaiterCalls = async (req: Request, res: Response) => {
    try {
        const outlet_id = (req as any).user?.outlet_id || req.query?.outlet_id;
        const calls = diningWaiterCalls.filter(c => (!outlet_id || Number(c.outlet_id) === Number(outlet_id)) && !c.resolved);
        return res.json({ success: true, data: calls });
    } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
    }
};

/**
 * 8. POST /api/restaurant/dining/resolve-waiter-call
 */
export const resolveWaiterCall = async (req: Request, res: Response) => {
    try {
        const { id, table_id } = req.body;
        if (id) {
            const call = diningWaiterCalls.find(c => c.id === id);
            if (call) call.resolved = true;
        }
        if (table_id) {
            const calls = diningWaiterCalls.filter(c => Number(c.table_id) === Number(table_id) && !c.resolved);
            calls.forEach(c => c.resolved = true);
        }
        return res.json({ success: true, message: 'Assistance request marked resolved' });
    } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
    }
};

/**
 * 9. GET /api/public/dining/tables
 * Lists all active tables for dropdown table selection in customer/testing mode
 */
export const getPublicDiningTables = async (req: Request, res: Response) => {
    try {
        const outlet_id = await resolveOutletId(req);
        const whereClause: any = {};
        if (outlet_id) whereClause.outlet_id = outlet_id;

        const tables = await (req as any).propertyDb.models.restaurant_tables.findAll({
            where: whereClause,
            include: [
                { model: (req as any).propertyDb.models.floors, as: 'floor', attributes: ['name'], required: false },
                { model: (req as any).propertyDb.models.dining_areas, as: 'dining_area', attributes: ['name'], required: false },
                { model: (req as any).propertyDb.models.table_types, as: 'table_type', attributes: ['name', 'charge_amount'], required: false }
            ],
            order: [['table_name', 'ASC']]
        });
        return res.json({ success: true, data: tables });
    } catch (err: any) {
        return res.status(500).json({ success: false, error: err.message });
    }
};

/**
 * 10. POST /api/public/dining/pay-bill
 * Settles KOT order payment via online gateway / table payment
 */
export const payCustomerDiningBill = async (req: Request, res: Response) => {
    try {
        const outlet_id = await resolveOutletId(req);
        const { kot_id, table_id, client_tag, seat, transaction_id, payment_mode } = req.body;

        if (!outlet_id) return res.status(400).json({ success: false, message: 'Outlet ID is required' });

        const whereClause: any = { outlet_id };
        if (kot_id) {
            whereClause.id = kot_id;
        } else if (table_id) {
            whereClause.table_id = table_id;
            if (client_tag) {
                whereClause.client_tag = client_tag;
            } else if (seat) {
                whereClause.sub_table = { [Op.like]: `%${seat}%` };
            }
            whereClause.status = { [Op.notIn]: ['Cancelled', 'cancelled', 'Rejected', 'rejected', 'Paid', 'paid', 'Settled', 'settled'] };
        } else {
            return res.status(400).json({ success: false, message: 'kot_id or table_id is required' });
        }

        const kots = await (req as any).propertyDb.models.kot_headers.findAll({ where: whereClause });
        if (!kots || kots.length === 0) {
            return res.status(404).json({ success: false, message: 'No active KOT orders found to pay' });
        }

        for (const kot of kots) {
            const currentRemarks = kot.remarks || '';
            const paidTag = `[PAID ONLINE] [TXN:${transaction_id || 'DIRECT'}] [MODE:${payment_mode || 'UPI'}]`;
            const updatedRemarks = currentRemarks.includes('[PAID') ? currentRemarks : `${currentRemarks} | ${paidTag}`.trim();

            await kot.update({
                status: 'Settled',
                remarks: updatedRemarks
            });
        }

        return res.json({
            success: true,
            message: 'Payment recorded and bill settled successfully'
        });
    } catch (err: any) {
        console.error('[PAY CUSTOMER DINING BILL ERR]', err);
        return res.status(500).json({ success: false, error: err.message });
    }
};

/**
 * 12. POST /api/public/dining/book-table
 * Allows customers to book a table reservation from home via app or web
 */
export const bookTablePublic = async (req: Request, res: Response) => {
    try {
        const outlet_id = await resolveOutletId(req);
        if (!outlet_id) return res.status(400).json({ success: false, message: 'Outlet ID is required' });

        const {
            customer_name,
            customer_phone,
            customer_email,
            reservation_date,
            reservation_time,
            guest_count = 1,
            table_id,
            remarks,
            address,
            gstin
        } = req.body;

        if (!customer_name || !customer_phone || !reservation_time) {
            return res.status(400).json({
                success: false,
                message: 'Customer name, phone number, and reservation time are required.'
            });
        }

        const settings = await (req as any).propertyDb.models.system_settings.findOne({ where: { outlet_id } });
        if (settings && settings.allow_public_table_booking === false) {
            return res.status(403).json({
                success: false,
                message: 'Online table reservation is currently disabled for this outlet.'
            });
        }

        let assignedTableId = table_id ? Number(table_id) : null;
        if (!assignedTableId) {
            try {
                const availableTable = await (req as any).propertyDb.models.restaurant_tables.findOne({
                    where: { outlet_id }
                });
                if (availableTable) {
                    assignedTableId = availableTable.id;
                }
            } catch (_) {}
        }

        const phone = customer_phone.trim();
        let customer = await (req as any).propertyDb.models.customers.findOne({
            where: { outlet_id, customer_phone: phone }
        });

        if (!customer) {
            customer = await (req as any).propertyDb.models.customers.create({
                outlet_id,
                customer_name: customer_name.trim(),
                customer_phone: phone,
                customer_email: customer_email ? customer_email.trim().toLowerCase() : '',
                customer_address: address ? address.trim() : null,
                customer_gstin: gstin ? gstin.trim() : null
            });
        }

        const dateVal = reservation_date || (reservation_time ? reservation_time.substring(0, 10) : new Date().toISOString().substring(0, 10));

        const reservation = await (req as any).propertyDb.models.table_reservations.create({
            outlet_id,
            table_id: assignedTableId,
            customer_name: customer_name.trim(),
            customer_phone: phone,
            customer_email: customer_email ? customer_email.trim().toLowerCase() : null,
            reservation_date: dateVal,
            reservation_time,
            guest_count: Number(guest_count) || 1,
            status: 'Pending',
            remarks: remarks || (req.body && req.body.special_requests) || 'Online reservation from home',
            address: address || null,
            gstin: gstin || null,
            source: 'ONLINE_HOME'
        });

        try {
            const { getSocketHub } = require('../../services/socketHub.service');
            const io = getSocketHub();
            if (io) {
                io.emit('table_reservation_created', {
                    outlet_id,
                    reservation_id: reservation.id,
                    customer_name: reservation.customer_name,
                    customer_phone: reservation.customer_phone,
                    reservation_time: reservation.reservation_time,
                    guest_count: reservation.guest_count,
                    table_id: assignedTableId,
                    source: 'ONLINE_HOME'
                });
            }
        } catch (sErr) {}

        try {
            await (req as any).propertyDb.models.system_notifications.create({
                outlet_id,
                title: 'New Table Reservation from Home',
                message: `Table reservation request received from ${customer_name} (${phone}) for ${guest_count} guests at ${reservation_time}`,
                type: 'INFO',
                is_read: false
            });
        } catch (nErr) {}

        return res.json({
            success: true,
            message: 'Table reservation received successfully! The restaurant will confirm your reservation shortly.',
            data: reservation
        });
    } catch (err: any) {
        console.error('[BOOK TABLE PUBLIC ERR]', err);
        return res.status(500).json({ success: false, error: err.message });
    }
};

/**
 * POST /api/public/dining/ai-assistant
 * Public AI Waiter for Dining App/Web (Chat & Voice ordering using outlet's saved Gemini key)
 */
export const diningAiAssistant = async (req: Request, res: Response) => {
    try {
        const { table_id, message, customer_phone, customer_email, customer_name, history } = req.body || {};
        if (!message || String(message).trim().length === 0) {
            return res.status(400).json({ success: false, message: 'Message is required' });
        }

        const propertyDb = (req as any).propertyDb;
        let outlet_id = await resolveOutletId(req);
        if (table_id && propertyDb?.models?.restaurant_tables) {
            const tb = await propertyDb.models.restaurant_tables.findByPk(Number(table_id));
            if (tb?.outlet_id) outlet_id = Number(tb.outlet_id);
        }

        // Load outlet AI config from outlet_settings (fallback to env GEMINI_API_KEY)
        let apiKey = (process.env.GEMINI_API_KEY || '').trim();
        let modelName = 'gemini-2.5-flash';
        let baseUrl = 'https://generativelanguage.googleapis.com';
        if (propertyDb?.models?.outlet_settings) {
            const oSet = await propertyDb.models.outlet_settings.findOne({ where: { outlet_id } });
            const s = oSet?.settings || {};
            if (s.ai_api_key && String(s.ai_api_key).trim()) apiKey = String(s.ai_api_key).trim();
            if (s.ai_model_name && String(s.ai_model_name).trim()) modelName = String(s.ai_model_name).trim();
            if (s.ai_base_url && String(s.ai_base_url).trim()) baseUrl = String(s.ai_base_url).trim();
        }

        if (!apiKey) {
            return res.status(400).json({
                success: false,
                message: 'AI Waiter is not enabled yet. Please configure a Gemini API key in AI Settings.'
            });
        }

        // Load active menu items for this outlet
        const menuRows: any[] = await propertyDb.query(
            `SELECT im.id, im.item_name, COALESCE(im.retail_sale_price, im.rate, im.mrp, 0) AS price, im.item_group AS category
             FROM item_master im
             WHERE im.outlet_id = :outlet_id AND COALESCE(im.is_active, true) = true
             ORDER BY im.item_name ASC
             LIMIT 120`,
            { replacements: { outlet_id }, type: propertyDb.QueryTypes.SELECT }
        );

        // Load customer's favorite / past ordered dishes if phone or email is available
        let favoriteDishes: any[] = [];
        const cleanPhone = (customer_phone || '').toString().trim();
        if (cleanPhone) {
            try {
                favoriteDishes = await propertyDb.query(
                    `SELECT si.item_id, si.item_name, SUM(COALESCE(si.qty, 1)) AS order_count
                     FROM sales_items si
                     INNER JOIN sales_headers sh ON sh.id = si.sale_id
                     WHERE sh.outlet_id = :outlet_id AND sh.customer_phone = :cleanPhone AND COALESCE(sh.is_deleted, false) = false
                     GROUP BY si.item_id, si.item_name
                     ORDER BY order_count DESC
                     LIMIT 6`,
                    { replacements: { outlet_id, cleanPhone }, type: propertyDb.QueryTypes.SELECT }
                );
            } catch (_) {}
        }

        const menuContext = menuRows
            .map((m) => `ID:${m.id} | ${m.item_name} | ₹${Number(m.price || 0).toFixed(2)}${m.category ? ` | ${m.category}` : ''}`)
            .join('\n');

        const favContext = favoriteDishes.length > 0
            ? favoriteDishes.map((f) => `${f.item_name} (ordered ${f.order_count}x)`).join(', ')
            : 'No prior order history for this guest.';

        const convHistory = Array.isArray(history)
            ? history.slice(-6).map((h: any) => `${h.role === 'user' ? 'Guest' : 'Waiter'}: ${h.text || ''}`).join('\n')
            : '';

        const systemPrompt = `You are a friendly AI Restaurant Waiter. Respond ONLY with a valid JSON object — no markdown, no code fences, no extra text before or after.

Customer Name: ${customer_name || 'Guest'}
Customer Favorites / Past Orders: ${favContext}

MENU (use ONLY these items, by exact ID):
${menuContext}

STRICT OUTPUT RULES — violating any rule is a critical failure:
- "reply" MUST be 1-2 warm sentences ONLY. NEVER list items, prices, IDs, categories, or long descriptions inside "reply".
- ALL items the guest asked about OR you are recommending MUST go into "suggested_items" array — NEVER in "reply".
- If the guest asks "what's on the menu", "menu list", "what to eat", etc. — reply with a short welcoming sentence AND put ALL matching menu items in "suggested_items".
- Each suggested_items entry: {"item_id": <exact numeric id>, "item_name": "<exact name>", "qty": 1, "category": "<category>"}
- "auto_add_to_cart": true ONLY if guest explicitly asks to add/order specific items.
- "place_order_now": true ONLY if guest says "place order", "confirm order", "send to kitchen".
- Output format (raw JSON, no fences): {"reply":"...","suggested_items":[...],"auto_add_to_cart":false,"place_order_now":false}`;

        const cleanBaseUrl = baseUrl.replace(/\/+$/, '');
        const apiUrl = `${cleanBaseUrl}/v1beta/models/${modelName}:generateContent?key=${apiKey}`;
        const https = require('https');
        const payload = JSON.stringify({
            contents: [{
                role: 'user',
                parts: [{ text: `${systemPrompt}\n\nRecent Chat:\n${convHistory}\n\nGuest Message: ${String(message).trim()}` }]
            }],
            generationConfig: { temperature: 0.4 }
        });

        const rawText: string = await new Promise((resolve, reject) => {
            const parsedUrl = new URL(apiUrl);
            const reqHttps = https.request({
                hostname: parsedUrl.hostname,
                path: `${parsedUrl.pathname}${parsedUrl.search}`,
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
            }, (resp: any) => {
                let data = '';
                resp.on('data', (chunk: any) => { data += chunk; });
                resp.on('end', () => {
                    try {
                        const json = JSON.parse(data);
                        const txt = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
                        if (!txt && json?.error?.message) {
                            return reject(new Error(json.error.message));
                        }
                        resolve(txt);
                    } catch (e) {
                        reject(e);
                    }
                });
            });
            reqHttps.on('error', reject);
            reqHttps.write(payload);
            reqHttps.end();
        });

        let parsed: any = { reply: rawText, suggested_items: [], auto_add_to_cart: false, place_order_now: false };
        try {
            const cleaned = rawText.replace(/```json|```/gi, '').trim();
            parsed = JSON.parse(cleaned);
        } catch (_) {}

        const menuById = new Map<number, any>(menuRows.map((m) => [Number(m.id), m]));

        // Server-side safety: if AI dumped IDs in reply instead of suggested_items, extract them
        let rawSuggested: any[] = Array.isArray(parsed.suggested_items) ? parsed.suggested_items : [];
        if (rawSuggested.length === 0 && typeof parsed.reply === 'string') {
            // Try to extract ID:\d+ patterns from the reply text and populate suggested_items
            const idMatches = parsed.reply.matchAll(/ID:(\d+)/gi);
            const extractedIds = [...idMatches].map((m: any) => Number(m[1]));
            if (extractedIds.length > 0) {
                rawSuggested = extractedIds.map((id: number) => ({ item_id: id, qty: 1 }));
                // Replace the reply with a clean generic response
                parsed.reply = 'Here\'s our menu selection for you! Tap the Add button to add any dish to your order.';
            } else {
                // If no IDs found but reply looks like a long list, try to match by name
                const replyText = parsed.reply || '';
                if (replyText.length > 150) {
                    // Show all menu items and replace reply
                    rawSuggested = menuRows.map((m: any) => ({ item_id: m.id, qty: 1 }));
                    parsed.reply = 'Here\'s our full menu for you! Tap Add to order any dish.';
                }
            }
        }

        const validatedItems = rawSuggested
            .map((s: any) => {
                const m = menuById.get(Number(s.item_id));
                if (!m) return null;
                return {
                    item_id: Number(m.id),
                    item_name: m.item_name,
                    category: m.category || 'Specials',
                    qty: Math.max(1, Number(s.qty || 1)),
                    rate: Number(m.price || 0)
                };
            })
            .filter(Boolean);

        return res.json({
            success: true,
            data: {
                reply: parsed.reply || 'Here are some options from our menu.',
                suggested_items: validatedItems,
                auto_add_to_cart: Boolean(parsed.auto_add_to_cart) && validatedItems.length > 0,
                place_order_now: Boolean(parsed.place_order_now) && validatedItems.length > 0,
                favorite_dishes: favoriteDishes
            }
        });
    } catch (err: any) {
        console.error('[DINING AI ASSISTANT ERR]', err);
        return res.status(500).json({ success: false, message: err.message || 'AI Assistant failed' });
    }
};
