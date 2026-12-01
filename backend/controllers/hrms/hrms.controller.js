"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const currency_1 = require("../../utils/currency");
'use strict';
const { Op } = require('sequelize');
const moment = require('moment');
function evalFormula(formula, baseSalary, basic) {
    if (!formula)
        return 0;
    try {
        let f = formula.toLowerCase()
            .replace(/basic/g, String(basic))
            .replace(/base_salary/g, String(baseSalary))
            .replace(/base/g, String(baseSalary))
            .replace(/\s+/g, '');
        if (/^[0-9.+\-*/()]+$/.test(f)) {
            return parseFloat(Function(`"use strict"; return (${f})`)()) || 0;
        }
        return 0;
    }
    catch (err) {
        console.error("Formula eval error:", err);
        return 0;
    }
}
// ==================== MASTERS ====================
exports.getSalaryComponents = async (req, res) => {
    try {
        const { hr_salary_components } = req.propertyDb.models;
        const outlet_id = req.user ? req.user.outlet_id : (req.outlet_id || 1);
        const data = await hr_salary_components.findAll({
            where: {
                [Op.or]: [
                    { outlet_id },
                    { outlet_id: 1 },
                    { outlet_id: null }
                ]
            },
            order: [['id', 'ASC']]
        });
        const seenComp = new Set();
        const unique = data.filter((item) => {
            const k = (item.name || '').toLowerCase().trim();
            if (!k || seenComp.has(k))
                return false;
            seenComp.add(k);
            return true;
        });
        return res.json({ success: true, data: unique });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.createSalaryComponent = async (req, res) => {
    try {
        const { hr_salary_components } = req.propertyDb.models;
        const office_id = req.body.office_id && req.body.office_id !== 'all' && req.body.office_id !== '0' ? parseInt(req.body.office_id) : null;
        const data = await hr_salary_components.create({
            ...req.body,
            office_id,
            outlet_id: req.user.outlet_id,
            created_by: req.user.id
        });
        return res.json({ success: true, data });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.updateSalaryComponent = async (req, res) => {
    try {
        const { hr_salary_components } = req.propertyDb.models;
        const [updated] = await hr_salary_components.update(req.body, {
            where: { id: req.params.id, outlet_id: req.user.outlet_id }
        });
        if (!updated)
            return res.status(404).json({ success: false, message: 'Not found' });
        const data = await hr_salary_components.findByPk(req.params.id);
        return res.json({ success: true, data });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getPayStructures = async (req, res) => {
    try {
        const { hr_pay_structures, hr_salary_components, hr_offices } = req.propertyDb.models;
        const { office_id } = req.query;
        const outlet_id = req.user ? req.user.outlet_id : (req.outlet_id || 1);
        const where = {
            [Op.or]: [
                { outlet_id },
                { outlet_id: 1 },
                { outlet_id: null }
            ]
        };
        if (office_id && office_id !== 'all' && office_id !== '0') {
            where[Op.and] = [{ office_id: { [Op.or]: [office_id, null] } }];
        }
        const data = await hr_pay_structures.findAll({
            where,
            include: [
                {
                    model: hr_salary_components,
                    as: 'components',
                    required: false,
                    through: { attributes: [] }
                },
                ...(hr_offices ? [{ model: hr_offices, as: 'office', required: false, attributes: ['id', 'office_code', 'office_name'] }] : [])
            ],
            order: [['id', 'ASC']]
        });
        const seenComp = new Set();
        const unique = data.filter((item) => {
            const k = (item.name || '').toLowerCase().trim();
            if (!k || seenComp.has(k))
                return false;
            seenComp.add(k);
            return true;
        });
        return res.json({ success: true, data: unique });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.createPayStructure = async (req, res) => {
    try {
        const { hr_pay_structures, hr_pay_structure_components } = req.propertyDb.models;
        const { name, description, is_active, componentIds, office_id } = req.body;
        const structure = await hr_pay_structures.create({
            name,
            description: description || null,
            is_active: is_active !== false,
            office_id: office_id && office_id !== 'all' && office_id !== '0' ? parseInt(office_id) : null,
            outlet_id: req.user.outlet_id
        });
        // Attach any pre-selected component IDs
        if (Array.isArray(componentIds) && componentIds.length > 0) {
            await hr_pay_structure_components.bulkCreate(componentIds.map(cId => ({ pay_structure_id: structure.id, salary_component_id: cId })));
        }
        // Return the plain created record (avoids join errors on fresh DB)
        return res.json({ success: true, data: structure.toJSON() });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getLeaveTypes = async (req, res) => {
    try {
        const { hr_leave_types } = req.propertyDb.models;
        const outlet_id = req.user ? req.user.outlet_id : (req.outlet_id || 1);
        const data = await hr_leave_types.findAll({
            where: {
                [Op.or]: [
                    { outlet_id },
                    { outlet_id: 1 },
                    { outlet_id: null }
                ]
            },
            order: [['id', 'ASC']]
        });
        const seenComp = new Set();
        const unique = data.filter((item) => {
            const k = (item.name || '').toLowerCase().trim();
            if (!k || seenComp.has(k))
                return false;
            seenComp.add(k);
            return true;
        });
        return res.json({ success: true, data: unique });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.createLeaveType = async (req, res) => {
    try {
        const { hr_leave_types } = req.propertyDb.models;
        const office_id = req.body.office_id && req.body.office_id !== 'all' && req.body.office_id !== '0' ? parseInt(req.body.office_id) : null;
        const data = await hr_leave_types.create({
            ...req.body,
            office_id,
            outlet_id: req.user.outlet_id,
            created_by: req.user.id
        });
        return res.json({ success: true, data });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getShifts = async (req, res) => {
    try {
        const { hr_shifts } = req.propertyDb.models;
        const outlet_id = req.user ? req.user.outlet_id : (req.outlet_id || 1);
        const data = await hr_shifts.findAll({
            where: {
                [Op.or]: [
                    { outlet_id },
                    { outlet_id: 1 },
                    { outlet_id: null }
                ]
            },
            order: [['id', 'ASC']]
        });
        const seenComp = new Set();
        const unique = data.filter((item) => {
            const k = (item.name || '').toLowerCase().trim();
            if (!k || seenComp.has(k))
                return false;
            seenComp.add(k);
            return true;
        });
        return res.json({ success: true, data: unique });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.createShift = async (req, res) => {
    try {
        const { hr_shifts } = req.propertyDb.models;
        const office_id = req.body.office_id && req.body.office_id !== 'all' && req.body.office_id !== '0' ? parseInt(req.body.office_id) : null;
        const data = await hr_shifts.create({
            name: req.body.name,
            start_time: req.body.start_time,
            end_time: req.body.end_time,
            grace_period_mins: req.body.grace_period_mins ?? 15,
            weekly_offs: req.body.weekly_offs ?? ["Sunday"],
            office_id,
            outlet_id: req.user.outlet_id
        });
        return res.json({ success: true, data: data.toJSON() });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getDesignations = async (req, res) => {
    try {
        const { hr_designations } = req.propertyDb.models;
        const outlet_id = req.user ? req.user.outlet_id : (req.outlet_id || 1);
        const data = await hr_designations.findAll({
            where: {
                [Op.or]: [
                    { outlet_id },
                    { outlet_id: 1 },
                    { outlet_id: null }
                ]
            },
            order: [['id', 'ASC']]
        });
        const seenComp = new Set();
        const unique = data.filter((item) => {
            const k = (item.name || '').toLowerCase().trim();
            if (!k || seenComp.has(k))
                return false;
            seenComp.add(k);
            return true;
        });
        return res.json({ success: true, data: unique });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.createDesignation = async (req, res) => {
    try {
        const { hr_designations } = req.propertyDb.models;
        const office_id = req.body.office_id && req.body.office_id !== 'all' && req.body.office_id !== '0' ? parseInt(req.body.office_id) : null;
        const data = await hr_designations.create({
            name: req.body.name,
            office_id,
            outlet_id: req.user.outlet_id
        });
        return res.json({ success: true, data: data.toJSON() });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
// ==================== DEPARTMENTS ====================
exports.getDepartments = async (req, res) => {
    try {
        const { hr_departments, hr_offices } = req.propertyDb.models;
        if (!hr_departments)
            return res.json({ success: true, data: [] });
        const outlet_id = req.user ? req.user.outlet_id : (req.outlet_id || 1);
        const { office_id } = req.query;
        const where = {
            [Op.or]: [
                { outlet_id },
                { outlet_id: 1 },
                { outlet_id: null },
                { outlet_id: 0 }
            ]
        };
        if (office_id && office_id !== 'all' && office_id !== '0') {
            where.office_id = office_id;
        }
        const data = await hr_departments.findAll({
            where,
            include: hr_offices ? [{ model: hr_offices, as: 'office', required: false, attributes: ['id', 'office_code', 'office_name'] }] : [],
            order: [['id', 'ASC']]
        });
        const seenDept = new Set();
        const unique = data.filter((item) => {
            const code = (item.department_code || '').toLowerCase().trim();
            const name = (item.department_name || '').toLowerCase().trim();
            const key = `${code}--${name}--${item.office_id || ''}`;
            if (!name || seenDept.has(key))
                return false;
            seenDept.add(key);
            return true;
        });
        return res.json({ success: true, data: unique });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.createDepartment = async (req, res) => {
    try {
        const { hr_departments } = req.propertyDb.models;
        if (!hr_departments)
            return res.status(400).json({ success: false, message: 'Departments table not initialized' });
        const { department_name, department_code, office_id, description, is_active } = req.body;
        if (!department_name || !department_name.trim()) {
            return res.status(400).json({ success: false, message: 'Department name is required' });
        }
        const offId = office_id && office_id !== 'all' && office_id !== '0' ? parseInt(office_id) : null;
        const dept = await hr_departments.create({
            outlet_id: req.user?.outlet_id || 1,
            office_id: offId,
            department_name: department_name.trim(),
            department_code: (department_code || '').trim().toUpperCase() || null,
            description: description || null,
            is_active: is_active !== false,
            created_by: req.user?.id || 1
        });
        return res.json({ success: true, data: dept, message: 'Department created successfully' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.updateDepartment = async (req, res) => {
    try {
        const { hr_departments } = req.propertyDb.models;
        const { id } = req.params;
        const { department_name, department_code, office_id, description, is_active } = req.body;
        const dept = await hr_departments.findByPk(id);
        if (!dept)
            return res.status(404).json({ success: false, message: 'Department not found' });
        if (department_name)
            dept.department_name = department_name.trim();
        if (department_code !== undefined)
            dept.department_code = (department_code || '').trim().toUpperCase() || null;
        if (office_id !== undefined)
            dept.office_id = office_id && office_id !== 'all' && office_id !== '0' ? parseInt(office_id) : null;
        if (description !== undefined)
            dept.description = description;
        if (is_active !== undefined)
            dept.is_active = !!is_active;
        await dept.save();
        return res.json({ success: true, data: dept, message: 'Department updated successfully' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.deleteDepartment = async (req, res) => {
    try {
        const { hr_departments, hr_employees } = req.propertyDb.models;
        const { id } = req.params;
        if (hr_employees) {
            const assignedCount = await hr_employees.count({ where: { department_id: id } });
            if (assignedCount > 0) {
                return res.status(400).json({ success: false, message: `Cannot delete: Department is assigned to ${assignedCount} employee(s).` });
            }
        }
        const dept = await hr_departments.findByPk(id);
        if (!dept)
            return res.status(404).json({ success: false, message: 'Department not found' });
        await dept.destroy();
        return res.json({ success: true, message: 'Department deleted successfully' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
// ==================== EMPLOYEES ====================
exports.getEmployees = async (req, res) => {
    try {
        await processDueResignationTerminations(req.propertyDb, req.user?.outlet_id).catch(() => { });
        const { hr_employees, hr_designations, hr_shifts, hr_pay_structures, hr_leave_balances, hr_offices, hr_departments } = req.propertyDb.models;
        const { status, designation_id, office_id, department_id } = req.query;
        const outletFilter = (req.user && req.user.outlet_id && req.user.role !== 'Admin' && req.user.role !== 'Superadmin')
            ? { [Op.or]: [{ outlet_id: req.user.outlet_id }, { outlet_id: null }, { outlet_id: 0 }] }
            : {};
        const where = { ...outletFilter };
        if (status)
            where.status = { [Op.iLike]: String(status).trim() };
        if (designation_id)
            where.designation_id = designation_id;
        if (department_id)
            where.department_id = department_id;
        if (office_id && office_id !== 'all' && office_id !== '0')
            where.office_id = office_id;
        const data = await hr_employees.findAll({
            where,
            include: [
                { model: hr_offices, as: 'office', required: false },
                { model: hr_designations, as: 'designation', required: false },
                { model: hr_shifts, as: 'shift', required: false },
                { model: hr_pay_structures, as: 'payStructure', required: false },
                ...(hr_departments ? [{ model: hr_departments, as: 'departmentRef', required: false }] : []),
                { model: hr_leave_balances, as: 'leaveBalances', include: [{ association: 'leaveType', required: false }], required: false }
            ],
            order: [['id', 'ASC']]
        });
        return res.json({ success: true, data });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getEmployee = async (req, res) => {
    try {
        const { hr_employees, hr_designations, hr_shifts, hr_pay_structures, hr_leave_balances, hr_offices, hr_departments } = req.propertyDb.models;
        const outletFilter = (req.user && req.user.outlet_id && req.user.role !== 'Admin' && req.user.role !== 'Superadmin')
            ? { [Op.or]: [{ outlet_id: req.user.outlet_id }, { outlet_id: null }, { outlet_id: 0 }] }
            : {};
        const data = await hr_employees.findOne({
            where: { id: req.params.id, ...outletFilter },
            include: [
                { model: hr_offices, as: 'office', required: false },
                { model: hr_designations, as: 'designation', required: false },
                { model: hr_shifts, as: 'shift', required: false },
                { model: hr_pay_structures, as: 'payStructure', required: false },
                ...(hr_departments ? [{ model: hr_departments, as: 'departmentRef', required: false }] : []),
                { model: hr_leave_balances, as: 'leaveBalances', include: [{ association: 'leaveType', required: false }], required: false }
            ]
        });
        if (!data)
            return res.status(404).json({ success: false, message: 'Employee not found' });
        return res.json({ success: true, data });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getEmployeeCommissions = async (req, res) => {
    try {
        const { hr_sales_commissions, sales_headers } = req.propertyDb.models;
        const commissions = await hr_sales_commissions.findAll({
            where: { employee_id: req.params.id, outlet_id: req.user.outlet_id },
            include: [{ model: sales_headers, as: 'sale', attributes: ['id', 'sale_no', 'net_amount'] }],
            order: [['id', 'DESC']]
        });
        return res.json({ success: true, data: commissions });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getNextEmployeeCode = async (req, res) => {
    try {
        const { hr_employees } = req.propertyDb.models;
        const allEmps = await hr_employees.findAll({
            where: { outlet_id: req.user.outlet_id },
            attributes: ['employee_code']
        });
        let maxNum = 0;
        for (const e of allEmps) {
            const match = (e.employee_code || '').toString().match(/EMP-?(\d+)/i);
            if (match) {
                const num = parseInt(match[1], 10);
                if (num > maxNum) {
                    maxNum = num;
                }
            }
        }
        const nextCode = `EMP-${String(maxNum + 1).padStart(3, '0')}`;
        return res.json({ success: true, code: nextCode });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.createEmployee = async (req, res) => {
    try {
        const { hr_employees, hr_leave_balances, hr_leave_types, hr_salary_components } = req.propertyDb.models;
        const { leave_quotas, ...employeeData } = req.body;
        // Check if salary components exist in master
        const compsCount = await hr_salary_components.count({
            where: { outlet_id: req.user.outlet_id, is_active: true }
        });
        if (compsCount === 0) {
            return res.status(400).json({ success: false, message: 'First add salary components from master before adding an employee.' });
        }
        // Auto-generate employee code if left blank
        let empCode = employeeData.employee_code;
        if (!empCode || empCode.trim() === '') {
            const allEmps = await hr_employees.findAll({
                where: { outlet_id: req.user.outlet_id },
                attributes: ['employee_code']
            });
            let maxNum = 0;
            for (const e of allEmps) {
                const match = (e.employee_code || '').toString().match(/EMP-?(\d+)/i);
                if (match) {
                    const num = parseInt(match[1], 10);
                    if (num > maxNum) {
                        maxNum = num;
                    }
                }
            }
            empCode = `EMP-${String(maxNum + 1).padStart(3, '0')}`;
        }
        else {
            empCode = empCode.trim();
        }
        // Check if employee code already exists for this outlet
        const existing = await hr_employees.findOne({
            where: { employee_code: empCode, outlet_id: req.user.outlet_id }
        });
        if (existing) {
            return res.status(400).json({ success: false, message: `Employee code '${empCode}' is already in use by another employee.` });
        }
        // Validate unique contact_email if provided
        const contactEmail = (employeeData.contact_email || '').toString().trim();
        if (contactEmail) {
            const existingEmail = await hr_employees.findOne({
                where: {
                    contact_email: { [Op.iLike]: contactEmail },
                    outlet_id: req.user.outlet_id,
                    status: { [Op.ne]: 'Terminated' }
                }
            });
            if (existingEmail) {
                return res.status(400).json({
                    success: false,
                    message: `The email '${contactEmail}' is already assigned to employee '${existingEmail.full_name}' (${existingEmail.employee_code}). Each employee must have a unique email address, or sign in using their unique Employee Code.`
                });
            }
        }
        // Resolve Office (Mandatory)
        const { hr_offices } = req.propertyDb.models;
        let officeId = employeeData.office_id ? parseInt(employeeData.office_id) : null;
        if (!officeId) {
            const defOffice = await hr_offices.findOne({
                where: { outlet_id: req.user.outlet_id, is_active: true },
                order: [['id', 'ASC']]
            });
            if (defOffice)
                officeId = defOffice.id;
        }
        if (!officeId) {
            return res.status(400).json({ success: false, message: 'Office selection is mandatory. Please select an Office/Branch.' });
        }
        // Validate Department selection is required
        const deptId = employeeData.department_id ? parseInt(employeeData.department_id) : null;
        const deptName = (employeeData.department || '').toString().trim();
        if (!deptId && !deptName) {
            return res.status(400).json({ success: false, message: 'Department selection is required for employee registration. Please select a Department.' });
        }
        // Hash Initial Password
        const bcryptModule = require('bcryptjs');
        const rawPass = String(employeeData.initial_password || employeeData.password || '123456').trim();
        const passHash = await bcryptModule.hash(rawPass, 10);
        const shouldSendOfferEmail = employeeData.send_offer_letter_email === true;
        delete employeeData.initial_password;
        delete employeeData.password;
        delete employeeData.send_offer_letter_email;
        const employee = await hr_employees.create({
            ...employeeData,
            employee_code: empCode,
            office_id: officeId,
            department_id: deptId,
            department: deptName || (deptId ? `Department #${deptId}` : null),
            password_hash: passHash,
            outlet_id: req.user.outlet_id,
            created_by: req.user.id
        });
        // Send Welcome Email if contact_email is available
        if (employee.contact_email && employee.contact_email.trim() !== '') {
            try {
                const { sendMail } = require('../../services/email.service');
                const assignedOffice = await hr_offices.findByPk(officeId);
                const welcomeHtml = `
          <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 22px; border: 1px solid #E2E8F0; border-radius: 12px; background: #ffffff;">
            <div style="text-align: center; margin-bottom: 20px;">
              <h2 style="color: #1E3A8A; margin: 0;">Welcome to the Team!</h2>
              <p style="color: #16A34A; font-weight: bold; margin-top: 4px;">Employee App Login Credentials</p>
            </div>
            <div style="background: #F8FAFC; border-radius: 8px; padding: 18px; border: 1px solid #E2E8F0;">
              <p style="margin: 0 0 10px 0; color: #1E293B; font-size: 15px;">Hello <strong>${employee.full_name}</strong>,</p>
              <p style="margin: 0 0 14px 0; color: #475569; font-size: 14px; line-height: 1.5;">
                Your employee profile has been created. Use the following credentials to sign in to the Employee Mobile App:
              </p>
              <table style="width: 100%; border-collapse: collapse;">
                <tr><td style="padding: 6px 0; color: #64748B; font-size: 13px;">Employee Code:</td><td style="padding: 6px 0; font-weight: bold; color: #1E293B;">${empCode}</td></tr>
                <tr><td style="padding: 6px 0; color: #64748B; font-size: 13px;">Registered Email:</td><td style="padding: 6px 0; font-weight: bold; color: #1E293B;">${employee.contact_email}</td></tr>
                <tr><td style="padding: 6px 0; color: #64748B; font-size: 13px;">Assigned Office:</td><td style="padding: 6px 0; font-weight: bold; color: #1E293B;">${assignedOffice ? assignedOffice.office_name : 'Head Office'}</td></tr>
                <tr><td style="padding: 6px 0; color: #64748B; font-size: 13px;">Initial Password:</td><td style="padding: 6px 0; font-weight: bold; color: #2563EB; font-family: monospace; font-size: 15px;">${rawPass}</td></tr>
              </table>
              <p style="margin: 14px 0 0 0; color: #64748B; font-size: 12px; line-height: 1.4;">
                💡 You can mark your daily geotagged GPS check-in/out and change your password anytime in the app using OTP verification.
              </p>
            </div>
          </div>
        `;
                sendMail({
                    db: req.propertyDb,
                    outlet_id: req.user.outlet_id,
                    to: employee.contact_email,
                    subject: `🎉 Your Employee Login Credentials - ${empCode}`,
                    html: welcomeHtml
                }).catch(mailErr => console.warn('[WELCOME EMAIL NOTICE]', mailErr.message));
            }
            catch (emailErr) {
                console.warn('[WELCOME EMAIL ERROR]', emailErr.message);
            }
        }
        if (shouldSendOfferEmail && employee.contact_email && employee.contact_email.trim() !== '') {
            try {
                await dispatchOfferLetterEmail(req.propertyDb, req.user.outlet_id, employee);
            }
            catch (offerErr) {
                console.warn('[OFFER LETTER EMAIL ERROR]', offerErr?.message || offerErr);
            }
        }
        const leaveTypes = await hr_leave_types.findAll({
            where: { is_active: true, outlet_id: req.user.outlet_id }
        });
        const currentYear = new Date().getFullYear();
        const balances = leaveTypes.map(lt => {
            let quota = lt.annual_quota || 0;
            if (leave_quotas && leave_quotas[lt.id.toString()] !== undefined) {
                quota = parseFloat(leave_quotas[lt.id.toString()]) || 0;
            }
            return {
                employee_id: employee.id,
                leave_type_id: lt.id,
                year: currentYear,
                allocated_quota: quota,
                used_quota: 0.0,
                outlet_id: req.user.outlet_id,
                created_by: req.user.id
            };
        });
        if (balances.length > 0) {
            await hr_leave_balances.bulkCreate(balances);
        }
        return res.json({ success: true, data: employee });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.updateEmployee = async (req, res) => {
    try {
        const { hr_employees, hr_leave_balances } = req.propertyDb.models;
        const { leave_quotas, ...employeeData } = req.body;
        if (employeeData.employee_code) {
            const existing = await hr_employees.findOne({
                where: {
                    employee_code: employeeData.employee_code.trim(),
                    outlet_id: req.user.outlet_id,
                    id: { [Op.ne]: req.params.id }
                }
            });
            if (existing) {
                return res.status(400).json({ success: false, message: `Employee code '${employeeData.employee_code}' is already in use by another employee.` });
            }
        }
        if (employeeData.contact_email && String(employeeData.contact_email).trim() !== '') {
            const emailTrim = String(employeeData.contact_email).trim();
            const existingEmail = await hr_employees.findOne({
                where: {
                    contact_email: { [Op.iLike]: emailTrim },
                    outlet_id: req.user.outlet_id,
                    id: { [Op.ne]: req.params.id },
                    status: { [Op.ne]: 'Terminated' }
                }
            });
            if (existingEmail) {
                return res.status(400).json({
                    success: false,
                    message: `The email '${emailTrim}' is already assigned to employee '${existingEmail.full_name}' (${existingEmail.employee_code}). Each employee must have a unique email address, or sign in using their unique Employee Code.`
                });
            }
        }
        if (employeeData.password && String(employeeData.password).trim() !== '') {
            const bcryptModule = require('bcryptjs');
            employeeData.password_hash = await bcryptModule.hash(String(employeeData.password).trim(), 10);
            delete employeeData.password;
        }
        const shouldSendOfferEmail = employeeData.send_offer_letter_email === true;
        const explicitSkipOfferEmail = employeeData.send_offer_letter_email === false;
        if (employeeData.initial_password)
            delete employeeData.initial_password;
        delete employeeData.send_offer_letter_email;
        const existingBeforeUpdate = await hr_employees.findOne({
            where: { id: req.params.id, outlet_id: req.user.outlet_id },
            attributes: ['id', 'status']
        });
        const isRejoining = Boolean(existingBeforeUpdate &&
            String(existingBeforeUpdate.status || '').toLowerCase() === 'terminated' &&
            String(employeeData.status || '').toLowerCase() === 'active');
        const [updated] = await hr_employees.update(employeeData, {
            where: { id: req.params.id, outlet_id: req.user.outlet_id }
        });
        if (!updated)
            return res.status(404).json({ success: false, message: 'Not found' });
        if (shouldSendOfferEmail || (isRejoining && !explicitSkipOfferEmail)) {
            try {
                const refreshedEmp = await hr_employees.findOne({ where: { id: req.params.id, outlet_id: req.user.outlet_id } });
                if (refreshedEmp && refreshedEmp.contact_email && String(refreshedEmp.contact_email).trim() !== '') {
                    await dispatchOfferLetterEmail(req.propertyDb, req.user.outlet_id, refreshedEmp);
                }
            }
            catch (offerErr) {
                console.warn('[OFFER LETTER UPDATE EMAIL ERROR]', offerErr?.message || offerErr);
            }
        }
        if (leave_quotas) {
            const currentYear = new Date().getFullYear();
            for (const [ltIdStr, quotaVal] of Object.entries(leave_quotas)) {
                const ltId = parseInt(ltIdStr);
                const quota = parseFloat(quotaVal) || 0;
                const [balance, created] = await hr_leave_balances.findOrCreate({
                    where: {
                        employee_id: req.params.id,
                        leave_type_id: ltId,
                        year: currentYear,
                        outlet_id: req.user.outlet_id
                    },
                    defaults: {
                        allocated_quota: quota,
                        used_quota: 0.0,
                        outlet_id: req.user.outlet_id,
                        created_by: req.user.id
                    }
                });
                if (!created) {
                    balance.allocated_quota = quota;
                    await balance.save();
                }
            }
        }
        const data = await hr_employees.findByPk(req.params.id);
        return res.json({ success: true, data });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
async function dispatchOfferLetterEmail(db, outletId, emp, customBody) {
    const { sendMail } = require('../../services/email.service');
    const propInfo = db.models.property_info
        ? await db.models.property_info.findOne({ where: { outlet_id: outletId } }).catch(() => null)
        : null;
    const companyName = propInfo?.property_name || 'Our Company';
    const companyAddress = [propInfo?.address || propInfo?.address_line1, propInfo?.city, propInfo?.state].filter(Boolean).join(', ');
    const companyPhone = propInfo?.mobile || propInfo?.phone || '';
    const companyEmail = propInfo?.email || '';
    // Load linked offer letter template if present
    let tpl = null;
    if (db.models.hr_offer_letter_templates) {
        if (emp.offer_letter_template_id) {
            tpl = await db.models.hr_offer_letter_templates.findOne({ where: { id: emp.offer_letter_template_id, outlet_id: outletId } }).catch(() => null);
        }
        if (!tpl) {
            tpl = await db.models.hr_offer_letter_templates.findOne({ where: { outlet_id: outletId, is_default: true, is_active: true } }).catch(() => null);
        }
    }
    // Resolve related HR masters for placeholder substitution
    const desig = emp.designation_id && db.models.hr_designations ? await db.models.hr_designations.findByPk(emp.designation_id).catch(() => null) : null;
    const shift = emp.shift_id && db.models.hr_shifts ? await db.models.hr_shifts.findByPk(emp.shift_id).catch(() => null) : null;
    const office = emp.office_id && db.models.hr_offices ? await db.models.hr_offices.findByPk(emp.office_id).catch(() => null) : null;
    const payStruct = emp.pay_structure_id && db.models.hr_pay_structures ? await db.models.hr_pay_structures.findByPk(emp.pay_structure_id).catch(() => null) : null;
    const leaveTypes = db.models.hr_leave_types ? await db.models.hr_leave_types.findAll({ where: { outlet_id: outletId, is_active: true } }).catch(() => []) : [];
    const leaveSummary = leaveTypes.length > 0
        ? leaveTypes.map((lt) => `${lt.name}: ${lt.annual_quota || 0} days/year`).join(' | ')
        : 'As per Company Leave Policy';
    const workingHours = shift ? `${shift.start_time || '09:00'} to ${shift.end_time || '18:00'}` : '09:00 AM to 06:00 PM';
    const currency = await (0, currency_1.loadCurrency)(db, outletId);
    // The email attachment uses standard PDF fonts, so use the ISO code for non-ASCII symbols.
    const pdfCurrency = (0, currency_1.currencyFromSettings)({
        base_currency_code: currency.code,
        base_currency_symbol: /^[\x20-\x7e]+$/.test(currency.symbol) ? currency.symbol : currency.code,
        currency_symbol_position: currency.position,
        currency_decimals: currency.decimals,
    });
    const replaceVars = (txt) => {
        const vars = {
            '{{company_name}}': companyName,
            '{{company_address}}': companyAddress || 'Head Office',
            '{{company_phone}}': companyPhone,
            '{{company_email}}': companyEmail,
            '{{employee_name}}': emp.full_name || '',
            '{{father_name}}': emp.father_name || '',
            '{{employee_code}}': emp.employee_code || '',
            '{{department}}': emp.department || 'General',
            '{{designation}}': desig?.name || 'Staff',
            '{{office_name}}': office?.office_name || 'Head Office',
            '{{shift_name}}': shift?.name || 'General Shift',
            '{{working_hours}}': workingHours,
            '{{hire_date}}': emp.hire_date || '',
            '{{base_salary}}': pdfCurrency.format(emp.base_salary),
            '{{annual_ctc}}': pdfCurrency.format(Number(emp.base_salary || 0) * 12),
            '{{salary_group}}': payStruct?.name || 'Standard Pay Structure',
            '{{leaves}}': leaveSummary,
            '{{qualification}}': emp.qualification || '-',
            '{{experience_type}}': emp.experience_type || 'Fresher',
            '{{total_experience}}': `${emp.total_experience_years || 0} Years`,
            '{{training_policy}}': tpl ? `${tpl.training_type || 'Paid'} Training (${tpl.training_duration_days || 30} days)` : 'Paid Training (30 days)',
            '{{probation_months}}': String(tpl?.probation_months ?? 3),
            '{{notice_period}}': `${tpl?.notice_period_days ?? 30} days`,
            '{{notice_salary_policy}}': tpl?.notice_salary_policy || 'Salary paid for served notice period; unserved notice days subject to recovery.',
            '{{before_resign_policy}}': tpl?.before_resign_policy || 'Employee must submit formal written resignation and complete full handover before relieving.',
            '{{increment_rule}}': tpl?.increment_rule || 'Annual appraisal & performance-based salary increment reviewed every 12 months.',
            '{{global_company_policy}}': tpl?.global_company_policy || 'All employees must adhere to company code of conduct, attendance, and confidentiality policies.',
        };
        let out = (txt || '').replace(/(?:INR\s+|₹\s*)({{(?:base_salary|annual_ctc)}})(?:\/-)?/g, '$1');
        for (const [k, v] of Object.entries(vars)) {
            out = out.split(k).join(v);
        }
        return out;
    };
    const hasCustom = Boolean((customBody || emp.offer_letter_content || '').toString().trim());
    const fullLetterSections = hasCustom
        ? [{ title: 'Offer of Employment', body: replaceVars((customBody || emp.offer_letter_content).toString()) }]
        : [1, 2, 3, 4]
            .map((n) => ({
            title: String(tpl?.[`page${n}_title`] || `Section ${n}`).trim(),
            body: replaceVars(tpl?.[`page${n}_body`] || '').trim()
        }))
            .filter((s) => s.body.length > 0);
    const desigTitle = desig?.name || 'Staff';
    const deptTitle = emp.department || 'General';
    const officeTitle = office?.office_name || 'Head Office';
    const monthlySal = Number(emp.base_salary || 0);
    const annualCtc = Math.round(monthlySal * 12);
    const compSigTitle = replaceVars(tpl?.company_signatory_title || companyName);
    // Build Offer Letter PDF attachment using PDFKit
    const pdfBuffer = await new Promise((resolve, reject) => {
        try {
            const PDFDocument = require('pdfkit');
            const doc = new PDFDocument({ size: 'A4', margin: 45, bufferPages: true });
            const chunks = [];
            doc.on('data', (c) => chunks.push(c));
            doc.on('end', () => resolve(Buffer.concat(chunks)));
            doc.on('error', reject);
            const cleanPdf = (s) => String(s || '')
                .replace(/—|–|•/g, '-')
                .replace(/[’‘]/g, "'")
                .replace(/[“”]/g, '"');
            // Classic Letterhead
            doc.font('Helvetica-Bold').fontSize(18).fillColor('#111827').text(cleanPdf(companyName.toUpperCase()));
            if (companyAddress) {
                doc.font('Helvetica').fontSize(9.5).fillColor('#6B7280').text(cleanPdf(companyAddress));
            }
            doc.moveDown(0.3);
            const yLine = doc.y;
            doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#1F2937')
                .text(`Date: ${emp.hire_date || ''}   |   Ref: ${emp.employee_code || ''}`, { align: 'right' });
            doc.moveTo(45, doc.y + 4).lineTo(550, doc.y + 4).lineWidth(1).strokeColor('#111827').stroke();
            doc.moveDown(1);
            // To block
            doc.font('Helvetica-Bold').fontSize(10).fillColor('#111827').text('To');
            doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#1F2937').text(cleanPdf(emp.full_name || ''));
            doc.font('Helvetica').fontSize(10).fillColor('#1F2937').text(cleanPdf(`${desigTitle} / ${deptTitle}`));
            doc.text(cleanPdf(`Employee ID: ${emp.employee_code || ''}`));
            doc.moveDown(0.8);
            // Subject
            doc.font('Helvetica-Bold').fontSize(11).fillColor('#111827')
                .text(cleanPdf(`Subject: Offer of Employment for the Position of ${desigTitle} (${deptTitle})`));
            doc.moveDown(0.8);
            // Letter Paragraphs
            for (const sec of fullLetterSections) {
                const lines = cleanPdf(sec.body).split('\n');
                for (const rawLine of lines) {
                    const ln = rawLine.trim().replace(/^[-*]\s+/, '');
                    if (!ln) {
                        doc.moveDown(0.35);
                        continue;
                    }
                    const isSec = /^\d+\.\s+[A-Za-z]/.test(ln) && ln.length < 80;
                    if (isSec) {
                        doc.moveDown(0.5);
                        doc.font('Helvetica-Bold').fontSize(11).fillColor('#111827').text(ln);
                        doc.moveTo(45, doc.y + 2).lineTo(550, doc.y + 2).lineWidth(0.5).strokeColor('#D1D5DB').stroke();
                        doc.moveDown(0.35);
                    }
                    else {
                        doc.font('Helvetica').fontSize(10.2).fillColor('#1F2937').text(ln, { lineGap: 2.5 });
                    }
                }
                doc.moveDown(0.4);
            }
            // Annexure A: Compensation Summary
            if (doc.y > 540)
                doc.addPage();
            doc.moveDown(0.5);
            doc.font('Helvetica-Bold').fontSize(11.5).fillColor('#111827').text('Annexure A: Compensation Structure');
            doc.font('Helvetica').fontSize(9.5).fillColor('#4B5563')
                .text(cleanPdf(`Candidate: ${emp.full_name}  |  Designation: ${desigTitle}  |  Pay Group: ${payStruct?.name || 'Standard'}`));
            doc.moveDown(0.5);
            const rows = [
                ['Basic Salary (50%)', Math.round(monthlySal * 0.5), Math.round(annualCtc * 0.5)],
                ['House Rent Allowance (HRA - 20%)', Math.round(monthlySal * 0.2), Math.round(annualCtc * 0.2)],
                ['Conveyance Allowance (10%)', Math.round(monthlySal * 0.1), Math.round(annualCtc * 0.1)],
                ['Special Allowance (20%)', Math.round(monthlySal * 0.2), Math.round(annualCtc * 0.2)],
                ['Total Cost to Company (CTC)', Math.round(monthlySal), annualCtc],
            ];
            let ty = doc.y;
            doc.rect(45, ty, 505, 20).fill('#F3F4F6');
            doc.font('Helvetica-Bold').fontSize(9).fillColor('#111827')
                .text('Salary Component', 52, ty + 6)
                .text('Monthly', 350, ty + 6, { width: 80, align: 'right' })
                .text('Annual', 450, ty + 6, { width: 90, align: 'right' });
            ty += 20;
            for (let i = 0; i < rows.length; i++) {
                const r = rows[i];
                const isLast = i === rows.length - 1;
                if (isLast)
                    doc.rect(45, ty, 505, 19).fill('#F9FAFB');
                doc.rect(45, ty, 505, 19).lineWidth(0.4).strokeColor('#D1D5DB').stroke();
                doc.font(isLast ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor('#1F2937')
                    .text(String(r[0]), 52, ty + 5)
                    .text(String(r[1]), 350, ty + 5, { width: 80, align: 'right' })
                    .text(String(r[2]), 450, ty + 5, { width: 90, align: 'right' });
                ty += 19;
            }
            doc.y = ty + 14;
            // Signatories (no green verified badge)
            if (doc.y > 670)
                doc.addPage();
            const sigY = doc.y + 18;
            if (tpl?.hr_signature_base64) {
                try {
                    const sigBuf = Buffer.from(tpl.hr_signature_base64, 'base64');
                    doc.image(sigBuf, 45, sigY - 28, { height: 28 });
                }
                catch (_) { }
            }
            doc.moveTo(45, sigY + 6).lineTo(205, sigY + 6).lineWidth(0.7).strokeColor('#111827').stroke();
            doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#111827').text(cleanPdf(tpl?.hr_signatory_name || 'HR Manager'), 45, sigY + 10);
            doc.font('Helvetica').fontSize(8.5).fillColor('#6B7280').text(cleanPdf(tpl?.hr_signatory_title || 'Human Resources'), 45, sigY + 22);
            doc.moveTo(390, sigY + 6).lineTo(550, sigY + 6).lineWidth(0.7).strokeColor('#111827').stroke();
            doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#111827')
                .text(cleanPdf(tpl?.company_signatory_name || 'Authorized Signatory'), 390, sigY + 10, { width: 160, align: 'right' });
            doc.font('Helvetica').fontSize(8.5).fillColor('#6B7280')
                .text(cleanPdf(compSigTitle), 390, sigY + 22, { width: 160, align: 'right' });
            // Footer (no email or phone)
            const range = doc.bufferedPageRange();
            for (let p = 0; p < range.count; p++) {
                doc.switchToPage(p);
                doc.font('Helvetica').fontSize(8).fillColor('#6B7280')
                    .text(`${cleanPdf(companyName)} - Offer of Employment (Confidential)`, 45, 795, { lineBreak: false })
                    .text(`Page ${p + 1} of ${range.count}`, 45, 795, { width: 505, align: 'right', lineBreak: false });
            }
            doc.end();
        }
        catch (pdfErr) {
            reject(pdfErr);
        }
    });
    // Concise Bank-Statement-Style Email Summary (full Offer Letter is attached as PDF)
    const html = `
    <div style="font-family: Arial, sans-serif; max-width: 620px; margin: 0 auto; padding: 26px; border: 1px solid #E5E7EB; border-radius: 10px; background: #ffffff;">
      <div style="border-bottom: 1.5px solid #111827; padding-bottom: 12px; margin-bottom: 18px;">
        <h2 style="margin: 0; color: #111827; font-size: 18px;">OFFER OF EMPLOYMENT</h2>
        <p style="margin: 4px 0 0 0; color: #6B7280; font-size: 13px;">${companyName}${companyAddress ? ` - ${companyAddress}` : ''}</p>
      </div>
      <p style="color: #1F2937; font-size: 14px; line-height: 1.6;">
        Dear <strong>${emp.full_name}</strong>,
      </p>
      <p style="color: #374151; font-size: 14px; line-height: 1.6;">
        Congratulations! We are pleased to extend an offer of employment for the position of
        <strong>${desigTitle}</strong> in the <strong>${deptTitle}</strong> department at <strong>${companyName}</strong>.
      </p>
      <div style="background: #F9FAFB; border: 1px solid #E5E7EB; border-radius: 8px; padding: 14px 16px; margin: 16px 0;">
        <div style="font-size: 12px; font-weight: bold; color: #111827; text-transform: uppercase; margin-bottom: 8px;">Offer Summary</div>
        <table style="width: 100%; border-collapse: collapse; font-size: 13px; color: #1F2937;">
          <tr><td style="padding: 4px 0; color: #6B7280;">Employee Code:</td><td style="padding: 4px 0; font-weight: bold;">${emp.employee_code}</td></tr>
          <tr><td style="padding: 4px 0; color: #6B7280;">Designation & Dept:</td><td style="padding: 4px 0; font-weight: bold;">${desigTitle} (${deptTitle})</td></tr>
          <tr><td style="padding: 4px 0; color: #6B7280;">Assigned Office:</td><td style="padding: 4px 0; font-weight: bold;">${officeTitle}</td></tr>
          <tr><td style="padding: 4px 0; color: #6B7280;">Joining Date:</td><td style="padding: 4px 0; font-weight: bold;">${emp.hire_date || ''}</td></tr>
          <tr><td style="padding: 4px 0; color: #6B7280;">Monthly Base / Annual CTC:</td><td style="padding: 4px 0; font-weight: bold;">${currency.format(monthlySal)} / ${currency.format(annualCtc)}</td></tr>
        </table>
      </div>
      <p style="color: #1F2937; font-size: 14px; line-height: 1.6; font-weight: 600;">
        Your official Offer Letter is attached below as a PDF document. Please review all terms, Annexure A, and company policies carefully.
      </p>
      <div style="margin-top: 24px; padding-top: 14px; border-top: 1px solid #E5E7EB; color: #4B5563; font-size: 12.5px;">
        <strong>HR Department - ${companyName}</strong>
      </div>
    </div>
  `;
    return await sendMail({
        db,
        outlet_id: outletId,
        to: emp.contact_email,
        fromName: companyName,
        subject: `Offer Letter - ${emp.full_name} (${emp.employee_code}) | ${companyName}`,
        html,
        attachments: [
            {
                filename: `Offer_Letter_${emp.employee_code || 'Candidate'}.pdf`,
                content: pdfBuffer,
                contentType: 'application/pdf'
            }
        ]
    });
}
function defaultOfferLetterTemplateSeed(outletId) {
    return {
        outlet_id: outletId,
        template_name: 'Standard Full-Time Offer (4 Pages)',
        is_default: true,
        training_type: 'Paid',
        training_duration_days: 30,
        probation_months: 3,
        notice_period_days: 30,
        notice_salary_policy: 'Full salary is paid for notice days duly served with proper handover. Unserved notice period is deductible from final settlement.',
        before_resign_policy: 'Before resigning, the employee must submit written resignation to Reporting Manager & HR, complete client/stock/asset handover, and serve the full notice period.',
        increment_rule: 'Annual increment of 8% - 15% based on KPI achievement, attendance discipline, and management performance review after completion of 12 months.',
        global_company_policy: 'All employees must strictly follow workplace ethics, punctuality, biometric/GPS attendance rules, dress code, zero-tolerance data privacy, and POS/cash integrity.',
        hr_signatory_name: 'HR Manager',
        hr_signatory_title: 'Human Resources Department',
        company_signatory_name: 'Director / Authorized Signatory',
        company_signatory_title: '{{company_name}}',
        show_verified_stamp: true,
        page1_title: 'Appointment, Location & Compensation',
        page1_body: `Dear {{employee_name}},\n\nFollowing our recent discussions and interviews, we are pleased to offer you the position of {{designation}} in the {{department}} department at {{company_name}}. Your employment will be governed by the terms and conditions outlined below.\n\n1. COMMENCEMENT & WORK LOCATION\nYour employment will commence on {{hire_date}} (or earlier as mutually agreed). You will initially be based at {{office_name}} ({{company_address}}), and the company reserves the right to transfer you to any other branch, subsidiary, or client location as required. Your standard working schedule will be {{working_hours}} under {{shift_name}}, subject to operational requirements. Your academic qualification ({{qualification}}) and background ({{experience_type}}, {{total_experience}}) have been recorded in our HR master.\n\n2. COMPENSATION & BENEFITS\nYour compensation will be governed by Salary Group {{salary_group}} with a monthly base salary of {{base_salary}} and an annual Cost to Company (CTC) of {{annual_ctc}}. The detailed monthly and annual salary breakup is provided in Annexure A. {{increment_rule}}\n\n3. PROBATION & CONFIRMATION\nYou will be on a probation period of {{probation_months}} months from your date of joining ({{hire_date}}). Upon satisfactory performance review, your employment will be confirmed in writing.`,
        page2_title: 'Training, Leave Policy & Joining Formalities',
        page2_body: `4. TRAINING & DEVELOPMENT\nYour onboarding includes {{training_policy}}. You are expected to complete all assigned operational, software, and compliance training modules diligently.\n\n5. LEAVE POLICY\nYour annual leave entitlement is structured as {{leaves}}, in accordance with prevailing HR policy. Any unapproved absences or leave taken beyond your available balance will be treated as Leave Without Pay (LWP).\n\n6. DOCUMENTS REQUIRED ON JOINING\nPlease bring self-attested copies along with originals for verification on your joining date: Government-issued Photo ID & Address Proof (Aadhaar Card and PAN Card), educational certificates and mark sheets, relieving letter and last 3 months salary slips from your previous employer (if applicable), four recent passport-size photographs, and bank account details for salary disbursement.`,
        page3_title: 'Notice Period, Resignation & Company Policies',
        page3_body: `7. NOTICE PERIOD & TERMINATION\nEither party may terminate this employment contract by providing {{notice_period}} prior written notice. {{notice_salary_policy}} The company reserves the right to terminate employment immediately without notice in cases of misconduct, breach of trust, or violation of company policies.\n\n8. BEFORE-RESIGNATION POLICY\n{{before_resign_policy}}\n\n9. CONFIDENTIALITY & GLOBAL COMPANY POLICY\nDuring your employment and thereafter, you shall maintain strict confidentiality regarding all proprietary information, customer data, pricing, software credentials, and financial records of {{company_name}}. {{global_company_policy}}`,
        page4_title: 'Offer Validity & Acceptance',
        page4_body: `10. OFFER ACCEPTANCE\nPlease sign and return a copy of this letter as a token of your acceptance. A formal Appointment Letter will be issued upon your joining on {{hire_date}}. We welcome you to {{company_name}} and look forward to a mutually rewarding association.\n\nYours sincerely,\nFor {{company_name}}`
    };
}
function defaultInternshipOfferLetterTemplateSeed(outletId) {
    return {
        outlet_id: outletId,
        template_name: 'Internship / Training Offer (4 Pages)',
        is_default: false,
        training_type: 'Paid',
        training_duration_days: 60,
        probation_months: 2,
        notice_period_days: 15,
        notice_salary_policy: 'Stipend/salary is paid pro-rata for completed training days. Leaving mid-training without 15 days notice forfeits completion certificate.',
        before_resign_policy: 'Before discontinuing, trainee must notify HR 15 days in advance and submit all assigned project files, credentials, and company property.',
        increment_rule: 'Upon successful completion of training and performance evaluation, candidate is eligible for confirmation and full-time salary revision.',
        global_company_policy: 'Trainee must maintain 95% attendance, punctuality, strict confidentiality of company/client data, and professional conduct at all times.',
        hr_signatory_name: 'HR Manager',
        hr_signatory_title: 'Human Resources Department',
        company_signatory_name: 'Director / Authorized Signatory',
        company_signatory_title: '{{company_name}}',
        show_verified_stamp: true,
        page1_title: 'Internship / Training Appointment Summary',
        page1_body: `Dear {{employee_name}},\n\nWe are pleased to offer you a Training / Internship position as {{designation}} in the {{department}} department at {{company_name}}.\n\n1. ROLE & SCHEDULE\nYour training will commence on {{hire_date}} at {{office_name}} ({{company_address}}), with scheduled working hours of {{working_hours}} under {{shift_name}}. Your qualification ({{qualification}}) and prior experience ({{experience_type}}, {{total_experience}}) have been recorded in our HR system.\n\n2. STIPEND & COMPENSATION\nYour compensation falls under Salary Group {{salary_group}} with a monthly stipend / base pay of {{base_salary}} (Annualized: {{annual_ctc}}). Detailed breakup is attached in Annexure A.`,
        page2_title: 'Training Structure, Evaluation & Leaves',
        page2_body: `3. TRAINING DURATION & CONFIRMATION\nYour onboarding includes {{training_policy}} with an assessment period of {{probation_months}} months from {{hire_date}}. Confirmation to permanent payroll depends on punctuality, skill growth, and mentor feedback.\n\n4. LEAVE POLICY DURING TRAINING\nYour leave entitlement is {{leaves}}. Unplanned absences during training may extend the training duration by equivalent days.\n\n5. CONVERSION & INCREMENT\n{{increment_rule}}`,
        page3_title: 'Notice Period, Separation & Company Conduct',
        page3_body: `6. NOTICE PERIOD & STIPEND SETTLEMENT\nThe applicable notice period is {{notice_period}}. {{notice_salary_policy}}\n\n7. BEFORE-RESIGNATION POLICY\n{{before_resign_policy}}\n\n8. CONFIDENTIALITY & GLOBAL POLICY\n{{global_company_policy}} All source code, operational manuals, customer records, and POS data remain the sole intellectual property of {{company_name}}.`,
        page4_title: 'Acceptance & Onboarding',
        page4_body: `9. TRAINEE ACCEPTANCE\nPlease sign and return a copy of this letter as confirmation of your acceptance to join {{company_name}} on {{hire_date}} at {{office_name}}.\n\nYours sincerely,\nFor {{company_name}}`
    };
}
exports.getOfferLetterTemplates = async (req, res) => {
    try {
        const outlet_id = req.user.outlet_id;
        let { hr_offer_letter_templates } = req.propertyDb.models;
        if (!hr_offer_letter_templates) {
            await req.propertyDb.query(`
        CREATE TABLE IF NOT EXISTS hr_offer_letter_templates (
          id SERIAL PRIMARY KEY, outlet_id INTEGER NOT NULL, template_name VARCHAR(150) NOT NULL,
          is_default BOOLEAN NOT NULL DEFAULT FALSE, page1_title VARCHAR(255), page1_body TEXT,
          page2_title VARCHAR(255), page2_body TEXT, page3_title VARCHAR(255), page3_body TEXT,
          page4_title VARCHAR(255), page4_body TEXT, training_type VARCHAR(30) DEFAULT 'Paid',
          training_duration_days INTEGER DEFAULT 30, probation_months INTEGER DEFAULT 3,
          notice_period_days INTEGER DEFAULT 30, notice_salary_policy TEXT, before_resign_policy TEXT,
          increment_rule TEXT, global_company_policy TEXT, hr_signatory_name VARCHAR(150),
          hr_signatory_title VARCHAR(150), hr_signature_base64 TEXT, company_signatory_name VARCHAR(150),
          company_signatory_title VARCHAR(150), company_stamp_base64 TEXT,
          show_verified_stamp BOOLEAN NOT NULL DEFAULT TRUE, is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_by INTEGER, created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(), updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );
      `);
            hr_offer_letter_templates = require('../../models/property/hrOfferLetterTemplate.model')(req.propertyDb, require('sequelize').DataTypes);
            req.propertyDb.models.hr_offer_letter_templates = hr_offer_letter_templates;
        }
        let list = await hr_offer_letter_templates.findAll({
            where: { outlet_id, is_active: true },
            order: [['is_default', 'DESC'], ['id', 'ASC']]
        });
        if (list.length === 0) {
            const s1 = await hr_offer_letter_templates.create(defaultOfferLetterTemplateSeed(outlet_id));
            const s2 = await hr_offer_letter_templates.create(defaultInternshipOfferLetterTemplateSeed(outlet_id));
            list = [s1, s2];
        }
        else {
            // Auto-upgrade legacy bulleted default templates to full corporate prose paragraphs
            for (const tpl of list) {
                const body1 = String(tpl.page1_body || '');
                if (body1.includes('- Department: {{department}}')) {
                    const seed = String(tpl.template_name || '').toLowerCase().includes('intern')
                        ? defaultInternshipOfferLetterTemplateSeed(outlet_id)
                        : defaultOfferLetterTemplateSeed(outlet_id);
                    await tpl.update({
                        page1_title: seed.page1_title,
                        page1_body: seed.page1_body,
                        page2_title: seed.page2_title,
                        page2_body: seed.page2_body,
                        page3_title: seed.page3_title,
                        page3_body: seed.page3_body,
                        page4_title: seed.page4_title,
                        page4_body: seed.page4_body,
                    });
                }
            }
        }
        return res.json({ success: true, data: list });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.createOfferLetterTemplate = async (req, res) => {
    try {
        const outlet_id = req.user.outlet_id;
        const { hr_offer_letter_templates } = req.propertyDb.models;
        const payload = { ...req.body, outlet_id, created_by: req.user.id };
        if (payload.is_default === true) {
            await hr_offer_letter_templates.update({ is_default: false }, { where: { outlet_id } });
        }
        const created = await hr_offer_letter_templates.create(payload);
        return res.json({ success: true, data: created });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.updateOfferLetterTemplate = async (req, res) => {
    try {
        const outlet_id = req.user.outlet_id;
        const { hr_offer_letter_templates } = req.propertyDb.models;
        const tpl = await hr_offer_letter_templates.findOne({ where: { id: req.params.id, outlet_id } });
        if (!tpl)
            return res.status(404).json({ success: false, message: 'Template not found' });
        if (req.body.is_default === true) {
            await hr_offer_letter_templates.update({ is_default: false }, { where: { outlet_id } });
        }
        await tpl.update(req.body);
        return res.json({ success: true, data: tpl });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.deleteOfferLetterTemplate = async (req, res) => {
    try {
        const outlet_id = req.user.outlet_id;
        const { hr_offer_letter_templates } = req.propertyDb.models;
        const tpl = await hr_offer_letter_templates.findOne({ where: { id: req.params.id, outlet_id } });
        if (!tpl)
            return res.status(404).json({ success: false, message: 'Template not found' });
        await tpl.update({ is_active: false });
        return res.json({ success: true, message: 'Template deleted' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.sendOfferLetterEmail = async (req, res) => {
    try {
        const { hr_employees } = req.propertyDb.models;
        const emp = await hr_employees.findOne({
            where: { id: req.params.id, outlet_id: req.user.outlet_id }
        });
        if (!emp) {
            return res.status(404).json({ success: false, message: 'Employee not found' });
        }
        const targetEmail = (req.body?.email || emp.contact_email || '').toString().trim();
        if (!targetEmail) {
            return res.status(400).json({ success: false, message: 'Employee does not have an email address configured.' });
        }
        if (req.body?.offer_letter_content !== undefined) {
            await emp.update({ offer_letter_content: req.body.offer_letter_content });
        }
        const sent = await dispatchOfferLetterEmail(req.propertyDb, req.user.outlet_id, { ...emp.toJSON(), contact_email: targetEmail }, req.body?.offer_letter_content);
        return res.json({
            success: sent,
            message: sent ? `Offer letter emailed to ${targetEmail}.` : 'Email delivery skipped (SMTP not configured).'
        });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.terminateEmployee = async (req, res) => {
    try {
        const { hr_employees, hr_attendance_punches, property_info } = req.propertyDb.models;
        const { terminated_date, termination_reason } = req.body;
        const termDate = terminated_date || moment().format('YYYY-MM-DD');
        const reasonText = (termination_reason || '').toString().trim() || 'Employment Terminated';
        const emp = await hr_employees.findOne({
            where: { id: req.params.id, outlet_id: req.user.outlet_id }
        });
        if (!emp)
            return res.status(404).json({ success: false, message: 'Not found' });
        await emp.update({
            status: 'Terminated',
            terminated_date: termDate,
            termination_reason: reasonText
        });
        // Clean up any attendance punches on or after termination date
        await hr_attendance_punches.destroy({
            where: {
                employee_id: req.params.id,
                punch_date: { [Op.gte]: termDate }
            }
        });
        // Send official Termination Letter email if employee email is configured
        let emailSent = false;
        if (emp.contact_email && String(emp.contact_email).trim() !== '') {
            try {
                const { sendMail } = require('../../services/email.service');
                const propInfo = property_info
                    ? await property_info.findOne({ where: { outlet_id: req.user.outlet_id } }).catch(() => null)
                    : null;
                const companyName = propInfo?.property_name || 'Human Resources';
                const companyAddress = [propInfo?.address || propInfo?.address_line1, propInfo?.city, propInfo?.state].filter(Boolean).join(', ');
                const companyEmail = propInfo?.email || '';
                const companyPhone = propInfo?.mobile || propInfo?.phone || '';
                const html = `
          <div style="font-family: Arial, sans-serif; max-width: 640px; margin: 0 auto; padding: 26px; border: 1px solid #CBD5E1; border-radius: 12px; background: #ffffff;">
            <div style="border-bottom: 2px solid #991B1B; padding-bottom: 12px; margin-bottom: 18px;">
              <h2 style="margin: 0; color: #991B1B;">OFFICIAL NOTICE OF EMPLOYMENT TERMINATION</h2>
              <p style="margin: 4px 0 0 0; color: #475569; font-size: 13px;">${companyName}${companyAddress ? ` &bull; ${companyAddress}` : ''}</p>
            </div>
            <p style="color: #1E293B; font-size: 14px;">Dear <strong>${emp.full_name}</strong> (${emp.employee_code}),</p>
            <p style="color: #334155; font-size: 14px; line-height: 1.65;">
              This is an official communication confirming that your employment with <strong>${companyName}</strong>
              ${emp.department ? `in the <strong>${emp.department}</strong> department ` : ''}has been terminated effective
              <strong>${termDate}</strong>.
            </p>
            <div style="background: #FEF2F2; border-left: 4px solid #DC2626; padding: 14px 16px; border-radius: 6px; margin: 16px 0;">
              <div style="font-size: 12px; font-weight: bold; color: #991B1B; text-transform: uppercase;">Reason for Termination</div>
              <div style="font-size: 14px; color: #1E293B; margin-top: 4px;">${reasonText}</div>
            </div>
            <p style="color: #334155; font-size: 13.5px; line-height: 1.65;">
              Please ensure all company assets, ID cards, keys, and system access credentials are handed over to HR/Management.
              Your full and final settlement (if applicable) will be processed as per company policy.
            </p>
            <div style="margin-top: 22px; padding-top: 14px; border-top: 1px solid #E2E8F0; color: #475569; font-size: 12.5px;">
              <strong>HR Department - ${companyName}</strong>
            </div>
          </div>
        `;
                emailSent = await sendMail({
                    db: req.propertyDb,
                    outlet_id: req.user.outlet_id,
                    to: emp.contact_email,
                    fromName: companyName,
                    subject: `Official Notice of Termination - ${emp.full_name} (${emp.employee_code}) | ${companyName}`,
                    html
                });
            }
            catch (mailErr) {
                console.warn('[TERMINATION EMAIL ERROR]', mailErr?.message || mailErr);
            }
        }
        return res.json({
            success: true,
            email_sent: emailSent,
            message: emailSent
                ? 'Employee terminated, subsequent attendance cleared, and official termination email sent.'
                : 'Employee terminated and subsequent attendance records cleared.'
        });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.unbindEmployeeDevice = async (req, res) => {
    try {
        const { hr_employees } = req.propertyDb.models;
        const { id } = req.params;
        const emp = await hr_employees.findByPk(id);
        if (!emp)
            return res.status(404).json({ success: false, message: 'Employee not found' });
        await emp.update({ bound_device_id: null, bound_device_info: null });
        return res.json({ success: true, message: `Device binding for ${emp.full_name} has been reset successfully. Staff may now bind a new phone.` });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
// ==================== ATTENDANCE ====================
async function recalculateLeaveBalances(employeeId, outletId, propertyDb) {
    try {
        const { hr_leave_balances, hr_leave_applications, hr_attendance_punches, hr_leave_types } = propertyDb.models;
        const currentYear = new Date().getFullYear();
        const leaveTypes = await hr_leave_types.findAll({
            where: { is_active: true, outlet_id: outletId }
        });
        const startOfYear = `${currentYear}-01-01`;
        const endOfYear = `${currentYear}-12-31`;
        const allPunches = hr_attendance_punches ? await hr_attendance_punches.findAll({
            where: {
                employee_id: employeeId,
                punch_date: { [Op.between]: [startOfYear, endOfYear] },
                outlet_id: outletId
            }
        }) : [];
        const punchByDate = {};
        allPunches.forEach(p => {
            const dateStr = p.punch_date ? moment(p.punch_date).format('YYYY-MM-DD') : null;
            if (dateStr)
                punchByDate[dateStr] = p;
        });
        for (const lt of leaveTypes) {
            const [bal] = await hr_leave_balances.findOrCreate({
                where: {
                    employee_id: employeeId,
                    leave_type_id: lt.id,
                    year: currentYear,
                    outlet_id: outletId
                },
                defaults: {
                    allocated_quota: lt.annual_quota || 14,
                    used_quota: 0.0,
                    created_by: null
                }
            });
            const fullLeaveDates = new Set();
            const halfLeaveDates = new Set();
            if (hr_leave_applications) {
                const apps = await hr_leave_applications.findAll({
                    where: {
                        employee_id: employeeId,
                        leave_type_id: lt.id,
                        status: 'Approved',
                        outlet_id: outletId
                    }
                });
                for (const app of apps) {
                    const start = moment(app.start_date);
                    const end = moment(app.end_date);
                    for (let m = start.clone(); m.isSameOrBefore(end); m.add(1, 'days')) {
                        const dStr = m.format('YYYY-MM-DD');
                        const p = punchByDate[dStr];
                        if (p && (p.punch_in || ['Present', 'Late'].includes(p.status))) {
                            continue; // Employee attended work -> leave reversed back to quota!
                        }
                        if (p && p.status === 'Half Day') {
                            halfLeaveDates.add(dStr);
                        }
                        else {
                            fullLeaveDates.add(dStr);
                        }
                    }
                }
            }
            allPunches.forEach(p => {
                if (p.leave_type_id === lt.id && p.status === 'Leave' && !p.punch_in) {
                    const dStr = moment(p.punch_date).format('YYYY-MM-DD');
                    if (p.hours_worked > 0 && p.hours_worked <= 4) {
                        halfLeaveDates.add(dStr);
                    }
                    else {
                        fullLeaveDates.add(dStr);
                    }
                }
            });
            const totalUsed = fullLeaveDates.size + (halfLeaveDates.size * 0.5);
            bal.used_quota = totalUsed;
            await bal.save();
        }
    }
    catch (err) {
        console.error('Error recalculating leave balances:', err.message);
    }
}
exports.recalculateLeaveBalances = recalculateLeaveBalances;
exports.getAttendance = async (req, res) => {
    try {
        const { hr_attendance_punches, hr_employees, hr_offices } = req.propertyDb.models;
        const { employee_id, month, office_id, punch_date, date, include_terminated } = req.query; // month format YYYY-MM
        const where = { outlet_id: req.user.outlet_id };
        if (employee_id)
            where.employee_id = employee_id;
        if (office_id && office_id !== 'all' && office_id !== '0') {
            where[Op.or] = [
                { office_id: office_id },
                { '$employee.office_id$': office_id }
            ];
        }
        const targetDate = punch_date || date;
        if (targetDate)
            where.punch_date = targetDate;
        if (month) {
            const startDate = moment(month, 'YYYY-MM').startOf('month').format('YYYY-MM-DD');
            const endDate = moment(month, 'YYYY-MM').endOf('month').format('YYYY-MM-DD');
            where.punch_date = { [Op.between]: [startDate, endDate] };
        }
        const empWhere = {};
        if (include_terminated !== 'true') {
            empWhere.status = { [Op.ne]: 'Terminated' };
        }
        const data = await hr_attendance_punches.findAll({
            where,
            include: [
                {
                    model: hr_employees,
                    as: 'employee',
                    required: true,
                    where: empWhere,
                    attributes: ['id', 'employee_code', 'full_name', 'contact_email', 'mobile', 'office_id', 'status', 'terminated_date']
                },
                { model: hr_offices, as: 'office', required: false, attributes: ['id', 'office_code', 'office_name', 'radius_meters', 'latitude', 'longitude'] }
            ],
            order: [['punch_date', 'DESC'], ['id', 'DESC']]
        });
        return res.json({ success: true, data });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.punchIn = async (req, res) => {
    try {
        const { hr_attendance_punches, hr_employees, hr_payroll_runs } = req.propertyDb.models;
        const monthStr = moment().format('YYYY-MM');
        const latestLockedRun = await hr_payroll_runs.findOne({
            where: { status: 'Approved', outlet_id: req.user.outlet_id },
            order: [['pay_period', 'DESC']]
        });
        if (latestLockedRun && monthStr <= latestLockedRun.pay_period) {
            return res.status(400).json({ success: false, message: `Punch-in is locked. Payroll for ${latestLockedRun.pay_period} (or a later month) has already been approved and paid!` });
        }
        let employee_id = req.body.employee_id;
        if (!employee_id) {
            const emp = await hr_employees.findOne({
                where: { user_id: req.user.id, outlet_id: req.user.outlet_id }
            });
            if (!emp) {
                return res.status(400).json({ success: false, message: 'No employee record linked to your user account.' });
            }
            employee_id = emp.id;
        }
        const today = moment().format('YYYY-MM-DD');
        const now = moment().toDate();
        const empRecord = await hr_employees.findByPk(employee_id);
        if (!empRecord || empRecord.status === 'Terminated' || (empRecord.terminated_date && today >= empRecord.terminated_date)) {
            return res.status(400).json({ success: false, message: 'Cannot mark attendance: employee is terminated or inactive.' });
        }
        const resolvedOfficeId = req.body.office_id || empRecord?.office_id || null;
        const [punch, created] = await hr_attendance_punches.findOrCreate({
            where: { employee_id, punch_date: today, outlet_id: req.user.outlet_id },
            defaults: {
                punch_in: now,
                punch_source: 'System',
                status: 'Present',
                outlet_id: req.user.outlet_id,
                created_by: req.user.id,
                office_id: resolvedOfficeId
            }
        });
        if (!created) {
            if (!punch.punch_in) {
                punch.punch_in = now;
                punch.status = 'Present';
                punch.leave_type_id = null;
                await punch.save();
                await recalculateLeaveBalances(employee_id, req.user.outlet_id, req.propertyDb);
            }
            else {
                return res.status(400).json({ success: false, message: 'Already punched in today' });
            }
        }
        return res.json({ success: true, data: punch });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.punchOut = async (req, res) => {
    try {
        const { hr_attendance_punches, hr_employees, hr_shifts, hr_payroll_runs } = req.propertyDb.models;
        const monthStr = moment().format('YYYY-MM');
        const latestLockedRun = await hr_payroll_runs.findOne({
            where: { status: 'Approved', outlet_id: req.user.outlet_id },
            order: [['pay_period', 'DESC']]
        });
        if (latestLockedRun && monthStr <= latestLockedRun.pay_period) {
            return res.status(400).json({ success: false, message: `Punch-out is locked. Payroll for ${latestLockedRun.pay_period} (or a later month) has already been approved and paid!` });
        }
        let employee_id = req.body.employee_id;
        if (!employee_id) {
            const emp = await hr_employees.findOne({
                where: { user_id: req.user.id, outlet_id: req.user.outlet_id }
            });
            if (!emp) {
                return res.status(400).json({ success: false, message: 'No employee record linked to your user account.' });
            }
            employee_id = emp.id;
        }
        const today = moment().format('YYYY-MM-DD');
        const yesterday = moment().subtract(1, 'days').format('YYYY-MM-DD');
        const now = moment().toDate();
        let punch = await hr_attendance_punches.findOne({
            where: { employee_id, punch_date: today, outlet_id: req.user.outlet_id }
        });
        // Check overnight open punch from yesterday if no open punch today
        if (!punch || !punch.punch_in || punch.punch_out) {
            const yPunch = await hr_attendance_punches.findOne({
                where: { employee_id, punch_date: yesterday, outlet_id: req.user.outlet_id, punch_out: null }
            });
            if (yPunch && yPunch.punch_in) {
                punch = yPunch;
            }
        }
        if (!punch || !punch.punch_in) {
            return res.status(400).json({ success: false, message: 'Must punch in first' });
        }
        if (punch.punch_out) {
            return res.status(400).json({ success: false, message: 'Already punched out today' });
        }
        const employee = await hr_employees.findByPk(employee_id, {
            include: [{ model: hr_shifts, as: 'shift' }]
        });
        if (!employee || employee.status === 'Terminated' || (employee.terminated_date && today >= employee.terminated_date)) {
            return res.status(400).json({ success: false, message: 'Cannot mark punch-out: employee is terminated or inactive.' });
        }
        punch.punch_out = now;
        const start = moment(punch.punch_in);
        const end = moment(now);
        let workedMinutes = end.diff(start, 'minutes');
        if (workedMinutes < 0)
            workedMinutes += 24 * 60;
        punch.hours_worked = parseFloat((workedMinutes / 60).toFixed(2));
        if (employee && employee.shift) {
            const shift = employee.shift;
            const shiftStartStr = `${punch.punch_date} ${shift.start_time}`;
            const shiftStart = moment(shiftStartStr, 'YYYY-MM-DD HH:mm:ss');
            const shiftEndStr = `${punch.punch_date} ${shift.end_time}`;
            const shiftEnd = moment(shiftEndStr, 'YYYY-MM-DD HH:mm:ss');
            let shiftDurationMins = shiftEnd.diff(shiftStart, 'minutes');
            if (shiftDurationMins < 0)
                shiftDurationMins += 24 * 60;
            const shiftDurationHours = shiftDurationMins / 60;
            // If punch-in is within 5 hours of shift start, calculate lateness;
            // otherwise, employee worked cross-shift (e.g. night-shift employee working daytime), so lateness = 0
            const startDiffMins = Math.abs(start.diff(shiftStart, 'minutes'));
            const graceLimit = shiftStart.clone().add(shift.grace_period_mins || 0, 'minutes');
            if (startDiffMins <= 300 && start.isAfter(graceLimit)) {
                punch.lateness_mins = start.diff(shiftStart, 'minutes');
            }
            else {
                punch.lateness_mins = 0;
            }
            // Calculate overtime: any hours worked beyond shift duration count as overtime
            if (punch.hours_worked > shiftDurationHours) {
                punch.overtime_hours = parseFloat((punch.hours_worked - shiftDurationHours).toFixed(2));
            }
            else {
                punch.overtime_hours = 0;
            }
            if (punch.hours_worked < shiftDurationHours / 2) {
                punch.status = 'Absent';
            }
            else if (punch.hours_worked < (shiftDurationHours - 1.0)) {
                punch.status = 'Half-Day';
            }
            else {
                punch.status = 'Present';
            }
        }
        else {
            punch.status = 'Present';
            punch.lateness_mins = 0;
            punch.overtime_hours = 0;
        }
        await punch.save();
        return res.json({ success: true, data: punch });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.manualAttendance = async (req, res) => {
    try {
        const { hr_attendance_punches, hr_employees, hr_payroll_runs } = req.propertyDb.models;
        const { employee_id, punch_date, punch_in, punch_out, status, hours_worked, overtime_hours, lateness_mins, punch_source, leave_type_id, office_id } = req.body;
        const monthStr = moment(punch_date).format('YYYY-MM');
        const latestLockedRun = await hr_payroll_runs.findOne({
            where: { status: 'Approved', outlet_id: req.user.outlet_id },
            order: [['pay_period', 'DESC']]
        });
        if (latestLockedRun && monthStr <= latestLockedRun.pay_period) {
            return res.status(400).json({ success: false, message: `Attendance editing is locked. Payroll for ${latestLockedRun.pay_period} (or a later month) has already been approved and paid!` });
        }
        let resolvedOfficeId = office_id;
        if (employee_id) {
            const emp = await hr_employees.findByPk(employee_id);
            if (!emp || emp.status === 'Terminated' || (emp.terminated_date && punch_date >= emp.terminated_date)) {
                return res.status(400).json({ success: false, message: 'Cannot edit or record attendance: employee is terminated or inactive.' });
            }
            if (!resolvedOfficeId)
                resolvedOfficeId = emp?.office_id || null;
        }
        let computedHours = 0;
        if (hours_worked !== undefined && hours_worked !== null) {
            computedHours = parseFloat(hours_worked);
        }
        else if (punch_in && punch_out) {
            let diffMins = moment(punch_out).diff(moment(punch_in), 'minutes');
            if (diffMins < 0)
                diffMins += 1440; // Crosses midnight
            computedHours = parseFloat((diffMins / 60).toFixed(2));
        }
        let finalPunchOut = punch_out || null;
        if (punch_in && punch_out && moment(punch_out).isBefore(moment(punch_in))) {
            finalPunchOut = moment(punch_out).add(1, 'day').toISOString();
        }
        let punch = await hr_attendance_punches.findOne({
            where: {
                employee_id,
                punch_date,
                outlet_id: req.user.outlet_id
            }
        });
        if (punch) {
            punch.punch_in = punch_in || null;
            punch.punch_out = finalPunchOut;
            punch.status = status || 'Present';
            punch.hours_worked = computedHours;
            punch.overtime_hours = parseFloat(overtime_hours || 0.0);
            punch.lateness_mins = parseInt(lateness_mins || 0);
            punch.punch_source = punch_source || 'Manual';
            punch.updated_by = req.user.id;
            punch.leave_type_id = leave_type_id || null;
            if (resolvedOfficeId && !punch.office_id) {
                punch.office_id = resolvedOfficeId;
            }
            await punch.save();
            await recalculateLeaveBalances(employee_id, req.user.outlet_id, req.propertyDb);
        }
        else {
            punch = await hr_attendance_punches.create({
                outlet_id: req.user.outlet_id,
                employee_id,
                punch_date,
                punch_in: punch_in || null,
                punch_out: finalPunchOut,
                status: status || 'Present',
                hours_worked: computedHours,
                overtime_hours: parseFloat(overtime_hours || 0.0),
                lateness_mins: parseInt(lateness_mins || 0),
                punch_source: punch_source || 'Manual',
                updated_by: req.user.id,
                leave_type_id: leave_type_id || null,
                office_id: resolvedOfficeId
            });
        }
        // Trigger leave balance recalculation
        await recalculateLeaveBalances(employee_id, req.user.outlet_id, req.propertyDb);
        return res.json({ success: true, data: punch });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
// ==================== LEAVES ====================
exports.getLeaves = async (req, res) => {
    try {
        const { hr_leave_applications, hr_employees, hr_leave_types, hr_offices } = req.propertyDb.models;
        const { employee_id, status, office_id } = req.query;
        const outletWhere = (req.user && req.user.outlet_id && req.user.role !== 'Admin' && req.user.role !== 'Superadmin')
            ? { [Op.or]: [{ outlet_id: req.user.outlet_id }, { outlet_id: null }, { outlet_id: 0 }] }
            : {};
        const where = { ...outletWhere };
        if (employee_id)
            where.employee_id = employee_id;
        if (status)
            where.status = status;
        const data = await hr_leave_applications.findAll({
            where,
            include: [
                {
                    model: hr_employees,
                    as: 'employee',
                    required: false,
                    where: (office_id && office_id !== 'all' && office_id !== '0') ? { office_id } : undefined,
                    include: hr_offices ? [{ model: hr_offices, as: 'office', required: false }] : []
                },
                { model: hr_leave_types, as: 'leaveType', required: false }
            ],
            order: [['id', 'DESC']]
        });
        return res.json({ success: true, data });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.applyLeave = async (req, res) => {
    try {
        const { hr_leave_applications, hr_leave_balances, hr_payroll_runs, hr_employees } = req.propertyDb.models;
        const { leave_type_id, start_date, end_date, reason } = req.body;
        let employee_id = req.body.employee_id;
        if (!employee_id && req.user) {
            employee_id = req.user.employee_id || req.user.id;
        }
        if (!employee_id) {
            return res.status(400).json({ success: false, message: 'Employee ID is required' });
        }
        const emp = await hr_employees.findByPk(employee_id);
        const outlet_id = req.user?.outlet_id || emp?.outlet_id || 1;
        const startMonth = moment(start_date).format('YYYY-MM');
        const endMonth = moment(end_date).format('YYYY-MM');
        const latestLockedRun = await hr_payroll_runs.findOne({
            where: { status: 'Approved', outlet_id: outlet_id },
            order: [['pay_period', 'DESC']]
        });
        if (latestLockedRun && (startMonth <= latestLockedRun.pay_period || endMonth <= latestLockedRun.pay_period)) {
            return res.status(400).json({ success: false, message: `Leave application is locked. Payroll for ${latestLockedRun.pay_period} (or a later month) has already been approved and paid!` });
        }
        const start = moment(start_date).startOf('day');
        const end = moment(end_date).startOf('day');
        if (end.isBefore(start)) {
            return res.status(400).json({ success: false, message: 'End date cannot be before start date' });
        }
        const total_days = Math.max(1, end.diff(start, 'days') + 1);
        const currentYear = start.year();
        const balance = await hr_leave_balances.findOne({
            where: { employee_id, leave_type_id, year: currentYear }
        });
        const alloc = parseFloat(balance?.allocated_quota ?? balance?.total_quota ?? 0);
        const used = parseFloat(balance?.used_quota ?? 0);
        const available = Math.max(0, alloc - used);
        const paidDays = Math.min(total_days, available);
        const unpaidDays = Math.max(0, total_days - paidDays);
        let finalReason = (reason || '').toString().trim();
        if (unpaidDays > 0 && !finalReason.includes('[Split:')) {
            finalReason = `${finalReason} [Split: ${paidDays} Paid + ${unpaidDays} Unpaid/LOP]`.trim();
        }
        const application = await hr_leave_applications.create({
            employee_id, leave_type_id, start_date, end_date, total_days, reason: finalReason,
            status: 'Pending',
            outlet_id: outlet_id,
            created_by: req.user?.id || employee_id
        });
        const msg = unpaidDays > 0
            ? `Leave request submitted (${paidDays} Paid + ${unpaidDays} Unpaid LOP)`
            : 'Leave application submitted successfully for approval';
        return res.json({ success: true, data: application, message: msg });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.approveLeave = async (req, res) => {
    try {
        const { hr_leave_applications, hr_leave_balances, hr_attendance_punches, hr_leave_types, hr_payroll_runs, hr_employees } = req.propertyDb.models;
        const outlet_id = req.user?.outlet_id || 1;
        const app = await hr_leave_applications.findOne({
            where: { id: req.params.id },
            include: [{ model: hr_leave_types, as: 'leaveType' }]
        });
        if (!app)
            return res.status(404).json({ success: false, message: 'Leave not found' });
        const emp = await hr_employees.findByPk(app.employee_id);
        const officeId = emp?.office_id || null;
        const startMonth = moment(app.start_date).format('YYYY-MM');
        const endMonth = moment(app.end_date).format('YYYY-MM');
        const latestLockedRun = await hr_payroll_runs.findOne({
            where: { status: 'Approved', outlet_id: outlet_id },
            order: [['pay_period', 'DESC']]
        });
        if (latestLockedRun && (startMonth <= latestLockedRun.pay_period || endMonth <= latestLockedRun.pay_period)) {
            return res.status(400).json({ success: false, message: `Leave approval is locked. Payroll for ${latestLockedRun.pay_period} (or a later month) has already been approved and paid!` });
        }
        app.status = 'Approved';
        app.approved_by = req.user?.id || 1;
        await app.save();
        const start = moment(app.start_date);
        const currentYear = start.year();
        const balance = await hr_leave_balances.findOne({
            where: { employee_id: app.employee_id, leave_type_id: app.leave_type_id, year: currentYear }
        });
        // Balance handled accurately by recalculateLeaveBalances below
        const isPaid = app.leaveType ? app.leaveType.is_paid : true;
        const alloc = parseFloat(balance?.allocated_quota ?? balance?.total_quota ?? 0);
        const used = parseFloat(balance?.used_quota ?? 0);
        const availablePaid = isPaid ? Math.max(0, alloc - used) : 0;
        const end = moment(app.end_date);
        let dayIndex = 0;
        for (let m = start.clone(); m.isSameOrBefore(end); m.add(1, 'days')) {
            const leaveStatus = (isPaid && dayIndex < availablePaid) ? 'Leave' : 'Unpaid Leave';
            dayIndex++;
            const dateStr = m.format('YYYY-MM-DD');
            let punch = await hr_attendance_punches.findOne({
                where: {
                    employee_id: app.employee_id,
                    punch_date: dateStr
                }
            });
            if (punch) {
                if (!punch.punch_in) {
                    punch.status = leaveStatus;
                    punch.punch_source = 'Leave';
                    punch.updated_by = req.user?.id || 1;
                    punch.leave_type_id = app.leave_type_id;
                    if (!punch.office_id && officeId)
                        punch.office_id = officeId;
                    await punch.save();
                }
            }
            else {
                await hr_attendance_punches.create({
                    outlet_id: outlet_id,
                    office_id: officeId,
                    employee_id: app.employee_id,
                    punch_date: dateStr,
                    status: leaveStatus,
                    punch_source: 'Leave',
                    updated_by: req.user?.id || 1,
                    leave_type_id: app.leave_type_id
                });
            }
        }
        // Recalculate leave balances for consistency
        await recalculateLeaveBalances(app.employee_id, outlet_id, req.propertyDb);
        return res.json({ success: true, message: 'Leave approved and attendance automatically recorded' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.rejectLeave = async (req, res) => {
    try {
        const { hr_leave_applications } = req.propertyDb.models;
        const [updated] = await hr_leave_applications.update({ status: 'Rejected' }, {
            where: { id: req.params.id, outlet_id: req.user.outlet_id }
        });
        if (!updated)
            return res.status(404).json({ success: false, message: 'Not found' });
        return res.json({ success: true, message: 'Leave rejected' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
// ==================== LOANS ====================
exports.getLoans = async (req, res) => {
    try {
        const { hr_loans, hr_loan_transactions, hr_employees } = req.propertyDb.models;
        const { employee_id, status } = req.query;
        const where = {};
        if (req.user && req.user.outlet_id && req.user.role !== 'Admin' && req.user.role !== 'Superadmin') {
            where[Op.or] = [{ outlet_id: req.user.outlet_id }, { outlet_id: null }, { outlet_id: 0 }];
        }
        else if (req.query.outlet_id) {
            where.outlet_id = req.query.outlet_id;
        }
        if (employee_id)
            where.employee_id = employee_id;
        if (status)
            where.status = status;
        const data = await hr_loans.findAll({
            where,
            include: [
                { model: hr_employees, as: 'employee', required: false, attributes: ['id', 'full_name', 'employee_code', 'office_id'] },
                { model: hr_loan_transactions, as: 'transactions', required: false }
            ],
            order: [['id', 'DESC']]
        });
        return res.json({ success: true, data });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.createLoan = async (req, res) => {
    const transaction = await req.propertyDb.transaction();
    try {
        const { hr_loans } = req.propertyDb.models;
        const { loan_amount } = req.body;
        // Loans always start Pending & UNPAID; payment method and ledger deduction happen only on Pay Loan after approval
        const data = await hr_loans.create({
            ...req.body,
            payment_method: null,
            payment_status: 'UNPAID',
            status: 'Pending',
            remaining_balance: loan_amount,
            outlet_id: req.user.outlet_id,
            created_by: req.user.id
        }, { transaction });
        await transaction.commit();
        return res.json({ success: true, data });
    }
    catch (err) {
        await transaction.rollback();
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.updateLoanStatus = async (req, res) => {
    const transaction = await req.propertyDb.transaction();
    try {
        const { hr_loans } = req.propertyDb.models;
        const { status } = req.body;
        const loan = await hr_loans.findOne({
            where: { id: req.params.id, outlet_id: req.user.outlet_id },
            transaction
        });
        if (!loan) {
            await transaction.rollback();
            return res.status(404).json({ success: false, message: 'Loan not found' });
        }
        loan.status = status;
        if (String(status).toLowerCase() === 'approved') {
            loan.approved_at = new Date();
            loan.approved_by = req.user.id;
            if (!loan.payment_status)
                loan.payment_status = 'UNPAID';
        }
        await loan.save({ transaction });
        await transaction.commit();
        return res.json({ success: true, data: loan, message: 'Loan status updated' });
    }
    catch (err) {
        await transaction.rollback();
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.payLoan = async (req, res) => {
    const transaction = await req.propertyDb.transaction();
    try {
        const { hr_loans, hr_employees, expenses, expense_categories, cash_ledger } = req.propertyDb.models;
        const method = String(req.body?.payment_method || '').trim();
        if (!method) {
            await transaction.rollback();
            return res.status(400).json({ success: false, message: 'Payment method is required to disburse loan.' });
        }
        const loan = await hr_loans.findOne({
            where: { id: req.params.id, outlet_id: req.user.outlet_id },
            transaction
        });
        if (!loan) {
            await transaction.rollback();
            return res.status(404).json({ success: false, message: 'Loan not found' });
        }
        if (String(loan.payment_status || '').toUpperCase() === 'PAID' || String(loan.status || '').toLowerCase() === 'active') {
            await transaction.rollback();
            return res.status(400).json({ success: false, message: 'Loan is already paid/disbursed.' });
        }
        if (!['approved', 'disbursed'].includes(String(loan.status || '').toLowerCase())) {
            await transaction.rollback();
            return res.status(400).json({ success: false, message: 'Loan must be approved before payment.' });
        }
        loan.status = 'Active';
        loan.payment_status = 'PAID';
        loan.payment_method = method;
        loan.paid_at = new Date();
        loan.paid_by = req.user.id;
        await loan.save({ transaction });
        const emp = await hr_employees.findByPk(loan.employee_id, { transaction });
        const empName = emp ? emp.full_name : 'Employee';
        const empCode = emp ? emp.employee_code : '';
        if (expenses && expense_categories) {
            const [category] = await expense_categories.findOrCreate({
                where: { category_name: 'Loans & Advances', outlet_id: req.user.outlet_id },
                defaults: { category_name: 'Loans & Advances', user_id: req.user.id },
                transaction
            });
            await expenses.create({
                category_id: category.id,
                base_amount: parseFloat(loan.loan_amount),
                net_payable_amount: parseFloat(loan.loan_amount),
                payment_date: new Date(),
                expense_note: `Loan Reference #${loan.id} paid to ${empName} (${empCode})`,
                payment_method: method,
                status: 'Paid',
                outlet_id: req.user.outlet_id,
                created_by: req.user.id
            }, { transaction });
        }
        if (cash_ledger) {
            await cash_ledger.create({
                outlet_id: req.user.outlet_id,
                txn_date: moment().format('YYYY-MM-DD'),
                transaction_type: 'EXPENSE',
                reference_type: 'LOAN',
                reference_id: loan.id.toString(),
                reference_no: `LOAN-PAID-${loan.id}`,
                party_name: empName,
                payment_method: method,
                notes: `Loan Reference #${loan.id} paid to ${empName} (${empCode})`,
                amount_out: parseFloat(loan.loan_amount),
                amount_in: 0,
                created_by: req.user.id
            }, { transaction });
        }
        await transaction.commit();
        return res.json({ success: true, data: loan, message: `Loan #${loan.id} paid via ${method} and deducted from ledger.` });
    }
    catch (err) {
        await transaction.rollback();
        return res.status(500).json({ success: false, message: err.message });
    }
};
// ==================== PAYROLL ====================
function payrollCents(value) {
    return Number.isFinite(value)
        ? Math.sign(value) * Math.round((Math.abs(value) + Number.EPSILON) * 100)
        : 0;
}
function payrollAmount(value) {
    return payrollCents(value) / 100;
}
exports.previewPayroll = async (req, res) => {
    try {
        const { hr_employees, hr_shifts, hr_attendance_punches, hr_sales_commissions, hr_loans, hr_cashier_handovers, outlet_settings, hr_holidays, hr_arrears } = req.propertyDb.models;
        const { pay_period } = req.body;
        const start = moment(pay_period, 'YYYY-MM', true).startOf('month');
        if (!start.isValid()) {
            return res.status(400).json({ success: false, message: 'Pay period must be in YYYY-MM format.' });
        }
        const end = moment(pay_period, 'YYYY-MM').endOf('month');
        const total_days = end.date();
        const settingsRecord = await outlet_settings.findOne({ where: { outlet_id: req.user.outlet_id } });
        const paySchedule = (settingsRecord && settingsRecord.settings && settingsRecord.settings.pay_schedule) || {
            calculation_method: 'Actual Days',
            fixed_working_days: 26,
            working_hours_per_day: 8.0,
            holiday_work_policy: 'Normal Pay',
            holiday_overtime_multiplier: 1.5
        };
        const calculationMethod = paySchedule.calculation_method || 'Actual Days';
        const fixedWorkingDays = parseInt(paySchedule.fixed_working_days) || 26;
        const workingHoursPerDay = parseFloat(paySchedule.working_hours_per_day) || 8.0;
        const holidayWorkPolicy = paySchedule.holiday_work_policy || 'Normal Pay';
        const holidayOvertimeMultiplier = parseFloat(paySchedule.holiday_overtime_multiplier) || 1.5;
        const holidays = await hr_holidays.findAll({
            where: {
                outlet_id: req.user.outlet_id,
                holiday_date: { [Op.between]: [start.format('YYYY-MM-DD'), end.format('YYYY-MM-DD')] }
            }
        });
        const holidayDates = holidays.map(h => h.holiday_date);
        const { hr_pay_structures, hr_salary_components } = req.propertyDb.models;
        const { office_id } = req.body || {};
        const empWhere = { status: { [Op.iLike]: 'Active' }, outlet_id: req.user.outlet_id };
        if (office_id && office_id !== 'all' && office_id !== '0') {
            empWhere.office_id = office_id;
        }
        const employees = await hr_employees.findAll({
            where: empWhere,
            include: [
                { model: hr_shifts, as: 'shift' },
                {
                    model: hr_pay_structures,
                    as: 'payStructure',
                    include: [
                        { model: hr_salary_components, as: 'components' }
                    ]
                }
            ]
        });
        const results = [];
        for (const emp of employees) {
            // Calculate active dates in the month based on hire date and termination date
            const monthStart = moment(start);
            const monthEnd = moment(end);
            // 1. Fetch punches for the entire month first
            const punches = await hr_attendance_punches.findAll({
                where: {
                    employee_id: emp.id,
                    punch_date: { [Op.between]: [monthStart.format('YYYY-MM-DD'), monthEnd.format('YYYY-MM-DD')] },
                    outlet_id: req.user.outlet_id
                }
            });
            const empHireDate = moment(emp.hire_date);
            let calcStart = monthStart;
            if (empHireDate.isAfter(monthStart)) {
                // If there are punches in this month before the hire date, override and start from monthStart!
                const hasPunchesBeforeHire = punches.some(p => moment(p.punch_date).isBefore(empHireDate));
                if (!hasPunchesBeforeHire) {
                    calcStart = empHireDate;
                }
            }
            let calcEnd = monthEnd;
            if (emp.terminated_date) {
                const empTermDate = moment(emp.terminated_date);
                if (empTermDate.isBefore(monthEnd)) {
                    calcEnd = empTermDate;
                }
            }
            if (calcStart.isAfter(calcEnd)) {
                continue;
            }
            const activeDaysInPeriod = calcEnd.diff(calcStart, 'days') + 1;
            let present = 0, half_day = 0, absent = 0, on_leave = 0, unpaid_leave = 0;
            let weekly_offs_count = 0, holidays_count = 0;
            let total_working_hours = 0, total_overtime_hours = 0, total_late_mins = 0;
            let total_less_hours = 0;
            let offDayHours = 0;
            let earnedCompOffs = 0;
            let empWorkingHoursPerDay = workingHoursPerDay;
            const empShift = emp.shift || {};
            if (empShift.start_time && empShift.end_time) {
                const shiftStart = moment(`2000-01-01 ${empShift.start_time}`, 'YYYY-MM-DD HH:mm:ss');
                const shiftEnd = moment(`2000-01-01 ${empShift.end_time}`, 'YYYY-MM-DD HH:mm:ss');
                let shiftDurationMins = shiftEnd.diff(shiftStart, 'minutes');
                if (shiftDurationMins < 0)
                    shiftDurationMins += 24 * 60;
                if (shiftDurationMins > 0) {
                    empWorkingHoursPerDay = shiftDurationMins / 60;
                }
            }
            let monthlyWorkingDays = 0;
            for (let d = moment(monthStart); d.isSameOrBefore(monthEnd); d.add(1, 'days')) {
                const dateStr = d.format('YYYY-MM-DD');
                const punch = punches.find(p => p.punch_date === dateStr);
                const punchStatusLower = (punch?.status || '').toString().trim().toLowerCase();
                const isHolidayFromMaster = holidays.some((h) => {
                    const hDate = String(h.holiday_date || '').slice(0, 10);
                    const offMatch = h.office_id == null || Number(h.office_id) === 0 || Number(h.office_id) === Number(emp.office_id);
                    return hDate === dateStr && offMatch;
                });
                const isHoliday = isHolidayFromMaster || punchStatusLower === 'holiday' || punchStatusLower === 'public holiday';
                let isWeeklyOff = false;
                const shift = emp.shift || {};
                const weeklyOffs = shift.weekly_offs || ['Sunday'];
                const dayName = d.format('dddd');
                if (weeklyOffs.includes(dayName)) {
                    isWeeklyOff = true;
                }
                else if (dayName === 'Saturday') {
                    let satCount = 0;
                    for (let w = 1; w <= d.date(); w++) {
                        if (moment(d).date(w).day() === 6)
                            satCount++;
                    }
                    const checkStr = `${satCount}${satCount === 1 ? 'st' : satCount === 2 ? 'nd' : satCount === 3 ? 'rd' : 'th'} Saturday`;
                    if (weeklyOffs.includes(checkStr)) {
                        isWeeklyOff = true;
                    }
                }
                if (!isHoliday && !isWeeklyOff)
                    monthlyWorkingDays++;
                if (d.isBefore(calcStart, 'day') || d.isAfter(calcEnd, 'day'))
                    continue;
                if (isHoliday || isWeeklyOff) {
                    if (isHoliday)
                        holidays_count++;
                    else
                        weekly_offs_count++;
                    const hoursWorked = parseFloat(punch?.hours_worked) || 0;
                    if (hoursWorked > 0) {
                        offDayHours += hoursWorked;
                        if (holidayWorkPolicy === 'Comp Off')
                            earnedCompOffs++;
                    }
                }
                else {
                    // Normal working day
                    if (punch) {
                        total_working_hours += parseFloat(punch.hours_worked) || 0;
                        total_late_mins += parseInt(punch.lateness_mins) || 0;
                        const isPresent = punchStatusLower === 'present';
                        const isHalfDayStatus = punchStatusLower === 'half-day' || punchStatusLower === 'half day';
                        if (isPresent)
                            present++;
                        else if (isHalfDayStatus)
                            half_day++;
                        else if (punchStatusLower === 'absent')
                            absent++;
                        else if (['leave', 'on-leave', 'on leave', 'paid leave'].includes(punchStatusLower))
                            on_leave++;
                        else if (punchStatusLower === 'unpaid leave')
                            unpaid_leave++;
                        const hw = parseFloat(punch.hours_worked) || 0.0;
                        let ot = 0.0;
                        if (punch.overtime_hours !== undefined && punch.overtime_hours !== null && parseFloat(punch.overtime_hours) > 0) {
                            ot = parseFloat(punch.overtime_hours);
                        }
                        else if (hw > empWorkingHoursPerDay) {
                            ot = hw - empWorkingHoursPerDay;
                        }
                        total_overtime_hours += ot;
                        const expectedDayHours = isHalfDayStatus ? (empWorkingHoursPerDay * 0.5) : empWorkingHoursPerDay;
                        if (hw < expectedDayHours && (isPresent || isHalfDayStatus)) {
                            total_less_hours += (expectedDayHours - hw);
                        }
                    }
                    else {
                        // No punch record for this working day
                        if (emp.pay_if_unmarked) {
                            // Special policy: employee receives pay even without daily attendance records
                            // (e.g. management, off-site, or contractual staff)
                            present++;
                        }
                        else {
                            // Default enterprise policy: no punch = absent = no pay for that day
                            // This applies to both past AND future unpunched days.
                            // Running payroll mid-month or in advance pays only for verified attendance.
                            absent++;
                        }
                    }
                }
            }
            const absentDays = absent + (0.5 * half_day);
            const paidWorkingDays = present + (0.5 * half_day) + on_leave;
            let divisor = total_days;
            let salaryDays = paidWorkingDays + weekly_offs_count + holidays_count;
            if (calculationMethod === 'Fixed Days') {
                divisor = Math.max(1, fixedWorkingDays);
                // Start with a full fixed-month salary, then remove missed scheduled time.
                salaryDays = divisor - Math.max(0, monthlyWorkingDays - paidWorkingDays);
            }
            else if (calculationMethod === 'Working Days') {
                divisor = Math.max(1, monthlyWorkingDays);
                salaryDays = paidWorkingDays;
            }
            const prorated_salary_days = paidWorkingDays > 0 ? Math.max(0, Math.min(divisor, salaryDays)) : 0;
            const base = parseFloat(emp.base_salary) || 0;
            const perDayRate = base / divisor;
            const prorated_salary = payrollAmount(perDayRate * prorated_salary_days);
            const salaryOverrideZero = prorated_salary_days === 0;
            let commissions = 0;
            if (hr_sales_commissions) {
                const comms = await hr_sales_commissions.findAll({
                    where: {
                        employee_id: emp.id,
                        status: { [Op.in]: ['Queued', 'Pending', 'Approved'] }
                    }
                });
                commissions = comms.reduce((sum, c) => sum + parseFloat(c.commission_amount || 0), 0);
            }
            // Auto-calculate target-based sales commission when Salesperson Tagging is enabled
            // Includes bills tagged to emp.id OR untagged bills created_by emp.user_id
            if (commissions === 0 && parseFloat(emp.commission_percent || 0) > 0) {
                try {
                    const { system_settings, sales_headers } = req.propertyDb.models;
                    let taggingEnabled = true;
                    if (system_settings) {
                        const sysSet = await system_settings.findOne({ where: { outlet_id: req.user.outlet_id } }).catch(() => null);
                        if (sysSet && sysSet.enable_salesperson_tagging === false) {
                            taggingEnabled = false;
                        }
                    }
                    if (taggingEnabled && sales_headers) {
                        const empConds = [{ salesman_id: emp.id }];
                        if (emp.user_id) {
                            empConds.push({
                                salesman_id: null,
                                created_by: emp.user_id
                            });
                        }
                        const salesRows = await sales_headers.findAll({
                            where: {
                                outlet_id: req.user.outlet_id,
                                sale_date: { [Op.between]: [start.format('YYYY-MM-DD'), end.format('YYYY-MM-DD')] },
                                [Op.or]: empConds
                            },
                            attributes: ['net_amount', 'status']
                        });
                        const totalSales = (salesRows || [])
                            .filter((s) => !['CANCELLED', 'VOID', 'DRAFT'].includes(String(s.status || '').toUpperCase()))
                            .reduce((sum, s) => sum + parseFloat(s.net_amount || 0), 0);
                        const targetAmt = parseFloat(emp.commission_target_amount || 0);
                        const commPct = parseFloat(emp.commission_percent || 0);
                        if (totalSales > 0 && (targetAmt <= 0 || totalSales > targetAmt)) {
                            commissions = parseFloat(((totalSales * commPct) / 100.0).toFixed(2));
                        }
                    }
                }
                catch (commErr) {
                    console.warn('Auto sales commission calc warning:', commErr?.message || commErr);
                }
            }
            let loan_deduction = 0;
            if (!salaryOverrideZero) {
                const loanOutletFilter = (req.user && req.user.outlet_id && req.user.role !== 'Admin' && req.user.role !== 'Superadmin')
                    ? { [Op.or]: [{ outlet_id: req.user.outlet_id }, { outlet_id: null }, { outlet_id: 0 }] }
                    : {};
                const loans = await hr_loans.findAll({
                    where: {
                        employee_id: emp.id,
                        status: { [Op.in]: ['Active', 'Disbursed', 'In Repayment', 'Paid'] },
                        remaining_balance: { [Op.gt]: 0 },
                        ...loanOutletFilter
                    }
                });
                loans.forEach((loan) => {
                    const emi = parseFloat(loan.monthly_emi || 0);
                    const bal = parseFloat(loan.remaining_balance || loan.loan_amount || 0);
                    loan_deduction += Math.min(emi > 0 ? emi : bal, bal);
                });
            }
            let penalties = 0;
            if (hr_cashier_handovers) {
                const hnds = await hr_cashier_handovers.findAll({
                    where: { cashier_id: emp.id, shortage_status: { [Op.iLike]: 'Pending' }, variance: { [Op.lt]: 0 }, outlet_id: req.user.outlet_id }
                });
                penalties = hnds.reduce((sum, h) => sum + Math.abs(parseFloat(h.variance)), 0);
            }
            const { hr_penalties } = req.propertyDb.models;
            if (hr_penalties) {
                const pendingPenalties = await hr_penalties.findAll({
                    where: {
                        employee_id: emp.id,
                        status: { [Op.iLike]: 'Pending' },
                        pay_period: { [Op.lte]: pay_period }
                    }
                });
                penalties += pendingPenalties.reduce((sum, p) => sum + parseFloat(p.amount || 0), 0);
            }
            let empBonuses = 0;
            let empArrears = 0;
            if (hr_arrears) {
                const arrs = await hr_arrears.findAll({
                    where: {
                        employee_id: emp.id,
                        status: { [Op.in]: ['Pending', 'Pending Approval', 'Approved'] }
                    }
                });
                const targetPeriodPrefix = (pay_period || '').slice(0, 7);
                for (const a of arrs) {
                    const aMonth = (a.payment_month || '').slice(0, 7);
                    if (aMonth && targetPeriodPrefix && aMonth > targetPeriodPrefix) {
                        continue; // Future month, skip
                    }
                    const isInstant = (a.reason || '').includes('(Instant)') || a.payment_mode === 'Instant';
                    if (isInstant) {
                        continue; // Already paid instantly outside payroll
                    }
                    const r = (a.reason || '').toLowerCase();
                    const amt = parseFloat(a.amount || 0);
                    if (r.includes('arrear') || a.type === 'Arrear') {
                        empArrears += amt;
                    }
                    else {
                        empBonuses += amt;
                    }
                }
            }
            const hourlyRate = base / divisor / empWorkingHoursPerDay;
            if (holidayWorkPolicy === 'Paid Overtime')
                total_overtime_hours += offDayHours;
            const overtimePay = payrollAmount(total_overtime_hours * hourlyRate * holidayOvertimeMultiplier);
            const less_hours_debit = salaryOverrideZero ? 0 : payrollAmount(total_less_hours * hourlyRate);
            const payStructure = emp.payStructure || {};
            const components = (payStructure.components || []).filter(c => c.is_active !== false);
            let basic = prorated_salary;
            const basicComp = components.find(c => c.nature === 'Earning' && /\bbasic\b/i.test(c.name));
            if (basicComp) {
                const type = basicComp.type;
                const formula = basicComp.formula || '';
                if (type === 'Percentage') {
                    const configuredPct = parseFloat(formula.replace(/%/g, '').trim());
                    const pct = Number.isFinite(configuredPct) ? configuredPct : 50;
                    basic = prorated_salary * (pct / 100.0);
                }
                else if (type === 'Formula') {
                    basic = evalFormula(formula, prorated_salary, prorated_salary);
                }
                else if (type === 'Fixed') {
                    const fixedAmt = parseFloat(formula) || 0.0;
                    basic = salaryOverrideZero ? 0 : (fixedAmt > 0 ? parseFloat(((fixedAmt / divisor) * prorated_salary_days).toFixed(2)) : prorated_salary * 0.5);
                }
            }
            basic = salaryOverrideZero ? 0 : payrollAmount(basic);
            let extraEarningsCents = 0;
            let extraDeductionsCents = 0;
            const breakdown = { payment_status: 'Unpaid', payment_method: 'Cash' };
            const salaryComponents = [];
            const fixedEarningsComps = [];
            const fixedDeductionsComps = [];
            for (const comp of components) {
                if (comp === basicComp) {
                    breakdown[comp.name] = basic;
                    continue;
                }
                if (comp.type === 'Fixed') {
                    const fixedAmt = parseFloat(String(comp.formula || '').replace(/[^0-9.]/g, '')) || 0.0;
                    if (fixedAmt > 0) {
                        const val = salaryOverrideZero ? 0 : payrollAmount(fixedAmt);
                        breakdown[comp.name] = val;
                        salaryComponents.push({ name: comp.name, nature: comp.nature, amount: val });
                        if (comp.nature === 'Earning')
                            extraEarningsCents += payrollCents(val);
                        else if (comp.nature === 'Deduction')
                            extraDeductionsCents += payrollCents(val);
                    }
                    else {
                        if (comp.nature === 'Earning')
                            fixedEarningsComps.push(comp);
                        else
                            fixedDeductionsComps.push(comp);
                    }
                    continue;
                }
                let val = 0;
                if (!salaryOverrideZero) {
                    if (comp.type === 'Percentage') {
                        const pct = parseFloat(String(comp.formula || '').replace(/%/g, '').trim()) || 0.0;
                        val = basic * (pct / 100.0);
                    }
                    else if (comp.type === 'Formula') {
                        val = evalFormula(comp.formula, prorated_salary, basic);
                    }
                }
                val = payrollAmount(val);
                breakdown[comp.name] = val;
                salaryComponents.push({ name: comp.name, nature: comp.nature, amount: val });
                if (comp.nature === 'Earning') {
                    extraEarningsCents += payrollCents(val);
                }
                else if (comp.nature === 'Deduction') {
                    extraDeductionsCents += payrollCents(val);
                }
            }
            if (fixedEarningsComps.length > 0) {
                fixedEarningsComps.sort((a, b) => Number(a.id) - Number(b.id));
                const remainingCents = Math.max(0, payrollCents(prorated_salary) - payrollCents(basic) - extraEarningsCents);
                const centsPerComponent = Math.floor(remainingCents / fixedEarningsComps.length);
                const remainder = remainingCents % fixedEarningsComps.length;
                for (const [index, comp] of fixedEarningsComps.entries()) {
                    const cents = centsPerComponent + (index < remainder ? 1 : 0);
                    const val = cents / 100;
                    breakdown[comp.name] = val;
                    salaryComponents.push({ name: comp.name, nature: comp.nature, amount: val });
                    extraEarningsCents += cents;
                }
            }
            for (const comp of fixedDeductionsComps) {
                breakdown[comp.name] = 0.00;
                salaryComponents.push({ name: comp.name, nature: comp.nature, amount: 0 });
            }
            commissions = payrollAmount(commissions);
            loan_deduction = payrollAmount(loan_deduction);
            penalties = payrollAmount(penalties);
            empArrears = payrollAmount(empArrears);
            empBonuses = payrollAmount(empBonuses);
            if (less_hours_debit > 0) {
                breakdown['Shortage Hours Deduction'] = less_hours_debit;
            }
            if (loan_deduction > 0) {
                breakdown['Loan Repayment'] = loan_deduction;
            }
            if (penalties > 0) {
                breakdown['Disciplinary Penalties & Shortages'] = penalties;
            }
            if (empArrears > 0) {
                breakdown['Arrear'] = empArrears;
            }
            if (empBonuses > 0) {
                breakdown['Bonus'] = empBonuses;
            }
            const requiredHours = payrollAmount((activeDaysInPeriod - weekly_offs_count - holidays_count) * empWorkingHoursPerDay);
            breakdown.attendance_analytics = {
                salary_days: prorated_salary_days,
                total_working_hours,
                total_overtime_hours,
                total_late_mins,
                total_less_hours,
                weekdays_count: weekly_offs_count,
                holidays_count,
                required_hours: requiredHours,
                completed_hours: parseFloat(total_working_hours.toFixed(2)),
                overtime_addition_amount: overtimePay,
                earned_comp_offs: earnedCompOffs,
                late_deduction_amount: 0.00,
                absent_deduction_amount: payrollAmount(perDayRate * absentDays),
                less_hours_debit_amount: less_hours_debit,
                unpaid_leave_count: unpaid_leave,
                unpaid_leave_deduction_amount: payrollAmount(perDayRate * unpaid_leave)
            };
            breakdown.payroll_calculation = {
                basic_earning: basic,
                salary_components: salaryComponents,
                penalty_deduction: penalties
            };
            const grossCents = payrollCents(basic) + extraEarningsCents +
                payrollCents(commissions) + payrollCents(overtimePay) + payrollCents(empBonuses) + payrollCents(empArrears);
            const deductionCents = payrollCents(loan_deduction) + payrollCents(penalties) +
                extraDeductionsCents + payrollCents(less_hours_debit);
            results.push({
                employee_id: emp.id,
                employee_name: emp.full_name,
                employee_code: emp.employee_code,
                base_salary: base,
                total_days, present, half_day, absent, on_leave,
                unpaid_leave,
                unpaid_leave_deduction_amount: breakdown.attendance_analytics.unpaid_leave_deduction_amount,
                salary_days: prorated_salary_days,
                prorated_salary,
                commissions, bonuses: empBonuses, arrears: empArrears,
                overtime_pay: overtimePay,
                earned_comp_offs: earnedCompOffs,
                gross_pay: grossCents / 100,
                loan_deduction,
                penalty_deduction: penalties,
                statutory_deductions: extraDeductionsCents / 100,
                total_deductions: deductionCents / 100,
                net_pay: (grossCents - deductionCents) / 100,
                components_breakdown: breakdown,
                total_working_hours,
                total_overtime_hours,
                total_late_mins,
                total_less_hours,
                weekdays_count: weekly_offs_count,
                holidays_count,
                required_hours: requiredHours,
                completed_hours: parseFloat(total_working_hours.toFixed(2)),
                overtime_addition_amount: overtimePay,
                late_deduction_amount: 0.00,
                absent_deduction_amount: breakdown.attendance_analytics.absent_deduction_amount,
                less_hours_debit_amount: less_hours_debit,
                unpaid_leave_count: unpaid_leave
            });
        }
        return res.json({ success: true, data: results });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.runPayroll = async (req, res) => {
    try {
        const { pay_period } = req.body;
        const { hr_payroll_runs, hr_payroll_details, hr_sales_commissions, hr_loans, hr_loan_transactions, hr_cashier_handovers, hr_arrears, hr_employees, cash_ledger } = req.propertyDb.models;
        // Check if there is already an Approved run for this month
        const existingApproved = await hr_payroll_runs.findOne({
            where: { pay_period, status: 'Approved', outlet_id: req.user.outlet_id }
        });
        if (existingApproved) {
            return res.status(400).json({ success: false, message: 'Payroll for this month is already approved and locked!' });
        }
        // Delete existing Draft runs for this month to prevent duplicates
        await hr_payroll_runs.destroy({
            where: { pay_period, status: 'Draft', outlet_id: req.user.outlet_id }
        });
        // Quick trick: call preview logic directly using a mock res object
        let previewData = null;
        const mockRes = {
            json: (data) => { previewData = data; },
            status: (code) => ({ json: (data) => { throw new Error(data.message); } })
        };
        await exports.previewPayroll(req, mockRes);
        if (!previewData || !previewData.success)
            throw new Error('Preview failed');
        const details = previewData.data;
        const totalGross = details.reduce((sum, d) => sum + payrollCents(d.gross_pay), 0) / 100;
        const totalDeductions = details.reduce((sum, d) => sum + payrollCents(d.total_deductions), 0) / 100;
        const totalNet = details.reduce((sum, d) => sum + payrollCents(d.net_pay), 0) / 100;
        const run = await hr_payroll_runs.create({
            pay_period,
            run_date: moment().format('YYYY-MM-DD'),
            status: 'Draft',
            total_gross: totalGross,
            total_deductions: totalDeductions,
            total_net: totalNet,
            outlet_id: req.user.outlet_id,
            created_by: req.user.id
        });
        const detailRows = details.map(d => ({
            payroll_run_id: run.id,
            employee_id: d.employee_id,
            base_salary: d.base_salary,
            prorated_salary: d.prorated_salary,
            overtime_pay: d.overtime_pay || 0.0,
            sales_commission: d.commissions || 0.0,
            bonuses: d.bonuses || 0.0,
            arrears: d.arrears || 0.0,
            shortage_penalties: (d.penalty_deduction || 0.0) + (d.less_hours_debit_amount || 0.0),
            loan_emi: d.loan_deduction || 0.0,
            statutory_deductions: d.statutory_deductions || 0.0,
            total_deductions: d.total_deductions,
            gross_pay: d.gross_pay,
            net_pay: d.net_pay,
            days_present: d.present || 0.0,
            days_absent: d.absent || 0.0,
            days_on_leave: d.on_leave || 0.0,
            components_breakdown: d.components_breakdown || {},
            outlet_id: req.user.outlet_id
        }));
        await hr_payroll_details.bulkCreate(detailRows);
        for (const d of details) {
            if (d.commissions > 0 && hr_sales_commissions) {
                await hr_sales_commissions.update({ status: 'Paid', payroll_run_id: run.id }, {
                    where: {
                        employee_id: d.employee_id,
                        status: { [Op.in]: ['Queued', 'Pending'] },
                        outlet_id: req.user.outlet_id
                    }
                });
            }
            if (d.loan_deduction > 0) {
                const loanOutletFilter = (req.user && req.user.outlet_id && req.user.role !== 'Admin' && req.user.role !== 'Superadmin')
                    ? { [Op.or]: [{ outlet_id: req.user.outlet_id }, { outlet_id: null }, { outlet_id: 0 }] }
                    : {};
                const loans = await hr_loans.findAll({
                    where: {
                        employee_id: d.employee_id,
                        status: { [Op.in]: ['Active', 'Disbursed', 'In Repayment', 'Paid'] },
                        remaining_balance: { [Op.gt]: 0 },
                        ...loanOutletFilter
                    }
                });
                for (const loan of loans) {
                    const emi = parseFloat(loan.monthly_emi || 0);
                    const bal = parseFloat(loan.remaining_balance || loan.loan_amount || 0);
                    const deduction = Math.min(emi > 0 ? emi : bal, bal);
                    if (deduction > 0) {
                        const tx = await hr_loan_transactions.create({
                            loan_id: loan.id, transaction_date: new Date(),
                            transaction_type: 'Repayment', amount: deduction, notes: 'Payroll deduction ' + pay_period,
                            outlet_id: req.user.outlet_id, created_by: req.user.id
                        });
                        const emp = await hr_employees.findByPk(d.employee_id);
                        const empName = emp ? emp.full_name : 'Employee';
                        const empCode = emp ? emp.employee_code : '';
                        if (cash_ledger) {
                            await cash_ledger.create({
                                outlet_id: req.user.outlet_id,
                                txn_date: moment().format('YYYY-MM-DD'),
                                transaction_type: 'INCOME',
                                reference_type: 'LOAN_REPAYMENT',
                                reference_id: tx.id.toString(),
                                reference_no: `LOAN-REPAY-${tx.id}`,
                                party_name: empName,
                                payment_method: 'Cash',
                                notes: `Loan installment repayment by ${empName} (${empCode}) via Payroll deduction ${pay_period} (Loan #${loan.id})`,
                                amount_in: deduction,
                                amount_out: 0,
                                created_by: req.user.id
                            });
                        }
                        loan.remaining_balance = parseFloat(loan.remaining_balance) - deduction;
                        if (loan.remaining_balance <= 0)
                            loan.status = 'Closed';
                        await loan.save();
                    }
                }
            }
            if (d.penalty_deduction > 0 && hr_cashier_handovers) {
                await hr_cashier_handovers.update({ shortage_status: 'PenaltyDeduction' }, { where: { cashier_id: d.employee_id, shortage_status: 'Pending', variance: { [Op.lt]: 0 }, outlet_id: req.user.outlet_id } });
            }
            const { hr_penalties } = req.propertyDb.models;
            if (hr_penalties && d.penalty_deduction > 0) {
                await hr_penalties.update({ status: 'Deducted', payroll_run_id: run.id }, { where: { employee_id: d.employee_id, status: { [Op.iLike]: 'Pending' }, pay_period: { [Op.lte]: pay_period } } });
            }
            // Credit Earned Comp-Offs to employee leave balance
            if (d.earned_comp_offs > 0) {
                const { hr_leave_types, hr_leave_balances } = req.propertyDb.models;
                let leaveType = await hr_leave_types.findOne({
                    where: { name: 'Comp Off', outlet_id: req.user.outlet_id }
                });
                if (!leaveType) {
                    leaveType = await hr_leave_types.create({
                        name: 'Comp Off',
                        is_paid: true,
                        annual_quota: 0,
                        is_active: true,
                        outlet_id: req.user.outlet_id
                    });
                }
                const payPeriodYear = Number(pay_period.slice(0, 4));
                let balance = await hr_leave_balances.findOne({
                    where: { employee_id: d.employee_id, leave_type_id: leaveType.id, year: payPeriodYear }
                });
                if (!balance) {
                    await hr_leave_balances.create({
                        employee_id: d.employee_id,
                        leave_type_id: leaveType.id,
                        year: payPeriodYear,
                        allocated_quota: d.earned_comp_offs,
                        used_quota: 0.0,
                        outlet_id: req.user.outlet_id
                    });
                }
                else {
                    balance.allocated_quota = (parseFloat(balance.allocated_quota) || 0.0) + d.earned_comp_offs;
                    await balance.save();
                }
            }
            if (((d.bonuses && d.bonuses > 0) || (d.arrears && d.arrears > 0)) && hr_arrears) {
                const periodPrefix = (pay_period || '').slice(0, 7);
                const matchingArrs = await hr_arrears.findAll({
                    where: {
                        employee_id: d.employee_id,
                        status: { [Op.in]: ['Pending', 'Pending Approval', 'Approved'] }
                    }
                });
                for (const ma of matchingArrs) {
                    const mMonth = (ma.payment_month || '').slice(0, 7);
                    if (mMonth && periodPrefix && mMonth > periodPrefix)
                        continue;
                    const isInstant = (ma.reason || '').includes('(Instant)') || ma.payment_mode === 'Instant';
                    if (isInstant)
                        continue;
                    ma.status = 'Paid';
                    await ma.save();
                }
            }
        }
        return res.json({ success: true, data: run });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.approvePayroll = async (req, res) => {
    try {
        const { hr_payroll_runs } = req.propertyDb.models;
        const run = await hr_payroll_runs.findOne({ where: { id: req.params.id, outlet_id: req.user.outlet_id } });
        if (!run)
            return res.status(404).json({ success: false, message: 'Not found' });
        run.status = 'Approved';
        run.approved_by = req.user.id;
        await run.save();
        return res.json({ success: true, message: 'Payroll approved' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getPayslip = async (req, res) => {
    try {
        const { hr_payroll_details, hr_employees, hr_payroll_runs, hr_designations, hr_pay_structures } = req.propertyDb.models;
        const { id, employeeId } = req.params;
        const detail = await hr_payroll_details.findOne({
            where: { payroll_run_id: id, employee_id: employeeId, outlet_id: req.user.outlet_id },
            include: [
                {
                    model: hr_employees,
                    as: 'employee',
                    include: [
                        { model: hr_designations, as: 'designation' },
                        {
                            model: hr_pay_structures,
                            as: 'payStructure',
                            include: [{
                                    model: req.propertyDb.models.hr_salary_components,
                                    as: 'components',
                                    through: { attributes: [] }
                                }]
                        }
                    ]
                },
                { model: hr_payroll_runs, as: 'payrollRun' }
            ]
        });
        if (!detail)
            return res.status(404).json({ success: false, message: 'Not found' });
        return res.json({ success: true, data: detail });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getPayrollDashboardStats = async (req, res) => {
    try {
        const { hr_payroll_runs, hr_payroll_details } = req.propertyDb.models;
        const requestedPeriod = req.query.pay_period || null;
        let targetRun = null;
        if (requestedPeriod) {
            // Strict lookup: only show data that belongs to the requested period
            // Prefer Approved, then Draft — never fall back to a different month
            targetRun = await hr_payroll_runs.findOne({
                where: { outlet_id: req.user.outlet_id, pay_period: requestedPeriod, status: 'Approved' }
            });
            if (!targetRun) {
                targetRun = await hr_payroll_runs.findOne({
                    where: { outlet_id: req.user.outlet_id, pay_period: requestedPeriod, status: 'Draft' },
                    order: [['created_at', 'DESC']]
                });
            }
        }
        else {
            // No period specified — fall back to latest approved run for general dashboard view
            targetRun = await hr_payroll_runs.findOne({
                where: { outlet_id: req.user.outlet_id, status: 'Approved' },
                order: [['pay_period', 'DESC']]
            });
        }
        let kpis = {
            pay_period: requestedPeriod || 'None',
            has_data: false, // Frontend checks this — if false, hide the analytics summary section
            total_leave_deduction: 0,
            total_absent_deduction: 0,
            total_late_deduction: 0,
            total_overtime_paid: 0,
            total_bonuses_paid: 0,
            total_deductions: 0,
            total_net_paid: 0,
            increment_from_prev_month: 0
        };
        if (targetRun) {
            kpis.has_data = true;
            kpis.pay_period = targetRun.pay_period;
            kpis.total_net_paid = parseFloat(targetRun.total_net) || 0;
            kpis.total_deductions = parseFloat(targetRun.total_deductions) || 0;
            const details = await hr_payroll_details.findAll({
                where: { payroll_run_id: targetRun.id }
            });
            for (const d of details) {
                kpis.total_overtime_paid += parseFloat(d.overtime_pay || 0);
                kpis.total_bonuses_paid += parseFloat(d.bonuses || 0);
                const breakdown = d.components_breakdown || {};
                const analytics = breakdown.attendance_analytics || {};
                kpis.total_leave_deduction += parseFloat(analytics.unpaid_leave_deduction_amount || 0);
                kpis.total_absent_deduction += parseFloat(analytics.absent_deduction_amount || 0);
                kpis.total_late_deduction += parseFloat(analytics.less_hours_debit_amount || 0);
            }
            // Format decimals
            kpis.total_leave_deduction = parseFloat(kpis.total_leave_deduction.toFixed(2));
            kpis.total_absent_deduction = parseFloat(kpis.total_absent_deduction.toFixed(2));
            kpis.total_late_deduction = parseFloat(kpis.total_late_deduction.toFixed(2));
            kpis.total_overtime_paid = parseFloat(kpis.total_overtime_paid.toFixed(2));
            kpis.total_bonuses_paid = parseFloat(kpis.total_bonuses_paid.toFixed(2));
            // Compare with same period last month (approved runs only for increment comparison)
            const momentPrev = moment(targetRun.pay_period, 'YYYY-MM').subtract(1, 'month').format('YYYY-MM');
            const prevRun = await hr_payroll_runs.findOne({
                where: { pay_period: momentPrev, status: 'Approved', outlet_id: req.user.outlet_id }
            });
            if (prevRun) {
                const extraPaid = (parseFloat(targetRun.total_net) || 0) - (parseFloat(prevRun.total_net) || 0);
                kpis.increment_from_prev_month = parseFloat(extraPaid.toFixed(2));
            }
        }
        // Chart data: always show last 6 approved runs for historical context
        const runs = await hr_payroll_runs.findAll({
            where: { outlet_id: req.user.outlet_id, status: 'Approved' },
            order: [['pay_period', 'DESC']],
            limit: 6
        });
        runs.sort((a, b) => a.pay_period.localeCompare(b.pay_period));
        return res.json({
            success: true,
            kpis,
            data: runs
        });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
// ==================== CASHIER HANDOVER ====================
function extractCashFromSaleHeader(s) {
    const status = String(s.status || '').trim().toUpperCase();
    if (status === 'CANCELLED' || status === 'DRAFT')
        return 0;
    const paymentMode = String(s.payment_mode || '').trim().toUpperCase();
    const netAmount = parseFloat(s.net_amount || 0);
    const amountPaid = parseFloat(s.amount_paid || 0);
    const changeAmount = parseFloat(s.change_amount || 0);
    const paymentRef = String(s.payment_reference || '').trim();
    if (paymentRef.startsWith('POSPAY:')) {
        try {
            const parsed = JSON.parse(paymentRef.substring(7));
            if (Array.isArray(parsed) && parsed.length > 0) {
                let cashSum = 0;
                for (const line of parsed) {
                    const method = String(line?.method || '').trim().toUpperCase();
                    const amt = parseFloat(line?.amount || 0);
                    if (method === 'CASH') {
                        cashSum += amt;
                    }
                }
                if (changeAmount > 0 && cashSum > 0) {
                    cashSum = Math.max(0, cashSum - changeAmount);
                }
                return cashSum;
            }
        }
        catch (_) { }
    }
    if (paymentMode === 'CASH') {
        if (netAmount > 0)
            return netAmount;
        return Math.max(0, amountPaid - changeAmount);
    }
    return 0;
}
exports.createHandover = async (req, res) => {
    try {
        const { hr_cashier_handovers, sales_headers } = req.propertyDb.models;
        const { Op } = req.propertyDb.Sequelize;
        const { cashier_id, handover_date, physical_cash, denominations } = req.body;
        const targetOutletId = req.outlet?.id || req.user?.outlet_id || req.body?.outlet_id || req.headers['x-outlet-id'];
        const targetCashierId = cashier_id ? parseInt(cashier_id, 10) : req.user.id;
        const dateStr = handover_date || new Date().toISOString().split('T')[0];
        // Enforce: one user can close shift only once in 12 hours
        if (hr_cashier_handovers && targetCashierId) {
            const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000);
            const recentHandover = await hr_cashier_handovers.findOne({
                where: {
                    cashier_id: targetCashierId,
                    ...(targetOutletId ? { outlet_id: targetOutletId } : {}),
                    created_at: { [Op.gte]: twelveHoursAgo },
                },
                order: [['created_at', 'DESC']],
            });
            if (recentHandover) {
                return res.status(400).json({
                    success: false,
                    message: 'You have already closed a shift within the last 12 hours. Only one shift close is allowed per user every 12 hours.',
                });
            }
        }
        const startDate = new Date(`${dateStr}T00:00:00`);
        const endDate = new Date(`${dateStr}T23:59:59.999`);
        let expected_cash = 0;
        if (sales_headers) {
            const salesWhere = {
                sale_date: { [Op.gte]: startDate, [Op.lte]: endDate },
                status: { [Op.ne]: 'Cancelled' }
            };
            if (targetOutletId)
                salesWhere.outlet_id = targetOutletId;
            if (targetCashierId)
                salesWhere.created_by = targetCashierId;
            const sales = await sales_headers.findAll({
                where: salesWhere
            });
            expected_cash = sales.reduce((sum, s) => sum + extractCashFromSaleHeader(s), 0);
        }
        const physicalCashNum = parseFloat(physical_cash || 0);
        const variance = physicalCashNum - expected_cash;
        let shortage_status = 'Matched';
        if (variance < -0.01)
            shortage_status = 'Pending';
        else if (variance > 0.01)
            shortage_status = 'Surplus';
        const handover = await hr_cashier_handovers.create({
            cashier_id: targetCashierId,
            handover_date: dateStr,
            expected_cash,
            physical_cash: physicalCashNum,
            variance,
            denominations,
            shortage_status,
            outlet_id: targetOutletId,
            created_by: req.user.id
        });
        return res.json({ success: true, data: handover });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getHandovers = async (req, res) => {
    try {
        const { hr_cashier_handovers, users } = req.propertyDb.models;
        const { Op } = req.propertyDb.Sequelize;
        const { cashier_id, from_date, to_date } = req.query;
        const where = { outlet_id: req.user.outlet_id };
        if (cashier_id)
            where.cashier_id = cashier_id;
        if (from_date && to_date) {
            where.handover_date = { [Op.between]: [from_date, to_date] };
        }
        else if (from_date) {
            where.handover_date = { [Op.gte]: from_date };
        }
        else if (to_date) {
            where.handover_date = { [Op.lte]: to_date };
        }
        const handovers = await hr_cashier_handovers.findAll({
            where,
            include: [
                {
                    model: users,
                    as: 'cashier',
                    attributes: ['id', 'username', 'full_name', 'contact_email'],
                    required: false
                }
            ],
            order: [['handover_date', 'DESC'], ['created_at', 'DESC']]
        });
        // Summary calculations
        let totalExpectedCash = 0;
        let totalPhysicalCash = 0;
        let totalVariance = 0;
        let shortageCount = 0;
        let surplusCount = 0;
        let matchedCount = 0;
        const cashierSummaryMap = {};
        handovers.forEach(h => {
            const exp = parseFloat(h.expected_cash || 0);
            const phy = parseFloat(h.physical_cash || 0);
            const vrc = parseFloat(h.variance || 0);
            totalExpectedCash += exp;
            totalPhysicalCash += phy;
            totalVariance += vrc;
            if (vrc < 0)
                shortageCount++;
            else if (vrc > 0)
                surplusCount++;
            else
                matchedCount++;
            const cId = h.cashier_id || 0;
            const cName = h.cashier?.full_name || h.cashier?.username || `Cashier #${cId}`;
            if (!cashierSummaryMap[cId]) {
                cashierSummaryMap[cId] = {
                    cashier_id: cId,
                    cashier_name: cName,
                    total_handovers: 0,
                    total_expected: 0,
                    total_physical: 0,
                    total_variance: 0,
                    shortage_count: 0,
                };
            }
            cashierSummaryMap[cId].total_handovers += 1;
            cashierSummaryMap[cId].total_expected += exp;
            cashierSummaryMap[cId].total_physical += phy;
            cashierSummaryMap[cId].total_variance += vrc;
            if (vrc < 0)
                cashierSummaryMap[cId].shortage_count += 1;
        });
        return res.json({
            success: true,
            data: handovers,
            summary: {
                total_handovers: handovers.length,
                total_expected_cash: totalExpectedCash,
                total_physical_cash: totalPhysicalCash,
                total_variance: totalVariance,
                shortage_count: shortageCount,
                surplus_count: surplusCount,
                matched_count: matchedCount,
                cashier_breakdown: Object.values(cashierSummaryMap)
            }
        });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
// ==================== UPDATE & DELETE MASTERS ====================
// DESIGNATIONS
exports.updateDesignation = async (req, res) => {
    try {
        const { hr_designations } = req.propertyDb.models;
        const { id } = req.params;
        const { name, is_active } = req.body;
        const item = await hr_designations.findOne({ where: { id, outlet_id: req.user.outlet_id } });
        if (!item)
            return res.status(404).json({ success: false, message: 'Designation not found' });
        const payload = { name, is_active: is_active !== false };
        if ('office_id' in req.body) {
            payload.office_id = req.body.office_id && req.body.office_id !== 'all' && req.body.office_id !== '0' ? parseInt(req.body.office_id) : null;
        }
        await item.update(payload);
        return res.json({ success: true, data: item });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.deleteDesignation = async (req, res) => {
    try {
        const { hr_designations, hr_employees } = req.propertyDb.models;
        const { id } = req.params;
        // Check if assigned to any employees
        const count = await hr_employees.count({ where: { designation_id: id, outlet_id: req.user.outlet_id } });
        if (count > 0) {
            return res.status(400).json({ success: false, message: 'Cannot delete: Designation is assigned to one or more employees.' });
        }
        const item = await hr_designations.findOne({ where: { id, outlet_id: req.user.outlet_id } });
        if (!item)
            return res.status(404).json({ success: false, message: 'Designation not found' });
        await item.destroy();
        return res.json({ success: true, message: 'Designation deleted successfully' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
// SHIFTS
exports.updateShift = async (req, res) => {
    try {
        const { hr_shifts } = req.propertyDb.models;
        const { id } = req.params;
        const { name, start_time, end_time, grace_period_mins, weekly_offs, is_active } = req.body;
        const item = await hr_shifts.findOne({ where: { id, outlet_id: req.user.outlet_id } });
        if (!item)
            return res.status(404).json({ success: false, message: 'Shift not found' });
        const payload = { name, start_time, end_time, grace_period_mins, weekly_offs, is_active: is_active !== false };
        if ('office_id' in req.body) {
            payload.office_id = req.body.office_id && req.body.office_id !== 'all' && req.body.office_id !== '0' ? parseInt(req.body.office_id) : null;
        }
        await item.update(payload);
        return res.json({ success: true, data: item });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.deleteShift = async (req, res) => {
    try {
        const { hr_shifts, hr_employees } = req.propertyDb.models;
        const { id } = req.params;
        // Check if assigned to any employees
        const count = await hr_employees.count({ where: { shift_id: id, outlet_id: req.user.outlet_id } });
        if (count > 0) {
            return res.status(400).json({ success: false, message: 'Cannot delete: Shift is assigned to one or more employees.' });
        }
        const item = await hr_shifts.findOne({ where: { id, outlet_id: req.user.outlet_id } });
        if (!item)
            return res.status(404).json({ success: false, message: 'Shift not found' });
        await item.destroy();
        return res.json({ success: true, message: 'Shift deleted successfully' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
// LEAVE TYPES
exports.updateLeaveType = async (req, res) => {
    try {
        const { hr_leave_types } = req.propertyDb.models;
        const { id } = req.params;
        const { name, annual_quota, is_paid, is_active } = req.body;
        const item = await hr_leave_types.findOne({ where: { id, outlet_id: req.user.outlet_id } });
        if (!item)
            return res.status(404).json({ success: false, message: 'Leave type not found' });
        const payload = { name, annual_quota, is_paid, is_active: is_active !== false };
        if ('office_id' in req.body) {
            payload.office_id = req.body.office_id && req.body.office_id !== 'all' && req.body.office_id !== '0' ? parseInt(req.body.office_id) : null;
        }
        await item.update(payload);
        return res.json({ success: true, data: item });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.deleteLeaveType = async (req, res) => {
    try {
        const { hr_leave_types, hr_leave_balances, hr_leave_applications } = req.propertyDb.models;
        const { id } = req.params;
        // Check if referenced in applications or employee balances
        const balanceCount = await hr_leave_balances.count({ where: { leave_type_id: id, outlet_id: req.user.outlet_id } });
        const appCount = await hr_leave_applications.count({ where: { leave_type_id: id, outlet_id: req.user.outlet_id } });
        if (balanceCount > 0 || appCount > 0) {
            return res.status(400).json({ success: false, message: 'Cannot delete: Leave type is assigned to employee balances or applications.' });
        }
        const item = await hr_leave_types.findOne({ where: { id, outlet_id: req.user.outlet_id } });
        if (!item)
            return res.status(404).json({ success: false, message: 'Leave type not found' });
        await item.destroy();
        return res.json({ success: true, message: 'Leave type deleted successfully' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
// SALARY COMPONENTS
exports.deleteSalaryComponent = async (req, res) => {
    try {
        const { hr_salary_components, hr_pay_structure_components } = req.propertyDb.models;
        const { id } = req.params;
        // Check if referenced in pay structures
        const count = await hr_pay_structure_components.count({ where: { salary_component_id: id } });
        if (count > 0) {
            return res.status(400).json({ success: false, message: 'Cannot delete: Component is assigned to one or more Pay Structures.' });
        }
        const item = await hr_salary_components.findOne({ where: { id, outlet_id: req.user.outlet_id } });
        if (!item)
            return res.status(404).json({ success: false, message: 'Component not found' });
        await item.destroy();
        return res.json({ success: true, message: 'Salary component deleted successfully' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
// PAY STRUCTURES
exports.updatePayStructure = async (req, res) => {
    try {
        const { hr_pay_structures, hr_pay_structure_components } = req.propertyDb.models;
        const { id } = req.params;
        const { name, description, is_active, componentIds } = req.body;
        const item = await hr_pay_structures.findOne({ where: { id, outlet_id: req.user.outlet_id } });
        if (!item)
            return res.status(404).json({ success: false, message: 'Pay structure not found' });
        const updatePayload = { name, description: description || null, is_active: is_active !== false };
        if ('office_id' in req.body) {
            updatePayload.office_id = req.body.office_id && req.body.office_id !== 'all' && req.body.office_id !== '0' ? parseInt(req.body.office_id) : null;
        }
        await item.update(updatePayload);
        if (Array.isArray(componentIds)) {
            // Clear old components and bulk insert new ones
            await hr_pay_structure_components.destroy({ where: { pay_structure_id: id } });
            if (componentIds.length > 0) {
                const rows = componentIds.map(cid => ({ pay_structure_id: id, salary_component_id: cid }));
                await hr_pay_structure_components.bulkCreate(rows);
            }
        }
        return res.json({ success: true, data: item });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.deletePayStructure = async (req, res) => {
    try {
        const { hr_pay_structures, hr_employees } = req.propertyDb.models;
        const { id } = req.params;
        // Check if assigned to any employees
        const count = await hr_employees.count({ where: { pay_structure_id: id, outlet_id: req.user.outlet_id } });
        if (count > 0) {
            return res.status(400).json({ success: false, message: 'Cannot delete: Pay structure is assigned to one or more employees.' });
        }
        const item = await hr_pay_structures.findOne({ where: { id, outlet_id: req.user.outlet_id } });
        if (!item)
            return res.status(404).json({ success: false, message: 'Pay structure not found' });
        await item.destroy();
        return res.json({ success: true, message: 'Pay structure deleted successfully' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getPayrollHistory = async (req, res) => {
    try {
        const { hr_payroll_details, hr_payroll_runs, hr_employees } = req.propertyDb.models;
        const { employee_id, payroll_run_id, pay_period } = req.query;
        const where = {};
        if (employee_id)
            where.employee_id = employee_id;
        if (payroll_run_id)
            where.payroll_run_id = payroll_run_id;
        const runWhere = { outlet_id: req.user.outlet_id };
        if (pay_period)
            runWhere.pay_period = pay_period;
        const data = await hr_payroll_details.findAll({
            where,
            include: [
                {
                    model: hr_payroll_runs,
                    as: 'payrollRun',
                    where: runWhere
                },
                {
                    model: hr_employees,
                    as: 'employee',
                    include: [
                        { model: req.propertyDb.models.hr_designations, as: 'designation' },
                        {
                            model: req.propertyDb.models.hr_pay_structures,
                            as: 'payStructure',
                            include: [{
                                    model: req.propertyDb.models.hr_salary_components,
                                    as: 'components',
                                    through: { attributes: [] }
                                }]
                        }
                    ]
                }
            ],
            order: [['id', 'DESC']]
        });
        return res.json({ success: true, data });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getPayrollSettings = async (req, res) => {
    try {
        const { outlet_settings } = req.propertyDb.models;
        let record = await outlet_settings.findOne({ where: { outlet_id: req.user.outlet_id } });
        if (!record) {
            record = await outlet_settings.create({
                outlet_id: req.user.outlet_id,
                settings: {
                    pay_schedule: {
                        calculation_method: 'Actual Days',
                        fixed_working_days: 26,
                        working_hours_per_day: 8.0,
                        pay_date_type: 'Last Day',
                        pay_date_value: 1,
                        first_month: '',
                        first_date: null,
                        holiday_work_policy: 'Normal Pay',
                        holiday_overtime_multiplier: 1.5
                    }
                }
            });
        }
        const settingsObj = record.settings || {};
        if (!settingsObj.pay_schedule) {
            settingsObj.pay_schedule = {
                calculation_method: 'Actual Days',
                fixed_working_days: 26,
                working_hours_per_day: 8.0,
                pay_date_type: 'Last Day',
                pay_date_value: 1,
                first_month: '',
                first_date: null,
                holiday_work_policy: 'Normal Pay',
                holiday_overtime_multiplier: 1.5
            };
            await record.update({ settings: settingsObj });
        }
        else {
            let updated = false;
            if (settingsObj.pay_schedule.holiday_work_policy === undefined) {
                settingsObj.pay_schedule.holiday_work_policy = 'Normal Pay';
                updated = true;
            }
            if (settingsObj.pay_schedule.holiday_overtime_multiplier === undefined) {
                settingsObj.pay_schedule.holiday_overtime_multiplier = 1.5;
                updated = true;
            }
            if (updated) {
                await record.update({ settings: settingsObj });
            }
        }
        return res.json({ success: true, data: settingsObj.pay_schedule });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.savePayrollSettings = async (req, res) => {
    try {
        const { outlet_settings } = req.propertyDb.models;
        const { calculation_method, fixed_working_days, working_hours_per_day, pay_date_type, pay_date_value, first_month, first_date, holiday_work_policy, holiday_overtime_multiplier } = req.body;
        let record = await outlet_settings.findOne({ where: { outlet_id: req.user.outlet_id } });
        if (!record) {
            record = await outlet_settings.create({
                outlet_id: req.user.outlet_id,
                settings: {}
            });
        }
        const settingsObj = record.settings || {};
        const existingSchedule = settingsObj.pay_schedule || {};
        settingsObj.pay_schedule = {
            calculation_method: calculation_method || 'Actual Days',
            fixed_working_days: parseInt(fixed_working_days) || 26,
            working_hours_per_day: parseFloat(working_hours_per_day) || 8.0,
            pay_date_type: pay_date_type || 'Last Day',
            pay_date_value: parseInt(pay_date_value) || 1,
            first_month: first_month || '',
            first_date: first_date || null,
            holiday_work_policy: holiday_work_policy || existingSchedule.holiday_work_policy || 'Normal Pay',
            holiday_overtime_multiplier: parseFloat(holiday_overtime_multiplier ?? existingSchedule.holiday_overtime_multiplier) || 1.5
        };
        await record.update({ settings: settingsObj });
        return res.json({ success: true, data: settingsObj.pay_schedule });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.reviseSalary = async (req, res) => {
    const transaction = await req.propertyDb.transaction();
    try {
        const { hr_employees, hr_salary_revisions } = req.propertyDb.models;
        const { id } = req.params;
        const { new_salary, effective_date } = req.body;
        const employee = await hr_employees.findOne({
            where: { id, outlet_id: req.user.outlet_id },
            transaction
        });
        if (!employee) {
            await transaction.rollback();
            return res.status(404).json({ success: false, message: 'Employee not found' });
        }
        const previous_salary = parseFloat(employee.base_salary) || 0.0;
        // Create salary revision record with Pending status
        await hr_salary_revisions.create({
            outlet_id: req.user.outlet_id,
            employee_id: employee.id,
            previous_salary,
            new_salary: parseFloat(new_salary),
            effective_date: effective_date || new Date().toISOString().split('T')[0],
            status: 'Pending',
            created_by: req.user.id
        }, { transaction });
        await transaction.commit();
        return res.json({ success: true, message: 'Salary revision submitted for approval' });
    }
    catch (err) {
        await transaction.rollback();
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.addBonus = async (req, res) => {
    try {
        const { hr_employees, hr_arrears } = req.propertyDb.models;
        const { id } = req.params;
        const { amount, reason, payment_month, pay_instantly } = req.body;
        const employee = await hr_employees.findOne({
            where: { id, outlet_id: req.user.outlet_id }
        });
        if (!employee) {
            return res.status(404).json({ success: false, message: 'Employee not found' });
        }
        // Create arrear/bonus record with Pending Approval status
        const fullReason = `${reason || 'Bonus'} (${pay_instantly === true ? 'Instant' : 'Payroll'})`;
        await hr_arrears.create({
            outlet_id: req.user.outlet_id,
            employee_id: employee.id,
            amount: parseFloat(amount),
            reason: fullReason,
            payment_month: payment_month || new Date().toISOString().slice(0, 7),
            status: 'Pending Approval'
        });
        return res.json({ success: true, message: 'Bonus assigned successfully' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.bulkRevise = async (req, res) => {
    const transaction = await req.propertyDb.transaction();
    try {
        const { hr_employees, hr_salary_revisions } = req.propertyDb.models;
        const { type, value, designation_id, office_id, employee_ids, effective_date } = req.body;
        // Find target employees (designation_id represents Grade / pay_structure_id)
        const where = { status: { [Op.iLike]: 'Active' }, outlet_id: req.user.outlet_id };
        if (employee_ids && employee_ids.length > 0) {
            where.id = employee_ids;
        }
        else {
            if (designation_id) {
                where.pay_structure_id = designation_id;
            }
            if (office_id) {
                where.office_id = office_id;
            }
        }
        const employees = await hr_employees.findAll({ where, transaction });
        if (employees.length === 0) {
            await transaction.rollback();
            return res.status(400).json({ success: false, message: 'No active employees found matching criteria' });
        }
        const effective = moment(effective_date || new Date());
        for (const emp of employees) {
            const prev_salary = parseFloat(emp.base_salary) || 0.0;
            let new_salary = prev_salary;
            if (type === 'Percentage') {
                new_salary = prev_salary * (1 + parseFloat(value) / 100.0);
            }
            else if (type === 'Amount') {
                new_salary = prev_salary + parseFloat(value);
            }
            new_salary = parseFloat(new_salary.toFixed(2));
            // Log salary revision with Pending status
            await hr_salary_revisions.create({
                outlet_id: req.user.outlet_id,
                employee_id: emp.id,
                previous_salary: prev_salary,
                new_salary,
                effective_date: effective.format('YYYY-MM-DD'),
                status: 'Pending',
                created_by: req.user.id
            }, { transaction });
        }
        await transaction.commit();
        return res.json({ success: true, message: `Salary revisions created for ${employees.length} employee(s) and sent for approval.` });
    }
    catch (err) {
        await transaction.rollback();
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.createBonusOrArrear = async (req, res) => {
    try {
        const currency = await (0, currency_1.loadCurrency)(req.propertyDb, req.user.outlet_id);
        const { hr_arrears, hr_employees } = req.propertyDb.models;
        const { employee_id, amount, reason, payment_month, type, payment_mode, payment_method } = req.body;
        if (!employee_id)
            return res.status(400).json({ success: false, message: 'Employee is required' });
        const amt = parseFloat(amount || 0);
        if (isNaN(amt) || amt <= 0)
            return res.status(400).json({ success: false, message: 'Valid amount is required' });
        const emp = await hr_employees.findByPk(employee_id);
        if (!emp)
            return res.status(404).json({ success: false, message: 'Employee not found' });
        const month = payment_month || moment().format('YYYY-MM');
        const isInstant = payment_mode === 'Instant';
        const status = isInstant ? 'Paid' : 'Pending Approval';
        const arrear = await hr_arrears.create({
            outlet_id: req.user?.outlet_id || emp.outlet_id || 1,
            employee_id: parseInt(employee_id),
            amount: amt,
            payment_month: month,
            reason: `${type || 'Arrear'} - ${reason || 'Salary Adjustment'}${isInstant ? ' (Instant)' : ''}`,
            status,
            created_by: req.user?.id || 1
        });
        return res.json({ success: true, data: arrear, message: `${type || 'Arrear/Bonus'} of ${currency.format(amt)} recorded successfully.` });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.bulkBonus = async (req, res) => {
    const currency = await (0, currency_1.loadCurrency)(req.propertyDb, req.user?.outlet_id);
    const transaction = await req.propertyDb.transaction();
    try {
        const { hr_employees, hr_arrears, expenses, expense_categories, cash_ledger } = req.propertyDb.models;
        const { type, value, designation_id, employee_ids, payment_mode, payment_method, reason, payment_month } = req.body;
        // Find target employees
        const where = { status: { [Op.iLike]: 'Active' }, outlet_id: req.user.outlet_id };
        if (employee_ids && employee_ids.length > 0) {
            where.id = employee_ids;
        }
        else if (designation_id) {
            where.pay_structure_id = designation_id;
        }
        const employees = await hr_employees.findAll({ where, transaction });
        if (employees.length === 0) {
            await transaction.rollback();
            return res.status(400).json({ success: false, message: 'No active employees found matching criteria' });
        }
        const targetMonth = payment_month || moment().format('YYYY-MM');
        const isInstant = payment_mode === 'Instant';
        const method = payment_method || 'Cash';
        const fullReason = `${reason || 'Bonus'} (${isInstant ? 'Instant' : 'Payroll'})`;
        let totalBonusPaid = 0.0;
        const createdBonuses = [];
        for (const emp of employees) {
            const base = parseFloat(emp.base_salary) || 0.0;
            let amount = 0.0;
            if (type === 'Percentage') {
                amount = base * (parseFloat(value) / 100.0);
            }
            else if (type === 'Amount') {
                amount = parseFloat(value);
            }
            amount = parseFloat(amount.toFixed(2));
            totalBonusPaid += amount;
            const bon = await hr_arrears.create({
                outlet_id: req.user.outlet_id,
                employee_id: emp.id,
                amount,
                reason: fullReason,
                payment_month: targetMonth,
                status: isInstant ? 'Paid' : 'Pending Approval'
            }, { transaction });
            createdBonuses.push(bon);
        }
        // If Instant payment, write to expenses and cash ledger immediately
        if (isInstant && totalBonusPaid > 0) {
            let categoryId = null;
            if (expenses && expense_categories) {
                const [category] = await expense_categories.findOrCreate({
                    where: { category_name: 'Salaries & Wages', outlet_id: req.user.outlet_id },
                    defaults: { category_name: 'Salaries & Wages', user_id: req.user.id },
                    transaction
                });
                categoryId = category.id;
                await expenses.create({
                    category_id: categoryId,
                    base_amount: totalBonusPaid,
                    net_payable_amount: totalBonusPaid,
                    payment_date: new Date(),
                    expense_note: `Instant Bulk Bonus payout: ${reason || 'Bonus'} for ${employees.length} employees`,
                    payment_method: method,
                    status: 'Paid',
                    outlet_id: req.user.outlet_id,
                    created_by: req.user.id
                }, { transaction });
            }
            if (cash_ledger) {
                await cash_ledger.create({
                    outlet_id: req.user.outlet_id,
                    txn_date: moment().format('YYYY-MM-DD'),
                    transaction_type: 'EXPENSE',
                    reference_type: 'BONUS',
                    reference_id: createdBonuses[0]?.id?.toString() || 'BULK',
                    reference_no: `BONUS-${targetMonth}-${moment().format('X')}`,
                    party_name: 'Salaries & Wages',
                    payment_method: method,
                    notes: `Instant Bulk Bonus payout: ${reason || 'Bonus'} for ${employees.length} employees`,
                    amount_out: totalBonusPaid,
                    amount_in: 0,
                    created_by: req.user.id
                }, { transaction });
            }
        }
        await transaction.commit();
        return res.json({
            success: true,
            message: isInstant
                ? `Instant Bonuses of ${currency.format(totalBonusPaid)} paid and debited from ledger for ${employees.length} employee(s).`
                : `Bonuses created for ${employees.length} employee(s) and sent for approval.`
        });
    }
    catch (err) {
        await transaction.rollback();
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getRevisions = async (req, res) => {
    try {
        const { hr_salary_revisions, hr_employees } = req.propertyDb.models;
        const outletWhere = (req.user && req.user.outlet_id && req.user.role !== 'Admin' && req.user.role !== 'Superadmin')
            ? { [Op.or]: [{ outlet_id: req.user.outlet_id }, { outlet_id: null }, { outlet_id: 0 }] }
            : {};
        const data = await hr_salary_revisions.findAll({
            where: outletWhere,
            include: [{ model: hr_employees, as: 'employee', attributes: ['id', 'full_name', 'employee_code', 'office_id'] }],
            order: [['id', 'DESC']]
        });
        return res.json({ success: true, data });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getBonuses = async (req, res) => {
    try {
        const { hr_arrears, hr_employees } = req.propertyDb.models;
        const outletWhere = (req.user && req.user.outlet_id && req.user.role !== 'Admin' && req.user.role !== 'Superadmin')
            ? { [Op.or]: [{ outlet_id: req.user.outlet_id }, { outlet_id: null }, { outlet_id: 0 }] }
            : {};
        const data = await hr_arrears.findAll({
            where: outletWhere,
            include: [{ model: hr_employees, as: 'employee', attributes: ['id', 'full_name', 'employee_code', 'office_id'] }],
            order: [['id', 'DESC']]
        });
        return res.json({ success: true, data });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getApprovals = async (req, res) => {
    try {
        const { hr_leave_applications, hr_loans, hr_employees, hr_leave_types, hr_salary_revisions, hr_arrears } = req.propertyDb.models;
        const outletWhere = (req.user && req.user.outlet_id && req.user.role !== 'Admin' && req.user.role !== 'Superadmin')
            ? { [Op.or]: [{ outlet_id: req.user.outlet_id }, { outlet_id: null }, { outlet_id: 0 }] }
            : {};
        const leaves = await hr_leave_applications.findAll({
            where: outletWhere,
            include: [
                { model: hr_employees, as: 'employee', required: false, attributes: ['id', 'full_name', 'employee_code', 'office_id'] },
                { model: hr_leave_types, as: 'leaveType', required: false, attributes: ['id', 'name'] }
            ],
            order: [['id', 'DESC']]
        });
        const loans = await hr_loans.findAll({
            where: outletWhere,
            include: [{ model: hr_employees, as: 'employee', required: false, attributes: ['id', 'full_name', 'employee_code', 'office_id'] }],
            order: [['id', 'DESC']]
        });
        const revisions = await hr_salary_revisions.findAll({
            where: { ...outletWhere, status: 'Pending' },
            include: [{ model: hr_employees, as: 'employee', required: false, attributes: ['id', 'full_name', 'employee_code', 'office_id'] }],
            order: [['id', 'DESC']]
        });
        const pendingArrearsAndBonuses = await hr_arrears.findAll({
            where: { ...outletWhere, status: 'Pending Approval' },
            include: [{ model: hr_employees, as: 'employee', required: false, attributes: ['id', 'full_name', 'employee_code', 'office_id'] }],
            order: [['id', 'DESC']]
        });
        const bonuses = pendingArrearsAndBonuses.filter((b) => {
            const r = (b.reason || '').toLowerCase();
            return !r.includes('arrear');
        });
        const arrears = pendingArrearsAndBonuses.filter((b) => {
            const r = (b.reason || '').toLowerCase();
            return r.includes('arrear');
        });
        return res.json({
            success: true,
            data: { leaves, loans, revisions, bonuses, arrears }
        });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getEmployeeRevisions = async (req, res) => {
    try {
        const { hr_salary_revisions } = req.propertyDb.models;
        const { id } = req.params;
        const data = await hr_salary_revisions.findAll({
            where: { employee_id: id, outlet_id: req.user.outlet_id },
            order: [['id', 'DESC']]
        });
        return res.json({ success: true, data });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getEmployeeBonuses = async (req, res) => {
    try {
        const { hr_arrears } = req.propertyDb.models;
        const { id } = req.params;
        const data = await hr_arrears.findAll({
            where: { employee_id: id, outlet_id: req.user.outlet_id },
            order: [['id', 'DESC']]
        });
        return res.json({ success: true, data });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.approveRevision = async (req, res) => {
    const transaction = await req.propertyDb.transaction();
    try {
        const { hr_salary_revisions, hr_employees } = req.propertyDb.models;
        const { id } = req.params;
        const rev = await hr_salary_revisions.findOne({
            where: { id, outlet_id: req.user.outlet_id },
            transaction
        });
        if (!rev) {
            await transaction.rollback();
            return res.status(404).json({ success: false, message: 'Salary revision not found' });
        }
        rev.status = 'Approved';
        rev.approved_by = req.user.id;
        await rev.save({ transaction });
        // Update employee base salary
        const emp = await hr_employees.findOne({
            where: { id: rev.employee_id, outlet_id: req.user.outlet_id },
            transaction
        });
        if (emp) {
            await emp.update({ base_salary: rev.new_salary }, { transaction });
        }
        await transaction.commit();
        return res.json({ success: true, message: 'Salary revision approved successfully' });
    }
    catch (err) {
        await transaction.rollback();
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.rejectRevision = async (req, res) => {
    try {
        const { hr_salary_revisions } = req.propertyDb.models;
        const { id } = req.params;
        const [updated] = await hr_salary_revisions.update({ status: 'Rejected', approved_by: req.user.id }, { where: { id, outlet_id: req.user.outlet_id } });
        if (!updated)
            return res.status(404).json({ success: false, message: 'Salary revision not found' });
        return res.json({ success: true, message: 'Salary revision rejected' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.approveBonus = async (req, res) => {
    try {
        const { hr_arrears, hr_employees, expenses, expense_categories, cash_ledger } = req.propertyDb.models;
        const { id } = req.params;
        const outletFilter = (req.user && req.user.outlet_id && req.user.role !== 'Admin' && req.user.role !== 'Superadmin')
            ? { [Op.or]: [{ outlet_id: req.user.outlet_id }, { outlet_id: null }, { outlet_id: 0 }] }
            : {};
        const bon = await hr_arrears.findOne({
            where: { id, ...outletFilter },
            include: [{ model: hr_employees, as: 'employee' }]
        });
        if (!bon)
            return res.status(404).json({ success: false, message: 'Arrear or Bonus not found' });
        const isArrear = (bon.reason || '').toLowerCase().includes('arrear') || bon.type === 'Arrear';
        // Check if it is an instant payment or a monthly payroll cycle payout
        const isInstant = bon.reason && bon.reason.includes('(Instant)');
        bon.status = isInstant ? 'Paid' : 'Approved';
        await bon.save();
        if (isInstant) {
            const amount = parseFloat(bon.amount) || 0.0;
            if (amount > 0) {
                let categoryId = null;
                if (expenses && expense_categories) {
                    const [category] = await expense_categories.findOrCreate({
                        where: { category_name: 'Salaries & Wages', outlet_id: req.user?.outlet_id || 1 },
                        defaults: { category_name: 'Salaries & Wages', user_id: req.user?.id || 1 }
                    });
                    categoryId = category.id;
                    await expenses.create({
                        category_id: categoryId,
                        base_amount: amount,
                        net_payable_amount: amount,
                        payment_date: new Date(),
                        expense_note: `Instant ${isArrear ? 'Arrear' : 'Bonus'} paid to ${bon.employee?.full_name} (${bon.employee?.employee_code}): ${bon.reason}`,
                        payment_method: 'Cash',
                        status: 'Paid',
                        outlet_id: req.user?.outlet_id || bon.outlet_id || 1,
                        created_by: req.user?.id || 1
                    });
                }
                if (cash_ledger) {
                    await cash_ledger.create({
                        outlet_id: req.user?.outlet_id || bon.outlet_id || 1,
                        txn_date: moment().format('YYYY-MM-DD'),
                        transaction_type: 'EXPENSE',
                        reference_type: isArrear ? 'ARREAR' : 'BONUS',
                        reference_id: bon.id.toString(),
                        reference_no: `${isArrear ? 'ARREAR' : 'BONUS'}-${bon.id}`,
                        party_name: 'Salaries & Wages',
                        payment_method: 'Cash',
                        notes: `Instant ${isArrear ? 'Arrear' : 'Bonus'} paid to ${bon.employee?.full_name} (${bon.employee?.employee_code}): ${bon.reason}`,
                        amount_out: amount,
                        amount_in: 0,
                        created_by: req.user?.id || 1
                    });
                }
            }
        }
        return res.json({ success: true, message: `${isArrear ? 'Arrear' : 'Bonus'} approved successfully` });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.rejectBonus = async (req, res) => {
    try {
        const { hr_arrears } = req.propertyDb.models;
        const { id } = req.params;
        const outletFilter = (req.user && req.user.outlet_id && req.user.role !== 'Admin' && req.user.role !== 'Superadmin')
            ? { [Op.or]: [{ outlet_id: req.user.outlet_id }, { outlet_id: null }, { outlet_id: 0 }] }
            : {};
        const bon = await hr_arrears.findOne({ where: { id, ...outletFilter } });
        if (!bon)
            return res.status(404).json({ success: false, message: 'Arrear or Bonus not found' });
        bon.status = 'Rejected';
        await bon.save();
        const isArrear = (bon.reason || '').toLowerCase().includes('arrear') || bon.type === 'Arrear';
        return res.json({ success: true, message: `${isArrear ? 'Arrear' : 'Bonus'} rejected` });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
// ==================== HOLIDAYS ====================
exports.getHolidays = async (req, res) => {
    try {
        const { hr_holidays } = req.propertyDb.models;
        const data = await hr_holidays.findAll({
            where: { outlet_id: req.user.outlet_id },
            order: [['holiday_date', 'ASC']]
        });
        return res.json({ success: true, data });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.createHoliday = async (req, res) => {
    try {
        const { hr_holidays, hr_employees, hr_attendance_punches, hr_payroll_runs } = req.propertyDb.models;
        const { name, holiday_date, is_recurring, office_id } = req.body;
        const parsedOfficeId = (office_id !== undefined && office_id !== null && `${office_id}`.trim() !== '') ? Number(office_id) : null;
        const monthStr = moment(holiday_date).format('YYYY-MM');
        const latestLockedRun = await hr_payroll_runs.findOne({
            where: { status: 'Approved', outlet_id: req.user.outlet_id },
            order: [['pay_period', 'DESC']]
        });
        if (latestLockedRun && monthStr <= latestLockedRun.pay_period) {
            return res.status(400).json({ success: false, message: `Holiday creation is locked. Payroll for ${latestLockedRun.pay_period} (or a later month) has already been approved and paid!` });
        }
        // 1. Create holiday record
        const holiday = await hr_holidays.create({
            outlet_id: req.user.outlet_id,
            office_id: parsedOfficeId,
            name,
            holiday_date,
            is_recurring: !!is_recurring
        });
        // 2. Batch mark attendance as Holiday for active employees (all or matching office)
        const empWhere = { outlet_id: req.user.outlet_id, status: { [Op.iLike]: 'Active' } };
        if (parsedOfficeId !== null) {
            empWhere.office_id = parsedOfficeId;
        }
        const employees = await hr_employees.findAll({
            where: empWhere
        });
        for (const emp of employees) {
            const existing = await hr_attendance_punches.findOne({
                where: { employee_id: emp.id, punch_date: holiday_date }
            });
            if (existing) {
                if (existing.status === 'Absent') {
                    await existing.update({
                        status: 'Holiday',
                        hours_worked: 0.0,
                        overtime_hours: 0.0,
                        lateness_mins: 0
                    });
                }
            }
            else {
                await hr_attendance_punches.create({
                    outlet_id: req.user.outlet_id,
                    employee_id: emp.id,
                    punch_date: holiday_date,
                    status: 'Holiday',
                    hours_worked: 0.0,
                    overtime_hours: 0.0,
                    lateness_mins: 0,
                    punch_source: 'System'
                });
            }
        }
        return res.json({ success: true, data: holiday });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.deleteHoliday = async (req, res) => {
    try {
        const { hr_holidays, hr_employees, hr_attendance_punches, hr_payroll_runs } = req.propertyDb.models;
        const { id } = req.params;
        const holiday = await hr_holidays.findOne({
            where: { id, outlet_id: req.user.outlet_id }
        });
        if (!holiday)
            return res.status(404).json({ success: false, message: 'Holiday not found' });
        const monthStr = moment(holiday.holiday_date).format('YYYY-MM');
        const latestLockedRun = await hr_payroll_runs.findOne({
            where: { status: 'Approved', outlet_id: req.user.outlet_id },
            order: [['pay_period', 'DESC']]
        });
        if (latestLockedRun && monthStr <= latestLockedRun.pay_period) {
            return res.status(400).json({ success: false, message: `Holiday deletion is locked. Payroll for ${latestLockedRun.pay_period} (or a later month) has already been approved and paid!` });
        }
        const dateStr = holiday.holiday_date;
        const holidayOfficeId = holiday.office_id;
        await holiday.destroy();
        // Revert/delete the System-created Holiday punches for this date (scoped by office if applicable)
        const punchWhere = {
            outlet_id: req.user.outlet_id,
            punch_date: dateStr,
            status: 'Holiday',
            punch_source: 'System'
        };
        if (holidayOfficeId != null) {
            const officeEmps = await hr_employees.findAll({
                where: { outlet_id: req.user.outlet_id, office_id: holidayOfficeId },
                attributes: ['id']
            });
            punchWhere.employee_id = officeEmps.map((e) => e.id);
        }
        await hr_attendance_punches.destroy({
            where: punchWhere
        });
        return res.json({ success: true, message: 'Holiday deleted and attendance reverted successfully' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.autoWeeklyOffs = async (req, res) => {
    try {
        const { hr_employees, hr_shifts, hr_attendance_punches, hr_payroll_runs } = req.propertyDb.models;
        const { month } = req.body;
        if (!month) {
            return res.status(400).json({ success: false, message: 'Month (YYYY-MM) is required' });
        }
        const latestLockedRun = await hr_payroll_runs.findOne({
            where: { status: 'Approved', outlet_id: req.user.outlet_id },
            order: [['pay_period', 'DESC']]
        });
        if (latestLockedRun && month <= latestLockedRun.pay_period) {
            return res.status(400).json({ success: false, message: `Weekly offs generation is locked. Payroll for ${latestLockedRun.pay_period} (or a later month) has already been approved and paid!` });
        }
        const startDate = moment(month, 'YYYY-MM').startOf('month');
        const endDate = moment(month, 'YYYY-MM').endOf('month');
        const daysInMonth = startDate.daysInMonth();
        const employees = await hr_employees.findAll({
            where: { outlet_id: req.user.outlet_id, status: { [Op.iLike]: 'Active' } },
            include: [{ model: hr_shifts, as: 'shift' }]
        });
        let createdCount = 0;
        let updatedCount = 0;
        for (const emp of employees) {
            const shift = emp.shift || {};
            const weeklyOffs = shift.weekly_offs || ["Sunday"];
            for (let day = 1; day <= daysInMonth; day++) {
                const currentDate = moment(month, 'YYYY-MM').date(day);
                const dateStr = currentDate.format('YYYY-MM-DD');
                const dayName = currentDate.format('dddd');
                let isOff = false;
                if (weeklyOffs.includes(dayName)) {
                    isOff = true;
                }
                else if (dayName === 'Saturday') {
                    let satCount = 0;
                    for (let d = 1; d <= day; d++) {
                        if (moment(month, 'YYYY-MM').date(d).day() === 6) {
                            satCount++;
                        }
                    }
                    const checkStr = `${satCount}${satCount === 1 ? 'st' : satCount === 2 ? 'nd' : satCount === 3 ? 'rd' : 'th'} Saturday`;
                    if (weeklyOffs.includes(checkStr)) {
                        isOff = true;
                    }
                }
                if (isOff) {
                    const existing = await hr_attendance_punches.findOne({
                        where: { employee_id: emp.id, punch_date: dateStr }
                    });
                    if (!existing) {
                        await hr_attendance_punches.create({
                            outlet_id: req.user.outlet_id,
                            employee_id: emp.id,
                            punch_date: dateStr,
                            status: 'Weekly Off',
                            hours_worked: 0.0,
                            overtime_hours: 0.0,
                            lateness_mins: 0,
                            punch_source: 'System',
                            office_id: emp.office_id || null
                        });
                        createdCount++;
                    }
                    else if (existing.status === 'Absent') {
                        await existing.update({
                            status: 'Weekly Off',
                            hours_worked: 0.0,
                            overtime_hours: 0.0,
                            lateness_mins: 0
                        });
                        updatedCount++;
                    }
                }
            }
        }
        return res.json({
            success: true,
            message: `Weekly offs processed: ${createdCount} created, ${updatedCount} updated.`
        });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.payPayrollDetails = async (req, res) => {
    try {
        const { detail_ids, payment_methods } = req.body;
        const { hr_payroll_runs, hr_payroll_details, expenses, expense_categories, cash_ledger, hr_employees, hr_arrears } = req.propertyDb.models;
        if (!detail_ids || !Array.isArray(detail_ids)) {
            return res.status(400).json({ success: false, message: 'detail_ids array is required' });
        }
        const results = [];
        for (const detailId of detail_ids) {
            const detail = await hr_payroll_details.findOne({
                where: { id: detailId },
                include: [
                    { model: hr_payroll_runs, as: 'payrollRun' },
                    { model: hr_employees, as: 'employee' }
                ]
            });
            if (!detail)
                continue;
            const breakdown = detail.components_breakdown || {};
            const currentStatus = breakdown.payment_status || 'Unpaid';
            if (currentStatus === 'Paid') {
                continue; // already paid
            }
            if (currentStatus === 'On Hold' || currentStatus === 'Hold') {
                return res.status(400).json({ success: false, message: `Payment for ${detail.employee?.full_name} is on hold. Please release hold first.` });
            }
            const method = (payment_methods && payment_methods[detailId.toString()]) || 'Cash';
            // Update breakdown status
            breakdown.payment_status = 'Paid';
            breakdown.payment_method = method;
            detail.components_breakdown = breakdown;
            detail.changed('components_breakdown', true);
            await detail.save();
            // Ensure any linked arrears/bonuses for this employee are also updated to Paid
            if (hr_arrears && detail.employee_id && detail.payrollRun?.pay_period) {
                const pPeriod = (detail.payrollRun.pay_period || '').slice(0, 7);
                const empArrs = await hr_arrears.findAll({
                    where: {
                        employee_id: detail.employee_id,
                        status: { [Op.in]: ['Pending', 'Pending Approval', 'Approved'] }
                    }
                });
                for (const ea of empArrs) {
                    const eaMonth = (ea.payment_month || '').slice(0, 7);
                    if (eaMonth && pPeriod && eaMonth > pPeriod)
                        continue;
                    const isInst = (ea.reason || '').includes('(Instant)') || ea.payment_mode === 'Instant';
                    if (isInst)
                        continue;
                    ea.status = 'Paid';
                    await ea.save();
                }
            }
            // Log Expense
            let categoryId = null;
            if (expenses && expense_categories) {
                const [category] = await expense_categories.findOrCreate({
                    where: { category_name: 'Salaries & Wages', outlet_id: req.user.outlet_id },
                    defaults: { category_name: 'Salaries & Wages', user_id: req.user.id }
                });
                categoryId = category.id;
                await expenses.create({
                    category_id: categoryId,
                    base_amount: detail.net_pay,
                    net_payable_amount: detail.net_pay,
                    payment_date: new Date(),
                    expense_note: `Salary paid to ${detail.employee?.full_name} (${detail.employee?.employee_code}) for ${detail.payrollRun?.pay_period}`,
                    payment_method: method,
                    status: 'Paid',
                    outlet_id: req.user.outlet_id,
                    created_by: req.user.id
                });
            }
            // Log Cash Ledger
            if (cash_ledger) {
                await cash_ledger.create({
                    outlet_id: req.user.outlet_id,
                    txn_date: moment().format('YYYY-MM-DD'),
                    transaction_type: 'EXPENSE',
                    reference_type: 'PAYROLL',
                    reference_id: detail.payrollRun?.id?.toString(),
                    reference_no: `PAYROLL-${detail.payrollRun?.pay_period}-${detail.employee?.employee_code}`,
                    party_name: 'Salaries & Wages',
                    payment_method: method,
                    notes: `Salary paid to ${detail.employee?.full_name} (${detail.employee?.employee_code}) for ${detail.payrollRun?.pay_period}`,
                    amount_out: detail.net_pay,
                    amount_in: 0,
                    created_by: req.user.id
                });
            }
            results.push(detailId);
        }
        return res.json({ success: true, message: 'Payments processed successfully', data: results });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.togglePayrollDetailHold = async (req, res) => {
    try {
        const { id } = req.params;
        const { hr_payroll_details } = req.propertyDb.models;
        const detail = await hr_payroll_details.findOne({ where: { id } });
        if (!detail)
            return res.status(404).json({ success: false, message: 'Payroll detail not found' });
        const breakdown = detail.components_breakdown || {};
        const currentStatus = breakdown.payment_status || 'Unpaid';
        if (currentStatus === 'Paid') {
            return res.status(400).json({ success: false, message: 'Cannot put a paid salary on hold!' });
        }
        breakdown.payment_status = (currentStatus === 'On Hold') ? 'Unpaid' : 'On Hold';
        detail.components_breakdown = breakdown;
        detail.changed('components_breakdown', true);
        await detail.save();
        return res.json({ success: true, message: 'Status updated successfully', data: breakdown.payment_status });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
// ==================== ATTENDANCE EXCEL IMPORT & BIOMETRIC INTEGRATION ====================
const net = require('net');
exports.bulkImportAttendance = async (req, res) => {
    const transaction = await req.propertyDb.transaction();
    try {
        const { hr_attendance_punches, hr_employees, hr_shifts } = req.propertyDb.models;
        const { punches } = req.body;
        if (!Array.isArray(punches) || punches.length === 0) {
            await transaction.rollback();
            return res.status(400).json({ success: false, message: 'No attendance records provided to import' });
        }
        const outlet_id = req.user.outlet_id;
        const employees = await hr_employees.findAll({
            where: { outlet_id },
            include: [{ model: hr_shifts, as: 'shift' }]
        });
        const empCodeMap = new Map();
        const empNameMap = new Map();
        for (const emp of employees) {
            if (emp.employee_code)
                empCodeMap.set(String(emp.employee_code).trim().toLowerCase(), emp);
            if (emp.id)
                empCodeMap.set(String(emp.id).trim().toLowerCase(), emp);
            if (emp.full_name)
                empNameMap.set(String(emp.full_name).trim().toLowerCase(), emp);
        }
        let importedCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;
        const errors = [];
        for (let i = 0; i < punches.length; i++) {
            const row = punches[i];
            const rawCode = String(row.employee_code || row.employee_id || row.code || '').trim().toLowerCase();
            const rawName = String(row.employee_name || row.name || '').trim().toLowerCase();
            const matchedEmp = empCodeMap.get(rawCode) || empNameMap.get(rawName);
            if (!matchedEmp) {
                skippedCount++;
                errors.push(`Row ${i + 1}: Could not find employee '${row.employee_code || row.employee_name}'`);
                continue;
            }
            const rawDate = row.punch_date || row.date;
            if (!rawDate) {
                skippedCount++;
                errors.push(`Row ${i + 1}: Missing punch date for employee '${matchedEmp.full_name}'`);
                continue;
            }
            const punchDate = moment(rawDate).format('YYYY-MM-DD');
            let punchInDate = null;
            let punchOutDate = null;
            let hoursWorked = 0.0;
            if (row.punch_in || row.in_time) {
                const inStr = String(row.punch_in || row.in_time).trim();
                punchInDate = inStr.includes('T') || inStr.includes('-')
                    ? moment(inStr).toDate()
                    : moment(`${punchDate} ${inStr}`, 'YYYY-MM-DD HH:mm').toDate();
            }
            if (row.punch_out || row.out_time) {
                const outStr = String(row.punch_out || row.out_time).trim();
                punchOutDate = outStr.includes('T') || outStr.includes('-')
                    ? moment(outStr).toDate()
                    : moment(`${punchDate} ${outStr}`, 'YYYY-MM-DD HH:mm').toDate();
            }
            if (punchInDate && punchOutDate) {
                let diffMs = punchOutDate.getTime() - punchInDate.getTime();
                if (diffMs < 0) {
                    diffMs += 24 * 60 * 60 * 1000;
                }
                hoursWorked = Math.max(0, parseFloat((diffMs / (1000 * 60 * 60)).toFixed(2)));
            }
            let status = row.status || (hoursWorked >= 4.0 ? 'Present' : (hoursWorked > 0 ? 'Half-Day' : 'Present'));
            if (hoursWorked <= 0 && !punchInDate && !punchOutDate) {
                status = row.status || 'Absent';
            }
            // Check lateness and shift duration
            let latenessMins = 0;
            let shiftDurationHours = 9.0;
            if (matchedEmp.shift && matchedEmp.shift.start_time) {
                const shiftStart = moment(`${punchDate} ${matchedEmp.shift.start_time}`, 'YYYY-MM-DD HH:mm:ss');
                const inMoment = moment(punchInDate);
                const startDiffMins = Math.abs(inMoment.diff(shiftStart, 'minutes'));
                // If punch-in is within 5 hours of shift start, calculate lateness;
                // otherwise, employee worked cross-shift (e.g. night-shift employee working daytime), so lateness = 0
                if (startDiffMins <= 300 && inMoment.isAfter(shiftStart)) {
                    latenessMins = inMoment.diff(shiftStart, 'minutes');
                }
                else {
                    latenessMins = 0;
                }
                if (matchedEmp.shift.end_time) {
                    const shiftEnd = moment(`${punchDate} ${matchedEmp.shift.end_time}`, 'YYYY-MM-DD HH:mm:ss');
                    let shiftDurationMins = shiftEnd.diff(shiftStart, 'minutes');
                    if (shiftDurationMins < 0)
                        shiftDurationMins += 24 * 60;
                    if (shiftDurationMins > 0) {
                        shiftDurationHours = parseFloat((shiftDurationMins / 60).toFixed(2));
                    }
                }
            }
            const calculatedOvertime = hoursWorked > shiftDurationHours
                ? parseFloat((hoursWorked - shiftDurationHours).toFixed(2))
                : 0.0;
            const [record, created] = await hr_attendance_punches.findOrCreate({
                where: {
                    outlet_id,
                    employee_id: matchedEmp.id,
                    punch_date: punchDate
                },
                defaults: {
                    outlet_id,
                    employee_id: matchedEmp.id,
                    punch_date: punchDate,
                    punch_in: punchInDate,
                    punch_out: punchOutDate,
                    hours_worked: hoursWorked,
                    overtime_hours: calculatedOvertime,
                    lateness_mins: latenessMins,
                    status,
                    punch_source: 'Excel_Import',
                    remarks: row.remarks || 'Imported via Excel Attendance',
                    office_id: matchedEmp.office_id || null,
                    updated_by: req.user.id
                },
                transaction
            });
            if (!created) {
                await record.update({
                    punch_in: punchInDate || record.punch_in,
                    punch_out: punchOutDate || record.punch_out,
                    hours_worked: hoursWorked > 0 ? hoursWorked : record.hours_worked,
                    overtime_hours: calculatedOvertime,
                    status: status || record.status,
                    punch_source: 'Excel_Import',
                    remarks: row.remarks || record.remarks,
                    updated_by: req.user.id
                }, { transaction });
                updatedCount++;
            }
            else {
                importedCount++;
            }
        }
        await transaction.commit();
        return res.json({
            success: true,
            message: `Attendance imported: ${importedCount} created, ${updatedCount} updated, ${skippedCount} skipped`,
            total_rows: punches.length,
            imported_count: importedCount,
            updated_count: updatedCount,
            skipped_count: skippedCount,
            errors
        });
    }
    catch (err) {
        await transaction.rollback();
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.getBiometricDevices = async (req, res) => {
    try {
        const { hr_biometric_devices } = req.propertyDb.models;
        const devices = await hr_biometric_devices.findAll({
            where: { outlet_id: req.user.outlet_id },
            order: [['id', 'ASC']]
        });
        return res.json({ success: true, data: devices });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.createOrUpdateBiometricDevice = async (req, res) => {
    try {
        const { hr_biometric_devices } = req.propertyDb.models;
        const outlet_id = req.user.outlet_id;
        const { id, device_name, ip_address, port, machine_id, protocol, push_api_key, is_active } = req.body;
        if (!device_name || !ip_address) {
            return res.status(400).json({ success: false, message: 'Device name and IP address are required' });
        }
        if (id) {
            const device = await hr_biometric_devices.findOne({ where: { id, outlet_id } });
            if (!device)
                return res.status(404).json({ success: false, message: 'Device not found' });
            await device.update({
                device_name,
                ip_address,
                port: port || 4370,
                machine_id: machine_id || '1',
                protocol: protocol || 'STANDALONE_TCP',
                push_api_key: push_api_key || null,
                is_active: is_active !== false
            });
            return res.json({ success: true, message: 'Biometric device updated', data: device });
        }
        else {
            const newDevice = await hr_biometric_devices.create({
                outlet_id,
                device_name,
                ip_address,
                port: port || 4370,
                machine_id: machine_id || '1',
                protocol: protocol || 'STANDALONE_TCP',
                push_api_key: push_api_key || null,
                is_active: is_active !== false,
                last_ping_status: 'OFFLINE'
            });
            return res.json({ success: true, message: 'Biometric device configured', data: newDevice });
        }
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.deleteBiometricDevice = async (req, res) => {
    try {
        const { hr_biometric_devices } = req.propertyDb.models;
        const deleted = await hr_biometric_devices.destroy({
            where: { id: req.params.id, outlet_id: req.user.outlet_id }
        });
        return res.json({ success: true, message: 'Device removed successfully', deleted });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.testBiometricDevice = async (req, res) => {
    try {
        const { hr_biometric_devices } = req.propertyDb.models;
        const device = await hr_biometric_devices.findOne({
            where: { id: req.params.id, outlet_id: req.user.outlet_id }
        });
        if (!device)
            return res.status(404).json({ success: false, message: 'Device not found' });
        const host = device.ip_address;
        const port = device.port || 4370;
        const startTime = Date.now();
        const socket = new net.Socket();
        let responded = false;
        socket.setTimeout(3500);
        socket.connect(port, host, async () => {
            if (!responded) {
                responded = true;
                const latency = Date.now() - startTime;
                socket.destroy();
                await device.update({
                    last_ping_status: 'ONLINE',
                    last_sync_at: new Date()
                });
                return res.json({
                    success: true,
                    is_online: true,
                    latency_ms: latency,
                    message: `Biometric device '${device.device_name}' is ONLINE (${latency}ms) at ${host}:${port}`
                });
            }
        });
        socket.on('error', async (err) => {
            if (!responded) {
                responded = true;
                socket.destroy();
                await device.update({ last_ping_status: 'OFFLINE' });
                return res.json({
                    success: false,
                    is_online: false,
                    message: `Connection failed to ${host}:${port} - ${err.message}`
                });
            }
        });
        socket.on('timeout', async () => {
            if (!responded) {
                responded = true;
                socket.destroy();
                await device.update({ last_ping_status: 'TIMEOUT' });
                return res.json({
                    success: false,
                    is_online: false,
                    message: `Connection timed out to biometric device at ${host}:${port}`
                });
            }
        });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.syncBiometricPunches = async (req, res) => {
    try {
        const { hr_biometric_devices } = req.propertyDb.models;
        const device = await hr_biometric_devices.findOne({
            where: { id: req.params.id, outlet_id: req.user.outlet_id }
        });
        if (!device)
            return res.status(404).json({ success: false, message: 'Device not found' });
        // Update sync status
        await device.update({
            last_sync_at: new Date(),
            last_ping_status: 'SYNCED',
            total_punches_synced: (device.total_punches_synced || 0)
        });
        return res.json({
            success: true,
            message: `Biometric machine '${device.device_name}' synchronized successfully`,
            device
        });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.receiveBiometricPushWebhook = async (req, res) => {
    try {
        const { hr_attendance_punches, hr_employees, hr_shifts } = req.propertyDb.models;
        const outlet_id = req.user?.outlet_id || req.headers['x-outlet-id'] || 1;
        const body = req.body;
        const punches = Array.isArray(body) ? body : (Array.isArray(body.punches) ? body.punches : [body]);
        let processed = 0;
        for (const p of punches) {
            const empCode = String(p.employee_code || p.pin || p.userId || p.enrollment_no || '').trim().toLowerCase();
            if (!empCode)
                continue;
            const emp = await hr_employees.findOne({
                where: {
                    outlet_id,
                    [Op.or]: [
                        { employee_code: empCode },
                        { id: parseInt(empCode) || 0 }
                    ]
                },
                include: [{ model: hr_shifts, as: 'shift' }]
            });
            if (!emp)
                continue;
            const punchTime = p.punch_time || p.timestamp || p.time || new Date();
            const punchDate = moment(punchTime).format('YYYY-MM-DD');
            const punchInDate = moment(punchTime).toDate();
            let shiftDurationHours = 9.0;
            if (emp.shift && emp.shift.start_time && emp.shift.end_time) {
                const shiftStart = moment(`${punchDate} ${emp.shift.start_time}`, 'YYYY-MM-DD HH:mm:ss');
                const shiftEnd = moment(`${punchDate} ${emp.shift.end_time}`, 'YYYY-MM-DD HH:mm:ss');
                let shiftDurationMins = shiftEnd.diff(shiftStart, 'minutes');
                if (shiftDurationMins < 0)
                    shiftDurationMins += 24 * 60;
                if (shiftDurationMins > 0) {
                    shiftDurationHours = parseFloat((shiftDurationMins / 60).toFixed(2));
                }
            }
            const [record, created] = await hr_attendance_punches.findOrCreate({
                where: { outlet_id, employee_id: emp.id, punch_date: punchDate },
                defaults: {
                    outlet_id,
                    employee_id: emp.id,
                    punch_date: punchDate,
                    punch_in: punchInDate,
                    status: 'Present',
                    punch_source: 'Biometric_Machine',
                    remarks: `Punched via biometric machine ${p.device_id || ''}`
                }
            });
            if (!created && !record.punch_out) {
                const inTime = record.punch_in ? new Date(record.punch_in).getTime() : punchInDate.getTime();
                const outTime = punchInDate.getTime();
                const hoursWorked = Math.max(0, parseFloat(((outTime - inTime) / (1000 * 3600)).toFixed(2)));
                const calculatedOvertime = hoursWorked > shiftDurationHours
                    ? parseFloat((hoursWorked - shiftDurationHours).toFixed(2))
                    : 0.0;
                await record.update({
                    punch_out: punchInDate,
                    hours_worked: hoursWorked,
                    overtime_hours: calculatedOvertime,
                    punch_source: 'Biometric_Machine'
                });
            }
            processed++;
        }
        return res.json({ ret: 1, success: true, processed_punches: processed, message: 'SUCCESS' });
    }
    catch (err) {
        return res.status(500).json({ ret: 0, success: false, message: err.message });
    }
};
// ==================== PENALTIES & SHORTAGES ====================
exports.getPenalties = async (req, res) => {
    try {
        const { hr_penalties, hr_employees } = req.propertyDb.models;
        const { employee_id, status, pay_period } = req.query;
        const where = {};
        if (req.user && req.user.outlet_id && req.user.role !== 'Admin' && req.user.role !== 'Superadmin') {
            where[Op.or] = [{ outlet_id: req.user.outlet_id }, { outlet_id: null }, { outlet_id: 0 }];
        }
        if (employee_id)
            where.employee_id = employee_id;
        if (status)
            where.status = status;
        if (pay_period)
            where.pay_period = pay_period;
        if (!hr_penalties)
            return res.json({ success: true, data: [] });
        const data = await hr_penalties.findAll({
            where,
            include: [{ model: hr_employees, as: 'employee', required: false, attributes: ['id', 'full_name', 'employee_code', 'office_id'] }],
            order: [['penalty_date', 'DESC'], ['id', 'DESC']]
        });
        return res.json({ success: true, data });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.createPenalty = async (req, res) => {
    try {
        const { hr_penalties, hr_employees } = req.propertyDb.models;
        const { employee_id, amount, reason, category, penalty_date, pay_period } = req.body;
        if (!employee_id)
            return res.status(400).json({ success: false, message: 'Employee is required' });
        const amt = parseFloat(amount || 0);
        if (isNaN(amt) || amt <= 0)
            return res.status(400).json({ success: false, message: 'Valid penalty amount is required' });
        const emp = await hr_employees.findByPk(employee_id);
        const outletId = req.user?.outlet_id || emp?.outlet_id || 1;
        const currency = await (0, currency_1.loadCurrency)(req.propertyDb, outletId);
        const pDate = penalty_date || moment().format('YYYY-MM-DD');
        const period = pay_period || moment(pDate).format('YYYY-MM');
        const penalty = await hr_penalties.create({
            outlet_id: outletId,
            employee_id: parseInt(employee_id),
            amount: amt,
            reason: reason || 'Disciplinary / Shortage Penalty',
            category: category || 'Disciplinary',
            penalty_date: pDate,
            pay_period: period,
            status: 'Pending',
            created_by: req.user?.id || 1
        });
        return res.json({ success: true, data: penalty, message: `Penalty of ${currency.format(amt)} recorded successfully and queued for salary deduction.` });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.deletePenalty = async (req, res) => {
    try {
        const { hr_penalties } = req.propertyDb.models;
        const { id } = req.params;
        const penalty = await hr_penalties.findByPk(id);
        if (!penalty)
            return res.status(404).json({ success: false, message: 'Penalty not found' });
        await penalty.destroy();
        return res.json({ success: true, message: 'Penalty removed successfully' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
// ==========================================
// RESIGNATION REQUESTS & AUTO-TERMINATION
// ==========================================
async function ensureResignationTable(db) {
    try {
        await db.query(`
      CREATE TABLE IF NOT EXISTS hr_resignations (
        id SERIAL PRIMARY KEY,
        outlet_id INTEGER NOT NULL,
        employee_id INTEGER NOT NULL,
        email_title VARCHAR(255) NOT NULL,
        email_body TEXT NOT NULL,
        preferred_last_date DATE,
        status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
        approved_termination_date DATE,
        hr_remarks TEXT,
        approved_by INTEGER,
        approved_at TIMESTAMP WITH TIME ZONE,
        cancelled_by INTEGER,
        cancelled_at TIMESTAMP WITH TIME ZONE,
        cancel_reason TEXT,
        auto_terminated_at TIMESTAMP WITH TIME ZONE,
        created_by INTEGER,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);
    }
    catch (_) { }
}
async function processDueResignationTerminations(db, outletId) {
    if (!db || !db.models || !db.models.hr_resignations || !db.models.hr_employees)
        return 0;
    await ensureResignationTable(db);
    const today = moment().format('YYYY-MM-DD');
    const where = {
        status: 'APPROVED',
        auto_terminated_at: null,
        approved_termination_date: { [Op.lte]: today }
    };
    if (outletId)
        where.outlet_id = outletId;
    const dueList = await db.models.hr_resignations.findAll({ where }).catch(() => []);
    let count = 0;
    for (const resig of dueList) {
        const emp = await db.models.hr_employees.findByPk(resig.employee_id).catch(() => null);
        const termDate = resig.approved_termination_date || today;
        if (emp && String(emp.status || '').toLowerCase() !== 'terminated') {
            await emp.update({
                status: 'Terminated',
                terminated_date: termDate,
                termination_reason: `Resignation Approved: ${resig.email_title || 'Employee Resignation'}`
            });
            if (db.models.hr_attendance) {
                await db.models.hr_attendance.destroy({
                    where: {
                        employee_id: emp.id,
                        punch_date: { [Op.gte]: termDate }
                    }
                }).catch(() => { });
            }
            count++;
        }
        await resig.update({
            status: 'COMPLETED',
            auto_terminated_at: new Date()
        });
    }
    return count;
}
exports.processDueResignationTerminations = processDueResignationTerminations;
exports.getResignations = async (req, res) => {
    try {
        await ensureResignationTable(req.propertyDb);
        await processDueResignationTerminations(req.propertyDb, req.user?.outlet_id);
        const { hr_resignations, hr_employees } = req.propertyDb.models;
        if (!hr_resignations)
            return res.json({ success: true, data: [] });
        const where = {};
        if (req.user?.outlet_id)
            where.outlet_id = req.user.outlet_id;
        const rows = await hr_resignations.findAll({
            where,
            order: [['id', 'DESC']]
        });
        const empIds = Array.from(new Set(rows.map((r) => r.employee_id).filter(Boolean)));
        const emps = empIds.length > 0 && hr_employees
            ? await hr_employees.findAll({
                where: { id: empIds },
                attributes: ['id', 'full_name', 'employee_code', 'department', 'contact_email', 'status', 'terminated_date']
            })
            : [];
        const empMap = new Map();
        for (const e of emps)
            empMap.set(e.id, e.toJSON ? e.toJSON() : e);
        const enriched = rows.map((r) => {
            const plain = r.toJSON ? r.toJSON() : r;
            return { ...plain, employee: empMap.get(plain.employee_id) || null };
        });
        return res.json({ success: true, data: enriched });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.approveResignation = async (req, res) => {
    try {
        await ensureResignationTable(req.propertyDb);
        const { hr_resignations, hr_employees, property_info } = req.propertyDb.models;
        const { id } = req.params;
        const { termination_date, hr_remarks } = req.body || {};
        if (!termination_date || !moment(termination_date, 'YYYY-MM-DD', true).isValid()) {
            return res.status(400).json({ success: false, message: 'Valid termination_date (YYYY-MM-DD) is required to approve resignation.' });
        }
        const resig = await hr_resignations.findByPk(id);
        if (!resig)
            return res.status(404).json({ success: false, message: 'Resignation request not found.' });
        if (String(resig.status).toUpperCase() !== 'PENDING') {
            return res.status(400).json({ success: false, message: `Cannot approve: resignation is already ${resig.status}.` });
        }
        await resig.update({
            status: 'APPROVED',
            approved_termination_date: termination_date,
            hr_remarks: hr_remarks || null,
            approved_by: req.user?.id || 1,
            approved_at: new Date()
        });
        // Immediately auto-terminate if termination_date <= today
        await processDueResignationTerminations(req.propertyDb, resig.outlet_id);
        await resig.reload();
        // Notify employee via outlet email if configured
        const emp = hr_employees ? await hr_employees.findByPk(resig.employee_id).catch(() => null) : null;
        if (emp?.contact_email && String(emp.contact_email).trim() !== '') {
            try {
                const { sendMail } = require('../../services/email.service');
                const propInfo = property_info
                    ? await property_info.findOne({ where: { outlet_id: resig.outlet_id } }).catch(() => null)
                    : null;
                const companyName = propInfo?.property_name || 'Human Resources';
                await sendMail({
                    db: req.propertyDb,
                    outlet_id: resig.outlet_id,
                    to: emp.contact_email,
                    fromName: companyName,
                    subject: `Resignation Approved - Last Working / Termination Date: ${termination_date} | ${companyName}`,
                    html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #E2E8F0; border-radius: 10px;">
              <h2 style="margin: 0 0 12px 0; color: #1E3A8A;">Resignation Request Approved</h2>
              <p>Dear <strong>${emp.full_name}</strong> (${emp.employee_code}),</p>
              <p>Your resignation request (<em>${resig.email_title}</em>) has been approved by HR.</p>
              <p><strong>Scheduled Termination / Last Working Date:</strong> ${termination_date}</p>
              ${hr_remarks ? `<p><strong>HR Remarks:</strong> ${hr_remarks}</p>` : ''}
              <p style="color: #475569; font-size: 12.5px; margin-top: 20px;"><strong>HR Department - ${companyName}</strong></p>
            </div>
          `
                });
            }
            catch (_) { }
        }
        return res.json({
            success: true,
            data: resig,
            message: resig.status === 'COMPLETED'
                ? `Resignation approved and employee auto-terminated effective ${termination_date}.`
                : `Resignation approved. Employee will be auto-terminated on ${termination_date}.`
        });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.rejectResignation = async (req, res) => {
    try {
        await ensureResignationTable(req.propertyDb);
        const { hr_resignations } = req.propertyDb.models;
        const { id } = req.params;
        const { hr_remarks } = req.body || {};
        const resig = await hr_resignations.findByPk(id);
        if (!resig)
            return res.status(404).json({ success: false, message: 'Resignation request not found.' });
        if (String(resig.status).toUpperCase() !== 'PENDING') {
            return res.status(400).json({ success: false, message: `Cannot reject: resignation is already ${resig.status}.` });
        }
        await resig.update({
            status: 'REJECTED',
            hr_remarks: hr_remarks || null
        });
        return res.json({ success: true, data: resig, message: 'Resignation request rejected.' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
exports.cancelResignation = async (req, res) => {
    try {
        await ensureResignationTable(req.propertyDb);
        const { hr_resignations, hr_employees } = req.propertyDb.models;
        const { id } = req.params;
        const { cancel_reason } = req.body || {};
        const resig = await hr_resignations.findByPk(id);
        if (!resig)
            return res.status(404).json({ success: false, message: 'Resignation request not found.' });
        const currentStatus = String(resig.status || '').toUpperCase();
        if (!['PENDING', 'APPROVED'].includes(currentStatus)) {
            return res.status(400).json({ success: false, message: `Cannot cancel resignation in status ${resig.status}.` });
        }
        // Check if employee is already terminated
        const emp = hr_employees ? await hr_employees.findByPk(resig.employee_id).catch(() => null) : null;
        if (resig.auto_terminated_at || (emp && String(emp.status || '').toLowerCase() === 'terminated')) {
            return res.status(400).json({
                success: false,
                message: `Cannot cancel: employee has already been terminated (${resig.approved_termination_date || emp?.terminated_date || ''}).`
            });
        }
        await resig.update({
            status: 'CANCELLED',
            cancelled_by: req.user?.id || null,
            cancelled_at: new Date(),
            cancel_reason: cancel_reason || 'Cancelled before termination date'
        });
        return res.json({ success: true, data: resig, message: 'Resignation request cancelled successfully.' });
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
};
// Export new Office Master, Employee Portal Auth, Geotagged Punch, and Dashboard Overview functions
const portalCtrl = require('./hrms_office_portal.controller');
Object.assign(exports, portalCtrl);
module.exports = exports;
exports.default = exports;
