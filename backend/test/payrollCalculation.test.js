"use strict";
const assert = require('node:assert/strict');
const test = require('node:test');
const { previewPayroll, runPayroll } = require('../controllers/hrms/hrms.controller');
function payrollRequest(options = {}) {
    const employee = {
        id: 5,
        full_name: 'Test Employee',
        base_salary: 2800,
        hire_date: '2026-02-01',
        shift: { weekly_offs: ['Sunday'] },
        ...options.employee
    };
    const saved = {};
    const findAll = (rows) => ({ findAll: async () => rows });
    const request = {
        body: { pay_period: '2026-02' },
        user: { id: 1, outlet_id: 7, role: 'Admin' },
        propertyDb: {
            models: {
                outlet_settings: { findOne: async () => ({
                        settings: { pay_schedule: {
                                calculation_method: options.method,
                                fixed_working_days: 26,
                                holiday_work_policy: options.holidayPolicy
                            } }
                    }) },
                hr_holidays: findAll([]),
                hr_employees: { ...findAll([employee]), findByPk: async () => employee },
                hr_attendance_punches: findAll(options.punches || []),
                hr_sales_commissions: { ...findAll(options.commissions || []), update: async () => { } },
                hr_loans: findAll(options.loans || []),
                hr_loan_transactions: { create: async () => ({ id: 1 }) },
                hr_cashier_handovers: { ...findAll(options.handovers || []), update: async () => { } },
                hr_penalties: { ...findAll(options.penalties || []), update: async () => { } },
                hr_arrears: findAll(options.arrears || []),
                hr_payroll_runs: {
                    findOne: async () => null,
                    destroy: async () => { },
                    create: async (values) => {
                        saved.run = values;
                        return { id: 11, ...values };
                    }
                },
                hr_payroll_details: { bulkCreate: async (rows) => { saved.details = rows; } }
            }
        }
    };
    return { request, saved };
}
function attendance(changes = {}) {
    return Array.from({ length: 28 }, (_, index) => index + 1)
        .filter((day) => (day - 1) % 7 !== 0)
        .map((day) => ({
        punch_date: '2026-02-' + String(day).padStart(2, '0'),
        hours_worked: 8,
        status: 'Present',
        ...changes[day]
    }));
}
async function invoke(controller, request) {
    let result;
    const response = {
        status(code) { this.code = code; return this; },
        json(value) { result = value; }
    };
    await controller(request, response);
    assert.equal(result.success, true, result.message);
    return result.data;
}
test('payroll preview reconciles each earning and deduction to persisted gross and net pay', async () => {
    const { request, saved } = payrollRequest({
        punches: attendance({
            2: { hours_worked: 6 },
            3: { hours_worked: 10 },
            4: { status: 'Half Day', hours_worked: 4 },
            5: { status: 'Unpaid Leave', hours_worked: 0 },
            6: { status: 'Absent', hours_worked: 0 }
        }),
        employee: { payStructure: { components: [
                    { id: 1, name: 'Basic Pay', type: 'Percentage', nature: 'Earning', formula: '50%' },
                    { id: 2, name: 'HRA', type: 'Percentage', nature: 'Earning', formula: '10%' },
                    { id: 3, name: 'Allowance A', type: 'Fixed', nature: 'Earning' },
                    { id: 4, name: 'Allowance B', type: 'Fixed', nature: 'Earning' },
                    { id: 5, name: 'Insurance', type: 'Fixed', nature: 'Deduction', formula: '25' },
                    { id: 6, name: 'Retirement', type: 'Percentage', nature: 'Deduction', formula: '5%' }
                ] } },
        commissions: [{ commission_amount: '12.34' }],
        loans: [{ id: 1, monthly_emi: '75', remaining_balance: '50', save: async () => { } }],
        handovers: [{ variance: '-7.66' }],
        penalties: [{ amount: '12.34' }],
        arrears: [
            { type: 'Bonus', amount: '20.55', save: async () => { } },
            { type: 'Arrear', amount: '30.66', save: async () => { } }
        ]
    });
    const [row] = await invoke(previewPayroll, request);
    const calculation = row.components_breakdown.payroll_calculation;
    assert.equal(row.salary_days, 25.5);
    assert.equal(row.prorated_salary, 2550);
    assert.equal(calculation.basic_earning, 1275);
    assert.deepEqual(Object.fromEntries(calculation.salary_components.map(c => [c.name, [c.nature, c.amount]])), {
        HRA: ['Earning', 127.5],
        'Allowance A': ['Earning', 573.75],
        'Allowance B': ['Earning', 573.75],
        Insurance: ['Deduction', 25],
        Retirement: ['Deduction', 63.75]
    });
    assert.equal(row.overtime_pay, 37.5);
    assert.equal(row.less_hours_debit_amount, 25);
    assert.equal(row.unpaid_leave_deduction_amount, 100);
    assert.equal(row.absent_deduction_amount, 150);
    assert.equal(row.loan_deduction, 50);
    assert.equal(row.penalty_deduction, 20);
    assert.equal(row.gross_pay, 2651.05);
    assert.equal(row.total_deductions, 183.75);
    assert.equal(row.net_pay, 2467.30);
    await invoke(runPayroll, request);
    assert.equal(saved.run.total_net, row.net_pay);
    assert.equal(saved.run.total_gross, row.gross_pay);
    assert.equal(saved.run.total_deductions, row.total_deductions);
    assert.equal(saved.details[0].net_pay, row.net_pay);
    assert.equal(saved.details[0].components_breakdown.attendance_analytics.salary_days, 25.5);
    assert.equal(saved.details[0].components_breakdown.payroll_calculation.penalty_deduction, 20);
});
test('fixed days deduct missed shifts and working days use a full-month divisor for new hires', async () => {
    const fixed = payrollRequest({
        method: 'Fixed Days',
        punches: attendance({ 2: { status: 'Absent', hours_worked: 0 } }),
        employee: { base_salary: 2600 }
    });
    const [fixedRow] = await invoke(previewPayroll, fixed.request);
    assert.equal(fixedRow.salary_days, 25);
    assert.equal(fixedRow.net_pay, 2500);
    const working = payrollRequest({
        method: 'Working Days',
        punches: attendance().filter(punch => punch.punch_date >= '2026-02-15'),
        employee: { base_salary: 2400, hire_date: '2026-02-15' }
    });
    const [workingRow] = await invoke(previewPayroll, working.request);
    assert.equal(workingRow.salary_days, 12);
    assert.equal(workingRow.net_pay, 1200);
});
test('holiday work follows the configured pay or comp-off policy', async () => {
    const punches = [...attendance(), { punch_date: '2026-02-01', hours_worked: 8, status: 'Present' }];
    const scenarios = [
        ['Normal Pay', 0, 0, 2800],
        ['Paid Overtime', 150, 0, 2950],
        ['Comp Off', 0, 1, 2800]
    ];
    for (const [holidayPolicy, overtime, compOff, net] of scenarios) {
        const { request } = payrollRequest({ punches, holidayPolicy });
        const [row] = await invoke(previewPayroll, request);
        assert.equal(row.overtime_pay, overtime, holidayPolicy);
        assert.equal(row.earned_comp_offs, compOff, holidayPolicy);
        assert.equal(row.net_pay, net, holidayPolicy);
    }
});
