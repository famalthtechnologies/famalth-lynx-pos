"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getOverallPropertiesDashboard = exports.verifyLinkOtp = exports.requestLinkOtp = exports.setOutletRole = exports.linkOutletByPin = exports.toggleContactSharing = exports.unlinkOutlet = exports.getOutletsHierarchy = exports.getTransferDetails = exports.listTransfers = exports.getIndividualOutletProgress = exports.getOverallProgress = exports.receiveTransfer = exports.createDispatch = void 0;
const { Op } = require('sequelize');
const bcrypt = require('bcryptjs');
const createDispatch = async (req, res) => {
    try {
        const { destination_outlet_id, items, notes } = req.body;
        const source_outlet_id = req.outlet?.id || req.user?.outlet_id;
        if (!source_outlet_id) {
            return res.status(400).json({ success: false, message: 'Source outlet is required' });
        }
        if (!destination_outlet_id) {
            return res.status(400).json({ success: false, message: 'Destination outlet is required' });
        }
        if (Number(source_outlet_id) === Number(destination_outlet_id)) {
            return res.status(400).json({ success: false, message: 'Source and destination outlets must be different' });
        }
        if (!items || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: 'At least one item is required for stock transfer' });
        }
        const models = req.propertyDb.models;
        const db = req.propertyDb;
        // Verify destination outlet exists
        const destOutlet = await models.outlets.findByPk(destination_outlet_id, { bypassOutletFilter: true });
        if (!destOutlet) {
            return res.status(404).json({ success: false, message: 'Destination outlet not found' });
        }
        // Validate stock availability BEFORE creating any transfer header or items
        const sourceSettings = models.system_settings
            ? await models.system_settings.findOne({
                where: { outlet_id: source_outlet_id },
                bypassOutletFilter: true
            }).catch(() => null)
            : null;
        const allowNegStock = Boolean(sourceSettings?.allow_negative_stock);
        if (!allowNegStock && models.stock_ledger) {
            const requestedByCode = new Map();
            for (const it of items) {
                const code = String(it.item_code || '').trim();
                const q = parseFloat(it.transfer_qty) || 0;
                const rawName = String(it.item_name || '').trim();
                const rawBrand = String(it.brand || '').trim();
                const label = rawName
                    ? (rawBrand && !rawName.toLowerCase().includes(`(${rawBrand.toLowerCase()})`) ? `${rawName} (${rawBrand})` : rawName)
                    : code;
                if (code) {
                    const prev = requestedByCode.get(code);
                    requestedByCode.set(code, { qty: (prev?.qty || 0) + q, label: prev?.label || label });
                }
            }
            for (const [code, info] of requestedByCode.entries()) {
                const reqQty = info.qty;
                let displayLabel = info.label;
                const lastLedger = await models.stock_ledger.findOne({
                    where: { outlet_id: source_outlet_id, item_code: code },
                    order: [['id', 'DESC']],
                    bypassOutletFilter: true
                });
                let avail = lastLedger && lastLedger.balance !== null ? parseFloat(lastLedger.balance || 0) : NaN;
                if (models.item_master) {
                    const im = await models.item_master.findOne({
                        where: { outlet_id: source_outlet_id, item_code: code },
                        attributes: ['opening_balance', 'item_name', 'brand'],
                        bypassOutletFilter: true
                    });
                    if (im) {
                        const imName = String(im.item_name || '').trim();
                        const imBrand = String(im.brand || '').trim();
                        if (imName) {
                            displayLabel = imBrand ? `${imName} (${imBrand})` : imName;
                        }
                        if (isNaN(avail)) {
                            avail = im.opening_balance ? parseFloat(im.opening_balance) : 0;
                        }
                    }
                }
                if (isNaN(avail))
                    avail = 0;
                if (avail - reqQty < 0) {
                    return res.status(400).json({
                        success: false,
                        message: `Insufficient stock for ${displayLabel} (${code}). Available: ${avail}, Requested: ${reqQty}. Negative stock is disabled.`
                    });
                }
            }
        }
        // Generate unique transfer number ST-YYYYMMDD-XXXX
        const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const count = await models.stock_transfer_headers.count({ bypassOutletFilter: true });
        const transfer_no = `ST-${dateStr}-${(count + 1).toString().padStart(4, '0')}`;
        let totalQty = 0;
        let totalAmount = 0;
        items.forEach((item) => {
            const qty = parseFloat(item.transfer_qty) || 0;
            const cost = parseFloat(item.unit_cost) || 0;
            totalQty += qty;
            totalAmount += (qty * cost);
        });
        const t = await db.transaction();
        let header;
        try {
            // Create Header inside transaction
            header = await models.stock_transfer_headers.create({
                transfer_no,
                source_outlet_id,
                destination_outlet_id,
                status: 'DISPATCHED',
                dispatch_date: new Date(),
                total_qty: totalQty,
                total_amount: totalAmount,
                dispatched_by_user_id: req.user?.id || null,
                notes: notes || ''
            }, { transaction: t, bypassOutletFilter: true });
            // Create Items & Debit Stock Ledger for Source Outlet inside transaction
            for (const item of items) {
                const qty = parseFloat(item.transfer_qty) || 0;
                const cost = parseFloat(item.unit_cost) || 0;
                await models.stock_transfer_items.create({
                    transfer_id: header.id,
                    item_id: item.item_id || null,
                    item_code: item.item_code,
                    item_name: item.item_name || item.item_code,
                    transfer_qty: qty,
                    unit_cost: cost,
                    total_cost: qty * cost
                }, { transaction: t, bypassOutletFilter: true });
                // Record Debit in stock_ledger for Source Outlet
                if (models.stock_ledger) {
                    const lastLedger = await models.stock_ledger.findOne({
                        where: { outlet_id: source_outlet_id, item_code: item.item_code },
                        order: [['id', 'DESC']],
                        transaction: t,
                        bypassOutletFilter: true
                    });
                    const currentBal = lastLedger ? parseFloat(lastLedger.balance || 0) : 0;
                    const newBal = currentBal - qty;
                    await models.stock_ledger.create({
                        outlet_id: source_outlet_id,
                        item_code: item.item_code,
                        txn_date: new Date().toISOString().split('T')[0],
                        txn_type: 'TRANSFER_DISPATCH_OUT',
                        ref_no: transfer_no,
                        qty_in: 0,
                        qty_out: qty,
                        balance: newBal
                    }, { transaction: t, bypassOutletFilter: true });
                }
            }
            await t.commit();
        }
        catch (txErr) {
            await t.rollback();
            throw txErr;
        }
        return res.json({
            success: true,
            message: `Stock transfer ${transfer_no} dispatched successfully`,
            data: header
        });
    }
    catch (error) {
        console.error('Error creating stock dispatch:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};
exports.createDispatch = createDispatch;
const receiveTransfer = async (req, res) => {
    try {
        const transferId = req.params.id;
        const receiving_outlet_id = req.outlet?.id || req.user?.outlet_id;
        const models = req.propertyDb.models;
        const header = await models.stock_transfer_headers.findByPk(transferId, { bypassOutletFilter: true });
        if (!header) {
            return res.status(404).json({ success: false, message: 'Stock transfer record not found' });
        }
        if (header.status === 'COMPLETED' || header.status === 'RECEIVED') {
            return res.status(400).json({ success: false, message: 'This stock transfer has already been received' });
        }
        if (header.status === 'CANCELLED') {
            return res.status(400).json({ success: false, message: 'Cannot receive a cancelled transfer' });
        }
        const transferItems = await models.stock_transfer_items.findAll({
            where: { transfer_id: header.id },
            bypassOutletFilter: true
        });
        // Credit 100% of transferred quantity to Destination Outlet stock ledger
        for (const item of transferItems) {
            const qty = parseFloat(item.transfer_qty) || 0;
            // Ensure item exists in destination outlet's item_master catalog
            if (models.item_master) {
                try {
                    const destItem = await models.item_master.findOne({
                        where: { outlet_id: header.destination_outlet_id, item_code: item.item_code },
                        bypassOutletFilter: true
                    });
                    if (!destItem) {
                        const sourceItem = await models.item_master.findOne({
                            where: { outlet_id: header.source_outlet_id, item_code: item.item_code },
                            bypassOutletFilter: true
                        });
                        if (sourceItem) {
                            const itemData = sourceItem.toJSON ? sourceItem.toJSON() : { ...(sourceItem.dataValues || sourceItem) };
                            delete itemData.id;
                            delete itemData.created_at;
                            delete itemData.updated_at;
                            delete itemData.createdAt;
                            delete itemData.updatedAt;
                            itemData.outlet_id = header.destination_outlet_id;
                            itemData.opening_balance = 0;
                            await models.item_master.create(itemData, { bypassOutletFilter: true });
                        }
                        else {
                            let cleanName = item.item_name || item.item_code;
                            let extractedBrand = 'GENERAL';
                            if (cleanName.includes('(') && cleanName.includes(')')) {
                                const parts = cleanName.split('(');
                                cleanName = parts[0].trim();
                                extractedBrand = parts[1].replace(')', '').trim();
                            }
                            await models.item_master.create({
                                outlet_id: header.destination_outlet_id,
                                item_code: item.item_code,
                                item_name: cleanName,
                                item_group: 'GENERAL',
                                sub_category: 'GENERAL',
                                brand: extractedBrand,
                                unit: 'NOS',
                                rate: parseFloat(item.unit_cost) || 0,
                                retail_sale_price: parseFloat(item.unit_cost) || 0,
                                opening_balance: 0,
                                is_active: true,
                                is_saleable: true,
                                stockable: true
                            }, { bypassOutletFilter: true });
                        }
                    }
                }
                catch (itemErr) {
                    console.warn('Notice syncing item master for destination outlet:', itemErr.message);
                }
            }
            if (models.stock_ledger) {
                // Get current stock balance for item at destination outlet
                const lastLedger = await models.stock_ledger.findOne({
                    where: { outlet_id: header.destination_outlet_id, item_code: item.item_code },
                    order: [['id', 'DESC']],
                    bypassOutletFilter: true
                });
                const currentBal = lastLedger ? parseFloat(lastLedger.balance || 0) : 0;
                const newBal = currentBal + qty;
                await models.stock_ledger.create({
                    outlet_id: header.destination_outlet_id,
                    item_code: item.item_code,
                    txn_date: new Date().toISOString().split('T')[0],
                    txn_type: 'TRANSFER_RECEIVE_IN',
                    ref_no: header.transfer_no,
                    qty_in: qty,
                    qty_out: 0,
                    balance: newBal
                }, { bypassOutletFilter: true });
            }
        }
        await header.update({
            status: 'COMPLETED',
            received_date: new Date(),
            received_by_user_id: req.user?.id || null
        }, { bypassOutletFilter: true });
        return res.json({
            success: true,
            message: `Stock transfer ${header.transfer_no} received successfully. Stock credited to outlet.`,
            data: header
        });
    }
    catch (error) {
        console.error('Error receiving stock transfer:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};
exports.receiveTransfer = receiveTransfer;
async function attachItemsToTransfers(models, transfers) {
    if (!transfers || transfers.length === 0)
        return [];
    const transferIds = transfers.map(t => t.id);
    const allItems = await models.stock_transfer_items.findAll({
        where: { transfer_id: transferIds },
        bypassOutletFilter: true
    });
    return transfers.map(t => {
        const tJson = t.toJSON ? t.toJSON() : { ...t };
        tJson.items = allItems.filter((i) => i.transfer_id === t.id);
        if (tJson.items && tJson.items.length > 0) {
            tJson.item_summary = tJson.items.map((i) => `${i.item_name || i.item_code} (x${i.transfer_qty})`).join(', ');
        }
        else {
            tJson.item_summary = `Qty: ${tJson.total_qty || 0}`;
        }
        return tJson;
    });
}
const getOverallProgress = async (req, res) => {
    try {
        const models = req.propertyDb.models;
        const currentOutletId = req.outlet?.id || req.user?.outlet_id;
        const allOutlets = await models.outlets.findAll({
            where: { is_active: true },
            bypassOutletFilter: true
        });
        // Filter: ONLY current Master Outlet and its explicitly linked child outlets!
        const relevantOutlets = allOutlets.filter((o) => Number(o.id) === Number(currentOutletId) ||
            Number(o.parent_outlet_id) === Number(currentOutletId));
        const transfersRaw = await models.stock_transfer_headers.findAll({
            where: {
                [Op.or]: [
                    { source_outlet_id: currentOutletId },
                    { destination_outlet_id: currentOutletId }
                ]
            },
            order: [['created_at', 'DESC']],
            bypassOutletFilter: true
        });
        const transfers = await attachItemsToTransfers(models, transfersRaw);
        let totalDispatches = transfers.length;
        let totalCompleted = transfers.filter((t) => t.status === 'COMPLETED' || t.status === 'RECEIVED').length;
        let totalInTransit = transfers.filter((t) => t.status === 'DISPATCHED' || t.status === 'IN_TRANSIT').length;
        let totalQtyTransferred = transfers.reduce((sum, t) => sum + parseFloat(t.total_qty || 0), 0);
        let totalValueTransferred = transfers.reduce((sum, t) => sum + parseFloat(t.total_amount || 0), 0);
        // Map outlet stats only for relevant (linked) outlets
        const outletStats = relevantOutlets.map((outlet) => {
            const outgoing = transfers.filter((t) => t.source_outlet_id === outlet.id);
            const incoming = transfers.filter((t) => t.destination_outlet_id === outlet.id);
            const dispatchedQty = outgoing.reduce((sum, t) => sum + parseFloat(t.total_qty || 0), 0);
            const receivedQty = incoming.filter((t) => t.status === 'COMPLETED' || t.status === 'RECEIVED')
                .reduce((sum, t) => sum + parseFloat(t.total_qty || 0), 0);
            const inTransitIncomingQty = incoming.filter((t) => t.status === 'DISPATCHED' || t.status === 'IN_TRANSIT')
                .reduce((sum, t) => sum + parseFloat(t.total_qty || 0), 0);
            return {
                outlet_id: outlet.id,
                outlet_code: outlet.outlet_code,
                outlet_name: outlet.outlet_name,
                outlet_type: outlet.outlet_type,
                is_master: outlet.is_master || outlet.outlet_role === 'MASTER',
                outgoing_transfers_count: outgoing.length,
                incoming_transfers_count: incoming.length,
                dispatched_qty: dispatchedQty,
                received_qty: receivedQty,
                in_transit_qty: inTransitIncomingQty
            };
        });
        return res.json({
            success: true,
            data: {
                overall_summary: {
                    total_dispatches: totalDispatches,
                    total_completed: totalCompleted,
                    total_in_transit: totalInTransit,
                    total_qty_transferred: totalQtyTransferred,
                    total_value_transferred: totalValueTransferred
                },
                outlets_progress: outletStats,
                recent_transfers: transfers.slice(0, 10)
            }
        });
    }
    catch (error) {
        console.error('Error fetching overall progress:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};
exports.getOverallProgress = getOverallProgress;
const getIndividualOutletProgress = async (req, res) => {
    try {
        const currentOutletId = Number(req.outlet?.id || req.user?.outlet_id || 0);
        const outletId = Number(req.params.outlet_id || currentOutletId);
        const models = req.propertyDb.models;
        const outlet = await models.outlets.findByPk(outletId, { bypassOutletFilter: true });
        if (!outlet) {
            return res.status(404).json({ success: false, message: 'Outlet not found' });
        }
        if (currentOutletId && Number(outlet.id) !== currentOutletId && Number(outlet.parent_outlet_id) !== currentOutletId) {
            return res.status(403).json({ success: false, message: 'Access denied: outlet is not linked to your current store' });
        }
        const outgoingRaw = await models.stock_transfer_headers.findAll({
            where: { source_outlet_id: outletId },
            order: [['created_at', 'DESC']],
            bypassOutletFilter: true
        });
        const incomingRaw = await models.stock_transfer_headers.findAll({
            where: { destination_outlet_id: outletId },
            order: [['created_at', 'DESC']],
            bypassOutletFilter: true
        });
        const outgoingTransfers = await attachItemsToTransfers(models, outgoingRaw);
        const incomingTransfers = await attachItemsToTransfers(models, incomingRaw);
        const totalDispatchedQty = outgoingTransfers.reduce((sum, t) => sum + parseFloat(t.total_qty || 0), 0);
        const totalReceivedQty = incomingTransfers.filter((t) => t.status === 'COMPLETED' || t.status === 'RECEIVED')
            .reduce((sum, t) => sum + parseFloat(t.total_qty || 0), 0);
        const totalInTransitQty = incomingTransfers.filter((t) => t.status === 'DISPATCHED' || t.status === 'IN_TRANSIT')
            .reduce((sum, t) => sum + parseFloat(t.total_qty || 0), 0);
        return res.json({
            success: true,
            data: {
                outlet: {
                    id: outlet.id,
                    outlet_code: outlet.outlet_code,
                    outlet_name: outlet.outlet_name,
                    outlet_type: outlet.outlet_type,
                    is_master: outlet.is_master || false
                },
                summary: {
                    total_outgoing_count: outgoingTransfers.length,
                    total_incoming_count: incomingTransfers.length,
                    total_dispatched_qty: totalDispatchedQty,
                    total_received_qty: totalReceivedQty,
                    total_in_transit_qty: totalInTransitQty
                },
                outgoing_transfers: outgoingTransfers,
                incoming_transfers: incomingTransfers
            }
        });
    }
    catch (error) {
        console.error('Error fetching individual outlet progress:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};
exports.getIndividualOutletProgress = getIndividualOutletProgress;
const listTransfers = async (req, res) => {
    try {
        const { outlet_id, status } = req.query;
        const currentOutletId = Number(req.outlet?.id || req.user?.outlet_id || 0);
        const models = req.propertyDb.models;
        const whereClause = {};
        if (status) {
            whereClause.status = status;
        }
        let targetOutletId = currentOutletId;
        if (outlet_id && Number(outlet_id) !== currentOutletId) {
            const requestedOutlet = await models.outlets.findByPk(Number(outlet_id), { bypassOutletFilter: true });
            if (!requestedOutlet || Number(requestedOutlet.parent_outlet_id) !== currentOutletId) {
                return res.status(403).json({ success: false, message: 'Access denied for requested outlet' });
            }
            targetOutletId = Number(outlet_id);
        }
        if (targetOutletId) {
            whereClause[Op.or] = [
                { source_outlet_id: targetOutletId },
                { destination_outlet_id: targetOutletId }
            ];
        }
        const transfersRaw = await models.stock_transfer_headers.findAll({
            where: whereClause,
            order: [['created_at', 'DESC']],
            bypassOutletFilter: true
        });
        const transfers = await attachItemsToTransfers(models, transfersRaw);
        return res.json({ success: true, data: transfers });
    }
    catch (error) {
        console.error('Error listing stock transfers:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};
exports.listTransfers = listTransfers;
const getTransferDetails = async (req, res) => {
    try {
        const transferId = req.params.id;
        const currentOutletId = Number(req.outlet?.id || req.user?.outlet_id || 0);
        const models = req.propertyDb.models;
        const header = await models.stock_transfer_headers.findByPk(transferId, { bypassOutletFilter: true });
        if (!header) {
            return res.status(404).json({ success: false, message: 'Stock transfer not found' });
        }
        if (currentOutletId && Number(header.source_outlet_id) !== currentOutletId && Number(header.destination_outlet_id) !== currentOutletId) {
            return res.status(403).json({ success: false, message: 'Access denied for this stock transfer' });
        }
        const items = await models.stock_transfer_items.findAll({
            where: { transfer_id: header.id },
            bypassOutletFilter: true
        });
        const sourceOutlet = await models.outlets.findByPk(header.source_outlet_id, { bypassOutletFilter: true });
        const destOutlet = await models.outlets.findByPk(header.destination_outlet_id, { bypassOutletFilter: true });
        return res.json({
            success: true,
            data: {
                header,
                items,
                source_outlet: sourceOutlet ? { id: sourceOutlet.id, name: sourceOutlet.outlet_name, code: sourceOutlet.outlet_code } : null,
                destination_outlet: destOutlet ? { id: destOutlet.id, name: destOutlet.outlet_name, code: destOutlet.outlet_code } : null
            }
        });
    }
    catch (error) {
        console.error('Error getting transfer details:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};
exports.getTransferDetails = getTransferDetails;
const getOutletsHierarchy = async (req, res) => {
    try {
        const models = req.propertyDb.models;
        const currentOutletId = Number(req.outlet?.id || req.user?.outlet_id);
        const rawOutlets = await models.outlets.findAll({
            where: { is_active: true },
            bypassOutletFilter: true
        });
        const settingsCountryMap = new Map();
        if (models.system_settings) {
            const sysRows = await models.system_settings.findAll({
                attributes: ['outlet_id', 'billing_country'],
                bypassOutletFilter: true
            }).catch(() => []);
            for (const s of sysRows) {
                const sj = s.toJSON ? s.toJSON() : s;
                if (sj.outlet_id != null && sj.billing_country) {
                    settingsCountryMap.set(Number(sj.outlet_id), String(sj.billing_country).trim());
                }
            }
        }
        // Robust master detection helper: an outlet is master if explicitly flagged or role is MASTER
        const isMasterOutlet = (o) => {
            if (!o)
                return false;
            return Boolean(o.is_master) || String(o.is_master) === '1' || o.outlet_role === 'MASTER';
        };
        const outlets = rawOutlets.map((o) => {
            const json = o.toJSON ? o.toJSON() : { ...o };
            const isMaster = isMasterOutlet(json);
            const billingCountry = settingsCountryMap.get(Number(json.id)) || null;
            return {
                ...json,
                billing_country: billingCountry,
                is_master: isMaster,
                outlet_role: isMaster ? 'MASTER' : (json.parent_outlet_id ? 'BRANCH' : 'SINGLE')
            };
        });
        const currentOutlet = outlets.find((o) => Number(o.id) === currentOutletId) || outlets[0];
        const isCurrentMaster = currentOutlet?.is_master === true;
        // Determine master outlet for current session
        let masterOutletId = isCurrentMaster ? currentOutlet.id : currentOutlet?.parent_outlet_id;
        if (!masterOutletId)
            masterOutletId = currentOutlet?.id;
        const masterOutlet = outlets.find((o) => Number(o.id) === Number(masterOutletId)) || currentOutlet;
        // Child outlets linked directly under the current outlet
        const childOutletsForCurrent = outlets.filter((o) => Number(o.parent_outlet_id) === Number(currentOutlet.id) && Number(o.id) !== Number(currentOutlet.id));
        // Allowed view scope: Master outlets see themselves + linked child outlets. Branch/Standalone outlets see ONLY themselves.
        const allowedOutletsForSession = outlets.filter((o) => {
            const oid = Number(o.id);
            const pid = o.parent_outlet_id ? Number(o.parent_outlet_id) : null;
            if (oid === Number(currentOutlet.id))
                return true;
            if (isCurrentMaster && pid === Number(currentOutlet.id))
                return true;
            return false;
        });
        // Deduplicate allowed outlets strictly by ID
        const seenAllowedIds = new Set();
        const dedupedAllowedOutlets = allowedOutletsForSession.filter((o) => {
            const id = Number(o.id);
            if (!id || seenAllowedIds.has(id))
                return false;
            seenAllowedIds.add(id);
            return true;
        });
        const masterOutlets = outlets.filter((o) => o.is_master);
        let shareContactInfo = true;
        if (models.system_settings) {
            try {
                const setting = await models.system_settings.findOne({ where: { outlet_id: currentOutletId }, bypassOutletFilter: true });
                if (setting && setting.share_contact_info !== undefined && setting.share_contact_info !== null) {
                    shareContactInfo = Boolean(setting.share_contact_info);
                }
            }
            catch (_) { }
        }
        return res.json({
            success: true,
            data: {
                current_outlet: currentOutlet,
                master_outlet: masterOutlet,
                all_outlets: dedupedAllowedOutlets,
                master_outlets: masterOutlets,
                child_outlets: childOutletsForCurrent,
                linked_child_outlets: childOutletsForCurrent,
                share_contact_info: shareContactInfo,
                is_master: isCurrentMaster,
                can_manage_hierarchy: true
            }
        });
    }
    catch (error) {
        console.error('Error getting outlets hierarchy:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};
exports.getOutletsHierarchy = getOutletsHierarchy;
const unlinkOutlet = async (req, res) => {
    try {
        const { target_outlet_id } = req.body;
        const models = req.propertyDb.models;
        const outletIdToUnlink = target_outlet_id || req.outlet?.id || req.user?.outlet_id;
        const outlet = await models.outlets.findByPk(outletIdToUnlink, { bypassOutletFilter: true });
        if (!outlet) {
            return res.status(404).json({ success: false, message: 'Outlet not found' });
        }
        await outlet.update({
            parent_outlet_id: null,
            is_master: false,
            outlet_role: 'BRANCH'
        }, { bypassOutletFilter: true });
        return res.json({
            success: true,
            message: `Outlet ${outlet.outlet_name} (${outlet.outlet_code}) unlinked successfully`,
            data: outlet
        });
    }
    catch (error) {
        console.error('Error unlinking outlet:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};
exports.unlinkOutlet = unlinkOutlet;
const toggleContactSharing = async (req, res) => {
    try {
        const outletId = req.outlet?.id || req.user?.outlet_id;
        const { share_contact_info } = req.body;
        const models = req.propertyDb.models;
        if (models.system_settings) {
            await req.propertyDb.query(`ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS share_contact_info BOOLEAN DEFAULT TRUE`).catch(() => { });
            let setting = await models.system_settings.findOne({ where: { outlet_id: outletId }, bypassOutletFilter: true });
            if (setting) {
                await setting.update({ share_contact_info: !!share_contact_info }, { bypassOutletFilter: true });
            }
            else {
                await models.system_settings.create({ outlet_id: outletId, share_contact_info: !!share_contact_info }, { bypassOutletFilter: true });
            }
        }
        return res.json({
            success: true,
            message: `Contact sharing ${share_contact_info ? 'enabled' : 'disabled'} successfully`,
            share_contact_info: !!share_contact_info
        });
    }
    catch (error) {
        console.error('Error toggling contact sharing:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};
exports.toggleContactSharing = toggleContactSharing;
const linkOutletByPin = async (req, res) => {
    try {
        const { target_outlet_code, pin, master_outlet_id } = req.body;
        const currentMasterId = master_outlet_id || req.outlet?.id || req.user?.outlet_id;
        const models = req.propertyDb.models;
        if (!target_outlet_code || !pin) {
            return res.status(400).json({ success: false, message: 'Target outlet code and PIN are required' });
        }
        const targetOutlet = await models.outlets.findOne({
            where: { outlet_code: target_outlet_code.trim(), is_active: true },
            bypassOutletFilter: true
        });
        if (!targetOutlet) {
            return res.status(404).json({ success: false, message: 'Target outlet code not found or inactive' });
        }
        if (Number(targetOutlet.id) === Number(currentMasterId)) {
            return res.status(400).json({ success: false, message: 'Cannot link an outlet to itself' });
        }
        // Verify PIN against recovery_pin_hash or supervisor_pin
        let isPinValid = false;
        if (targetOutlet.recovery_pin_hash) {
            isPinValid = await bcrypt.compare(pin.toString(), targetOutlet.recovery_pin_hash);
        }
        if (!isPinValid && targetOutlet.supervisor_pin) {
            isPinValid = (pin.toString() === targetOutlet.supervisor_pin.toString());
        }
        if (!isPinValid) {
            return res.status(401).json({ success: false, message: 'Invalid Recovery PIN for target outlet' });
        }
        // Pin is valid! Link target outlet to master outlet
        await targetOutlet.update({
            parent_outlet_id: currentMasterId,
            is_master: false,
            outlet_role: 'BRANCH'
        }, { bypassOutletFilter: true });
        return res.json({
            success: true,
            message: `Outlet ${targetOutlet.outlet_name} (${targetOutlet.outlet_code}) linked successfully!`,
            data: targetOutlet
        });
    }
    catch (error) {
        console.error('Error linking outlet by PIN:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};
exports.linkOutletByPin = linkOutletByPin;
const setOutletRole = async (req, res) => {
    try {
        const { outlet_id, is_master, parent_outlet_id, outlet_role } = req.body;
        const models = req.propertyDb.models;
        const outlet = await models.outlets.findByPk(outlet_id, { bypassOutletFilter: true });
        if (!outlet) {
            return res.status(404).json({ success: false, message: 'Outlet not found' });
        }
        await outlet.update({
            is_master: is_master !== undefined ? is_master : outlet.is_master,
            parent_outlet_id: parent_outlet_id !== undefined ? parent_outlet_id : outlet.parent_outlet_id,
            outlet_role: outlet_role || (is_master ? 'MASTER' : 'BRANCH')
        }, { bypassOutletFilter: true });
        return res.json({
            success: true,
            message: `Outlet ${outlet.outlet_name} updated successfully`,
            data: outlet
        });
    }
    catch (error) {
        console.error('Error setting outlet role:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};
exports.setOutletRole = setOutletRole;
const fs = require('fs');
const path = require('path');
const rootDir = require('../../utils/runtimeDataRoot')();
const OTP_STORE_FILE = path.join(rootDir, "data", "otp_store.json");
function readOtpStore() {
    try {
        if (!fs.existsSync(OTP_STORE_FILE))
            return {};
        return JSON.parse(fs.readFileSync(OTP_STORE_FILE, "utf8")) || {};
    }
    catch (_) {
        return {};
    }
}
function writeOtpStore(store) {
    try {
        fs.mkdirSync(path.dirname(OTP_STORE_FILE), { recursive: true });
        fs.writeFileSync(OTP_STORE_FILE, JSON.stringify(store, null, 2));
    }
    catch (_) { }
}
const requestLinkOtp = async (req, res) => {
    try {
        const { target_outlet_code } = req.body;
        const models = req.propertyDb.models;
        if (!target_outlet_code) {
            return res.status(400).json({ success: false, message: 'Target outlet code is required' });
        }
        const targetOutlet = await models.outlets.findOne({
            where: { outlet_code: target_outlet_code.trim(), is_active: true },
            bypassOutletFilter: true
        });
        if (!targetOutlet) {
            return res.status(404).json({ success: false, message: 'Target outlet code not found or inactive' });
        }
        // Generate 6 digit OTP
        const otp = Math.floor(100000 + Math.random() * 900000).toString();
        const store = readOtpStore();
        const key = `LINK_OTP_${target_outlet_code.trim().toUpperCase()}`;
        store[key] = {
            otp,
            expiresAt: Date.now() + (10 * 60 * 1000) // 10 minutes
        };
        writeOtpStore(store);
        // Attempt sending email via emailService
        try {
            const emailService = require('../../modules/emailService');
            if (targetOutlet.contact_email) {
                await emailService.sendOtpEmail(targetOutlet.contact_email, otp, "Outlet Link Verification");
            }
        }
        catch (emailErr) {
            console.warn(`[OTP EMAIL WARN] Could not send email: ${emailErr.message}`);
        }
        return res.json({
            success: true,
            message: `OTP sent to contact email (${targetOutlet.contact_email || 'registered email'})`,
            target_outlet_name: targetOutlet.outlet_name
        });
    }
    catch (error) {
        console.error('Error requesting link OTP:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};
exports.requestLinkOtp = requestLinkOtp;
const verifyLinkOtp = async (req, res) => {
    try {
        const { target_outlet_code, otp, master_outlet_id } = req.body;
        const currentMasterId = master_outlet_id || req.outlet?.id || req.user?.outlet_id;
        const models = req.propertyDb.models;
        if (!target_outlet_code || !otp) {
            return res.status(400).json({ success: false, message: 'Target outlet code and OTP are required' });
        }
        const key = `LINK_OTP_${target_outlet_code.trim().toUpperCase()}`;
        const store = readOtpStore();
        const record = store[key];
        if (!record || Date.now() > record.expiresAt) {
            return res.status(400).json({ success: false, message: 'OTP has expired or is invalid. Please request a new OTP.' });
        }
        if (record.otp !== otp.toString().trim()) {
            return res.status(401).json({ success: false, message: 'Incorrect OTP code.' });
        }
        const targetOutlet = await models.outlets.findOne({
            where: { outlet_code: target_outlet_code.trim(), is_active: true },
            bypassOutletFilter: true
        });
        if (!targetOutlet) {
            return res.status(404).json({ success: false, message: 'Target outlet code not found' });
        }
        // Valid OTP! Link target outlet to master outlet
        await targetOutlet.update({
            parent_outlet_id: currentMasterId,
            is_master: false,
            outlet_role: 'BRANCH'
        }, { bypassOutletFilter: true });
        // Clean OTP
        delete store[key];
        writeOtpStore(store);
        return res.json({
            success: true,
            message: `Outlet ${targetOutlet.outlet_name} (${targetOutlet.outlet_code}) verified & linked successfully via OTP!`,
            data: targetOutlet
        });
    }
    catch (error) {
        console.error('Error verifying link OTP:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};
exports.verifyLinkOtp = verifyLinkOtp;
const getOverallPropertiesDashboard = async (req, res) => {
    try {
        const models = req.propertyDb.models;
        const db = req.propertyDb;
        const currentOutletId = Number(req.outlet?.id || req.user?.outlet_id || 1);
        const period = String(req.query.period || 'today').trim().toLowerCase();
        const now = new Date();
        const start = new Date(now);
        const end = new Date(now);
        if (period === 'yesterday') {
            start.setDate(start.getDate() - 1);
            start.setHours(0, 0, 0, 0);
            end.setDate(end.getDate() - 1);
            end.setHours(23, 59, 59, 999);
        }
        else if (period === 'week') {
            start.setDate(start.getDate() - 6);
            start.setHours(0, 0, 0, 0);
            end.setHours(23, 59, 59, 999);
        }
        else if (period === 'month') {
            start.setDate(1);
            start.setHours(0, 0, 0, 0);
            end.setHours(23, 59, 59, 999);
        }
        else {
            start.setHours(0, 0, 0, 0);
            end.setHours(23, 59, 59, 999);
        }
        const allOutlets = await models.outlets.findAll({
            where: { is_active: true },
            order: [['id', 'ASC']],
            bypassOutletFilter: true
        });
        const currentOutlet = allOutlets.find((o) => Number(o.id) === currentOutletId);
        const masterId = currentOutlet?.parent_outlet_id ? Number(currentOutlet.parent_outlet_id) : currentOutletId;
        const linkedOutlets = allOutlets.filter((o) => {
            const oid = Number(o.id);
            return oid === masterId || Number(o.parent_outlet_id) === masterId || oid === currentOutletId;
        });
        const seenIds = new Set();
        const uniqueOutlets = linkedOutlets.filter((o) => {
            const oid = Number(o.id);
            if (!oid || seenIds.has(oid))
                return false;
            seenIds.add(oid);
            return true;
        });
        const outletIds = uniqueOutlets.map((o) => Number(o.id));
        const salesByOutlet = new Map();
        for (const oid of outletIds) {
            salesByOutlet.set(oid, { pos_sale: 0, online_sale: 0, total_sale: 0, bill_count: 0, client_count: 0, item_count: 0 });
        }
        if (outletIds.length > 0 && models.sales_headers) {
            const [rows] = await db.query(`SELECT 
                    outlet_id,
                    COALESCE(order_type, '') AS order_type,
                    COALESCE(sale_source, '') AS sale_source,
                    COALESCE(net_amount, 0) AS net_amount
                 FROM sales_headers
                 WHERE outlet_id IN (:outletIds)
                   AND sale_date >= :startDate
                   AND sale_date <= :endDate`, {
                replacements: {
                    outletIds,
                    startDate: start.toISOString(),
                    endDate: end.toISOString()
                }
            });
            if (Array.isArray(rows)) {
                for (const row of rows) {
                    const oid = Number(row.outlet_id);
                    const bucket = salesByOutlet.get(oid);
                    if (!bucket)
                        continue;
                    const amt = parseFloat(row.net_amount || 0) || 0;
                    const oType = String(row.order_type || '').toUpperCase();
                    const sSource = String(row.sale_source || '').toUpperCase();
                    const isOnline = sSource === 'APP' || sSource.includes('ONLINE') || sSource.includes('WEB') || sSource.includes('AMAZON') || sSource.includes('FLIPKART') || oType.includes('DELIVERY') || oType.includes('ONLINE');
                    if (isOnline) {
                        bucket.online_sale += amt;
                    }
                    else {
                        bucket.pos_sale += amt;
                    }
                    bucket.total_sale += amt;
                    bucket.bill_count += 1;
                }
            }
        }
        if (outletIds.length > 0 && models.customers) {
            const [custRows] = await db.query(`SELECT outlet_id, COUNT(*)::int AS cnt FROM customers WHERE outlet_id IN (:outletIds) GROUP BY outlet_id`, { replacements: { outletIds } }).catch(() => [[]]);
            if (Array.isArray(custRows)) {
                for (const r of custRows) {
                    const b = salesByOutlet.get(Number(r.outlet_id));
                    if (b)
                        b.client_count = Number(r.cnt || 0);
                }
            }
        }
        if (outletIds.length > 0 && models.item_master) {
            const [itemRows] = await db.query(`SELECT outlet_id, COUNT(*)::int AS cnt FROM item_master WHERE outlet_id IN (:outletIds) AND is_active = true GROUP BY outlet_id`, { replacements: { outletIds } }).catch(() => [[]]);
            if (Array.isArray(itemRows)) {
                for (const r of itemRows) {
                    const b = salesByOutlet.get(Number(r.outlet_id));
                    if (b)
                        b.item_count = Number(r.cnt || 0);
                }
            }
        }
        let totalPos = 0;
        let totalOnline = 0;
        let totalAll = 0;
        let totalBills = 0;
        let totalClients = 0;
        for (const stats of salesByOutlet.values()) {
            totalPos += stats.pos_sale;
            totalOnline += stats.online_sale;
            totalAll += stats.total_sale;
            totalBills += stats.bill_count;
            totalClients += stats.client_count;
        }
        const outletCards = uniqueOutlets.map((o) => {
            const oid = Number(o.id);
            const stats = salesByOutlet.get(oid) || { pos_sale: 0, online_sale: 0, total_sale: 0, bill_count: 0, client_count: 0, item_count: 0 };
            const isLinkedGroup = uniqueOutlets.length > 1;
            const isMaster = oid === masterId && uniqueOutlets.some((c) => Number(c.parent_outlet_id) === oid);
            const roleLabel = !isLinkedGroup
                ? 'OUTLET'
                : (isMaster || o.is_master ? 'MASTER' : 'CHILD');
            return {
                outlet_id: oid,
                outlet_code: o.outlet_code || `OUTLET_${oid}`,
                outlet_name: o.outlet_name || `Outlet #${oid}`,
                role: roleLabel,
                is_current: oid === currentOutletId,
                business_module: o.business_module || o.outlet_type || 'RETAIL',
                pos_sale: Number(stats.pos_sale.toFixed(2)),
                online_sale: Number(stats.online_sale.toFixed(2)),
                total_sale: Number(stats.total_sale.toFixed(2)),
                bill_count: stats.bill_count,
                client_count: stats.client_count,
                item_count: stats.item_count,
                share_percent: totalAll > 0 ? Number(((stats.total_sale / totalAll) * 100).toFixed(1)) : 0
            };
        });
        return res.json({
            success: true,
            data: {
                period,
                summary: {
                    pos_sale: Number(totalPos.toFixed(2)),
                    online_sale: Number(totalOnline.toFixed(2)),
                    total_sale: Number(totalAll.toFixed(2)),
                    bill_count: totalBills,
                    client_count: totalClients,
                    outlet_count: outletCards.length
                },
                outlets: outletCards
            }
        });
    }
    catch (error) {
        console.error('Error getting overall properties dashboard:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
};
exports.getOverallPropertiesDashboard = getOverallPropertiesDashboard;
const stockTransferController = {
    createDispatch: exports.createDispatch,
    receiveTransfer: exports.receiveTransfer,
    getOverallProgress: exports.getOverallProgress,
    getOverallPropertiesDashboard: exports.getOverallPropertiesDashboard,
    getIndividualOutletProgress: exports.getIndividualOutletProgress,
    listTransfers: exports.listTransfers,
    getTransferDetails: exports.getTransferDetails,
    getOutletsHierarchy: exports.getOutletsHierarchy,
    unlinkOutlet: exports.unlinkOutlet,
    toggleContactSharing: exports.toggleContactSharing,
    linkOutletByPin: exports.linkOutletByPin,
    setOutletRole: exports.setOutletRole,
    requestLinkOtp: exports.requestLinkOtp,
    verifyLinkOtp: exports.verifyLinkOtp
};
module.exports = stockTransferController;
exports.default = stockTransferController;
