"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getTableTransactions = exports.assignTableUser = exports.importTables = exports.updateReservationStatus = exports.createReservation = exports.listReservations = exports.mergeTables = exports.transferTable = exports.updateTableStatus = exports.deleteTable = exports.updateTable = exports.createTable = exports.listTables = exports.deleteTableType = exports.updateTableType = exports.createTableType = exports.listTableTypes = exports.deleteDiningArea = exports.updateDiningArea = exports.createDiningArea = exports.listDiningAreas = exports.deleteFloor = exports.updateFloor = exports.createFloor = exports.listFloors = void 0;
const sequelize_1 = require("sequelize");
const dining_controller_1 = require("./dining.controller");
const audit = require('../../services/audit.service');
/* =========================================================================
   FLOORS CONTROLLER
   ========================================================================= */
const listFloors = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const floors = await req.propertyDb.models.floors.findAll({
            where: { outlet_id },
            order: [['name', 'ASC']]
        });
        res.json({ success: true, data: floors });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
};
exports.listFloors = listFloors;
const createFloor = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const { name, status } = req.body;
        const floor = await req.propertyDb.models.floors.create({
            outlet_id,
            name,
            status: status || 'ACTIVE'
        });
        res.json({ success: true, data: floor });
    }
    catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};
exports.createFloor = createFloor;
const updateFloor = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const { id } = req.params;
        const { name, status } = req.body;
        const floor = await req.propertyDb.models.floors.findOne({ where: { id, outlet_id } });
        if (!floor)
            return res.status(404).json({ success: false, message: 'Floor not found' });
        await floor.update({ name, status });
        res.json({ success: true, data: floor });
    }
    catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};
exports.updateFloor = updateFloor;
const deleteFloor = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const { id } = req.params;
        const floor = await req.propertyDb.models.floors.findOne({ where: { id, outlet_id } });
        if (!floor)
            return res.status(404).json({ success: false, message: 'Floor not found' });
        await floor.destroy();
        res.json({ success: true, message: 'Floor deleted successfully' });
    }
    catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};
exports.deleteFloor = deleteFloor;
/* =========================================================================
   DINING AREAS CONTROLLER
   ========================================================================= */
const listDiningAreas = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const areas = await req.propertyDb.models.dining_areas.findAll({
            where: { outlet_id },
            order: [['name', 'ASC']]
        });
        res.json({ success: true, data: areas });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
};
exports.listDiningAreas = listDiningAreas;
const createDiningArea = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const { name, description, status } = req.body;
        const area = await req.propertyDb.models.dining_areas.create({
            outlet_id,
            name,
            description,
            status: status || 'ACTIVE'
        });
        res.json({ success: true, data: area });
    }
    catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};
exports.createDiningArea = createDiningArea;
const updateDiningArea = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const { id } = req.params;
        const { name, description, status } = req.body;
        const area = await req.propertyDb.models.dining_areas.findOne({ where: { id, outlet_id } });
        if (!area)
            return res.status(404).json({ success: false, message: 'Dining Area not found' });
        await area.update({ name, description, status });
        res.json({ success: true, data: area });
    }
    catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};
exports.updateDiningArea = updateDiningArea;
const deleteDiningArea = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const { id } = req.params;
        const area = await req.propertyDb.models.dining_areas.findOne({ where: { id, outlet_id } });
        if (!area)
            return res.status(404).json({ success: false, message: 'Dining Area not found' });
        await area.destroy();
        res.json({ success: true, message: 'Dining Area deleted successfully' });
    }
    catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};
exports.deleteDiningArea = deleteDiningArea;
/* =========================================================================
   TABLE TYPES CONTROLLER
   ========================================================================= */
const listTableTypes = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const types = await req.propertyDb.models.table_types.findAll({
            where: { outlet_id },
            order: [['name', 'ASC']]
        });
        res.json({ success: true, data: types });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
};
exports.listTableTypes = listTableTypes;
const createTableType = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const { name, charge_type, charge_amount } = req.body;
        const type = await req.propertyDb.models.table_types.create({
            outlet_id,
            name,
            charge_type: charge_type || 'FLAT',
            charge_amount: charge_amount || 0.00
        });
        res.json({ success: true, data: type });
    }
    catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};
exports.createTableType = createTableType;
const updateTableType = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const { id } = req.params;
        const { name, charge_type, charge_amount } = req.body;
        const type = await req.propertyDb.models.table_types.findOne({ where: { id, outlet_id } });
        if (!type)
            return res.status(404).json({ success: false, message: 'Table Type not found' });
        await type.update({ name, charge_type, charge_amount });
        res.json({ success: true, data: type });
    }
    catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};
exports.updateTableType = updateTableType;
const deleteTableType = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const { id } = req.params;
        const type = await req.propertyDb.models.table_types.findOne({ where: { id, outlet_id } });
        if (!type)
            return res.status(404).json({ success: false, message: 'Table Type not found' });
        await type.destroy();
        res.json({ success: true, message: 'Table Type deleted successfully' });
    }
    catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};
exports.deleteTableType = deleteTableType;
/* =========================================================================
   TABLES CONTROLLER & ACTIONS
   ========================================================================= */
