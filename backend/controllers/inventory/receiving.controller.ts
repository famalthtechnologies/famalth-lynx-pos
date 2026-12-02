import { Request, Response } from 'express';
const audit = require('../../services/audit.service');
const { insertLedger } = require('../../services/stockLedger.service');
const { createLedgerEntry } = require('../../services/cashLedger.service');
const { isBankPayment, debitBankBalance } = require('../../services/bankAccount.service');
const numberingHelper = require('./numberingSettingsV2.controller');
const { normalizeDateKey } = require('../../utils/dateQuery');
const { Op } = require('sequelize');

function deriveHeaderStatus(items: any[]) {
    const statuses = items.map(item => String(item.line_status || 'CLOSED').trim().toUpperCase());
    const hasOpen = statuses.includes('OPEN');
    const hasClosed = statuses.includes('CLOSED');
    const allCancelled = statuses.length > 0 && statuses.every(status => status === 'CANCELLED');

    if (allCancelled) return 'CANCELLED';
    if (hasOpen && hasClosed) return 'PARTIAL';
    if (hasOpen) return 'OPEN';
    return 'CLOSED';
}

function normalizeLineStatus(value: any, fallback = 'CLOSED') {
    const normalized = String(value || fallback).trim().toUpperCase();
    return normalized === 'OPEN' ? 'OPEN' : 'CLOSED';
}

async function syncItemPricing({ req, itemCode, itemId, purchaseRate, saleRate, isTaxInclusive, transaction }: any) {
    if (!itemCode && !itemId) return;
    const outlet_id = (req as any).user?.outlet_id;
    if (!outlet_id) return;

    const where: any = { outlet_id };
    if (itemId) {
        where.id = itemId;
    } else {
        where.item_code = itemCode;
    }

    const item = await (req as any).propertyDb.models.item_master.findOne({
        where,
        transaction
    });

    if (!item) return;

    const resolvedItemId = item.id || itemId || null;
    const resolvedItemCode = item.item_code || itemCode || '';

    // Calculate cumulative goods receipt quantities and costs for this item across all active (non-cancelled) GRNs
    const [grnAgg]: any = await (req as any).propertyDb.query(`
        SELECT 
            COALESCE(SUM(CAST(gri.qty AS NUMERIC)), 0) AS total_grn_qty,
            COALESCE(SUM(CAST(gri.qty AS NUMERIC) * CAST(gri.rate AS NUMERIC)), 0) AS total_grn_cost
        FROM goods_receipt_items gri
        INNER JOIN goods_receipts gr ON gri.grn_id = gr.id
        WHERE gr.outlet_id = :outlet_id
          AND UPPER(COALESCE(gr.status, '')) != 'CANCELLED'
          AND (
              (:item_id IS NOT NULL AND gri.item_id = :item_id)
              OR (gri.item_code = :item_code)
          )
          AND CAST(gri.qty AS NUMERIC) > 0
    `, {
        replacements: {
            outlet_id,
            item_id: resolvedItemId,
            item_code: resolvedItemCode
        },
        transaction
    });

    const totalGrnQty = Number(grnAgg?.[0]?.total_grn_qty || 0);
    const totalGrnCost = Number(grnAgg?.[0]?.total_grn_cost || 0);

    // Incorporate opening balance and opening rate if present
    const openingQty = Math.max(0, Number(item.opening_balance || 0));
    let openingRate = 0;
    const payload: any = {};

    if (openingQty > 0) {
        if (item.opening_rate !== null && item.opening_rate !== undefined && Number(item.opening_rate) > 0) {
            openingRate = Number(item.opening_rate);
        } else if (Number(item.rate) > 0) {
            openingRate = Number(item.rate);
            payload.opening_rate = openingRate;
        } else if (purchaseRate !== undefined && purchaseRate !== null && Number(purchaseRate) > 0) {
            openingRate = Number(purchaseRate);
            payload.opening_rate = openingRate;
        }
    }

    const openingCost = openingQty * openingRate;
    const combinedQty = totalGrnQty + openingQty;
    const combinedCost = totalGrnCost + openingCost;

    let avgRate = 0;
    if (combinedQty > 0 && combinedCost > 0) {
        avgRate = Number((combinedCost / combinedQty).toFixed(2));
    } else if (totalGrnQty > 0 && totalGrnCost > 0) {
        avgRate = Number((totalGrnCost / totalGrnQty).toFixed(2));
    } else if (purchaseRate !== undefined && purchaseRate !== null && Number(purchaseRate) > 0) {
        avgRate = Number(purchaseRate);
    } else {
        avgRate = Number(item.rate) || 0;
    }

    if (!Number.isFinite(avgRate) || avgRate < 0) {
        avgRate = 0;
    }

    // Set Buy Rate in item_master as the calculated Average Rate
    payload.rate = avgRate;
    payload.average_rate = avgRate;

    if (saleRate !== undefined && saleRate !== null) {
        payload.retail_sale_price = Number(saleRate) || 0;
    }
    if (isTaxInclusive !== undefined && isTaxInclusive !== null) {
        payload.is_tax_inclusive = isTaxInclusive === true || isTaxInclusive === 'true' || isTaxInclusive === 1;
    }

    await item.update(payload, { transaction });
}

