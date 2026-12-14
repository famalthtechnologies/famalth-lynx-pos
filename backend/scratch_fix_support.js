"use strict";
const propertyDb = require('./dist/db/propertyDb').default || require('./dist/db/propertyDb');
async function migrateTransport() {
    try {
        await propertyDb.authenticate();
        console.log('Database connected.');
        // 1. Create transport_vehicles
        await propertyDb.query(`
      CREATE TABLE IF NOT EXISTS transport_vehicles (
        id SERIAL PRIMARY KEY,
        outlet_id INTEGER NOT NULL,
        vehicle_number VARCHAR(50) NOT NULL,
        vehicle_type VARCHAR(50) NOT NULL,
        capacity_tonnage NUMERIC(10,2) DEFAULT 0.00,
        capacity_unit VARCHAR(20) DEFAULT 'Tons',
        model VARCHAR(100),
        status VARCHAR(30) DEFAULT 'AVAILABLE',
        current_trip_id VARCHAR(50),
        current_driver_id INTEGER,
        is_active BOOLEAN DEFAULT TRUE,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
        console.log('✅ transport_vehicles table created/verified.');
        // 2. Create transport_drivers
        await propertyDb.query(`
      CREATE TABLE IF NOT EXISTS transport_drivers (
        id SERIAL PRIMARY KEY,
        outlet_id INTEGER NOT NULL,
        driver_name VARCHAR(100) NOT NULL,
        phone VARCHAR(30) NOT NULL,
        license_number VARCHAR(50),
        address TEXT,
        status VARCHAR(30) DEFAULT 'AVAILABLE',
        current_vehicle_id INTEGER,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
        console.log('✅ transport_drivers table created/verified.');
        // 3. Add columns to delivery_challan_headers
        const challanColumns = [
            { name: 'vehicle_id', type: 'INTEGER' },
            { name: 'vehicle_number', type: 'VARCHAR(50)' },
            { name: 'vehicle_type', type: 'VARCHAR(50)' },
            { name: 'driver_id', type: 'INTEGER' },
            { name: 'driver_name', type: 'VARCHAR(100)' },
            { name: 'driver_phone', type: 'VARCHAR(30)' },
            { name: 'trip_id', type: 'VARCHAR(50)' },
            { name: 'delivery_status', type: "VARCHAR(30) DEFAULT 'PENDING'" },
            { name: 'delivery_otp', type: 'VARCHAR(10)' },
            { name: 'delivered_at', type: 'TIMESTAMP' },
            { name: 'delivered_by_remark', type: 'TEXT' },
            { name: 'delivery_proof', type: 'TEXT' },
            { name: 'e_way_bill_no', type: 'VARCHAR(50)' },
            { name: 'destination_address', type: 'TEXT' }
        ];
        for (const col of challanColumns) {
            await propertyDb.query(`
        ALTER TABLE delivery_challan_headers 
        ADD COLUMN IF NOT EXISTS ${col.name} ${col.type};
      `);
        }
        console.log('✅ delivery_challan_headers updated with transport columns.');
        process.exit(0);
    }
    catch (err) {
        console.error('Migration error:', err);
        process.exit(1);
    }
}
migrateTransport();
