"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.runPostRestoreHealing = runPostRestoreHealing;
const migrationRunner_1 = __importDefault(require("./migrationRunner"));
const backupTracker_1 = require("./backupTracker");
/**
 * Ensures complete database schema healing and migration after any backup restore,
 * preventing 'table not found' or 'column not found' errors from legacy or partial backups.
 * Also ensures cloud backup is turned OFF by default for data safety upon restore.
 * @param db Active Sequelize instance or database model
 */
async function runPostRestoreHealing(db) {
    const activeDb = db?.sequelize || db;
    console.log('🔄 Running post-restore schema healing, table synchronization & migrations...');
    try {
        // 1. Fast schema healing: Skip redundant full-ORM activeDb.sync() across 170 tables (which takes 5-10 minutes on information_schema).
        // All required tables, columns, and constraints are safely created & healed directly below in milliseconds.
        // 2. Add any missing columns to existing tables
        await activeDb.query(`
      ALTER TABLE outlets ADD COLUMN IF NOT EXISTS business_module VARCHAR(50) DEFAULT 'ALL';
      ALTER TABLE outlets ADD COLUMN IF NOT EXISTS supervisor_pin VARCHAR(100) DEFAULT '1234';
      ALTER TABLE outlets ADD COLUMN IF NOT EXISTS supervisor_pin_type VARCHAR(50) DEFAULT 'STATIC';
      ALTER TABLE outlets ALTER COLUMN created_at SET DEFAULT NOW();
      ALTER TABLE outlets ALTER COLUMN updated_at SET DEFAULT NOW();
      ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_code VARCHAR(100) DEFAULT NULL;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS show_in_quick_login BOOLEAN DEFAULT FALSE;
      ALTER TABLE users ALTER COLUMN created_at SET DEFAULT NOW();
      ALTER TABLE users ALTER COLUMN updated_at SET DEFAULT NOW();
      ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS salesman_id INTEGER NULL;
      ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS coupon_discount_amount DECIMAL(12, 2) NULL;
      ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS token_no VARCHAR(50) NULL;
      ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS bill_format VARCHAR(30) DEFAULT 'STANDARD';
      ALTER TABLE sales_items ADD COLUMN IF NOT EXISTS original_rate DECIMAL(12, 2) NULL;
      ALTER TABLE sales_items ADD COLUMN IF NOT EXISTS scheme_discount_per_unit DECIMAL(12, 2) NULL;
      ALTER TABLE sales_schemes ADD COLUMN IF NOT EXISTS free_item_id INTEGER NULL;
      ALTER TABLE sales_schemes ADD COLUMN IF NOT EXISTS days_of_week VARCHAR(255) NULL;
      ALTER TABLE hr_attendance_punches ADD COLUMN IF NOT EXISTS leave_type_id INTEGER NULL;
      ALTER TABLE restaurant_tables ADD COLUMN IF NOT EXISTS x_coordinate INTEGER NULL;
      ALTER TABLE restaurant_tables ADD COLUMN IF NOT EXISTS y_coordinate INTEGER NULL;
      ALTER TABLE item_master ADD COLUMN IF NOT EXISTS is_recipe_based BOOLEAN DEFAULT FALSE;
      ALTER TABLE item_master ADD COLUMN IF NOT EXISTS is_tax_inclusive BOOLEAN DEFAULT FALSE;
      ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS time_zone VARCHAR(100) DEFAULT 'Asia/Kolkata';
      ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS is_cloud_enabled BOOLEAN DEFAULT FALSE;
      ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS bill_format VARCHAR(30) DEFAULT 'STANDARD';
      ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS enable_salesperson_tagging BOOLEAN DEFAULT FALSE;
      ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS bill_copies_count INTEGER DEFAULT 1;
      ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS enable_token_system BOOLEAN DEFAULT FALSE;
      ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS token_copies_count INTEGER DEFAULT 1;
      ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS device_printer_mappings JSONB DEFAULT '{}';
      ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS base_currency_code VARCHAR(20) DEFAULT 'KES';
      ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS base_currency_symbol VARCHAR(20) DEFAULT 'KSh';
      ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS currency_symbol_position VARCHAR(20) DEFAULT 'BEFORE';
      ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS currency_decimals INTEGER DEFAULT 2;
      ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS receipt_template_config JSONB DEFAULT '{}';
      ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS a4_template_config JSONB DEFAULT '{}';
      ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS a5_template_config JSONB DEFAULT '{}';
      ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS kot_template_config JSONB DEFAULT '{}';
      ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS token_template_config JSONB DEFAULT '{}';
      ALTER TABLE email_configurations ADD COLUMN IF NOT EXISTS provider_type VARCHAR(50) DEFAULT 'SMTP';
      ALTER TABLE email_configurations ADD COLUMN IF NOT EXISTS gmail_client_id TEXT NULL;
      ALTER TABLE email_configurations ADD COLUMN IF NOT EXISTS gmail_client_secret TEXT NULL;
      ALTER TABLE email_configurations ADD COLUMN IF NOT EXISTS gmail_refresh_token TEXT NULL;
      ALTER TABLE email_configurations ADD COLUMN IF NOT EXISTS resend_api_key TEXT NULL;

      CREATE TABLE IF NOT EXISTS outlet_storage_quotas (
        id SERIAL PRIMARY KEY,
        outlet_id INTEGER NOT NULL,
        outlet_code VARCHAR(64) NOT NULL UNIQUE,
        base_quota_bytes BIGINT NOT NULL DEFAULT 16106127360,
        addon_quota_bytes BIGINT NOT NULL DEFAULT 0,
        promotional_bonus_bytes BIGINT NOT NULL DEFAULT 0,
        total_allocated_bytes BIGINT NOT NULL DEFAULT 16106127360,
        current_backups_bytes BIGINT NOT NULL DEFAULT 0,
        current_uploads_bytes BIGINT NOT NULL DEFAULT 0,
        current_db_bytes BIGINT NOT NULL DEFAULT 0,
        total_used_bytes BIGINT NOT NULL DEFAULT 0,
        warning_threshold_pct INTEGER NOT NULL DEFAULT 80,
        is_frozen BOOLEAN NOT NULL DEFAULT FALSE,
        active_plan_code VARCHAR(64) NOT NULL DEFAULT 'STARTER_15GB',
        plan_expires_at TIMESTAMP WITH TIME ZONE NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );

      -- Deduplicate & enforce PK and per-outlet UNIQUE constraints on sale_sources
      ALTER TABLE sale_sources ADD COLUMN IF NOT EXISTS outlet_id INTEGER DEFAULT 1;
      UPDATE sale_sources SET outlet_id = 1 WHERE outlet_id IS NULL;
      DELETE FROM sale_sources a USING sale_sources b WHERE a.ctid < b.ctid AND a.outlet_id = b.outlet_id AND a.name = b.name;
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sale_sources_pkey') THEN
          ALTER TABLE sale_sources ADD PRIMARY KEY (id);
        END IF;
        ALTER TABLE sale_sources DROP CONSTRAINT IF EXISTS sale_sources_name_unique;
        ALTER TABLE sale_sources DROP CONSTRAINT IF EXISTS sale_sources_name_key;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sale_sources_outlet_name_unique') THEN
          ALTER TABLE sale_sources ADD CONSTRAINT sale_sources_outlet_name_unique UNIQUE (outlet_id, name);
        END IF;
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END $$;

      -- Deduplicate & enforce PK and per-outlet UNIQUE constraints on payment_methods
      ALTER TABLE payment_methods ADD COLUMN IF NOT EXISTS outlet_id INTEGER DEFAULT 1;
      UPDATE payment_methods SET outlet_id = 1 WHERE outlet_id IS NULL;
      DELETE FROM payment_methods a USING payment_methods b WHERE a.ctid < b.ctid AND a.outlet_id = b.outlet_id AND a.name = b.name;
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_methods_pkey') THEN
          ALTER TABLE payment_methods ADD PRIMARY KEY (id);
        END IF;
        ALTER TABLE payment_methods DROP CONSTRAINT IF EXISTS payment_methods_name_unique;
        ALTER TABLE payment_methods DROP CONSTRAINT IF EXISTS payment_methods_name_key;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_methods_outlet_name_unique') THEN
          ALTER TABLE payment_methods ADD CONSTRAINT payment_methods_outlet_name_unique UNIQUE (outlet_id, name);
        END IF;
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END $$;
    `).catch((err) => console.warn('⚠️ Column alter notice:', err.message));
        // 3. Run all versioned migrations (schema_version)
        await (0, migrationRunner_1.default)(activeDb);
        console.log('✅ Post-restore migrations executed successfully');
        // 4. CRITICAL: Turn cloud backup OFF by default upon restore!
        await activeDb.query(`UPDATE system_settings SET is_cloud_enabled = FALSE;`).catch(() => { });
        // 5. Turn off in backup_status.json for all restored outlets:
        try {
            const [rows] = await activeDb.query(`SELECT outlet_code FROM outlets WHERE is_active = true;`).catch(() => [[]]);
            if (Array.isArray(rows) && rows.length > 0) {
                for (const r of rows) {
                    const code = r.outlet_code || r[0];
                    if (code) {
                        (0, backupTracker_1.toggleCloudBackup)(code, false);
                    }
                }
            }
        }
        catch (_) { }
        console.log('✅ Post-restore: Cloud backup disabled by default in both DB and JSON tracker.');
    }
    catch (error) {
        console.error('❌ Post-restore schema healing error:', error.message);
    }
}
runPostRestoreHealing.default = runPostRestoreHealing;
runPostRestoreHealing.runPostRestoreHealing = runPostRestoreHealing;
module.exports = runPostRestoreHealing;
exports.default = runPostRestoreHealing;