export const createReceiving = async (req: Request, res: Response) => {
    const t = await (req as any).propertyDb.transaction();

    try {
        const outlet_id = (req as any).user.outlet_id;
        let user_id: number | null = Number((req as any).user?.id) || null;
        if (user_id) {
            const exists = await (req as any).propertyDb.models.users.findByPk(user_id, {
                attributes: ['id'],
                transaction: t,
                bypassOutletFilter: true
            }).catch(() => null);
            if (!exists) user_id = null;
        }
        if (!user_id) {
            const fallbackUser = await (req as any).propertyDb.models.users.findOne({
                where: { outlet_id },
                attributes: ['id'],
                order: [['id', 'ASC']],
                transaction: t,
                bypassOutletFilter: true
            }).catch(() => null);
            user_id = fallbackUser ? Number(fallbackUser.id) : null;
        }

        const {
            grn_no,
            manual_no,
            po_no,
            supplier_id,
            receipt_date,
            supplier_bill_no,
            status,
            round_off_amount,
            round_off,
            items = []
        } = req.body;

        if (po_no && String(po_no).trim().length > 0) {
            const purchaseOrder = await (req as any).propertyDb.models.purchase_orders.findOne({
                where: { id: po_no, outlet_id },
                transaction: t
            });
            if (!purchaseOrder) {
                await t.rollback();
                return res.status(404).json({ success: false, message: 'Purchase order not found' });
            }
            if (String(purchaseOrder.approval_status || 'APPROVED').toUpperCase() !== 'APPROVED') {
                await t.rollback();
                return res.status(400).json({
                    success: false,
                    message: 'Purchase order must be approved before receiving goods'
                });
            }
        }

        const billNo = String(supplier_bill_no || '').trim();
        if (!billNo || billNo === '0') {
            await t.rollback();
            return res.status(400).json({
                success: false,
                message: 'Supplier bill no cannot be 0 or blank'
            });
        }

        let effectiveGrnNo = String(grn_no || '').trim();
        // On actual insert, ALWAYS mint official sequential GRN number atomically from DB
        try {
            const numberingHelper = require('./numberingSettingsV2.controller');
            const resolved = await numberingHelper.allocateNextNumber({
                db: (req as any).propertyDb,
                module: 'RECEIVING',
                date: receipt_date || new Date(),
                outlet_id,
                transaction: t
            });
            if (resolved && resolved.number) {
                effectiveGrnNo = resolved.number;
            }
        } catch (seqErr: any) {
            console.warn('[GRN SEQ] Auto-resolve numbering warning:', seqErr?.message || seqErr);
        }

        let total = 0, gst = 0;
        items.forEach((i: any) => {
            const lineAmt = (Number(i.qty) || 0) * (Number(i.rate) || 0);
            total += lineAmt;
            gst += lineAmt * (Number(i.tax) || 0) / 100;
        });

        const unroundedNet = Number((total + gst).toFixed(2));
        let roundOffVal = 0;
        if (req.body.round_off_amount !== undefined && req.body.round_off_amount !== null) {
            roundOffVal = Number(req.body.round_off_amount);
        } else if (req.body.round_off !== undefined && req.body.round_off !== null) {
            roundOffVal = Number(req.body.round_off);
        } else if (req.body.net_amount !== undefined || req.body.netAmount !== undefined) {
            const bodyNet = Number(req.body.net_amount ?? req.body.netAmount);
            if (Number.isFinite(bodyNet) && bodyNet > 0 && Math.abs(bodyNet - unroundedNet) <= 1.0) {
                roundOffVal = Number((bodyNet - unroundedNet).toFixed(2));
            } else {
                roundOffVal = Number((Math.round(unroundedNet) - unroundedNet).toFixed(2));
            }
        } else {
            roundOffVal = Number((Math.round(unroundedNet) - unroundedNet).toFixed(2));
        }
        const netAmount = Number((unroundedNet + roundOffVal).toFixed(2));
        const existingBill = await (req as any).propertyDb.models.supplier_bills.findOne({
            where: {
                outlet_id,
                supplier_id,
                bill_no: supplier_bill_no
            },
            transaction: t
        });

        if (existingBill) {
            await t.rollback();
            return res.status(409).json({
                success: false,
                message: `Supplier bill no ${supplier_bill_no} already exists for this vendor`
            });
        }

        // 1️⃣ CREATE GRN
        const grn = await (req as any).propertyDb.models.goods_receipts.create({
            outlet_id,
            grn_no: effectiveGrnNo,
            manual_no,
            po_no,
            supplier_id,
            receipt_date,
            supplier_bill_no,
            total_amount: total,
            total_gst: Number(gst.toFixed(2)),
            round_off_amount: roundOffVal,
            net_amount: netAmount,
            status: status || 'CLOSED',
            created_by: user_id
        }, { transaction: t });

        // 2️⃣ GRN ITEMS + STOCK LEDGER
        for (const i of items) {
            const amount = (Number(i.qty) || 0) * (Number(i.rate) || 0);
            const taxAmount = amount * (Number(i.tax) || 0) / 100;
            await (req as any).propertyDb.models.goods_receipt_items.create({
                grn_id: grn.id,
                item_id: i.item_id || null,
                item_code: i.code,
                item_name: i.name,
                brand: i.brand,
                unit: i.unit,
                qty: i.qty,
                rate: i.rate,
                tax: i.tax,
                amount,
                gst_amount: taxAmount,
                tax_amount: taxAmount,
                total_after_tax: amount + taxAmount,
                department: i.department || null,
                sale_rate: i.sale_rate !== undefined && i.sale_rate !== null ? Number(i.sale_rate) : null,
                expiry_date: i.expiry_date,
                remarks: i.remarks || null
            }, { transaction: t });
            const isSaleInclusive = (i.is_sale_tax_inclusive !== undefined && i.is_sale_tax_inclusive !== null)
                ? (i.is_sale_tax_inclusive === true || i.is_sale_tax_inclusive === 'true' || i.is_sale_tax_inclusive === 1)
                : (i.is_tax_inclusive !== undefined && i.is_tax_inclusive !== null
                    ? (i.is_tax_inclusive === true || i.is_tax_inclusive === 'true' || i.is_tax_inclusive === 1)
                    : undefined);
            const saleRateVal = (i.sale_rate !== undefined && i.sale_rate !== null && String(i.sale_rate).trim() !== '') ? Number(i.sale_rate) : undefined;
            await syncItemPricing({
                req,
                itemId: i.item_id,
                itemCode: i.code,
                purchaseRate: (i.original_rate !== undefined && i.original_rate !== null && Number(i.original_rate) > 0) ? i.original_rate : i.rate,
                saleRate: saleRateVal,
                isTaxInclusive: isSaleInclusive,
                transaction: t
            });


            await insertLedger({
                db: (req as any).propertyDb,
                outlet_id,
                item_code: i.code,
                txn_date: receipt_date,
                txn_type: 'IN',
                ref_no: effectiveGrnNo,
                qty_in: i.qty,
                transaction: t
            });
        }

        // 3️⃣ CREATE SUPPLIER BILL (UNPAID)
        const createdBill = await (req as any).propertyDb.models.supplier_bills.create({
            outlet_id,
            supplier_id,
            bill_no: supplier_bill_no,
            bill_date: receipt_date,
            bill_amount: netAmount,
            round_off_amount: roundOffVal,
            paid_amount: 0,
            status: 'UNPAID'
        }, { transaction: t });

        // 4️⃣ CREATE CASH LEDGER ENTRY FOR RECEIVING (OUTSTANDING)
        const supplier = await (req as any).propertyDb.models.supplier_master.findByPk(supplier_id, { transaction: t });
        await createLedgerEntry({
            db: (req as any).propertyDb,
            outlet_id,
            txn_date: receipt_date,
            transaction_type: 'PURCHASE_GRN',
            reference_type: 'SUPPLIER_BILL',
            reference_id: createdBill.id,
            reference_no: effectiveGrnNo,
            party_name: supplier?.supplier_name || null,
            payment_method: 'CREDIT',
            amount_in: 0,
            amount_out: 0,
            adjustment_amount: netAmount,
            notes: `Stock received against GRN #${effectiveGrnNo} (Bill #${supplier_bill_no || 'N/A'}) - outstanding ${netAmount}`,
            created_by: user_id,
            transaction: t
        });

        if (po_no && po_no.toString().trim() !== '') {
            for (const item of items) {
                const itemId = Number(item.item_id);

                if (!Number.isFinite(itemId)) continue;

                await (req as any).propertyDb.models.purchase_order_items.update(
                    { line_status: normalizeLineStatus(item.line_status, 'CLOSED') },
                    {
                        where: {
                            po_id: po_no,
                            item_id: itemId,
                            line_status: 'OPEN'
                        },
                        transaction: t
                    }
                );
            }

            const poItems = await (req as any).propertyDb.models.purchase_order_items.findAll({
                where: { po_id: po_no },
                transaction: t
            });

            await (req as any).propertyDb.models.purchase_orders.update(
                { status: deriveHeaderStatus(poItems) },
                {
                    where: {
                        id: po_no,
                        outlet_id
                    },
                    transaction: t
                }
            );
        }
        await audit.log({
            req,
            module: 'RECEIVING',
            action: 'CREATE',
            table: 'goods_receipts',
            recordId: grn.id,
            newData: req.body
        });
        await t.commit();

        // Auto-create accounting voucher for Purchase GRN after transaction commit
        try {
            const supplier = await (req as any).propertyDb.models.supplier_master.findByPk(supplier_id);
            const header = await (req as any).propertyDb.models.accounting_vouchers.create({
                outlet_id,
                voucher_no: effectiveGrnNo,
                voucher_type: 'PURCHASE',
                voucher_date: receipt_date,
                total_debit: netAmount,
                total_credit: netAmount,
                narration: `Purchase GRN #${effectiveGrnNo} received from ${supplier?.supplier_name || 'Vendor'} (Bill No: ${supplier_bill_no || 'N/A'})`,
                payment_mode: 'CREDIT',
                status: 'POSTED',
                created_by: user_id
            });

            await (req as any).propertyDb.models.voucher_lines.bulkCreate([
                {
                    voucher_id: header.id,
                    line_type: 'DEBIT',
                    account_name: 'Purchase Account',
                    account_type: 'EXPENSE',
                    debit_amount: netAmount,
                    credit_amount: 0
                },
                {
                    voucher_id: header.id,
                    line_type: 'CREDIT',
                    account_name: supplier?.supplier_name || 'Accounts Payable',
                    account_type: 'LIABILITY',
                    debit_amount: 0,
                    credit_amount: netAmount
                }
            ]);
        } catch (vErr) {
            console.error('Error auto-creating purchase GRN voucher:', vErr);
        }

        res.json({
            success: true,
            message: 'Stock received & supplier bill created',
            grn_no: effectiveGrnNo
        });

    } catch (err: any) {
        console.error("❌ FULL ERROR:", err);

        if (err.errors) {
            console.error("❌ VALIDATION DETAILS:");
            err.errors.forEach((e: any) => {
                console.error("Field:", e.path);
                console.error("Message:", e.message);
                console.error("Value:", e.value);
            });
        }

        await t.rollback();

        if (
            err?.name === 'SequelizeUniqueConstraintError' &&
            err?.table === 'supplier_bills'
        ) {
            return res.status(409).json({
                success: false,
                message: `Supplier bill no ${(req.body as any)?.supplier_bill_no || ''} already exists for this vendor`
            });
        }

        res.status(500).json({
            success: false,
            error: err.message,
            details: err.errors || null
        });
    }
};

