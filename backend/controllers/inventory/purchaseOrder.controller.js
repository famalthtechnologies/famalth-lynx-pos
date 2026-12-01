"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendPoEmail = exports.cancelPurchaseOrder = exports.closePurchaseOrder = exports.updatePurchaseOrder = exports.getPurchaseOrder = exports.listPurchaseOrders = exports.modifyPurchaseOrder = exports.getPurchaseOrderForPrint = exports.getPoByDate = exports.rejectPurchaseOrder = exports.approvePurchaseOrder = exports.getPurchaseOrderApprovals = exports.getPurchaseOrderDetails = exports.getPurchaseOrderReport = exports.createPurchaseOrder = void 0;
const currency_1 = require("../../utils/currency");
const audit = require('../../services/audit.service');
const { Op, Sequelize } = require('sequelize');
const { normalizeDateKey } = require('../../utils/dateQuery');
const emailService = require('../../services/email.service');
function normalizeLineStatus(value) {
    const status = String(value || 'CLOSED').trim().toUpperCase();
    return ['OPEN', 'CLOSED', 'CANCELLED'].includes(status) ? status : 'CLOSED';
}
function deriveHeaderStatus(items) {
    const statuses = items.map(item => normalizeLineStatus(item.line_status));
    const hasOpen = statuses.includes('OPEN');
    const hasClosed = statuses.includes('CLOSED');
    const allCancelled = statuses.length > 0 && statuses.every(status => status === 'CANCELLED');
    if (allCancelled)
        return 'CANCELLED';
    if (hasOpen && hasClosed)
        return 'PARTIAL';
    if (hasOpen)
        return 'OPEN';
    return 'CLOSED';
}
const createPurchaseOrder = async (req, res) => {
    const t = await req.propertyDb.transaction();
    try {
        const outlet_id = req.user.outlet_id;
        const user_id = req.user.id;
        let { po_no, manual_no, supplier_id, po_date, items = [] } = req.body;
        // On actual insert, ALWAYS mint official sequential PO number atomically from DB
        try {
            const numberingHelper = require('./numberingSettingsV2.controller');
            const resolved = await numberingHelper.allocateNextNumber({
                db: req.propertyDb,
                module: 'PO',
                date: po_date || new Date(),
                outlet_id,
                transaction: t
            });
            if (resolved && resolved.number) {
                po_no = resolved.number;
            }
        }
        catch (seqErr) {
            console.warn('[PO SEQ] Auto-resolve numbering warning:', seqErr?.message || seqErr);
        }
        const normalizedItems = items.map((item) => ({
            ...item,
            line_status: normalizeLineStatus(item.line_status)
        }));
        let rawAmount = 0;
        let rawTax = 0;
        items.forEach((i) => {
            const amt = (Number(i.qty) || 0) * (Number(i.rate) || 0);
            rawAmount += amt;
            const tx = Number(i.tax) || 0;
            rawTax += (amt * tx / 100);
        });
        const unroundedTotal = Number((rawAmount + rawTax).toFixed(2));
        let roundOff = 0;
        if (req.body.round_off_amount !== undefined && req.body.round_off_amount !== null) {
            roundOff = Number(req.body.round_off_amount);
        }
        else if (req.body.round_off !== undefined && req.body.round_off !== null) {
            roundOff = Number(req.body.round_off);
        }
        else if (req.body.total_amount !== undefined || req.body.totalAmount !== undefined) {
            const bodyTotal = Number(req.body.total_amount ?? req.body.totalAmount);
            if (Number.isFinite(bodyTotal) && bodyTotal > 0 && Math.abs(bodyTotal - unroundedTotal) <= 1.0) {
                roundOff = Number((bodyTotal - unroundedTotal).toFixed(2));
            }
            else {
                roundOff = Number((Math.round(unroundedTotal) - unroundedTotal).toFixed(2));
            }
        }
        else {
            roundOff = Number((Math.round(unroundedTotal) - unroundedTotal).toFixed(2));
        }
        const total = Number((unroundedTotal + roundOff).toFixed(2));
        const po = await req.propertyDb.models.purchase_orders.create({
            outlet_id,
            po_no,
            manual_no,
            supplier_id,
            po_date,
            round_off_amount: roundOff,
            total_amount: total,
            status: deriveHeaderStatus(normalizedItems),
            created_by: user_id,
            approval_status: 'PENDING'
        }, { transaction: t });
        for (const i of normalizedItems) {
            const amount = (Number(i.qty) || 0) * (Number(i.rate) || 0);
            const tax = Number(i.tax) || 0;
            const tax_amount = amount * tax / 100;
            await req.propertyDb.models.purchase_order_items.create({
                po_id: po.id,
                item_id: i.item_id,
                item_code: i.item_code,
                item_name: i.item_name,
                brand: i.brand,
                unit: i.unit,
                qty: i.qty,
                rate: i.rate,
                tax,
                tax_amount,
                total_after_tax: amount + tax_amount,
                amount,
                department: i.department,
                line_status: i.line_status
            }, { transaction: t });
        }
        await req.propertyDb.models.system_notifications.create({
            outlet_id: req.user.outlet_id,
            module: 'PURCHASE',
            title: 'New Purchase Order',
            message: `PO #${po.id} created`,
            type: 'INFO',
            entity_id: po.id
        }, { transaction: t });
        await audit.log({
            req,
            module: 'PURCHASE_ORDER',
            action: 'CREATE',
            table: 'purchase_orders',
            recordId: po.id,
            newData: req.body
        });
        await t.commit();
        res.json({ success: true, message: 'Purchase order created' });
    }
    catch (err) {
        await t.rollback();
        res.status(500).json({ success: false, error: err.message });
    }
};
exports.createPurchaseOrder = createPurchaseOrder;
const getPurchaseOrderReport = async (req, res) => {
    try {
        const outlet_id = req.user.outlet_id;
        const { from_date, to_date, supplier_id, status, search } = req.query;
        const where = { outlet_id };
        if (from_date && to_date) {
            where.po_date = {
                [Op.between]: [from_date, to_date]
            };
        }
        if (supplier_id) {
            where.supplier_id = supplier_id;
        }
        if (status) {
            where.status = status;
        }
        if (search) {
            where.po_no = {
                [Op.iLike]: `%${search}%`
            };
        }
        const data = await req.propertyDb.models.purchase_orders.findAll({
            where,
            attributes: [
                'id',
                'po_no',
                'manual_no',
                'supplier_id',
                'po_date',
                'total_amount',
                'round_off_amount',
                'status',
                'approval_status',
                [Sequelize.col('supplier.supplier_name'), 'supplier_name']
            ],
            include: [
                {
                    model: req.propertyDb.models.supplier_master,
                    as: 'supplier',
                    attributes: []
                },
                {
                    model: req.propertyDb.models.purchase_order_items,
                    as: 'items',
                    attributes: ['qty', 'rate', 'tax', 'amount']
                }
            ],
            order: [['po_date', 'DESC']]
        });
        const enriched = data.map((row) => {
            const plain = row.toJSON ? row.toJSON() : row;
            const itemsList = Array.isArray(plain.items) ? plain.items : [];
            let taxable = 0;
            let gst = 0;
            for (const it of itemsList) {
                const q = Number(it.qty || 0);
                const r = Number(it.rate || 0);
                const t = Number(it.tax || 0);
                const lineBase = q * r;
                taxable += lineBase;
                gst += (lineBase * t) / 100;
            }
            return {
                ...plain,
                taxable_amount: Number(taxable.toFixed(2)),
                gst_amount: Number(gst.toFixed(2)),
                items: undefined
            };
        });
        res.json({
            success: true,
            data: enriched
        });
    }
    catch (err) {
        res.status(500).json({
            success: false,
            message: err.message
        });
    }
};
exports.getPurchaseOrderReport = getPurchaseOrderReport;
const getPurchaseOrderDetails = async (req, res) => {
    try {
        const po = await req.propertyDb.models.purchase_orders.findByPk(req.params.id, {
            include: [
                {
                    model: req.propertyDb.models.purchase_order_items,
                    as: 'items'
                }
            ]
        });
        res.json({ success: true, data: po });
    }
    catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};
