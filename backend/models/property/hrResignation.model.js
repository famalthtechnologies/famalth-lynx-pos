"use strict";
module.exports = (sequelize, DataTypes) => {
    const HrResignation = sequelize.define('hr_resignations', {
        id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
        outlet_id: { type: DataTypes.INTEGER, allowNull: false },
        employee_id: { type: DataTypes.INTEGER, allowNull: false },
        email_title: { type: DataTypes.STRING(255), allowNull: false },
        email_body: { type: DataTypes.TEXT, allowNull: false },
        preferred_last_date: { type: DataTypes.DATEONLY, allowNull: true },
        status: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'PENDING' }, // PENDING, APPROVED, REJECTED, CANCELLED, COMPLETED
        approved_termination_date: { type: DataTypes.DATEONLY, allowNull: true },
        hr_remarks: { type: DataTypes.TEXT, allowNull: true },
        approved_by: { type: DataTypes.INTEGER, allowNull: true },
        approved_at: { type: DataTypes.DATE, allowNull: true },
        cancelled_by: { type: DataTypes.INTEGER, allowNull: true },
        cancelled_at: { type: DataTypes.DATE, allowNull: true },
        cancel_reason: { type: DataTypes.TEXT, allowNull: true },
        auto_terminated_at: { type: DataTypes.DATE, allowNull: true },
        created_by: { type: DataTypes.INTEGER, allowNull: true }
    }, {
        tableName: 'hr_resignations',
        timestamps: true,
        createdAt: 'created_at',
        updatedAt: 'updated_at'
    });
    return HrResignation;
};