export const updateReceivingItem = async (req: Request, res: Response) => {
    const t = await (req as any).propertyDb.transaction();

    try {
        const { qty, rate, tax, expiry_date, sale_rate, remarks } = req.body;

        const item = await (req as any).propertyDb.models.goods_receipt_items.findByPk(req.params.id);

        if (!item) {
            return res.status(404).json({ success: false, message: 'Item not found' });
        }

        const oldQty = item.qty;
        const diffQty = qty - oldQty;

        await item.update({
            qty,
            rate,
            tax,
            amount: qty * rate,
            gst_amount: (qty * rate) * tax / 100,
            tax_amount: (qty * rate) * tax / 100,
            total_after_tax: (qty * rate) + ((qty * rate) * tax / 100),
            expiry_date,
            remarks: remarks || null
        }, { transaction: t });

        const isSaleInclusive = (req.body.is_sale_tax_inclusive !== undefined && req.body.is_sale_tax_inclusive !== null)
            ? (req.body.is_sale_tax_inclusive === true || req.body.is_sale_tax_inclusive === 'true' || req.body.is_sale_tax_inclusive === 1)
            : (req.body.is_tax_inclusive !== undefined
                ? (req.body.is_tax_inclusive === true || req.body.is_tax_inclusive === 'true' || req.body.is_tax_inclusive === 1)
                : undefined);

        await syncItemPricing({
            req,
            itemId: item.item_id,
            itemCode: item.item_code,
            purchaseRate: (req.body.original_rate !== undefined && req.body.original_rate !== null && Number(req.body.original_rate) > 0) ? req.body.original_rate : rate,
            saleRate: sale_rate,
            isTaxInclusive: isSaleInclusive,
            transaction: t
        });

        // STOCK LEDGER ADJUSTMENT
        if (diffQty !== 0) {
            if (diffQty > 0) {
                // MORE RECEIVED → STOCK IN
                await (req as any).propertyDb.models.stock_ledger.create({
                    outlet_id: item.outlet_id,
                    item_code: item.item_code,
                    txn_date: new Date(),
                    txn_type: 'GRN_UPDATE',
                    ref_no: `GRN-UPD-${item.grn_id}`,
                    qty_in: diffQty,
                    qty_out: 0
                }, { transaction: t });
            } else {
                // LESS RECEIVED → STOCK OUT (REVERSAL)
                const { insertLedger } = require('../../services/stockLedger.service');
                await insertLedger({
                    db: (req as any).propertyDb,
                    outlet_id: item.outlet_id,
                    item_code: item.item_code,
                    txn_date: new Date(),
                    txn_type: 'GRN_REVERSE',
                    ref_no: `GRN-UPD-${item.grn_id}`,
                    qty_out: Math.abs(diffQty),
                    transaction: t,
                    allow_negative: false
                });
            }
        }

        await t.commit();

        await audit.log({
            req,
            module: 'RECEIVING',
            action: 'UPDATE_ITEM',
            table: 'goods_receipt_items',
            recordId: item.id,
            oldData: { qty: oldQty },
            newData: { qty }
        });

        res.json({ success: true });

    } catch (err: any) {
        await t.rollback();
        res.status(500).json({ success: false, error: err.message });
    }
};

