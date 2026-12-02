import { Request, Response } from 'express';
const audit = require('../../services/audit.service');
const { Op } = require('sequelize');
const numberingHelper = require('./numberingSettingsV2.controller');
const { normalizeDateKey } = require('../../utils/dateQuery');

function normalizeLineStatus(value: any) {
    const status = String(value || 'CLOSED').trim().toUpperCase();
    return ['OPEN', 'CLOSED', 'CANCELLED'].includes(status) ? status : 'CLOSED';
}

function deriveHeaderStatus(items: any[]) {
    const statuses = items.map(item => normalizeLineStatus(item.line_status));
    const hasOpen = statuses.includes('OPEN');
    const hasClosed = statuses.includes('CLOSED');
    const allCancelled = statuses.length > 0 && statuses.every(status => status === 'CANCELLED');

    if (allCancelled) return 'CANCELLED';
    if (hasOpen && hasClosed) return 'PARTIAL';
    if (hasOpen) return 'OPEN';
    return 'CLOSED';
}

export const createRequest = async (req: Request, res: Response) => {
    const t = await (req as any).propertyDb.transaction();
    try {
        const { department, request_date, items = [] } = req.body;
        const outlet_id = (req as any).user.outlet_id;
        const user_id = (req as any).user.id;
        const db = (req as any).propertyDb;
        // Serialize allocation because the next number is calculated from saved requests.
        await db.query('SELECT pg_advisory_xact_lock(hashtext($1), CAST($2 AS integer))', {
            bind: ['request_number', outlet_id],
            transaction: t
        });
        const { number: requestNo } = await numberingHelper.allocateNextNumber({
            db, module: 'REQUEST', date: request_date || new Date(), outlet_id, transaction: t
        });
        const normalizedItems = items.map((item: any) => ({
            ...item,
            line_status: normalizeLineStatus(item.line_status)
        }));

        const header = await (req as any).propertyDb.models.request_headers.create({
            request_no: requestNo,
            department,
            request_date,
            open_request_no: requestNo,
            status: deriveHeaderStatus(normalizedItems),
            approval_status: 'PENDING',
            outlet_id,
            created_by: user_id
        }, { transaction: t });

        for (const it of normalizedItems) {
            await (req as any).propertyDb.models.request_items.create({
                request_id: header.id,
                item_id: it.item_id,
                item_code: it.code,
                qty: it.qty,
                rate: it.rate,
                line_status: it.line_status
            }, { transaction: t });
        }

        await (req as any).propertyDb.models.system_notifications.create({
            outlet_id: (req as any).user.outlet_id,
            module: 'REQUEST',
            title: 'New Item Request',
            message: `Request #${header.id} created`,
            type: 'INFO',
            entity_id: header.id
        }, { transaction: t });

        await audit.log({
            req,
            module: 'request_item',
            action: 'CREATE_REQUEST',
            table: 'request_headers',
            recordId: header.id,
            newData: header.toJSON()
        }, { transaction: t });

        await t.commit();
        res.json({ success: true, message: 'Request saved successfully', data: header });
    } catch (err: any) {
        await t.rollback();
        res.status(500).json({ success: false, error: err.message });
    }
};

export const getNextRequestNo = async (req: Request, res: Response) => {
    try {
        const outlet_id = (req as any).user.outlet_id;
        const date = (req.query.date as string) || new Date().toISOString();
        const data = await numberingHelper.resolveNextNumber({
            req,
            module: 'REQUEST',
            date,
            outlet_id
        });

        if (!data) {
            return res.status(400).json({
                success: false,
                message: 'Request numbering not configured'
            });
        }

        res.json({ success: true, data: data.number });
    } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
    }
};

