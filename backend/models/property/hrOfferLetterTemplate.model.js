"use strict";
module.exports = (sequelize, DataTypes) => {
    const HrOfferLetterTemplate = sequelize.define('hr_offer_letter_templates', {
        id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
        outlet_id: { type: DataTypes.INTEGER, allowNull: false },
        template_name: { type: DataTypes.STRING(150), allowNull: false },
        is_default: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        page1_title: { type: DataTypes.STRING(255), allowNull: true },
        page1_body: { type: DataTypes.TEXT, allowNull: true },
        page2_title: { type: DataTypes.STRING(255), allowNull: true },
        page2_body: { type: DataTypes.TEXT, allowNull: true },
        page3_title: { type: DataTypes.STRING(255), allowNull: true },
        page3_body: { type: DataTypes.TEXT, allowNull: true },
        page4_title: { type: DataTypes.STRING(255), allowNull: true },
        page4_body: { type: DataTypes.TEXT, allowNull: true },
        training_type: { type: DataTypes.STRING(30), allowNull: true, defaultValue: 'Paid' },
        training_duration_days: { type: DataTypes.INTEGER, allowNull: true, defaultValue: 30 },
        probation_months: { type: DataTypes.INTEGER, allowNull: true, defaultValue: 3 },
        notice_period_days: { type: DataTypes.INTEGER, allowNull: true, defaultValue: 30 },
        notice_salary_policy: { type: DataTypes.TEXT, allowNull: true },
        before_resign_policy: { type: DataTypes.TEXT, allowNull: true },
        increment_rule: { type: DataTypes.TEXT, allowNull: true },
        global_company_policy: { type: DataTypes.TEXT, allowNull: true },
        hr_signatory_name: { type: DataTypes.STRING(150), allowNull: true },
        hr_signatory_title: { type: DataTypes.STRING(150), allowNull: true },
        hr_signature_base64: { type: DataTypes.TEXT, allowNull: true },
        company_signatory_name: { type: DataTypes.STRING(150), allowNull: true },
        company_signatory_title: { type: DataTypes.STRING(150), allowNull: true },
        company_stamp_base64: { type: DataTypes.TEXT, allowNull: true },
        show_verified_stamp: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        created_by: { type: DataTypes.INTEGER, allowNull: true }
    }, {
        tableName: 'hr_offer_letter_templates',
        timestamps: true,
        createdAt: 'created_at',
        updatedAt: 'updated_at'
    });
    return HrOfferLetterTemplate;
};
