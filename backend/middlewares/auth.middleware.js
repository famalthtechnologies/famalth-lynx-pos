"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.authMiddleware = void 0;
const jwt = require('../utils/jwt.util');
const { contextStorage } = require('../utils/context');
const authMiddleware = async (req, res, next, requireStaffSession = false) => {
    try {
        const token = req.headers.authorization?.split(' ')[1] || req.query?.token;
        if (!token) {
            return res.status(401).json({
                success: false,
                message: 'No token provided'
            });
        }
        // If the token is invalid/expired, this line will throw an error and jump to the catch block
        const data = jwt.verify(token);
        req.user = {
            ...data,
            id: data.user_id || data.id || data.staff_id
        };
        // Strict Account Existence Check:
        // - Portal & Control Plane tokens (Employee, Driver, Customer, Supplier, Rider, Control Plane Staff) do NOT live in `users` table.
        // - Regular POS/Admin/Staff tokens MUST exist and be active in `users`.
        const tokenRole = String(data.role || '').toUpperCase();
        if (requireStaffSession && (data.customer_id || data.driver_id || data.supplier_id || data.rider_id ||
            ['CUSTOMER', 'DRIVER', 'SUPPLIER', 'RIDER'].includes(tokenRole))) {
            return res.status(403).json({ success: false, message: 'A staff login is required.' });
        }
        const isControlPlaneToken = Boolean(data.is_control_plane === true && data.staff_id);
        const isPortalNonUserToken = Boolean(isControlPlaneToken ||
            data.employee_id ||
            data.driver_id ||
            data.customer_id ||
            data.supplier_id ||
            data.rider_id ||
            ['EMPLOYEE', 'DRIVER', 'CUSTOMER', 'SUPPLIER', 'RIDER'].includes(tokenRole));
        if (isPortalNonUserToken) {
            try {
                if (data.employee_id && req.propertyDb?.models?.hr_employees) {
                    const emp = await req.propertyDb.models.hr_employees.findByPk(Number(data.employee_id), {
                        attributes: ['id', 'status'],
                        bypassOutletFilter: true
                    });
                    if (!emp || String(emp.status || '').trim().toLowerCase() !== 'active') {
                        return res.status(401).json({
                            success: false,
                            code: 'EMPLOYEE_INACTIVE',
                            forceLogout: true,
                            message: 'Employee account is inactive or no longer exists. Please login again.'
                        });
                    }
                }
                else if (data.driver_id && req.propertyDb?.models?.transport_drivers) {
                    const drv = await req.propertyDb.models.transport_drivers.findByPk(Number(data.driver_id), {
                        attributes: ['id', 'is_active'],
                        bypassOutletFilter: true
                    });
                    if (!drv || drv.is_active === false) {
                        return res.status(401).json({
                            success: false,
                            code: 'DRIVER_INACTIVE',
                            forceLogout: true,
                            message: 'Driver account is inactive or no longer exists. Please login again.'
                        });
                    }
                }
            }
            catch (_) { }
        }
        else if (req.propertyDb?.models?.users) {
            try {
                const rawUserId = Number(req.user.id || 0);
                const validUser = rawUserId
                    ? await req.propertyDb.models.users.findByPk(rawUserId, {
                        attributes: ['id', 'is_active', 'outlet_id', 'role'],
                        bypassOutletFilter: true
                    })
                    : null;
                if (!validUser || validUser.is_active === false || Number(validUser.outlet_id) !== Number(data.outlet_id)) {
                    return res.status(401).json({
                        success: false,
                        code: 'USER_NOT_FOUND',
                        forceLogout: true,
                        message: 'User account no longer exists or is inactive. Please login again.'
                    });
                }
                if (data.linked_admin_user_id || data.linked_admin_outlet_id) {
                    const parentId = Number(data.linked_admin_outlet_id);
                    const [parentAdmin, child] = await Promise.all([
                        req.propertyDb.models.users.findOne({
                            where: { id: data.linked_admin_user_id, outlet_id: parentId, role: 'ADMIN', is_active: true },
                            attributes: ['id'],
                            bypassOutletFilter: true
                        }),
                        req.propertyDb.models.outlets.findOne({
                            where: { id: data.outlet_id, parent_outlet_id: parentId, is_active: true },
                            attributes: ['id'],
                            bypassOutletFilter: true
                        })
                    ]);
                    if (data.role !== 'ADMIN' || validUser.role !== 'ADMIN' || !parentAdmin || !child) {
                        return res.status(403).json({ success: false, forceLogout: true,
                            message: 'The linked outlet administrator session is no longer authorized.' });
                    }
                }
            }
            catch {
                return res.status(503).json({ success: false, message: 'Unable to validate the outlet account.' });
            }
        }
        req.outlet_id = data.outlet_id;
        req.outlet_code = data.outlet_code;
        const store = contextStorage.getStore();
        if (store) {
            store.set('outlet_id', data.outlet_id);
        }
        const tokenOutletId = Number(data.outlet_id);
        if (!isControlPlaneToken && (!Number.isSafeInteger(tokenOutletId) || tokenOutletId <= 0)) {
            return res.status(403).json({ success: false, message: 'An authenticated outlet is required.' });
        }
        if (!isControlPlaneToken) {
            req.outlet_id = tokenOutletId;
            store?.set('outlet_id', tokenOutletId);
            store?.set('authenticated_outlet_id', tokenOutletId);
            const requested = [req.query?.outlet_id, req.query?.outletId, req.body?.outlet_id,
                req.body?.outletId, req.headers['x-outlet-id']];
            if (requested.some(value => value != null && value !== '' &&
                Number(value) > 0 && Number(value) !== tokenOutletId)) {
                return res.status(403).json({ success: false, message: 'This session can only access its own outlet.' });
            }
        }
        try {
            const { getOutletTimeZone, getNowInTimeZone, getTimeZoneContext, toOutletDateYmd, getOutletDateBounds } = require('../utils/timezoneHelper');
            const tz = await getOutletTimeZone(data.outlet_id, req.propertyDb);
            if (tz) {
                req.outletTimeZone = tz;
                req.nowInTimeZone = getNowInTimeZone(tz);
                req.timeZoneContext = getTimeZoneContext(tz);
                req.toOutletDateYmd = (date) => toOutletDateYmd(date, tz);
                req.getDateBounds = (fromDate, toDate) => getOutletDateBounds(fromDate, toDate, tz);
            }
        }
        catch (_) { }
        return next();
    }
    catch (error) {
        // 🚨 Catch the JWT error safely!
        console.error('JWT Verification Failed:', error.message);
        return res.status(401).json({
            success: false,
            // Tell Flutter exactly what went wrong
            error: error.name === 'TokenExpiredError' ? 'SESSION_EXPIRED' : 'INVALID_TOKEN',
            message: 'Session expired or invalid. Please log in again.'
        });
    }
};
exports.authMiddleware = authMiddleware;
module.exports = exports.authMiddleware;
exports.default = exports.authMiddleware;