export const modifyReceiving = async (req: Request, res: Response) => {
    const t = await (req as any).propertyDb.transaction();

    try {
        const { id } = req.params;
        const { supplier_id, items = [] } = req.body;

        const outlet_id = (req as any).user.outlet_id;

        const grn = await (req as any).propertyDb.models.goods_receipts.findOne({
            where: { id, outlet_id }
        });

        if (!grn) {
            return res.status(404).json({ success: false });
        }

        if (grn.status === 'CANCELLED') {
            return res.status(400).json({
                success: false,
                message: 'GRN cancelled'
            });
        }

        /// UPDATE SUPPLIER
        await grn.update(
            { supplier_id },
            { transaction: t }
        );

        let total = 0;
        let gst = 0;

        for (const i of items) {
            const item = await (req as any).propertyDb.models.goods_receipt_items.findByPk(i.id);

            if (!item) continue;

            const oldQty = item.qty;
            const diffQty = i.qty - oldQty;

            const taxRate = Number(i.tax ?? item.tax ?? 0);
            const saleRate = i.sale_rate !== undefined && i.sale_rate !== null ? Number(i.sale_rate) : null;
            const expiryDate = i.expiry_date !== undefined ? (i.expiry_date ? String(i.expiry_date).split('T')[0] : null) : item.expiry_date;

            /// UPDATE ITEM
            await item.update({
                qty: i.qty,
                rate: i.rate,
                sale_rate: saleRate,
                expiry_date: expiryDate,
                tax: taxRate,
                amount: i.qty * i.rate,
                gst_amount: (i.qty * i.rate) * taxRate / 100,
                tax_amount: (i.qty * i.rate) * taxRate / 100,
                total_after_tax: (i.qty * i.rate) + ((i.qty * i.rate) * taxRate / 100),
                remarks: i.remarks || null
            }, { transaction: t });

            const isSaleInclusive = (i.is_sale_tax_inclusive !== undefined && i.is_sale_tax_inclusive !== null)
                ? (i.is_sale_tax_inclusive === true || i.is_sale_tax_inclusive === 'true' || i.is_sale_tax_inclusive === 1)
                : (i.is_tax_inclusive !== undefined
                    ? (i.is_tax_inclusive === true || i.is_tax_inclusive === 'true' || i.is_tax_inclusive === 1)
                    : undefined);

            await syncItemPricing({
                req,
                itemId: item.item_id,
                itemCode: item.item_code,
                purchaseRate: (i.original_rate !== undefined && i.original_rate !== null && Number(i.original_rate) > 0) ? i.original_rate : i.rate,
                saleRate: saleRate !== null ? saleRate : undefined,
                isTaxInclusive: isSaleInclusive,
                transaction: t
            });

            /// LEDGER ADJUSTMENT
            if (diffQty !== 0) {
                if (diffQty > 0) {
                    await insertLedger({
                        db: (req as any).propertyDb,
                        outlet_id,
                        item_code: item.item_code,
                        txn_date: new Date(),
                        txn_type: 'GRN_MODIFY_IN',
                        ref_no: grn.grn_no,
                        qty_in: diffQty,
                        transaction: t
                    });
                } else {
                    await insertLedger({
                        db: (req as any).propertyDb,
                        outlet_id,
                        item_code: item.item_code,
                        txn_date: new Date(),
                        txn_type: 'GRN_MODIFY_OUT',
                        ref_no: grn.grn_no,
                        qty_out: Math.abs(diffQty),
                        transaction: t
                    });
                }
            }

            total += (Number(i.qty) || 0) * (Number(i.rate) || 0);
            gst += ((Number(i.qty) || 0) * (Number(i.rate) || 0)) * taxRate / 100;
        }

        const unroundedNet = Number((total + gst).toFixed(2));
        let roundOffVal = 0;
        if (req.body.round_off_amount !== undefined && req.body.round_off_amount !== null) {
            roundOffVal = Number(req.body.round_off_amount);
        } else if (req.body.round_off !== undefined && req.body.round_off !== null) {
            roundOffVal = Number(req.body.round_off);
        } else if (req.body.net_amount !== undefined || req.body.netAmount !== undefined) {
            const bodyNet = Number(req.body.net_amount ?? req.body.netAmount);
            if (Number.isFinite(bodyNet) && bodyNet > 0 && Math.abs(bodyNet - unroundedNet) <= 1.0) {
                roundOffVal = Number((bodyNet - unroundedNet).toFixed(2));
            } else {
                roundOffVal = Number((Math.round(unroundedNet) - unroundedNet).toFixed(2));
            }
        } else if (grn.round_off_amount !== undefined && grn.round_off_amount !== null && Number(grn.round_off_amount) !== 0) {
            roundOffVal = Number(grn.round_off_amount);
        } else {
            roundOffVal = Number((Math.round(unroundedNet) - unroundedNet).toFixed(2));
        }
        const netAmount = Number((unroundedNet + roundOffVal).toFixed(2));

        /// UPDATE GRN TOTAL
        await grn.update({
            total_amount: Number(total.toFixed(2)),
            total_gst: Number(gst.toFixed(2)),
            round_off_amount: roundOffVal,
            net_amount: netAmount
        }, { transaction: t });

        const Bill = (req as any).propertyDb.models.supplier_bills;

        const bill = await Bill.findOne({
            where: {
                bill_no: grn.supplier_bill_no,
                supplier_id: supplier_id
            },
            transaction: t
        });

        if (!bill) {
            throw new Error('Supplier bill not found');
        }

        // 2️⃣ Calculate status
        const totalPaid = Number(bill.paid_amount || 0);
        const totalBill = Number(netAmount);

        let status = 'UNPAID';

        if (totalPaid >= totalBill) {
            status = 'PAID';
        } else if (totalPaid > 0) {
            status = 'PARTIAL';
        }

        /// UPDATE SUPPLIER BILL
        await (req as any).propertyDb.models.supplier_bills.update({
            bill_amount: netAmount,
            status: status
        }, {
            where: {
                bill_no: grn.supplier_bill_no,
                supplier_id: supplier_id
            },
            transaction: t
        });

        await (req as any).propertyDb.models.system_notifications.create({
            outlet_id: (req as any).user.outlet_id,
            module: 'RECEIVING',
            title: 'Receiving Modified',
            message: `GRN #${grn.grn_no} was modified`,
            type: 'WARNING',
            entity_id: 0
        }, { transaction: t });

        await t.commit();

        res.json({
            success: true,
            message: 'Receiving modified successfully'
        });

    } catch (err: any) {
        await t.rollback();
        res.status(500).json({
            success: false,
            error: err.message
        });
    }
};