exports.getPurchaseOrderDetails = getPurchaseOrderDetails;
const getPurchaseOrderApprovals = async (req, res) => {
    try {
        const { from_date, to_date, status, my_only } = req.query;
        const where = { outlet_id: req.user.outlet_id };
        if (String(my_only || '').toLowerCase() === 'true' || String(req.user?.role || '').toUpperCase() !== 'ADMIN') {
            if (req.user?.id) {
                where.created_by = req.user.id;
            }
        }
        if (from_date && to_date) {
            where.po_date = { [Op.between]: [from_date, to_date] };
        }
        if (status)
            where.approval_status = String(status).toUpperCase();
        const rows = await req.propertyDb.models.purchase_orders.findAll({
            where,
            include: [
                {
                    model: req.propertyDb.models.supplier_master,
                    as: 'supplier',
                    attributes: ['supplier_name', 'supplier_code']
                },
                {
                    model: req.propertyDb.models.purchase_order_items,
                    as: 'items'
                }
            ],
            order: [['po_date', 'DESC'], ['id', 'DESC']]
        });
        res.json({ success: true, data: rows });
    }
    catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};
exports.getPurchaseOrderApprovals = getPurchaseOrderApprovals;
const approvePurchaseOrder = async (req, res) => {
    if (String(req.user.role || '').toUpperCase() !== 'ADMIN') {
        return res.status(403).json({ success: false, message: 'Only admin can approve purchase orders' });
    }
    const t = await req.propertyDb.transaction();
    try {
        const po = await req.propertyDb.models.purchase_orders.findOne({
            where: { id: req.params.id, outlet_id: req.user.outlet_id },
            transaction: t
        });
        if (!po) {
            await t.rollback();
            return res.status(404).json({ success: false, message: 'Purchase order not found' });
        }
        if (String(po.approval_status || 'APPROVED').toUpperCase() !== 'PENDING') {
            await t.rollback();
            return res.status(400).json({ success: false, message: 'Only pending purchase orders can be approved' });
        }
        await po.update({
            approval_status: 'APPROVED',
            approved_by: req.user.id,
            approved_at: new Date(),
            rejected_by: null,
            rejected_at: null,
            rejection_reason: null
        }, { transaction: t });
        await req.propertyDb.models.system_notifications.create({
            outlet_id: req.user.outlet_id,
            module: 'PURCHASE',
            title: 'Purchase Order Approved',
            message: `Purchase Order ${po.po_no} approved`,
            type: 'SUCCESS',
            entity_id: po.id
        }, { transaction: t });
        await audit.log({
            req,
            module: 'PURCHASE_ORDER',
            action: 'APPROVE',
            table: 'purchase_orders',
            recordId: po.id,
            newData: { approval_status: 'APPROVED' }
        }, { transaction: t });
        await t.commit();
        res.json({ success: true, message: 'Purchase order approved successfully' });
    }
    catch (err) {
        await t.rollback();
        res.status(500).json({ success: false, message: err.message });
    }
};
exports.approvePurchaseOrder = approvePurchaseOrder;
const rejectPurchaseOrder = async (req, res) => {
    if (String(req.user.role || '').toUpperCase() !== 'ADMIN') {
        return res.status(403).json({ success: false, message: 'Only admin can reject purchase orders' });
    }
    const reason = String(req.body.rejection_reason || '').trim();
    if (!reason)
        return res.status(400).json({ success: false, message: 'Rejection reason is required' });
    const t = await req.propertyDb.transaction();
    try {
        const po = await req.propertyDb.models.purchase_orders.findOne({
            where: { id: req.params.id, outlet_id: req.user.outlet_id },
            transaction: t
        });
        if (!po) {
            await t.rollback();
            return res.status(404).json({ success: false, message: 'Purchase order not found' });
        }
        if (String(po.approval_status || 'APPROVED').toUpperCase() !== 'PENDING') {
            await t.rollback();
            return res.status(400).json({ success: false, message: 'Only pending purchase orders can be rejected' });
        }
        await po.update({
            approval_status: 'REJECTED',
            rejected_by: req.user.id,
            rejected_at: new Date(),
            rejection_reason: reason,
            approved_by: null,
            approved_at: null
        }, { transaction: t });
        await req.propertyDb.models.system_notifications.create({
            outlet_id: req.user.outlet_id,
            module: 'PURCHASE',
            title: 'Purchase Order Rejected',
            message: `Purchase Order ${po.po_no} rejected: ${reason}`,
            type: 'WARNING',
            entity_id: po.id
        }, { transaction: t });
        await audit.log({
            req,
            module: 'PURCHASE_ORDER',
            action: 'REJECT',
            table: 'purchase_orders',
            recordId: po.id,
            newData: { approval_status: 'REJECTED', rejection_reason: reason }
        }, { transaction: t });
        await t.commit();
        res.json({ success: true, message: 'Purchase order rejected successfully' });
    }
    catch (err) {
        await t.rollback();
        res.status(500).json({ success: false, message: err.message });
    }
};
exports.rejectPurchaseOrder = rejectPurchaseOrder;
const getPoByDate = async (req, res) => {
    try {
        const outlet_id = req.user.outlet_id;
        const { date, from_date, to_date } = req.query;
        let dateClause = {};
        if (from_date && to_date) {
            const normFrom = normalizeDateKey(from_date) || from_date;
            const normTo = normalizeDateKey(to_date) || to_date;
            dateClause = { [Op.between]: [normFrom, normTo] };
        }
        else if (date) {
            const normalizedDate = normalizeDateKey(date) || date;
            dateClause = normalizedDate;
        }
        const where = { outlet_id };
        if (date || (from_date && to_date)) {
            where.po_date = dateClause;
        }
        const data = await req.propertyDb.models.purchase_orders.findAll({
            where,
            include: [
                {
                    model: req.propertyDb.models.supplier_master,
                    as: 'supplier',
                    attributes: ['id', 'supplier_code', 'supplier_name', 'phone', 'address', 'gstin']
                },
                {
                    model: req.propertyDb.models.purchase_order_items,
                    as: 'items',
                    attributes: ['id', 'qty', 'rate', 'tax', 'amount', 'tax_amount', 'total_after_tax']
                }
            ],
            order: [['id', 'DESC']]
        });
        const formatted = data.map((po) => {
            const json = po.toJSON();
            let total = Number(json.total_amount || 0);
            if (total === 0 && Array.isArray(json.items) && json.items.length > 0) {
                total = json.items.reduce((sum, it) => sum + (Number(it.amount || (it.qty * it.rate)) + Number(it.tax_amount || 0)), 0);
            }
            json.total_amount = total;
            json.supplier_name = json.supplier?.supplier_name || (json.supplier_id ? `Supplier #${json.supplier_id}` : 'N/A');
            return json;
        });
        res.json({ success: true, data: formatted });
    }
    catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
};
exports.getPoByDate = getPoByDate;
const getPurchaseOrderForPrint = async (req, res) => {
    try {
        const po = await req.propertyDb.models.purchase_orders.findByPk(req.params.id, {
            include: [
                {
                    model: req.propertyDb.models.purchase_order_items,
                    as: 'items'
                },
                {
                    model: req.propertyDb.models.supplier_master,
                    as: 'supplier'
                }
            ]
        });
        if (!po)
            return res.status(404).json({ success: false });
        await audit.log({
            req,
            module: 'PURCHASE_ORDER',
            action: 'REPRINT',
            table: 'purchase_orders',
            recordId: po.id
        });
        res.json({
            success: true,
            data: po
        });
    }
    catch (err) {
        res.status(500).json({
            success: false,
            message: err.message
        });
    }
};
exports.getPurchaseOrderForPrint = getPurchaseOrderForPrint;
const modifyPurchaseOrder = async (req, res) => {
    const t = await req.propertyDb.transaction();
    try {
        const po = await req.propertyDb.models.purchase_orders.findByPk(req.params.id);
        if (!po)
            return res.status(404).json({ success: false });
        const { supplier_id, items = [] } = req.body;
        const normalizedItems = items.map((item) => ({
            ...item,
            line_status: normalizeLineStatus(item.line_status)
        }));
        let rawAmount = 0;
        let rawTax = 0;
        for (const i of items) {
            const amt = (Number(i.qty) || 0) * (Number(i.rate) || 0);
            rawAmount += amt;
            const tx = Number(i.tax) || 0;
            rawTax += (amt * tx / 100);
        }
        const unroundedTotal = Number((rawAmount + rawTax).toFixed(2));
        let roundOff = 0;
        if (req.body.round_off_amount !== undefined && req.body.round_off_amount !== null) {
            roundOff = Number(req.body.round_off_amount);
        }
        else if (req.body.round_off !== undefined && req.body.round_off !== null) {
            roundOff = Number(req.body.round_off);
        }
        else if (req.body.total_amount !== undefined || req.body.totalAmount !== undefined) {
            const bodyTotal = Number(req.body.total_amount ?? req.body.totalAmount);
            if (Number.isFinite(bodyTotal) && bodyTotal > 0 && Math.abs(bodyTotal - unroundedTotal) <= 1.0) {
                roundOff = Number((bodyTotal - unroundedTotal).toFixed(2));
            }
            else {
                roundOff = Number((Math.round(unroundedTotal) - unroundedTotal).toFixed(2));
            }
        }
        else if (po.round_off_amount !== undefined && po.round_off_amount !== null && Number(po.round_off_amount) !== 0) {
            roundOff = Number(po.round_off_amount);
        }
        else {
            roundOff = Number((Math.round(unroundedTotal) - unroundedTotal).toFixed(2));
        }
        const finalTotal = Number((unroundedTotal + roundOff).toFixed(2));
        await po.update({
            supplier_id,
            round_off_amount: roundOff,
            total_amount: finalTotal,
            status: deriveHeaderStatus(normalizedItems),
            approval_status: 'PENDING',
            approved_by: null,
            approved_at: null,
            rejected_by: null,
            rejected_at: null,
            rejection_reason: null
        }, { transaction: t });
        await req.propertyDb.models.purchase_order_items.destroy({
            where: { po_id: po.id },
            transaction: t
        });
        for (const i of normalizedItems) {
            const amount = (Number(i.qty) || 0) * (Number(i.rate) || 0);
            const tax = Number(i.tax) || 0;
            const tax_amount = amount * tax / 100;
            await req.propertyDb.models.purchase_order_items.create({
                po_id: po.id,
                item_id: i.item_id,
                item_code: i.item_code,
                item_name: i.item_name,
                brand: i.brand,
                unit: i.unit,
                qty: i.qty,
                rate: i.rate,
                tax,
                tax_amount,
                total_after_tax: amount + tax_amount,
                amount,
                department: i.department,
                line_status: i.line_status
            }, { transaction: t });
        }
        await audit.log({
            req,
            module: 'PURCHASE_ORDER',
            action: 'MODIFY',
            table: 'purchase_orders',
            recordId: po.id
        });
        await req.propertyDb.models.system_notifications.create({
            outlet_id: req.user.outlet_id,
            module: 'PURCHASE',
            title: 'Purchase Order Modified',
            message: `PO #${po.id} was modified`,
            type: 'WARNING',
            entity_id: po.id
        }, { transaction: t });
        await t.commit();
        res.json({
            success: true,
            message: 'Purchase order updated'
        });
    }
    catch (err) {
        await t.rollback();
        res.status(500).json({
            success: false,
            message: err.message
        });
    }
};
exports.modifyPurchaseOrder = modifyPurchaseOrder;
const listPurchaseOrders = async (req, res) => {
    try {
        const data = await req.propertyDb.models.purchase_orders.findAll({
            where: {
                outlet_id: req.user.outlet_id,
                approval_status: 'APPROVED',
                status: {
                    [Op.in]: ['OPEN', 'PARTIAL']
                }
            },
            order: [['created_at', 'DESC']]
        });
        res.json({ success: true, data });
    }
    catch (err) {
        res.status(500).json({
            success: false,
            message: err.message
        });
    }
};
exports.listPurchaseOrders = listPurchaseOrders;
const getPurchaseOrder = async (req, res) => {
    const po = await req.propertyDb.models.purchase_orders.findByPk(req.params.id, {
        include: [
            {
                model: req.propertyDb.models.purchase_order_items,
                as: 'items'
            }
        ]
    });
    if (!po)
        return res.status(404).json({ success: false });
    res.json({ success: true, data: po });
};
exports.getPurchaseOrder = getPurchaseOrder;
const updatePurchaseOrder = async (req, res) => {
    const po = await req.propertyDb.models.purchase_orders.findByPk(req.params.id);
    if (!po || po.status !== 'OPEN')
        return res.status(400).json({ success: false, message: 'PO locked' });
    await po.update({
        ...req.body,
        approval_status: 'PENDING',
        approved_by: null,
        approved_at: null,
        rejected_by: null,
        rejected_at: null,
        rejection_reason: null
    });
    await audit.log({
        req,
        module: 'PURCHASE_ORDER',
        action: 'UPDATE',
        table: 'purchase_orders',
        recordId: po.id
    });
    res.json({ success: true });
};
exports.updatePurchaseOrder = updatePurchaseOrder;
const closePurchaseOrder = async (req, res) => {
    const po = await req.propertyDb.models.purchase_orders.findByPk(req.params.id);
    if (po) {
        await po.update({ status: 'CLOSED' });
        await req.propertyDb.models.purchase_order_items.update({ line_status: 'CLOSED' }, { where: { po_id: po.id, line_status: 'OPEN' } });
        await audit.log({
            req,
            module: 'PURCHASE_ORDER',
            action: 'CLOSE',
            table: 'purchase_orders',
            recordId: po.id
        });
    }
    res.json({ success: true });
};
exports.closePurchaseOrder = closePurchaseOrder;
const cancelPurchaseOrder = async (req, res) => {
    const t = await req.propertyDb.transaction();
    try {
        const po = await req.propertyDb.models.purchase_orders.findByPk(req.params.id, {
            transaction: t
        });
        if (!po) {
            await t.rollback();
            return res.status(404).json({ success: false, message: 'PO not found' });
        }
        if (['CLOSED', 'CANCELLED'].includes(String(po.status || '').toUpperCase())) {
            await t.rollback();
            return res.status(400).json({
                success: false,
                message: 'Only open or partial purchase orders can be cancelled'
            });
        }
        await req.propertyDb.models.purchase_order_items.update({ line_status: 'CANCELLED' }, { where: { po_id: po.id, line_status: 'OPEN' }, transaction: t });
        await po.update({ status: 'CANCELLED' }, { transaction: t });
        await audit.log({
            req,
            module: 'PURCHASE_ORDER',
            action: 'CANCEL',
            table: 'purchase_orders',
            recordId: po.id
        });
        await t.commit();
        res.json({ success: true, message: 'Purchase order cancelled' });
    }
    catch (err) {
        await t.rollback();
        res.status(500).json({ success: false, message: err.message });
    }
};
exports.cancelPurchaseOrder = cancelPurchaseOrder;
const sendPoEmail = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const currency = await (0, currency_1.loadCurrency)(req.propertyDb, outlet_id);
        const { to_email, po_no, vendor_name, total_amount, items, pdf_base64, pdf_filename } = req.body;
        if (!to_email) {
            return res.status(400).json({ success: false, message: 'Recipient email address is required.' });
        }
        const purchaseOrder = await req.propertyDb.models.purchase_orders.findOne({
            where: { outlet_id, po_no }
        });
        if (!purchaseOrder) {
            return res.status(404).json({ success: false, message: 'Purchase order not found.' });
        }
        if (String(purchaseOrder.approval_status || 'APPROVED').toUpperCase() !== 'APPROVED') {
            return res.status(400).json({
                success: false,
                message: 'Purchase order must be approved before it can be emailed to the supplier.'
            });
        }
        let attachments = [];
        if (pdf_base64) {
            attachments.push({
                filename: pdf_filename || `PO_${po_no || 'Document'}.pdf`,
                content: Buffer.from(pdf_base64, 'base64')
            });
        }
        const formattedItems = (items || []).map((i) => `
            <tr>
                <td style="padding: 8px; border: 1px solid #ddd;">${i.item_name || i.itemName || 'Item'}</td>
                <td style="padding: 8px; border: 1px solid #ddd; text-align: center;">${i.qty}</td>
                <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${currency.format(Number(i.unit_rate || i.rate || 0))}</td>
                <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${i.tax || 0}%</td>
                <td style="padding: 8px; border: 1px solid #ddd; text-align: right;">${currency.format(Number(i.total || 0))}</td>
            </tr>
        `).join('');
        const htmlContent = `
            <div style="font-family: Arial, sans-serif; padding: 20px; color: #333;">
                <h2>Purchase Order: ${po_no || 'Draft'}</h2>
                <p>Dear <strong>${vendor_name || 'Vendor'}</strong>,</p>
                <p>Please find attached the official Purchase Order document <strong>${po_no}</strong> for your review and fulfillment.</p>
                <table style="width: 100%; border-collapse: collapse; margin-top: 15px;">
                    <thead>
                        <tr style="background-color: #f2f2f2;">
                            <th style="padding: 8px; border: 1px solid #ddd; text-align: left;">Item</th>
                            <th style="padding: 8px; border: 1px solid #ddd;">Qty</th>
                            <th style="padding: 8px; border: 1px solid #ddd; text-align: right;">Rate</th>
                            <th style="padding: 8px; border: 1px solid #ddd; text-align: right;">Tax %</th>
                            <th style="padding: 8px; border: 1px solid #ddd; text-align: right;">Total</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${formattedItems}
                    </tbody>
                </table>
                <h3 style="margin-top: 20px;">Grand Total: ${currency.format(Number(total_amount || 0))}</h3>
                <p style="margin-top: 30px; font-size: 12px; color: #777;">Sent via Store POS System</p>
            </div>
        `;
        const sent = await emailService.sendMail({
            db: req.propertyDb,
            outlet_id,
            to: to_email,
            subject: `Purchase Order ${po_no || ''} - ${vendor_name || 'Store'}`,
            text: `Purchase Order ${po_no} for ${vendor_name}. Total: ${currency.format(Number(total_amount || 0))}`,
            html: htmlContent,
            attachments
        });
        if (sent) {
            res.json({ success: true, message: `Purchase Order emailed successfully to ${to_email}!` });
        }
        else {
            res.status(400).json({ success: false, message: 'SMTP settings not configured or inactive. Please check Email Configuration.' });
        }
    }
    catch (err) {
        console.error('[PO EMAIL ERROR]', err);
        res.status(500).json({ success: false, message: err.message });
    }
};
exports.sendPoEmail = sendPoEmail;
const purchaseOrderController = {
    createPurchaseOrder: exports.createPurchaseOrder,
    getPurchaseOrderReport: exports.getPurchaseOrderReport,
    getPurchaseOrderDetails: exports.getPurchaseOrderDetails,
    getPurchaseOrderApprovals: exports.getPurchaseOrderApprovals,
    approvePurchaseOrder: exports.approvePurchaseOrder,
    rejectPurchaseOrder: exports.rejectPurchaseOrder,
    getPoByDate: exports.getPoByDate,
    getPurchaseOrderForPrint: exports.getPurchaseOrderForPrint,
    modifyPurchaseOrder: exports.modifyPurchaseOrder,
    listPurchaseOrders: exports.listPurchaseOrders,
    getPurchaseOrder: exports.getPurchaseOrder,
    updatePurchaseOrder: exports.updatePurchaseOrder,
    closePurchaseOrder: exports.closePurchaseOrder,
    cancelPurchaseOrder: exports.cancelPurchaseOrder,
    sendPoEmail: exports.sendPoEmail
};
module.exports = purchaseOrderController;
exports.default = purchaseOrderController;