const listTables = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const { floor_id, dining_area_id } = req.query;
        console.log(`[API listTables] GET called. outlet_id: ${outlet_id}, floor_id: ${floor_id}, dining_area_id: ${dining_area_id}`);
        const whereClause = { outlet_id };
        if (floor_id && floor_id !== 'undefined' && floor_id !== 'null' && floor_id !== '') {
            whereClause.floor_id = floor_id;
        }
        if (dining_area_id && dining_area_id !== 'undefined' && dining_area_id !== 'null' && dining_area_id !== '') {
            whereClause.dining_area_id = dining_area_id;
        }
        const tables = await req.propertyDb.models.restaurant_tables.findAll({
            where: whereClause,
            logging: console.log,
            include: [
                { model: req.propertyDb.models.floors, as: 'floor', attributes: ['name'], required: false },
                { model: req.propertyDb.models.dining_areas, as: 'dining_area', attributes: ['name'], required: false },
                { model: req.propertyDb.models.table_types, as: 'table_type', attributes: ['name', 'charge_type', 'charge_amount'], required: false },
                { model: req.propertyDb.models.hr_employees, as: 'waiter', attributes: [['full_name', 'employee_name']], required: false },
                { model: req.propertyDb.models.hr_employees, as: 'captain', attributes: [['full_name', 'employee_name']], required: false }
            ],
            order: [['table_name', 'ASC']]
        });
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        const todayEnd = new Date();
        todayEnd.setHours(23, 59, 59, 999);
        const todayReservations = await req.propertyDb.models.table_reservations.findAll({
            where: {
                outlet_id,
                status: { [sequelize_1.Op.in]: ['Pending', 'Confirmed', 'Reserved'] },
                reservation_time: {
                    [sequelize_1.Op.between]: [todayStart, todayEnd]
                }
            }
        });
        function isReservationTimeActive(reservationTimeStr) {
            const now = new Date();
            const resvDate = new Date(reservationTimeStr);
            if (resvDate.getFullYear() !== now.getFullYear() ||
                resvDate.getMonth() !== now.getMonth() ||
                resvDate.getDate() !== now.getDate()) {
                return false;
            }
            const resvHours = resvDate.getHours();
            const resvMins = resvDate.getMinutes();
            const resvTotalMins = resvHours * 60 + resvMins;
            const nowHours = now.getHours();
            const nowMins = now.getMinutes();
            const nowTotalMins = nowHours * 60 + nowMins;
            let slotDuration = 60;
            if (resvTotalMins === 1350) {
                slotDuration = 30;
            }
            else if (resvTotalMins === 660) {
                slotDuration = 60;
            }
            else if (resvTotalMins === 960) {
                slotDuration = 120;
            }
            else if (resvTotalMins === 1380) {
                slotDuration = 120;
            }
            else {
                slotDuration = 60;
            }
            return nowTotalMins >= resvTotalMins && nowTotalMins < (resvTotalMins + slotDuration);
        }
        const now = new Date();
        const activeTableIds = new Set();
        const autoSeatedTableIds = new Map();
        for (const resv of todayReservations) {
            const resvTime = new Date(resv.reservation_time);
            if (resvTime <= now) {
                await resv.update({ status: 'Seated' });
                await req.propertyDb.models.restaurant_tables.update({ status: 'Occupied', current_guest_count: resv.guest_count }, { where: { id: resv.table_id, outlet_id } });
                autoSeatedTableIds.set(resv.table_id, resv.guest_count);
                console.log(`[AUTO SEAT RESERVATION] Marked reservation #${resv.id} as Seated and Table #${resv.table_id} as Occupied`);
            }
            else if (isReservationTimeActive(resv.reservation_time)) {
                activeTableIds.add(resv.table_id);
            }
        }
        const activeKots = await req.propertyDb.models.kot_headers.findAll({
            where: {
                outlet_id,
                status: {
                    [sequelize_1.Op.notIn]: ['Cancelled', 'cancelled', 'Rejected', 'rejected', 'Billed', 'billed', 'Closed', 'closed', 'NC Cleared', 'nc_cleared', 'NC_CLEARED', 'Settled', 'settled']
                }
            },
            include: [
                {
                    model: req.propertyDb.models.kot_items,
                    as: 'items',
                    required: false
                }
            ]
        });
        const tablesWithActiveKots = new Set();
        for (const k of activeKots) {
            if (!k.table_id)
                continue;
            const items = k.items || [];
            const activeItems = items.filter((it) => {
                const s = (it.status || '').toLowerCase();
                return s !== 'cancelled' && s !== 'rejected';
            });
            if (activeItems.length > 0) {
                tablesWithActiveKots.add(Number(k.table_id));
            }
        }
        const data = tables.map((t) => {
            const plain = t.get({ plain: true });
            const tableIdNum = Number(plain.id);
            const hasActiveKot = tablesWithActiveKots.has(tableIdNum);
            // Active dining customer assistance request (Water / Server / Bill / Custom)
            const activeCall = (dining_controller_1.diningWaiterCalls || []).find((c) => (!outlet_id || Number(c.outlet_id) === Number(outlet_id)) &&
                Number(c.table_id) === tableIdNum &&
                !c.resolved);
            plain.active_service_request = activeCall ? {
                id: activeCall.id,
                request_type: activeCall.request_type,
                customer_name: activeCall.customer_name,
                created_at: activeCall.created_at
            } : null;
            if (autoSeatedTableIds.has(plain.id)) {
                plain.status = 'Occupied';
                plain.current_guest_count = autoSeatedTableIds.get(plain.id);
            }
            else if (!hasActiveKot && (plain.status === 'Occupied' || plain.status === 'Billing')) {
                // Table has 0 active KOT items remaining -> auto heal to Available
                plain.status = 'Available';
                plain.current_guest_count = 0;
                req.propertyDb.models.restaurant_tables.update({ status: 'Available', current_guest_count: 0 }, { where: { id: plain.id, outlet_id } }).catch((e) => console.error(`[AUTO HEAL TABLE ERR]`, e.message));
            }
            else if (plain.status === 'Reserved' || plain.status === 'Available') {
                plain.status = activeTableIds.has(plain.id) ? 'Reserved' : 'Available';
            }
            return plain;
        });
        console.log(`✔ [API listTables] Returning ${tables.length} tables successfully.`);
        res.json({ success: true, data });
    }
    catch (err) {
        console.error("❌ [API listTables] Error loading tables:", err);
        res.status(500).json({ success: false, error: err.message });
    }
};
exports.listTables = listTables;
const createTable = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const { floor_id, dining_area_id, table_type_id, table_name, capacity, x_coordinate, y_coordinate } = req.body;
        console.log("-> [API createTable] POST called with payload:", req.body);
        const table = await req.propertyDb.models.restaurant_tables.create({
            outlet_id,
            floor_id,
            dining_area_id,
            table_type_id,
            table_name,
            capacity: capacity || 4,
            status: 'Available',
            x_coordinate,
            y_coordinate
        });
        console.log("✔ [API createTable] Table created successfully in database. ID:", table.id);
        res.json({ success: true, data: table });
    }
    catch (err) {
        console.error("❌ [API createTable] Error creating table in database:", err);
        res.status(400).json({ success: false, error: err.message });
    }
};
exports.createTable = createTable;
const updateTable = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const { id } = req.params;
        const { floor_id, dining_area_id, table_type_id, table_name, capacity, x_coordinate, y_coordinate } = req.body;
        const table = await req.propertyDb.models.restaurant_tables.findOne({ where: { id, outlet_id } });
        if (!table)
            return res.status(404).json({ success: false, message: 'Table not found' });
        await table.update({ floor_id, dining_area_id, table_type_id, table_name, capacity, x_coordinate, y_coordinate });
        res.json({ success: true, data: table });
    }
    catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};
