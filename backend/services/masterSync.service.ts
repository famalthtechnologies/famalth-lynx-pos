import initMasterModels from '../models/master';
import { syncDatabaseOutletToMaster, ensureMasterDatabaseSync } from '../utils/masterSync';

export const syncSingleOutletToMaster = async (db: any, outlet: any) => {
    return syncDatabaseOutletToMaster(initMasterModels(db), outlet);
};

export { ensureMasterDatabaseSync };

export default {
    syncSingleOutletToMaster,
    ensureMasterDatabaseSync
};