export const getReceivingByDate = async (req: Request, res: Response) => {
    try {
        const outlet_id = (req as any).user.outlet_id;
        const { date, from_date, to_date } = req.query as any;

        let dateClause: any = {};
        if (from_date && to_date) {
            const normFrom = normalizeDateKey(from_date) || from_date;
            const normTo = normalizeDateKey(to_date) || to_date;
            dateClause = { [Op.between]: [normFrom, normTo] };
        } else if (date) {
            const normalizedDate = normalizeDateKey(date) || date;
            dateClause = normalizedDate;
        }

        const where: any = { outlet_id };
        if (date || (from_date && to_date)) {
            where.receipt_date = dateClause;
        }

        const data = await (req as any).propertyDb.models.goods_receipts.findAll({
            where,
            include: [
                {
                    model: (req as any).propertyDb.models.supplier_master,
                    as: 'supplier',
                    attributes: ['id', 'supplier_code', 'supplier_name', 'phone', 'address', 'gstin']
                },
                {
                    model: (req as any).propertyDb.models.goods_receipt_items,
                    as: 'items',
                    attributes: ['id', 'qty', 'rate', 'tax', 'amount', 'tax_amount', 'total_after_tax']
                }
            ],
            order: [['created_at', 'DESC'], ['id', 'DESC']]
        });

        const formatted = data.map((grn: any) => {
            const json = grn.toJSON();
            let net = Number(json.net_amount || json.total_amount || 0);
            if (net === 0 && Array.isArray(json.items) && json.items.length > 0) {
                net = json.items.reduce((sum: number, it: any) => sum + (Number(it.amount || (it.qty * it.rate)) + Number(it.tax_amount || 0)), 0);
            }
            json.net_amount = net;
            json.total_amount = net;
            json.supplier_name = json.supplier?.supplier_name || (json.supplier_id ? `Supplier #${json.supplier_id}` : 'N/A');
            return json;
        });

        res.json({
            success: true,
            data: formatted
        });

    } catch (err: any) {
        res.status(500).json({
            success: false,
            error: err.message
        });
    }
};