exports.updateTable = updateTable;
const deleteTable = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const { id } = req.params;
        const table = await req.propertyDb.models.restaurant_tables.findOne({ where: { id, outlet_id } });
        if (!table)
            return res.status(404).json({ success: false, message: 'Table not found' });
        await table.destroy();
        res.json({ success: true, message: 'Table deleted successfully' });
    }
    catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};
exports.deleteTable = deleteTable;
const updateTableStatus = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const { id } = req.params;
        const { status, guest_count, waiter_id, captain_id, active_sale_id, assigned_user_id, assigned_user_name } = req.body;
        const table = await req.propertyDb.models.restaurant_tables.findOne({ where: { id, outlet_id } });
        if (!table)
            return res.status(404).json({ success: false, message: 'Table not found' });
        const updateData = {};
        if (status)
            updateData.status = status;
        if (guest_count !== undefined)
            updateData.current_guest_count = guest_count;
        if (waiter_id !== undefined)
            updateData.current_waiter_id = waiter_id;
        if (captain_id !== undefined)
            updateData.current_captain_id = captain_id;
        if (active_sale_id !== undefined)
            updateData.active_sale_id = active_sale_id;
        if (assigned_user_id !== undefined)
            updateData.assigned_user_id = assigned_user_id ? Number(assigned_user_id) : null;
        if (assigned_user_name !== undefined)
            updateData.assigned_user_name = assigned_user_name ? String(assigned_user_name) : null;
        await table.update(updateData);
        if (status === 'Occupied') {
            try {
                const now = new Date();
                const windowStart = new Date(now.getTime() - 60 * 60 * 1000);
                const windowEnd = new Date(now.getTime() + 60 * 60 * 1000);
                const activeResvs = await req.propertyDb.models.table_reservations.findAll({
                    where: {
                        table_id: id,
                        outlet_id,
                        status: { [sequelize_1.Op.in]: ['Pending', 'Confirmed', 'Reserved'] },
                        reservation_time: {
                            [sequelize_1.Op.between]: [windowStart, windowEnd]
                        }
                    }
                });
                if (activeResvs && activeResvs.length > 0) {
                    activeResvs.sort((a, b) => {
                        const diffA = Math.abs(new Date(a.reservation_time).getTime() - now.getTime());
                        const diffB = Math.abs(new Date(b.reservation_time).getTime() - now.getTime());
                        return diffA - diffB;
                    });
                    const closest = activeResvs[0];
                    await closest.update({ status: 'Seated' });
                    console.log(`[AUTO SEAT RESERVATION] Marked reservation #${closest.id} for table #${id} as Seated`);
                }
            }
            catch (resvErr) {
                console.error('[AUTO SEAT RESERVATION FAIL]', resvErr.message);
            }
        }
        res.json({ success: true, data: table });
    }
    catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
};
exports.updateTableStatus = updateTableStatus;
const transferTable = async (req, res) => {
    const t = await req.propertyDb.transaction();
    try {
        const outlet_id = req.user?.outlet_id;
        const { source_table_id, target_table_id } = req.body;
        const source = await req.propertyDb.models.restaurant_tables.findOne({
            where: { id: source_table_id, outlet_id },
            transaction: t
        });
        const target = await req.propertyDb.models.restaurant_tables.findOne({
            where: { id: target_table_id, outlet_id },
            transaction: t
        });
        if (!source || !target)
            throw new Error('Source or Target table not found');
        if (source.status === 'Available')
            throw new Error('Source table is empty');
        if (target.status !== 'Available')
            throw new Error('Target table is occupied/reserved');
        // Move metadata and sale reference
        await target.update({
            status: source.status,
            current_guest_count: source.current_guest_count,
            current_waiter_id: source.current_waiter_id,
            current_captain_id: source.current_captain_id,
            active_sale_id: source.active_sale_id
        }, { transaction: t });
        // Update KOT headers linked to this table
        await req.propertyDb.models.kot_headers.update({ table_id: target_table_id }, { where: { table_id: source_table_id, status: { [sequelize_1.Op.ne]: 'Closed' }, outlet_id }, transaction: t });
        // Reset source table
        await source.update({
            status: 'Available',
            current_guest_count: 0,
            current_waiter_id: null,
            current_captain_id: null,
            active_sale_id: null
        }, { transaction: t });
        await audit.log({
            req,
            module: 'RESTAURANT',
            action: 'TABLE_TRANSFER',
            table: 'restaurant_tables',
            recordId: source_table_id,
            description: `Transferred Table ${source.table_name} to ${target.table_name}`,
            outlet_id,
            user_id: req.user?.id
        });
        await t.commit();
        res.json({ success: true, message: `Table ${source.table_name} transferred to ${target.table_name}` });
    }
    catch (err) {
        await t.rollback();
        res.status(400).json({ success: false, error: err.message });
    }
};
exports.transferTable = transferTable;
const mergeTables = async (req, res) => {
    const t = await req.propertyDb.transaction();
    try {
        const outlet_id = req.user?.outlet_id;
        const { main_table_id, table_to_merge_id } = req.body;
        const mainTable = await req.propertyDb.models.restaurant_tables.findOne({
            where: { id: main_table_id, outlet_id },
            transaction: t
        });
        const mergeTable = await req.propertyDb.models.restaurant_tables.findOne({
            where: { id: table_to_merge_id, outlet_id },
            transaction: t
        });
        if (!mainTable || !mergeTable)
            throw new Error('Main or Merge table not found');
        if (mainTable.status === 'Available')
            throw new Error('Main table must be occupied first');
        if (mergeTable.status === 'Available')
            throw new Error('Merge table has no orders to merge');
        // Link KOT headers from merged table to the main table
        await req.propertyDb.models.kot_headers.update({ table_id: main_table_id }, { where: { table_id: table_to_merge_id, status: { [sequelize_1.Op.ne]: 'Closed' }, outlet_id }, transaction: t });
        // Update guest count in main table
        const totalGuests = Number(mainTable.current_guest_count) + Number(mergeTable.current_guest_count);
        await mainTable.update({
            current_guest_count: totalGuests
        }, { transaction: t });
        // Reset the merged table
        await mergeTable.update({
            status: 'Available',
            current_guest_count: 0,
            current_waiter_id: null,
            current_captain_id: null,
            active_sale_id: null
        }, { transaction: t });
        await audit.log({
            req,
            module: 'RESTAURANT',
            action: 'TABLE_MERGE',
            table: 'restaurant_tables',
            recordId: main_table_id,
            description: `Merged Table ${mergeTable.table_name} into ${mainTable.table_name}`,
            outlet_id,
            user_id: req.user?.id
        });
        await t.commit();
        res.json({ success: true, message: `Table ${mergeTable.table_name} merged into ${mainTable.table_name}` });
    }
    catch (err) {
        await t.rollback();
        res.status(400).json({ success: false, error: err.message });
    }
};
exports.mergeTables = mergeTables;
/* =========================================================================
   TABLE RESERVATIONS CONTROLLER
   ========================================================================= */