export const cancelRequest = async (req: Request, res: Response) => {
    const t = await (req as any).propertyDb.transaction();
    try {
        const { id } = req.params;
        const outlet_id = (req as any).user.outlet_id;
        const user_id = (req as any).user.id;
        const header = await (req as any).propertyDb.models.request_headers.findOne({
            where: { id, outlet_id }
        });

        if (!header) {
            await t.rollback();
            return res.status(404).json({ success: false });
        }

        if (['PARTIAL', 'CLOSED', 'ISSUED', 'CANCELLED'].includes(String(header.status || '').toUpperCase())) {
            await t.rollback();
            return res.status(400).json({
                success: false,
                message: 'Issued requests cannot be cancelled'
            });
        }

        const oldData = header.toJSON();

        await (req as any).propertyDb.models.request_items.update(
            { line_status: 'CANCELLED' },
            { where: { request_id: header.id, line_status: 'OPEN' }, transaction: t }
        );

        await header.update({ status: 'CANCELLED' }, { transaction: t });

        await audit.log({
            req,
            module: 'REQUEST',
            action: 'CANCEL',
            table: 'request_headers',
            recordId: header.id,
            oldData,
            newData: { status: 'CANCELLED' },
            outlet_id,
            user_id
        });

        await t.commit();
        res.json({ success: true, message: 'Request cancelled' });
    } catch (err: any) {
        await t.rollback();
        res.status(500).json({ success: false, error: err.message });
    }
};

export const listRequests = async (req: Request, res: Response) => {
    try {
        const statusFilter = req.query.status;
        const data = await (req as any).propertyDb.models.request_headers.findAll({
            where: {
                outlet_id: (req as any).user.outlet_id,
                approval_status: 'APPROVED',
                status: {
                    [Op.in]: statusFilter ? [statusFilter] : ['OPEN', 'PARTIAL']
                }
            },
            attributes: [
                'id',
                'request_no',
                'department',
                'request_date',
                'status',
                'approval_status',
                'approved_at'
            ],
            order: [['request_date', 'DESC'], ['id', 'DESC']]
        });
        res.json({ success: true, data });
    } catch (err: any) {
        res.status(500).json({ success: false, message: err.message });
    }
};

export const getRequestsByDate = async (req: Request, res: Response) => {
    try {
        const { date, from_date, to_date } = req.query as any;
        const outlet_id = (req as any).user.outlet_id;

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
            where.request_date = dateClause;
        }

        const data = await (req as any).propertyDb.models.request_headers.findAll({
            where,
            include: [
                {
                    model: (req as any).propertyDb.models.request_items,
                    as: 'items',
                    attributes: ['id', 'qty', 'rate', 'line_status']
                }
            ],
            order: [['created_at', 'DESC'], ['id', 'DESC']]
        });

        let issuedIdSet = new Set<string>();
        let issuedNoSet = new Set<string>();
        if ((req as any).propertyDb.models.issue_headers) {
            const issues = await (req as any).propertyDb.models.issue_headers.findAll({
                where: { outlet_id },
                attributes: ['open_request_no', 'indent_no']
            }).catch(() => []);
            for (const iss of issues) {
                if (iss.open_request_no) issuedIdSet.add(String(iss.open_request_no).trim());
                if (iss.indent_no) issuedNoSet.add(String(iss.indent_no).trim().toUpperCase());
            }
        }

        const formatted = data.map((reqItem: any) => {
            const json = reqItem.toJSON();
            let total = 0;
            let allItemsClosed = false;
            if (Array.isArray(json.items) && json.items.length > 0) {
                total = json.items.reduce((sum: number, it: any) => sum + ((Number(it.qty) || 0) * (Number(it.rate) || 0)), 0);
                allItemsClosed = json.items.every((it: any) => String(it.line_status || '').trim().toUpperCase() === 'CLOSED');
            }
            const reqStatusUpper = String(json.status || '').trim().toUpperCase();
            const isLinkedIssue = issuedIdSet.has(String(json.id)) || (json.request_no && issuedNoSet.has(String(json.request_no).trim().toUpperCase()));
            const isIssued = reqStatusUpper === 'ISSUED' || reqStatusUpper === 'CLOSED' || reqStatusUpper === 'PARTIAL' || (reqStatusUpper !== 'CANCELLED' && (isLinkedIssue || allItemsClosed));
            if (isIssued && reqStatusUpper !== 'PARTIAL' && reqStatusUpper !== 'ISSUED' && reqStatusUpper !== 'CLOSED') {
                json.status = 'CLOSED';
            }
            json.is_issued = isIssued;
            json.total_amount = total;
            return json;
        });

        res.json({ success: true, data: formatted });
    } catch (err: any) {
        res.status(500).json({ success: false, message: err.message });
    }
};