export const getReceivingDetails = async (req: Request, res: Response) => {
    try {
        const outlet_id = (req as any).user.outlet_id;
        const { id } = req.params;

        const grn = await (req as any).propertyDb.models.goods_receipts.findOne({
            where: { id, outlet_id },
            include: [
                {
                    model: (req as any).propertyDb.models.goods_receipt_items,
                    as: 'items'
                }
            ]
        });

        if (!grn) {
            return res.status(404).json({
                success: false,
                message: 'GRN not found'
            });
        }

        const grnJson = grn.toJSON();
        if (Array.isArray(grnJson.items) && grnJson.items.length > 0) {
            const itemCodes = grnJson.items.map((it: any) => it.item_code).filter(Boolean);
            const masterItems = await (req as any).propertyDb.models.item_master.findAll({
                where: {
                    outlet_id,
                    item_code: itemCodes
                },
                attributes: ['item_code', 'retail_sale_price']
            });
            const priceMap = new Map<string, number>();
            masterItems.forEach((m: any) => {
                priceMap.set(String(m.item_code), Number(m.retail_sale_price) || 0);
            });

            grnJson.items = grnJson.items.map((it: any) => {
                const currentSaleRate = it.sale_rate !== null && it.sale_rate !== undefined ? Number(it.sale_rate) : null;
                const fallbackRate = priceMap.get(String(it.item_code)) ?? 0;
                return {
                    ...it,
                    sale_rate: (currentSaleRate !== null && currentSaleRate > 0) ? currentSaleRate : fallbackRate
                };
            });
        }

        res.json({
            success: true,
            data: grnJson
        });

    } catch (err: any) {
        res.status(500).json({
            success: false,
            error: err.message
        });
    }
};

