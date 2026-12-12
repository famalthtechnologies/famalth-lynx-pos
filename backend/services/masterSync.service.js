"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensureMasterDatabaseSync = exports.syncSingleOutletToMaster = void 0;
const master_1 = __importDefault(require("../models/master"));
const masterSync_1 = require("../utils/masterSync");
Object.defineProperty(exports, "ensureMasterDatabaseSync", { enumerable: true, get: function () { return masterSync_1.ensureMasterDatabaseSync; } });
const syncSingleOutletToMaster = async (db, outlet) => {
    return (0, masterSync_1.syncDatabaseOutletToMaster)((0, master_1.default)(db), outlet);
};
exports.syncSingleOutletToMaster = syncSingleOutletToMaster;
exports.default = {
    syncSingleOutletToMaster: exports.syncSingleOutletToMaster,
    ensureMasterDatabaseSync: masterSync_1.ensureMasterDatabaseSync
};
