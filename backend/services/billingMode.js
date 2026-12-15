"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.billingReleased = billingReleased;
const sequelize_1 = require("sequelize");
const propertyDb_1 = __importDefault(require("../db/propertyDb"));
async function billingReleased() {
    try {
        const [row] = await propertyDb_1.default.query('SELECT released FROM master_billing_mode WHERE singleton = true', { type: sequelize_1.QueryTypes.SELECT });
        return row?.released === true;
    }
    catch (error) {
        console.error('Billing mode unavailable. Client billing disabled.', error);
        return false;
    }
}