const listReservations = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const models = req.propertyDb.models;
        const reservations = await models.table_reservations.findAll({
            where: { outlet_id },
            include: [
                { model: models.restaurant_tables, as: 'table', attributes: ['table_name'] }
            ],
            order: [['reservation_time', 'ASC']]
        });
        // Auto-complete Pending/Confirmed reservations whose booked time slot(s) have ended
        const nowMs = Date.now();
        for (const r of reservations) {
            const st = String(r.status || '').toLowerCase();
            if (st === 'pending' || st === 'confirmed') {
                const startDt = r.reservation_time ? new Date(r.reservation_time) : null;
                if (startDt && !isNaN(startDt.getTime())) {
                    const hrs = Math.max(1, Number(r.duration_hours || (Array.isArray(r.selected_slots) && r.selected_slots.length > 0 ? r.selected_slots.length : 1)));
                    const endMs = startDt.getTime() + hrs * 60 * 60 * 1000;
                    if (endMs < nowMs) {
                        await r.update({ status: 'Completed' });
                        const tIds = Array.isArray(r.table_ids) && r.table_ids.length > 0
                            ? r.table_ids.map((tid) => Number(tid)).filter((tid) => tid > 0)
                            : (r.table_id ? [Number(r.table_id)] : []);
                        if (tIds.length > 0) {
                            await models.restaurant_tables.update({ status: 'Available' }, { where: { id: tIds, outlet_id, status: 'Reserved' } });
                        }
                    }
                }
            }
        }
        const cancelledIds = reservations
            .filter((r) => ['cancelled', 'rejected'].includes(String(r.status).toLowerCase()))
            .map((r) => r.id);
        const refunds = cancelledIds.length && models.sales_refunds
            ? await models.sales_refunds.findAll({
                where: { outlet_id, reservation_id: { [sequelize_1.Op.in]: cancelledIds } },
                attributes: ['reservation_id', 'amount_paid', 'amount_pending']
            })
            : [];
        const refundsByReservation = new Map();
        for (const refund of refunds) {
            const amounts = refundsByReservation.get(refund.reservation_id) || { refunded: 0, pending: 0 };
            // amount_pending stores the original refund total, including any payments.
            const paid = Math.round(Number(refund.amount_paid || 0) * 100);
            const approved = Math.round(Number(refund.amount_pending || 0) * 100);
            amounts.refunded += paid;
            amounts.pending += Math.max(0, approved - paid);
            refundsByReservation.set(refund.reservation_id, amounts);
        }
        res.json({
            success: true,
            data: reservations.map((r) => {
                const amounts = refundsByReservation.get(r.id);
                return {
                    ...r.toJSON(),
                    advance_refunded: (amounts?.refunded || 0) / 100,
                    advance_refund_pending: (amounts?.pending || 0) / 100
                };
            })
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
};
exports.listReservations = listReservations;
const createReservation = async (req, res) => {
    const t = await req.propertyDb.transaction();
    try {
        const outlet_id = req.user?.outlet_id;
        const { table_id, table_ids, table_names, customer_name, customer_phone, reservation_time, guest_count, remarks, address, gstin, event_type, custom_event_name, menu_items, hall_charges, hall_count, hall_rate, pricing_mode, per_person_rate, selected_slots, duration_hours, items_total, booking_amount, advance_paid, total_cost } = req.body;
        const phone = (customer_phone || req.body.phone || '').toString().trim();
        const rawIds = Array.isArray(table_ids) && table_ids.length > 0
            ? table_ids.map((id) => Number(id)).filter((id) => id > 0)
            : (table_id ? [Number(table_id)] : []);
        if (rawIds.length === 0)
            throw new Error('At least one table must be selected');
        const primaryTableId = rawIds[0];
        const tables = await req.propertyDb.models.restaurant_tables.findAll({
            where: { id: rawIds, outlet_id },
            transaction: t
        });
        if (!tables || tables.length === 0)
            throw new Error('Table not found');
        const resolvedNames = table_names || tables.map((tb) => tb.table_name).join(', ');
        const hCharges = Number(hall_charges || 0);
        const iTotal = Number(items_total || 0);
        const bAmt = Number(booking_amount || 0);
        const aPaid = Number(advance_paid || 0);
        const tCost = Number(total_cost !== undefined ? total_cost : (hCharges + iTotal + bAmt));
        const reservation = await req.propertyDb.models.table_reservations.create({
            outlet_id,
            table_id: primaryTableId,
            table_ids: rawIds,
            table_names: resolvedNames,
            customer_name,
            customer_phone: phone,
            reservation_time,
            guest_count: guest_count || 1,
            status: req.body.status || 'Pending',
            remarks,
            address,
            gstin,
            event_type: event_type || 'Dining',
            custom_event_name: custom_event_name || null,
            menu_items: Array.isArray(menu_items) ? menu_items : [],
            hall_charges: hCharges,
            hall_count: Number(hall_count || 1),
            hall_rate: Number(hall_rate || 0),
            pricing_mode: pricing_mode || 'VENUE_AND_FOOD',
            per_person_rate: Number(per_person_rate || 0),
            selected_slots: Array.isArray(selected_slots) ? selected_slots : [],
            duration_hours: Number(duration_hours || (Array.isArray(selected_slots) && selected_slots.length > 0 ? selected_slots.length : 1)),
            items_total: iTotal,
            booking_amount: bAmt,
            advance_paid: aPaid,
            payment_mode: aPaid > 0 ? (req.body.payment_mode || 'CASH').toString().toUpperCase() : null,
            total_cost: tCost
        }, { transaction: t });
        // Record Advance Paid into Financial Cash Ledger on Booking Confirmation
        if (aPaid > 0) {
            try {
                const { createLedgerEntry } = require('../../services/cashLedger.service');
                const payMode = (req.body.payment_mode || reservation.payment_mode || 'CASH').toString().toUpperCase();
                await createLedgerEntry({
                    db: req.propertyDb,
                    outlet_id,
                    txn_date: new Date(),
                    transaction_type: 'RESERVATION_ADVANCE',
                    reference_type: 'TABLE_RESERVATION',
                    reference_id: reservation.id,
                    reference_no: `RESV-${reservation.id}`,
                    party_name: customer_name || 'Guest',
                    payment_method: payMode,
                    amount_in: aPaid,
                    notes: `Table/Event Reservation Advance: ${resolvedNames} (${event_type || 'Dining'})`
                });
            }
            catch (ledgerErr) {
                console.error('[RESERVATION ADVANCE LEDGER ERROR]', ledgerErr);
            }
        }
        // Mark tables Reserved only if reservation is within the next 90 minutes (so future-day bookings don't block today's tables)
        const resvMs = reservation_time ? new Date(reservation_time).getTime() : NaN;
        const isImmediateSlot = !isNaN(resvMs) && Math.abs(resvMs - Date.now()) <= 90 * 60 * 1000;
        if (isImmediateSlot) {
            for (const tb of tables) {
                if (tb.status === 'Available') {
                    await tb.update({ status: 'Reserved' }, { transaction: t });
                }
            }
        }
        // Auto-add or update reservation customer details in customer database
        if (phone || customer_name) {
            try {
                const cleanPhone = String(phone || '').trim();
                const scope = {};
                if (cleanPhone) {
                    scope.customer_phone = cleanPhone;
                }
                else if (customer_name) {
                    scope.customer_name = String(customer_name).trim();
                }
                if (Object.keys(scope).length > 0) {
                    const existing = await req.propertyDb.models.customers.findOne({
                        where: {
                            outlet_id,
                            ...scope
                        },
                        transaction: t
                    });
                    if (!existing) {
                        await req.propertyDb.models.customers.create({
                            outlet_id,
                            customer_name: customer_name ? String(customer_name).trim() : null,
                            customer_phone: cleanPhone || null,
                            customer_address: address ? String(address).trim() : null,
                            customer_gstin: gstin ? String(gstin).trim() : null
                        }, { transaction: t });
                    }
                    else {
                        const updateData = {};
                        if (!existing.customer_name && customer_name)
                            updateData.customer_name = String(customer_name).trim();
                        if (!existing.customer_address && address)
                            updateData.customer_address = String(address).trim();
                        if (!existing.customer_gstin && gstin)
                            updateData.customer_gstin = String(gstin).trim();
                        if (Object.keys(updateData).length > 0) {
                            await existing.update(updateData, { transaction: t });
                        }
                    }
                }
            }
            catch (custErr) {
                console.error('[AUTO ADD RESERVATION CUSTOMER FAIL]', custErr.message);
            }
        }
        await t.commit();
        res.json({ success: true, data: reservation });
    }
    catch (err) {
        await t.rollback();
        res.status(400).json({ success: false, error: err.message });
    }
};
exports.createReservation = createReservation;
const updateReservationStatus = async (req, res) => {
    const t = await req.propertyDb.transaction();
    try {
        const outlet_id = req.user?.outlet_id;
        const { id } = req.params;
        const { status, cancellation_reason, remarks } = req.body;
        const reservation = await req.propertyDb.models.table_reservations.findOne({
            where: { id, outlet_id },
            transaction: t,
            lock: t.LOCK.UPDATE
        });
        if (!reservation)
            throw new Error('Reservation not found');
        const prevStatus = (reservation.status || '').toString();
        const updateFields = { status };
        const reasonStr = (cancellation_reason || remarks || '').toString().trim();
        if (status === 'Cancelled' && reasonStr) {
            const prevRemarks = (reservation.remarks || '').toString().trim();
            updateFields.cancellation_reason = reasonStr;
            updateFields.remarks = prevRemarks ? `${prevRemarks} | Cancelled: ${reasonStr}` : `Cancelled: ${reasonStr}`;
        }
        await reservation.update(updateFields, { transaction: t });
        // On Reservation Cancellation, create a Pending Refund record in sales_refunds
        // supporting Full Refund, Half Refund (50%), Retention Charge / Custom, or No Refund.
        const advPaid = Number(reservation.advance_paid || 0);
        if (status === 'Cancelled' && prevStatus !== 'Cancelled' && advPaid > 0) {
            const refundMode = String(req.body.refund_mode || 'FULL').trim().toUpperCase();
            let retentionCharge = Math.max(0, Number(req.body.retention_charge || 0));
            let refundableAmount = advPaid;
            if (refundMode === 'NONE' || refundMode === 'NO_REFUND') {
                refundableAmount = 0;
                retentionCharge = advPaid;
            }
            else if (refundMode === 'HALF') {
                refundableAmount = Number((advPaid * 0.5).toFixed(2));
                retentionCharge = Number((advPaid - refundableAmount).toFixed(2));
            }
            else if (refundMode === 'CUSTOM' || refundMode === 'RETENTION') {
                retentionCharge = Math.min(advPaid, retentionCharge);
                refundableAmount = Number((advPaid - retentionCharge).toFixed(2));
            }
            else {
                // FULL
                refundableAmount = advPaid;
                retentionCharge = 0;
            }
            if (refundableAmount > 0 && req.propertyDb.models.sales_refunds) {
                const todayStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
                const refundCount = await req.propertyDb.models.sales_refunds.count({
                    where: { outlet_id, refund_date: new Date() },
                    transaction: t
                });
                const seqRefund = String(refundCount + 1).padStart(4, '0');
                const refund_no = `RESV-REF-${todayStr}-${seqRefund}`;
                const partyLabel = `${reservation.customer_name || 'Guest'}${reservation.customer_phone ? ` (${reservation.customer_phone})` : ''}`;
                await req.propertyDb.models.sales_refunds.create({
                    outlet_id,
                    sale_id: null,
                    reservation_id: reservation.id,
                    party_name: partyLabel,
                    refund_no,
                    refund_date: new Date(),
                    amount_pending: refundableAmount,
                    amount_paid: 0,
                    status: 'PENDING',
                    notes: `Table Reservation Refund (${reservation.table_names || 'Table'}) | Adv: ${advPaid.toFixed(2)} | Retention: ${retentionCharge.toFixed(2)} (${refundMode}) | Reason: ${reasonStr || 'Cancelled'}`,
                    created_by: req.user?.id || null
                }, { transaction: t });
            }
        }
        const targetIds = Array.isArray(reservation.table_ids) && reservation.table_ids.length > 0
            ? reservation.table_ids.map((tid) => Number(tid)).filter((tid) => tid > 0)
            : [Number(reservation.table_id)];
        const tables = await req.propertyDb.models.restaurant_tables.findAll({
            where: { id: targetIds, outlet_id },
            transaction: t
        });
        if (status === 'Seated' || status === 'Cancelled' || status === 'Completed') {
            for (const tb of tables) {
                if (tb.status === 'Reserved' || status === 'Cancelled' || status === 'Completed') {
                    await tb.update({ status: 'Available' }, { transaction: t });
                }
            }
        }
        await t.commit();
        res.json({ success: true, data: reservation });
    }
    catch (err) {
        await t.rollback();
        res.status(400).json({ success: false, error: err.message });
    }
};
exports.updateReservationStatus = updateReservationStatus;
const importTables = async (req, res) => {
    const t = await req.propertyDb.transaction();
    try {
        const outlet_id = req.user?.outlet_id;
        if (!outlet_id) {
            await t.rollback();
            return res.status(400).json({ success: false, message: 'Invalid outlet session' });
        }
        const { tables } = req.body;
        if (!tables || !Array.isArray(tables) || tables.length === 0) {
            await t.rollback();
            return res.status(400).json({ success: false, message: 'No table records provided for import' });
        }
        let importedCount = 0;
        let updatedCount = 0;
        // Cache created/found floors, areas, types and employees in memory during this transaction
        const floorCache = new Map();
        const areaCache = new Map();
        const typeCache = new Map();
        const employeeCache = new Map();
        for (const row of tables) {
            const tableName = (row.table_name ||
                row['Table Name'] ||
                row['Table Number'] ||
                row['Table No'] ||
                row.tableName ||
                row.name ||
                row.Table ||
                '').toString().trim();
            if (!tableName)
                continue;
            const capacity = parseInt(row.capacity ||
                row['Capacity'] ||
                row['Seats'] ||
                row['Capacity (Seats)'] ||
                row.seats ||
                4, 10) || 4;
            const floorName = (row.floor ||
                row['Floor'] ||
                row['Floor Name'] ||
                row.floor_name ||
                'Main Floor').toString().trim();
            const areaName = (row.dining_area ||
                row['Dining Area'] ||
                row['Area'] ||
                row.area_name ||
                row.area ||
                'General Dining').toString().trim();
            const typeName = (row.table_type ||
                row['Table Type'] ||
                row['Type'] ||
                row.type ||
                row.table_type_name ||
                'Standard').toString().trim();
            const waiterIdentifier = (row.waiter ||
                row['Waiter'] ||
                row['Assigned Waiter'] ||
                row.waiter_name ||
                row.current_waiter_id ||
                '').toString().trim();
            const captainIdentifier = (row.captain ||
                row['Captain'] ||
                row['Assigned Captain'] ||
                row.captain_name ||
                row.current_captain_id ||
                '').toString().trim();
            const statusVal = (row.status ||
                row['Status'] ||
                'Available').toString().trim();
            // 1. Find or auto-create Floor
            let floor = null;
            if (floorName) {
                const floorKey = floorName.toLowerCase();
                if (floorCache.has(floorKey)) {
                    floor = floorCache.get(floorKey);
                }
                else {
                    floor = await req.propertyDb.models.floors.findOne({
                        where: {
                            outlet_id,
                            name: { [sequelize_1.Op.iLike]: floorName }
                        },
                        transaction: t
                    });
                    if (!floor) {
                        floor = await req.propertyDb.models.floors.create({
                            outlet_id,
                            name: floorName,
                            status: 'ACTIVE'
                        }, { transaction: t });
                    }
                    floorCache.set(floorKey, floor);
                }
            }
            // 2. Find or auto-create Dining Area
            let area = null;
            if (areaName) {
                const areaKey = areaName.toLowerCase();
                if (areaCache.has(areaKey)) {
                    area = areaCache.get(areaKey);
                }
                else {
                    area = await req.propertyDb.models.dining_areas.findOne({
                        where: {
                            outlet_id,
                            name: { [sequelize_1.Op.iLike]: areaName }
                        },
                        transaction: t
                    });
                    if (!area) {
                        area = await req.propertyDb.models.dining_areas.create({
                            outlet_id,
                            name: areaName,
                            description: 'Auto-created from Excel import',
                            status: 'ACTIVE'
                        }, { transaction: t });
                    }
                    areaCache.set(areaKey, area);
                }
            }
            // 3. Find or auto-create Table Type
            let tableType = null;
            if (typeName) {
                const typeKey = typeName.toLowerCase();
                if (typeCache.has(typeKey)) {
                    tableType = typeCache.get(typeKey);
                }
                else {
                    tableType = await req.propertyDb.models.table_types.findOne({
                        where: {
                            outlet_id,
                            name: { [sequelize_1.Op.iLike]: typeName }
                        },
                        transaction: t
                    });
                    if (!tableType) {
                        tableType = await req.propertyDb.models.table_types.create({
                            outlet_id,
                            name: typeName,
                            charge_type: 'FLAT',
                            charge_amount: 0.00
                        }, { transaction: t });
                    }
                    typeCache.set(typeKey, tableType);
                }
            }
            // 4. Resolve Waiter (optional)
            let waiterId = null;
            if (waiterIdentifier) {
                const wKey = waiterIdentifier.toLowerCase();
                if (employeeCache.has(wKey)) {
                    waiterId = employeeCache.get(wKey);
                }
                else {
                    const emp = await req.propertyDb.models.hr_employees.findOne({
                        where: {
                            outlet_id,
                            [sequelize_1.Op.or]: [
                                { full_name: { [sequelize_1.Op.iLike]: waiterIdentifier } },
                                { employee_code: { [sequelize_1.Op.iLike]: waiterIdentifier } }
                            ]
                        },
                        transaction: t
                    });
                    if (emp) {
                        waiterId = emp.id;
                        employeeCache.set(wKey, waiterId);
                    }
                }
            }
            // 5. Resolve Captain (optional)
            let captainId = null;
            if (captainIdentifier) {
                const cKey = captainIdentifier.toLowerCase();
                if (employeeCache.has(cKey)) {
                    captainId = employeeCache.get(cKey);
                }
                else {
                    const emp = await req.propertyDb.models.hr_employees.findOne({
                        where: {
                            outlet_id,
                            [sequelize_1.Op.or]: [
                                { full_name: { [sequelize_1.Op.iLike]: captainIdentifier } },
                                { employee_code: { [sequelize_1.Op.iLike]: captainIdentifier } }
                            ]
                        },
                        transaction: t
                    });
                    if (emp) {
                        captainId = emp.id;
                        employeeCache.set(cKey, captainId);
                    }
                }
            }
            // 6. Duplicate Prevention & Upsert on (outlet_id, table_name)
            let table = await req.propertyDb.models.restaurant_tables.findOne({
                where: {
                    outlet_id,
                    table_name: { [sequelize_1.Op.iLike]: tableName }
                },
                transaction: t
            });
            if (table) {
                const updatePayload = {
                    capacity,
                    floor_id: floor ? floor.id : table.floor_id,
                    dining_area_id: area ? area.id : table.dining_area_id,
                    table_type_id: tableType ? tableType.id : table.table_type_id,
                };
                if (waiterId !== null)
                    updatePayload.current_waiter_id = waiterId;
                if (captainId !== null)
                    updatePayload.current_captain_id = captainId;
                if (statusVal && statusVal !== 'Available' && statusVal !== 'Occupied' && statusVal !== 'Reserved') {
                    updatePayload.status = statusVal;
                }
                await table.update(updatePayload, { transaction: t });
                updatedCount++;
            }
            else {
                await req.propertyDb.models.restaurant_tables.create({
                    outlet_id,
                    table_name: tableName,
                    capacity,
                    status: (statusVal && ['Available', 'Occupied', 'Reserved', 'Billed'].includes(statusVal)) ? statusVal : 'Available',
                    floor_id: floor ? floor.id : null,
                    dining_area_id: area ? area.id : null,
                    table_type_id: tableType ? tableType.id : null,
                    current_waiter_id: waiterId,
                    current_captain_id: captainId,
                }, { transaction: t });
                importedCount++;
            }
        }
        await t.commit();
        res.json({
            success: true,
            message: `Successfully imported ${importedCount} new tables and updated ${updatedCount} existing tables.`,
            imported: importedCount,
            updated: updatedCount
        });
    }
    catch (err) {
        await t.rollback();
        console.error('Error importing tables:', err);
        res.status(500).json({ success: false, message: 'Failed to import tables: ' + err.message });
    }
};
exports.importTables = importTables;
const assignTableUser = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const { id } = req.params;
        const { waiter_id, captain_id, assigned_user_id, assigned_user_name } = req.body;
        const table = await req.propertyDb.models.restaurant_tables.findOne({
            where: { id, outlet_id }
        });
        if (!table) {
            return res.status(404).json({ success: false, message: 'Table not found' });
        }
        const updateData = {};
        if (waiter_id !== undefined)
            updateData.current_waiter_id = waiter_id ? Number(waiter_id) : null;
        if (captain_id !== undefined)
            updateData.current_captain_id = captain_id ? Number(captain_id) : null;
        if (assigned_user_id !== undefined)
            updateData.assigned_user_id = assigned_user_id ? Number(assigned_user_id) : null;
        if (assigned_user_name !== undefined)
            updateData.assigned_user_name = assigned_user_name ? String(assigned_user_name) : null;
        await table.update(updateData);
        res.json({
            success: true,
            message: 'Table assigned successfully',
            data: table
        });
    }
    catch (err) {
        console.error('Error assigning table:', err);
        res.status(500).json({ success: false, message: 'Failed to assign table: ' + err.message });
    }
};
exports.assignTableUser = assignTableUser;
const getTableTransactions = async (req, res) => {
    try {
        const outlet_id = req.user?.outlet_id;
        const { id } = req.params;
        const kots = await req.propertyDb.models.kot_headers.findAll({
            where: {
                outlet_id,
                table_id: id,
                status: { [sequelize_1.Op.ne]: 'c' }
            },
            include: [
                {
                    model: req.propertyDb.models.kot_items,
                    as: 'items'
                }
            ],
            order: [['created_at', 'ASC']]
        });
        res.json({
            success: true,
            data: kots
        });
    }
    catch (err) {
        console.error('Error fetching table transactions:', err);
        res.status(500).json({ success: false, message: 'Failed to load table transactions' });
    }
};
exports.getTableTransactions = getTableTransactions;
exports.default = {
    listFloors: exports.listFloors,
    createFloor: exports.createFloor,
    updateFloor: exports.updateFloor,
    deleteFloor: exports.deleteFloor,
    listDiningAreas: exports.listDiningAreas,
    createDiningArea: exports.createDiningArea,
    updateDiningArea: exports.updateDiningArea,
    deleteDiningArea: exports.deleteDiningArea,
    listTableTypes: exports.listTableTypes,
    createTableType: exports.createTableType,
    updateTableType: exports.updateTableType,
    deleteTableType: exports.deleteTableType,
    listTables: exports.listTables,
    createTable: exports.createTable,
    importTables: exports.importTables,
    updateTable: exports.updateTable,
    deleteTable: exports.deleteTable,
    updateTableStatus: exports.updateTableStatus,
    assignTableUser: exports.assignTableUser,
    getTableTransactions: exports.getTableTransactions,
    transferTable: exports.transferTable,
    mergeTables: exports.mergeTables,
    listReservations: exports.listReservations,
    createReservation: exports.createReservation,
    updateReservationStatus: exports.updateReservationStatus
};
module.exports = {
    listFloors: exports.listFloors,
    createFloor: exports.createFloor,
    updateFloor: exports.updateFloor,
    deleteFloor: exports.deleteFloor,
    listDiningAreas: exports.listDiningAreas,
    createDiningArea: exports.createDiningArea,
    updateDiningArea: exports.updateDiningArea,
    deleteDiningArea: exports.deleteDiningArea,
    listTableTypes: exports.listTableTypes,
    createTableType: exports.createTableType,
    updateTableType: exports.updateTableType,
    deleteTableType: exports.deleteTableType,
    listTables: exports.listTables,
    createTable: exports.createTable,
    importTables: exports.importTables,
    updateTable: exports.updateTable,
    deleteTable: exports.deleteTable,
    updateTableStatus: exports.updateTableStatus,
    assignTableUser: exports.assignTableUser,
    getTableTransactions: exports.getTableTransactions,
    transferTable: exports.transferTable,
    mergeTables: exports.mergeTables,
    listReservations: exports.listReservations,
    createReservation: exports.createReservation,
    updateReservationStatus: exports.updateReservationStatus
};