export const modifyRequest = async (req: Request, res: Response) => {
    const t = await (req as any).propertyDb.transaction();
    try {
        const { id } = req.params;
        const { department, items = [] } = req.body;
        const outlet_id = (req as any).user.outlet_id;

        const header = await (req as any).propertyDb.models.request_headers.findOne({
            where: { id, outlet_id }
        });

        if (!header) {
            await t.rollback();
            return res.status(404).json({ success: false });
        }

        if (['PARTIAL', 'CLOSED', 'ISSUED'].includes(String(header.status || '').toUpperCase())) {
            await t.rollback();
            return res.status(400).json({
                success: false,
                message: 'Issued requests cannot be modified'
            });
        }

        const existingItems = await (req as any).propertyDb.models.request_items.findAll({
            where: { request_id: id },
            transaction: t
        });
        const existingById = new Map<string, any>(existingItems.map((item: any) => [String(item.id), item]));
        const normalizedItems = items.map((item: any) => {
            const existingItem = item.id ? existingById.get(String(item.id)) : null;
            return {
                ...item,
                // Approval does not change issue state. Preserve it from the database
                // so editing an approved, unissued request cannot accidentally close it.
                line_status: existingItem
                    ? normalizeLineStatus(existingItem.line_status)
                    : normalizeLineStatus(item.line_status || 'OPEN')
            };
        });

        await header.update({
            department,
            status: deriveHeaderStatus(normalizedItems)
        }, { transaction: t });

        const existingIds = existingItems.map((i: any) => i.id);
        const incomingIds = normalizedItems.map((i: any) => i.id).filter((i: any) => i);
        const deleteIds = existingIds.filter((existingId: any) => !incomingIds.includes(existingId));

        if (deleteIds.length > 0) {
            await (req as any).propertyDb.models.request_items.destroy({
                where: { id: deleteIds },
                transaction: t
            });
        }

        for (const item of normalizedItems) {
            if (item.id) {
                await (req as any).propertyDb.models.request_items.update(
                    {
                        qty: item.qty,
                        rate: item.rate,
                        line_status: item.line_status
                    },
                    {
                        where: { id: item.id },
                        transaction: t
                    }
                );
            } else {
                await (req as any).propertyDb.models.request_items.create({
                    request_id: id,
                    item_id: item.item_id,
                    item_code: item.code,
                    qty: item.qty,
                    rate: item.rate,
                    line_status: item.line_status
                }, { transaction: t });
            }
        }

        await (req as any).propertyDb.models.system_notifications.create({
            outlet_id: (req as any).user.outlet_id,
            module: 'REQUEST',
            title: 'Item Request Modified',
            message: `Request #${id} was modified`,
            type: 'WARNING',
            entity_id: id
        }, { transaction: t });

        await t.commit();
        res.json({ success: true, message: 'Request modified successfully' });
    } catch (err: any) {
        await t.rollback();
        res.status(500).json({ success: false, message: err.message });
    }
};

export const getRequestDetails = async (req: Request, res: Response) => {
    const { id } = req.params;
    const header = await (req as any).propertyDb.models.request_headers.findOne({
        where: {
            id,
            outlet_id: (req as any).user.outlet_id
        },
        include: [{
            model: (req as any).propertyDb.models.request_items,
            as: 'items',
            include: [{
                model: (req as any).propertyDb.models.item_master,
                as: 'item_master',
                attributes: ['item_name', 'brand', 'unit']
            }]
        }]
    });

    if (!header) {
        return res.status(404).json({ success: false, message: 'Not found' });
    }

    res.json({ success: true, data: header });
};

