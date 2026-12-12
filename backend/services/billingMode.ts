import { QueryTypes } from 'sequelize';
import propertyDb from '../db/propertyDb';

export async function billingReleased(): Promise<boolean> {
  try {
    const [row] = await propertyDb.query<{ released: boolean }>(
      'SELECT released FROM master_billing_mode WHERE singleton = true',
      { type: QueryTypes.SELECT },
    );
    return row?.released === true;
  } catch (error) {
    console.error('Billing mode unavailable. Client billing disabled.', error);
    return false;
  }
}