export const deleteReceivingItem = async (req: Request, res: Response) => {
    const t = await (req as any).propertyDb.transaction();

    try {
        const item = await (req as any).propertyDb.models.goods_receipt_items.findByPk(req.params.id);

        if (!item) {
            return res.status(404).json({ success: false });
        }

        const itemId = item.item_id;
        const itemCode = item.item_code;
        const outletId = (req as any).user?.outlet_id || item.outlet_id;

        // REVERSE STOCK
        const { insertLedger } = require('../../services/stockLedger.service');
        await insertLedger({
            db: (req as any).propertyDb,
            outlet_id: outletId,
            item_code: item.item_code,
            txn_date: new Date(),
            txn_type: 'GRN_DELETE',
            ref_no: `GRN-DEL-${item.grn_id}`,
            qty_out: item.qty,
            transaction: t,
            allow_negative: false
        });

        await item.destroy({ transaction: t });

        // Recalculate average buy rate in item_master after line deletion
        await syncItemPricing({
            req,
            itemId,
            itemCode,
            transaction: t
        });

        await t.commit();

        await audit.log({
            req,
            module: 'RECEIVING',
            action: 'DELETE_ITEM',
            table: 'goods_receipt_items',
            recordId: item.id,
            oldData: item.toJSON()
        });

        res.json({ success: true });

    } catch (err: any) {
        await t.rollback();
        res.status(500).json({ success: false, error: err.message });
    }
};

export const updateReceiving = async (req: Request, res: Response) => {
    const t = await (req as any).propertyDb.transaction();

    try {
        const grn = await (req as any).propertyDb.models.goods_receipts.findByPk(req.params.id);

        if (!grn) {
            return res.status(404).json({ success: false });
        }

        const oldData = grn.toJSON();

        if (req.body.supplier_bill_no !== undefined) {
            const billNo = String(req.body.supplier_bill_no || '').trim();
            if (!billNo || billNo === '0') {
                await t.rollback();
                return res.status(400).json({
                    success: false,
                    message: 'Supplier bill no cannot be 0 or blank'
                });
            }
        }

        await grn.update(req.body, { transaction: t });
        await t.commit();

        await audit.log({
            req,
            module: 'RECEIVING',
            action: 'UPDATE',
            table: 'goods_receipts',
            recordId: grn.id,
            oldData,
            newData: grn.toJSON()
        });

        res.json({ success: true });

    } catch (err: any) {
        await t.rollback();
        res.status(500).json({ success: false, error: err.message });
    }
};