export const approveRequest = async (req: Request, res: Response) => {
    if ((req as any).user.role !== 'ADMIN') {
        return res.status(403).json({
            success: false,
            message: 'Only admin can approve requests'
        });
    }

    const t = await (req as any).propertyDb.transaction();
    try {
        const header = await (req as any).propertyDb.models.request_headers.findOne({
            where: {
                id: req.params.id,
                outlet_id: (req as any).user.outlet_id
            },
            transaction: t
        });

        if (!header) {
            return res.status(404).json({ success: false, message: 'Request not found' });
        }

        await header.update({
            approval_status: 'APPROVED',
            approved_by: (req as any).user.id,
            approved_at: new Date(),
            rejected_by: null,
            rejected_at: null,
            rejection_reason: null
        }, { transaction: t });

        await (req as any).propertyDb.models.system_notifications.create({
            outlet_id: (req as any).user.outlet_id,
            module: 'REQUEST',
            title: 'Request Approved',
            message: `Request ${header.request_no} approved`,
            type: 'SUCCESS',
            entity_id: header.id
        }, { transaction: t });

        await audit.log({
            req,
            module: 'request_item',
            action: 'APPROVE_REQUEST',
            table: 'request_headers',
            recordId: header.id,
            newData: { approval_status: 'APPROVED' }
        }, { transaction: t });

        await t.commit();
        res.json({ success: true, message: 'Request approved successfully' });
    } catch (err: any) {
        await t.rollback();
        res.status(500).json({ success: false, error: err.message });
    }
};

export const rejectRequest = async (req: Request, res: Response) => {
    if ((req as any).user.role !== 'ADMIN') {
        return res.status(403).json({
            success: false,
            message: 'Only admin can reject requests'
        });
    }

    const t = await (req as any).propertyDb.transaction();
    try {
        const rejectionReason = String(req.body.rejection_reason || '').trim();

        if (!rejectionReason) {
            return res.status(400).json({
                success: false,
                message: 'Rejection reason is required'
            });
        }

        const header = await (req as any).propertyDb.models.request_headers.findOne({
            where: {
                id: req.params.id,
                outlet_id: (req as any).user.outlet_id
            },
            transaction: t
        });

        if (!header) {
            return res.status(404).json({ success: false, message: 'Request not found' });
        }

        await header.update({
            approval_status: 'REJECTED',
            rejected_by: (req as any).user.id,
            rejected_at: new Date(),
            rejection_reason: rejectionReason,
            approved_by: null,
            approved_at: null
        }, { transaction: t });

        await (req as any).propertyDb.models.system_notifications.create({
            outlet_id: (req as any).user.outlet_id,
            module: 'REQUEST',
            title: 'Request Rejected',
            message: `Request ${header.request_no} rejected`,
            type: 'WARNING',
            entity_id: header.id
        }, { transaction: t });

        await audit.log({
            req,
            module: 'request_item',
            action: 'REJECT_REQUEST',
            table: 'request_headers',
            recordId: header.id,
            newData: {
                approval_status: 'REJECTED',
                rejection_reason: rejectionReason
            }
        }, { transaction: t });

        await t.commit();
        res.json({ success: true, message: 'Request rejected successfully' });
    } catch (err: any) {
        await t.rollback();
        res.status(500).json({ success: false, error: err.message });
    }
};

const requestWorkflowController = {
    createRequest,
    getNextRequestNo,
    cancelRequest,
    listRequests,
    getRequestsByDate,
    modifyRequest,
    getRequestDetails,
    approveRequest,
    rejectRequest
};

module.exports = requestWorkflowController;
export default requestWorkflowController;