export const cancelReceiving = async (req: Request, res: Response) => {
    const t = await (req as any).propertyDb.transaction();

    try {
        const grn = await (req as any).propertyDb.models.goods_receipts.findByPk(req.params.id, {
            include: [{ model: (req as any).propertyDb.models.goods_receipt_items }]
        });

        if (!grn) {
            return res.status(404).json({ success: false });
        }

        const { insertLedger } = require('../../services/stockLedger.service');
        for (const item of grn.goods_receipt_items) {
            await insertLedger({
                db: (req as any).propertyDb,
                outlet_id: grn.outlet_id,
                item_code: item.item_code,
                txn_date: new Date(),
                txn_type: 'GRN_CANCEL',
                ref_no: grn.grn_no,
                qty_out: item.qty,
                transaction: t,
                allow_negative: false
            });
        }

        await grn.update({ status: 'CANCELLED' }, { transaction: t });

        // Recalculate average buy rate in item_master for each item affected by cancellation
        const processedItems = new Set<string>();
        for (const item of (grn.goods_receipt_items || [])) {
            const key = `${item.item_id || ''}_${item.item_code || ''}`;
            if (!processedItems.has(key)) {
                processedItems.add(key);
                await syncItemPricing({
                    req,
                    itemId: item.item_id,
                    itemCode: item.item_code,
                    transaction: t
                });
            }
        }

        await t.commit();

        await audit.log({
            req,
            module: 'RECEIVING',
            action: 'CANCEL',
            table: 'goods_receipts',
            recordId: grn.id
        });

        res.json({ success: true, message: 'GRN cancelled successfully' });

    } catch (err: any) {
        await t.rollback();
        res.status(500).json({ success: false, error: err.message });
    }
};

export const listReceiving = async (req: Request, res: Response) => {
    const data = await (req as any).propertyDb.models.goods_receipts.findAll({
        where: { outlet_id: (req as any).outlet_id },
        order: [['created_at', 'DESC']]
    });

    res.json({ success: true, data });
};

export const getReceiving = async (req: Request, res: Response) => {
    const grn = await (req as any).propertyDb.models.goods_receipts.findByPk(req.params.id, {
        include: [{ model: (req as any).propertyDb.models.goods_receipt_items }]
    });

    if (!grn) return res.status(404).json({ success: false });

    res.json({ success: true, data: grn });
};

export const getNextGrnNo = async (req: Request, res: Response) => {
    try {
        const outlet_id = (req as any).user.outlet_id;
        const { date } = req.query as any;

        if (!date) {
            return res.status(400).json({
                success: false,
                message: 'Date is required'
            });
        }

        // 1️⃣ Load numbering setting
        const setting = await (req as any).propertyDb.models.numbering_settings.findOne({
            where: {
                outlet_id,
                module: 'RECEIVING'
            }
        });

        if (!setting) {
            return res.status(400).json({
                success: false,
                message: 'GRN numbering not configured'
            });
        }

        const docDate = new Date(date);
        const startDate = new Date(setting.start_date);

        if (docDate < startDate) {
            return res.status(400).json({
                success: false,
                message: 'Date is before GRN start date'
            });
        }

        // 2️⃣ Get last GRN for this outlet
        const last = await (req as any).propertyDb.models.goods_receipts.findOne({
            where: { outlet_id },
            order: [['id', 'DESC']]
        });

        let nextNo: any;

        if (!last) {
            // First GRN
            nextNo = setting.start_no;
        } else {
            // Extract number from GRN (example: GRN-12)
            const regex = new RegExp(`${setting.prefix}(\\d+)`);
            const match = last.grn_no.match(regex);

            if (match && match[1]) {
                nextNo = parseInt(match[1], 10) + 1;
            } else {
                nextNo = setting.start_no;
            }
        }

        const number = `${setting.prefix}${nextNo}${setting.postfix ?? ''}`;

        res.json({
            success: true,
            data: {
                number,
                next_no: nextNo
            }
        });

    } catch (err: any) {
        res.status(500).json({
            success: false,
            error: err.message
        });
    }
};

const receivingController = {
    createReceiving,
    updateReceivingItem,
    modifyReceiving,
    getReceivingByDate,
    getReceivingDetails,
    deleteReceivingItem,
    updateReceiving,
    cancelReceiving,
    listReceiving,
    getReceiving,
    getNextGrnNo
};

module.exports = receivingController;
export default receivingController;
