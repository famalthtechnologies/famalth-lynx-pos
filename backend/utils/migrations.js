"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.migrations = void 0;
exports.migrations = [
    {
        version: 1,
        description: "Initial schema",
        up: async (db) => {
            await db.query(`
BEGIN;

-- -- =========================
-- -- OUTLETS 
-- -- =========================
CREATE TABLE IF NOT EXISTS outlets (
  id SERIAL PRIMARY KEY,
  outlet_code VARCHAR(20) UNIQUE,
  outlet_name VARCHAR(100),
  outlet_type VARCHAR(50),
  business_module VARCHAR(50) DEFAULT 'ALL',
  contact_email VARCHAR(150),          -- Used to send password reset links or OTPs
  contact_phone VARCHAR(20),           -- Used for SMS verification
  recovery_pin_hash VARCHAR(255),      -- A hashed 4 or 6-digit PIN set during initial setup specifically for recovery
  tax_id VARCHAR(50),
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ===============================
-- USERS
-- ===============================

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL,
  username VARCHAR(50) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name VARCHAR(100) NOT NULL,
  mobile VARCHAR(15),
  role VARCHAR(30) NOT NULL,  -- ADMIN, STORE, ACCOUNTS
  max_discount_percent NUMERIC(5,2) DEFAULT 100.00,
  is_active BOOLEAN DEFAULT TRUE,
  last_login TIMESTAMP,
  reset_token VARCHAR(255),
  reset_token_expires TIMESTAMP,
  contact_email VARCHAR(150),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


-- ===============================
-- SUPPLIER MASTER
-- ===============================
CREATE TABLE IF NOT EXISTS supplier_master (
  id SERIAL PRIMARY KEY,

  outlet_id INT NOT NULL REFERENCES outlets(id),

  supplier_code VARCHAR(30) NOT NULL,
  supplier_name VARCHAR(150) NOT NULL,
  address TEXT,
  phone VARCHAR(20),
  is_active BOOLEAN DEFAULT TRUE,
  tax_id_number VARCHAR(100),
  tax_id_type VARCHAR(50),
   tax_country_code VARCHAR(10),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (outlet_id, supplier_code)
);


-- ===============================
-- ITEM MASTER
-- ===============================

CREATE TABLE IF NOT EXISTS item_groups (
    id SERIAL PRIMARY KEY,
    outlet_id INTEGER NOT NULL,
    group_name VARCHAR(100) NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS item_subcategories (
    id SERIAL PRIMARY KEY,
    outlet_id INTEGER NOT NULL,
    group_id INTEGER NOT NULL REFERENCES item_groups(id),
    subcategory_name VARCHAR(100) NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS brands (
    id SERIAL PRIMARY KEY,
    outlet_id INTEGER NOT NULL,
    brand_name VARCHAR(100) NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS item_master (
  id SERIAL PRIMARY KEY,

  outlet_id INT NOT NULL REFERENCES outlets(id),

  item_code VARCHAR(30) NOT NULL,
  item_name VARCHAR(150) NOT NULL,

  item_group VARCHAR(100) NOT NULL,
  sub_category VARCHAR(100) NOT NULL,
  brand VARCHAR(100),

  unit VARCHAR(20) NOT NULL,

  rate NUMERIC(12,2) DEFAULT 0,
  opening_balance NUMERIC(12,2) DEFAULT 0,

  min_level INT DEFAULT 0,
  max_level INT DEFAULT 0,

  stockable BOOLEAN DEFAULT TRUE,
  is_active BOOLEAN DEFAULT TRUE,
  group_id INTEGER REFERENCES item_groups(id),
  subcategory_id INTEGER REFERENCES item_subcategories(id),
  brand_id INTEGER REFERENCES brands(id),

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (outlet_id, item_code)
);


-- ===============================
-- SUPPLIER BILL
-- ===============================

CREATE TABLE IF NOT EXISTS supplier_bills (
  id SERIAL PRIMARY KEY,

  outlet_id INT NOT NULL REFERENCES outlets(id),
  supplier_id INT NOT NULL REFERENCES supplier_master(id),

  bill_no VARCHAR(50) NOT NULL,
  bill_date DATE NOT NULL,

  bill_amount NUMERIC(12,2) NOT NULL,
  paid_amount NUMERIC(12,2) DEFAULT 0,

  status VARCHAR(20) 
    CHECK (status IN ('PAID','UNPAID','PARTIAL'))
    DEFAULT 'UNPAID',

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (outlet_id, supplier_id, bill_no)
);

-- ===============================
-- SUPPLIER PAYMENT
-- ===============================

CREATE TABLE IF NOT EXISTS supplier_payments (
  id SERIAL PRIMARY KEY,

  outlet_id INT NOT NULL REFERENCES outlets(id),
  supplier_id INT NOT NULL REFERENCES supplier_master(id),
  bill_id INT NOT NULL REFERENCES supplier_bills(id),

  payment_date DATE NOT NULL,
  amount NUMERIC(12,2) NOT NULL,

  payment_mode VARCHAR(20)
    CHECK (payment_mode IN ('CASH','CARD','UPI','BANK')),

  reference_no VARCHAR(50),
  created_by INT REFERENCES users(id),

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ===============================
-- STOCK LOCATION MASTER
-- ===============================
CREATE TABLE IF NOT EXISTS stock_locations (
  id SERIAL PRIMARY KEY,

  outlet_id INT NOT NULL REFERENCES outlets(id),

  location_code VARCHAR(30) NOT NULL,
  location_name VARCHAR(150) NOT NULL,
  description TEXT,

  is_active BOOLEAN DEFAULT TRUE,

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (outlet_id, location_code)
);

-- ===============================
-- NUMBERING SETTINGS
-- ===============================
CREATE TABLE IF NOT EXISTS numbering_settings (
  id SERIAL PRIMARY KEY,

  outlet_id INT NOT NULL REFERENCES outlets(id),

  module VARCHAR(50) NOT NULL,
  start_date DATE NOT NULL,

  start_no INT NOT NULL,
  prefix VARCHAR(20),
  postfix VARCHAR(20),

  last_used_no INT DEFAULT 0,

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (outlet_id, module)
);

-- ===============================
-- PROPERTY INFORMATION
-- ===============================
CREATE TABLE IF NOT EXISTS property_info (
  id SERIAL PRIMARY KEY,

  outlet_id INT NOT NULL REFERENCES outlets(id),

  property_name VARCHAR(150) NOT NULL,
  legal_name VARCHAR(150),

  address TEXT,
  city VARCHAR(100),
  state VARCHAR(100),
  pin_code VARCHAR(10),

  contact_person VARCHAR(100),
  mobile VARCHAR(20),
  email VARCHAR(100),

  gst_no VARCHAR(20),
  pan_no VARCHAR(20),
  fssai_no VARCHAR(30),
  drug_license_no VARCHAR(50),

  logo_path TEXT,

  is_active BOOLEAN DEFAULT TRUE,

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (outlet_id)
);

-- ===============================
-- SYSTEM / INVENTORY SETTINGS
-- ===============================
CREATE TABLE IF NOT EXISTS system_settings (
  id SERIAL PRIMARY KEY,

  outlet_id INT NOT NULL REFERENCES outlets(id),

  auto_reorder BOOLEAN DEFAULT TRUE,
  outlet_max_discount_percent NUMERIC(5,2) DEFAULT 100.00,
  allow_negative_stock BOOLEAN DEFAULT FALSE,
  damage_approval_required BOOLEAN DEFAULT TRUE,
  enable_audit_log BOOLEAN DEFAULT TRUE,
  auto_print_on_save BOOLEAN DEFAULT FALSE,

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

  UNIQUE (outlet_id)
);


-- ===============================
-- PERMISSIONS
-- ===============================

CREATE TABLE IF NOT EXISTS permissions (
  id SERIAL PRIMARY KEY,
  perm_key VARCHAR(50) UNIQUE NOT NULL,
  perm_label VARCHAR(100) NOT NULL
);

-- ===============================
-- USER PERMISSIONS
-- ===============================

CREATE TABLE IF NOT EXISTS user_permissions (
  id SERIAL PRIMARY KEY,
  user_id INT REFERENCES users(id) ON DELETE CASCADE,
  perm_key VARCHAR(50)
);
-- ===============================
-- AUDIT LOG
-- ===============================

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,

  outlet_id INT NOT NULL,
  user_id INT REFERENCES users(id),

  module VARCHAR(50),          -- ITEM_MASTER, ISSUE, RECEIVING, LOGIN, etc
  action VARCHAR(50),          -- CREATE, UPDATE, DELETE, LOGIN, LOGOUT
  table_name VARCHAR(50),
  record_id INT,

  old_data JSONB,              -- before change
  new_data JSONB,              -- after change

  ip_address VARCHAR(45),
  user_agent TEXT,

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_module ON audit_logs(module);
CREATE INDEX IF NOT EXISTS idx_audit_date ON audit_logs(created_at);



-- ===============================
-- PURCHASE ORDER
-- ===============================

CREATE TABLE IF NOT EXISTS purchase_orders (
  id SERIAL PRIMARY KEY,

  outlet_id INT NOT NULL,
  po_no VARCHAR(30) UNIQUE NOT NULL,
  manual_no VARCHAR(30),

  supplier_id INT REFERENCES supplier_master(id),
  po_date DATE NOT NULL,

  total_amount NUMERIC(12,2) DEFAULT 0,
  status VARCHAR(20) DEFAULT 'OPEN', -- OPEN / CLOSED / CANCELLED

  created_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ===============================
-- PURCHASE ORDER ITEMS
-- ===============================

CREATE TABLE IF NOT EXISTS purchase_order_items (
  id SERIAL PRIMARY KEY,
  po_id INT REFERENCES purchase_orders(id) ON DELETE CASCADE,
  item_id INT REFERENCES item_master(id),
  item_code VARCHAR(30),
  item_name VARCHAR(150),
  brand VARCHAR(100),
  unit VARCHAR(20),
  qty NUMERIC(12,2) NOT NULL,
  rate NUMERIC(12,2) NOT NULL,
  amount NUMERIC(12,2) NOT NULL,
  department VARCHAR(150)
);

-- ===============================
-- RECEIVING RECEIVING
-- ===============================



CREATE TABLE IF NOT EXISTS goods_receipts (
  id SERIAL PRIMARY KEY,

  outlet_id INT NOT NULL,
  grn_no VARCHAR(30) UNIQUE NOT NULL,
  manual_no VARCHAR(30),

  po_no VARCHAR(30),
  supplier_id INT REFERENCES supplier_master(id),

  receipt_date DATE NOT NULL,
  supplier_bill_no VARCHAR(50),

  total_amount NUMERIC(12,2) DEFAULT 0,
  total_gst NUMERIC(12,2) DEFAULT 0,
  net_amount NUMERIC(12,2) DEFAULT 0,

  status VARCHAR(20) DEFAULT 'OPEN', -- OPEN / CLOSE

  created_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


-- ===============================
-- RECEIVING RECEIVING ITEMS
-- ===============================

CREATE TABLE IF NOT EXISTS goods_receipt_items (
  id SERIAL PRIMARY KEY,

  grn_id INT REFERENCES goods_receipts(id) ON DELETE CASCADE,
  item_code VARCHAR(30),
  item_name VARCHAR(150),
  brand VARCHAR(100),
  unit VARCHAR(20),

  qty NUMERIC(12,2) NOT NULL,
  rate NUMERIC(12,2) NOT NULL,
  tax NUMERIC(5,2) NOT NULL,

  amount NUMERIC(12,2) NOT NULL,
  gst_amount NUMERIC(12,2) NOT NULL,
  expiry_date DATE
);

-- ===============================
-- STOCK LEDGER
-- ===============================


CREATE TABLE IF NOT EXISTS stock_ledger (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL,
  item_code VARCHAR(30),
  txn_date DATE,
  txn_type VARCHAR(20), -- IN / OUT / RETURN / DAMAGE
  ref_no VARCHAR(30),

  qty_in NUMERIC(12,2) DEFAULT 0,
  qty_out NUMERIC(12,2) DEFAULT 0,
  balance NUMERIC(12,2),

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


-- ===============================
-- ISSUE HEADER
-- ===============================

CREATE TABLE IF NOT EXISTS issue_headers (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL,
  issue_no VARCHAR(30) UNIQUE NOT NULL,
  department VARCHAR(100),
  indent_no VARCHAR(50),
  issue_type VARCHAR(30),
  issue_date DATE NOT NULL,
  open_request_no VARCHAR(50),
  status VARCHAR(20) DEFAULT 'OPEN',
  created_by INT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ===============================
-- ISSUE ITEMS
-- ===============================

CREATE TABLE IF NOT EXISTS issue_items (
  id SERIAL PRIMARY KEY,
  issue_id INT REFERENCES issue_headers(id) ON DELETE CASCADE,
  item_id INT REFERENCES item_master(id),
  qty NUMERIC(12,2) NOT NULL CHECK (qty > 0),
  rate NUMERIC(12,2) NOT NULL,
  tax NUMERIC(5,2) DEFAULT 0,
  amount NUMERIC(12,2),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ===============================
-- DAMAGE HEADER
-- ===============================

CREATE TABLE IF NOT EXISTS damage_headers (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL,
  damage_no VARCHAR(30) UNIQUE NOT NULL,
  damage_date DATE NOT NULL,
  total_value NUMERIC(12,2) DEFAULT 0,
  status VARCHAR(20) DEFAULT 'OPEN',
  created_by INT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ===============================
-- DAMAGE ITEMS
-- ===============================

CREATE TABLE IF NOT EXISTS damage_items (
  id SERIAL PRIMARY KEY,
  damage_id INT REFERENCES damage_headers(id) ON DELETE CASCADE,
  item_id INT REFERENCES item_master(id),
  qty NUMERIC(12,2) NOT NULL CHECK (qty > 0),
  rate NUMERIC(12,2) NOT NULL,
  remarks TEXT,
  amount NUMERIC(12,2),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ===============================
-- RETURN HEADERS
-- ===============================


CREATE TABLE IF NOT EXISTS return_headers (
  id SERIAL PRIMARY KEY,
  return_no VARCHAR(30) UNIQUE NOT NULL,
  issue_id INT NOT NULL REFERENCES issue_headers(id),
  return_date DATE NOT NULL,
  outlet_id INT NOT NULL,
  created_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ===============================
-- RETURN ITEMS
-- ===============================

CREATE TABLE IF NOT EXISTS return_items (
  id SERIAL PRIMARY KEY,
  return_id INT NOT NULL REFERENCES return_headers(id) ON DELETE CASCADE,
  issue_item_id INT NOT NULL REFERENCES issue_items(id),
  item_id INT NOT NULL REFERENCES item_master(id),
  qty NUMERIC(12,2) NOT NULL CHECK (qty > 0),
  rate NUMERIC(12,2) NOT NULL
);

-- ===============================
-- REQUEST ITEMS
-- ===============================


CREATE TABLE IF NOT EXISTS request_headers (
  id SERIAL PRIMARY KEY,
  request_no VARCHAR(30) UNIQUE NOT NULL,
  department VARCHAR(100) NOT NULL,
  request_date DATE NOT NULL,
  open_request_no VARCHAR(30),
  status VARCHAR(20) DEFAULT 'OPEN',
  outlet_id INT NOT NULL,
  created_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE IF NOT EXISTS system_notifications (
    id SERIAL PRIMARY KEY,
    outlet_id INT,
    module VARCHAR(50),
    title VARCHAR(150),
    message TEXT,
    type VARCHAR(30), -- INFO | WARNING | ERROR | SUCCESS
    entity_id INT,
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT NOW()
);
-- ===============================
-- REQUEST ITEMS
-- ===============================


-- CREATE OR REPLACE FUNCTION notify_low_stock()
-- RETURNS trigger AS $$
-- BEGIN
--    IF NEW.qty < NEW.min_level THEN
--       INSERT INTO system_notifications
--       (outlet_id,module,title,message,type)
--       VALUES
--       (NEW.outlet_id,'STOCK','Low Stock Alert',
--        NEW.item_name || ' below minimum level','WARNING');
--    END IF;

--    RETURN NEW;
-- END;
-- $$ LANGUAGE plpgsql;

-- CREATE TRIGGER trg_low_stock
-- AFTER UPDATE ON stock_balance
-- FOR EACH ROW
-- EXECUTE FUNCTION notify_low_stock();

CREATE TABLE IF NOT EXISTS request_items (
  id SERIAL PRIMARY KEY,
  request_id INT NOT NULL REFERENCES request_headers(id) ON DELETE CASCADE,
  item_id INT NOT NULL REFERENCES item_master(id),
  item_code VARCHAR(30),
  qty NUMERIC(12,2) NOT NULL CHECK (qty > 0),
  rate NUMERIC(12,2) NOT NULL
);


-- ALTER TABLE item_master
-- ADD COLUMN group_id INTEGER REFERENCES item_groups(id),
-- ADD COLUMN subcategory_id INTEGER REFERENCES item_subcategories(id),
-- ADD COLUMN brand_id INTEGER REFERENCES brands(id);

COMMIT;

      `);
        }
    },
    {
        version: 2,
        description: "Add retail item fields",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE item_master
ADD COLUMN IF NOT EXISTS barcode VARCHAR(64),
ADD COLUMN IF NOT EXISTS retail_sale_price NUMERIC(12,2) DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_item_master_barcode
ON item_master(barcode);

COMMIT;
      `);
        }
    },
    {
        version: 3,
        description: "Add sales and sales scheme tables",
        up: async (db) => {
            await db.query(`
BEGIN;

CREATE TABLE IF NOT EXISTS sales_headers (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id),
  sale_no VARCHAR(30) NOT NULL,
  sale_date TIMESTAMP NOT NULL,
  customer_name VARCHAR(150),
  customer_phone VARCHAR(20),
  payment_mode VARCHAR(20) DEFAULT 'CASH',
  payment_reference VARCHAR(100),
  scheme_id INT,
  scheme_name VARCHAR(150),
  scheme_discount NUMERIC(12,2) DEFAULT 0,
  manual_discount_type VARCHAR(20),
  manual_discount_value NUMERIC(12,2) DEFAULT 0,
  manual_discount_amount NUMERIC(12,2) DEFAULT 0,
  total_qty NUMERIC(12,2) DEFAULT 0,
  sub_total NUMERIC(12,2) DEFAULT 0,
  total_discount NUMERIC(12,2) DEFAULT 0,
  net_amount NUMERIC(12,2) DEFAULT 0,
  notes TEXT,
  status VARCHAR(20) DEFAULT 'COMPLETED',
  created_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (outlet_id, sale_no)
);

CREATE TABLE IF NOT EXISTS sales_items (
  id SERIAL PRIMARY KEY,
  sale_id INT NOT NULL REFERENCES sales_headers(id) ON DELETE CASCADE,
  item_id INT NOT NULL REFERENCES item_master(id),
  item_code VARCHAR(30) NOT NULL,
  item_name VARCHAR(150) NOT NULL,
  barcode VARCHAR(64),
  unit VARCHAR(20),
  qty NUMERIC(12,2) NOT NULL CHECK (qty > 0),
  rate NUMERIC(12,2) NOT NULL,
  line_discount NUMERIC(12,2) DEFAULT 0,
  amount NUMERIC(12,2) NOT NULL,
  net_amount NUMERIC(12,2) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sales_schemes (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id),
  scheme_name VARCHAR(150) NOT NULL,
  scheme_type VARCHAR(20) NOT NULL,
  discount_type VARCHAR(20) NOT NULL,
  discount_value NUMERIC(12,2) NOT NULL DEFAULT 0,
  start_time VARCHAR(5),
  end_time VARCHAR(5),
  min_qty NUMERIC(12,2) DEFAULT 0,
  min_amount NUMERIC(12,2) DEFAULT 0,
  is_active BOOLEAN DEFAULT TRUE,
  created_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sales_headers_sale_date
ON sales_headers(sale_date);

CREATE INDEX IF NOT EXISTS idx_sales_items_item_code
ON sales_items(item_code);

COMMIT;
      `);
        }
    },
    {
        version: 4,
        description: "Add request approval workflow and sales reporting fields",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE request_headers
ADD COLUMN IF NOT EXISTS approval_status VARCHAR(20) DEFAULT 'PENDING',
ADD COLUMN IF NOT EXISTS approved_by INT REFERENCES users(id),
ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP,
ADD COLUMN IF NOT EXISTS rejected_by INT REFERENCES users(id),
ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMP,
ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

UPDATE request_headers
SET approval_status = COALESCE(approval_status, 'PENDING')
WHERE approval_status IS NULL;

ALTER TABLE sales_headers
ADD COLUMN IF NOT EXISTS customer_address TEXT;

CREATE INDEX IF NOT EXISTS idx_request_headers_approval_status
ON request_headers(approval_status);

CREATE INDEX IF NOT EXISTS idx_request_headers_request_date
ON request_headers(request_date);

CREATE INDEX IF NOT EXISTS idx_sales_headers_customer_phone
ON sales_headers(customer_phone);

CREATE INDEX IF NOT EXISTS idx_sales_headers_customer_name
ON sales_headers(customer_name);

COMMIT;
      `);
        }
    },
    {
        version: 5,
        description: "Add sales order tax and draft support",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE sales_headers
ADD COLUMN IF NOT EXISTS customer_gstin VARCHAR(20),
ADD COLUMN IF NOT EXISTS order_type VARCHAR(20) DEFAULT 'B2C',
ADD COLUMN IF NOT EXISTS tax_percent NUMERIC(7,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS taxable_amount NUMERIC(12,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS cgst_amount NUMERIC(12,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS sgst_amount NUMERIC(12,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS igst_amount NUMERIC(12,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS total_tax NUMERIC(12,2) DEFAULT 0;

UPDATE sales_headers
SET order_type = COALESCE(order_type, 'B2C'),
    tax_percent = COALESCE(tax_percent, 0),
    taxable_amount = COALESCE(taxable_amount, net_amount, sub_total, 0),
    cgst_amount = COALESCE(cgst_amount, 0),
    sgst_amount = COALESCE(sgst_amount, 0),
    igst_amount = COALESCE(igst_amount, 0),
    total_tax = COALESCE(total_tax, 0),
    status = COALESCE(status, 'COMPLETED');

CREATE INDEX IF NOT EXISTS idx_sales_headers_status
ON sales_headers(status);

CREATE INDEX IF NOT EXISTS idx_sales_headers_order_type
ON sales_headers(order_type);

COMMIT;
      `);
        }
    },
    {
        version: 6,
        description: "Add global billing tax metadata and default charge settings",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE item_master
ADD COLUMN IF NOT EXISTS tax_type VARCHAR(20) DEFAULT 'GST',
ADD COLUMN IF NOT EXISTS tax_percent NUMERIC(7,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS discount_applicable BOOLEAN DEFAULT TRUE,
ADD COLUMN IF NOT EXISTS scheme_applicable BOOLEAN DEFAULT TRUE;

UPDATE item_master
SET tax_type = COALESCE(tax_type, 'GST'),
    tax_percent = COALESCE(tax_percent, 0),
    discount_applicable = COALESCE(discount_applicable, TRUE),
    scheme_applicable = COALESCE(scheme_applicable, TRUE);

ALTER TABLE system_settings
ADD COLUMN IF NOT EXISTS billing_country VARCHAR(80) DEFAULT 'India',
ADD COLUMN IF NOT EXISTS billing_tax_mode VARCHAR(30) DEFAULT 'CGST_SGST',
ADD COLUMN IF NOT EXISTS bill_format VARCHAR(20) DEFAULT 'A4',
ADD COLUMN IF NOT EXISTS default_charges JSONB DEFAULT '[]'::jsonb;

UPDATE system_settings
SET billing_country = COALESCE(billing_country, 'India'),
    billing_tax_mode = COALESCE(billing_tax_mode, 'CGST_SGST'),
    bill_format = COALESCE(bill_format, 'A4'),
    default_charges = COALESCE(default_charges, '[]'::jsonb);

ALTER TABLE sales_headers
ADD COLUMN IF NOT EXISTS billing_country VARCHAR(80) DEFAULT 'India',
ADD COLUMN IF NOT EXISTS billing_tax_mode VARCHAR(30) DEFAULT 'CGST_SGST',
ADD COLUMN IF NOT EXISTS bill_format VARCHAR(20) DEFAULT 'A4',
ADD COLUMN IF NOT EXISTS tax_breakup JSONB DEFAULT '[]'::jsonb,
ADD COLUMN IF NOT EXISTS charges JSONB DEFAULT '[]'::jsonb,
ADD COLUMN IF NOT EXISTS charge_total NUMERIC(12,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS charge_tax_total NUMERIC(12,2) DEFAULT 0;

UPDATE sales_headers
SET billing_country = COALESCE(billing_country, 'India'),
    billing_tax_mode = COALESCE(billing_tax_mode, 'CGST_SGST'),
    bill_format = COALESCE(bill_format, 'A4'),
    tax_breakup = COALESCE(tax_breakup, '[]'::jsonb),
    charges = COALESCE(charges, '[]'::jsonb),
    charge_total = COALESCE(charge_total, 0),
    charge_tax_total = COALESCE(charge_tax_total, 0);

ALTER TABLE sales_items
ADD COLUMN IF NOT EXISTS tax_type VARCHAR(20) DEFAULT 'GST',
ADD COLUMN IF NOT EXISTS tax_percent NUMERIC(7,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS discount_applicable BOOLEAN DEFAULT TRUE,
ADD COLUMN IF NOT EXISTS scheme_applicable BOOLEAN DEFAULT TRUE,
ADD COLUMN IF NOT EXISTS taxable_amount NUMERIC(12,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(12,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS line_total NUMERIC(12,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS tax_breakup JSONB DEFAULT '[]'::jsonb;

UPDATE sales_items
SET tax_type = COALESCE(tax_type, 'GST'),
    tax_percent = COALESCE(tax_percent, 0),
    discount_applicable = COALESCE(discount_applicable, TRUE),
    scheme_applicable = COALESCE(scheme_applicable, TRUE),
    taxable_amount = COALESCE(taxable_amount, net_amount, amount, 0),
    tax_amount = COALESCE(tax_amount, 0),
    line_total = COALESCE(line_total, net_amount, amount, 0),
    tax_breakup = COALESCE(tax_breakup, '[]'::jsonb);

CREATE INDEX IF NOT EXISTS idx_item_master_tax_type
ON item_master(tax_type);

CREATE INDEX IF NOT EXISTS idx_sales_headers_tax_mode
ON sales_headers(billing_tax_mode);

COMMIT;
      `);
        }
    },
    {
        version: 7,
        description: "Add damage approval workflow",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE damage_headers
ADD COLUMN IF NOT EXISTS approval_status VARCHAR(20) DEFAULT 'PENDING',
ADD COLUMN IF NOT EXISTS approved_by INT REFERENCES users(id),
ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP,
ADD COLUMN IF NOT EXISTS rejected_by INT REFERENCES users(id),
ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMP,
ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

UPDATE damage_headers
SET approval_status = COALESCE(approval_status, 'PENDING')
WHERE approval_status IS NULL;

CREATE INDEX IF NOT EXISTS idx_damage_headers_approval_status
ON damage_headers(approval_status);

CREATE INDEX IF NOT EXISTS idx_damage_headers_damage_date
ON damage_headers(damage_date);

COMMIT;
      `);
        }
    },
    {
        version: 9,
        description: "Add hsncode item fields",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE item_master
ADD COLUMN IF NOT EXISTS hsn_sac_code VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_hsn_sac_code
ON item_master(hsn_sac_code);

COMMIT;
      `);
        }
    },
    {
        version: 10,
        description: "Add HSN/SAC support to sales items",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE sales_items
ADD COLUMN IF NOT EXISTS hsn_sac_code VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_sales_items_hsn_sac_code
ON sales_items(hsn_sac_code);

COMMIT;
      `);
        }
    },
    {
        version: 11,
        description: "Add voucher persistence and sales voucher fields",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE system_settings
ADD COLUMN IF NOT EXISTS voucher_rules JSONB DEFAULT '[]'::jsonb;

ALTER TABLE sales_headers
ADD COLUMN IF NOT EXISTS voucher_code VARCHAR(80),
ADD COLUMN IF NOT EXISTS voucher_label VARCHAR(150);

CREATE INDEX IF NOT EXISTS idx_sales_headers_voucher_code
ON sales_headers(voucher_code);

COMMIT;
      `);
        }
    },
    {
        version: 12,
        description: "Add printer settings to system settings",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE system_settings
ADD COLUMN IF NOT EXISTS print_mode VARCHAR(30) DEFAULT 'PRINT_DIALOG',
ADD COLUMN IF NOT EXISTS default_printer_name VARCHAR(255) DEFAULT '',
ADD COLUMN IF NOT EXISTS default_printer_url VARCHAR(500) DEFAULT '';

COMMIT;
      `);
        }
    },
    {
        version: 13,
        description: "Add vendor, finance ledger, expense, and tax consistency fields",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE supplier_master
ADD COLUMN IF NOT EXISTS state VARCHAR(100),
ADD COLUMN IF NOT EXISTS gstin VARCHAR(20),
ADD COLUMN IF NOT EXISTS email VARCHAR(255);

UPDATE supplier_master
SET gstin = COALESCE(NULLIF(TRIM(gstin), ''), NULLIF(TRIM(tax_id_number), ''))
WHERE gstin IS NULL;

ALTER TABLE supplier_master
ALTER COLUMN address SET NOT NULL;

ALTER TABLE sales_headers
ADD COLUMN IF NOT EXISTS amount_paid NUMERIC(12,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS change_amount NUMERIC(12,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS balance_due NUMERIC(12,2) DEFAULT 0;

UPDATE sales_headers
SET amount_paid = COALESCE(amount_paid, CASE WHEN COALESCE(payment_mode, 'CASH') = 'CREDIT' THEN 0 ELSE COALESCE(net_amount, 0) END),
    change_amount = COALESCE(change_amount, 0),
    balance_due = COALESCE(balance_due, CASE WHEN COALESCE(payment_mode, 'CASH') = 'CREDIT' THEN COALESCE(net_amount, 0) ELSE 0 END);

ALTER TABLE purchase_order_items
ADD COLUMN IF NOT EXISTS tax NUMERIC(5,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(12,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS total_after_tax NUMERIC(12,2) DEFAULT 0;

UPDATE purchase_order_items
SET tax = COALESCE(tax, 0),
    tax_amount = COALESCE(tax_amount, (COALESCE(qty, 0) * COALESCE(rate, 0)) * COALESCE(tax, 0) / 100),
    total_after_tax = COALESCE(total_after_tax, (COALESCE(qty, 0) * COALESCE(rate, 0)) + COALESCE(tax_amount, 0));

ALTER TABLE goods_receipt_items
ADD COLUMN IF NOT EXISTS item_id INT REFERENCES item_master(id),
ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(12,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS total_after_tax NUMERIC(12,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS department VARCHAR(150);

UPDATE goods_receipt_items gri
SET item_id = COALESCE(gri.item_id, im.id),
    tax_amount = COALESCE(gri.tax_amount, COALESCE(gri.gst_amount, 0)),
    total_after_tax = COALESCE(gri.total_after_tax, COALESCE(gri.amount, 0) + COALESCE(gri.gst_amount, 0))
FROM item_master im
WHERE im.item_code = gri.item_code;

CREATE TABLE IF NOT EXISTS cash_ledger (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id),
  txn_date TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  transaction_type VARCHAR(50) NOT NULL,
  reference_type VARCHAR(50),
  reference_id INT,
  reference_no VARCHAR(50),
  party_name VARCHAR(150),
  payment_method VARCHAR(20),
  amount_in NUMERIC(12,2) DEFAULT 0,
  amount_out NUMERIC(12,2) DEFAULT 0,
  adjustment_amount NUMERIC(12,2) DEFAULT 0,
  balance NUMERIC(12,2) DEFAULT 0,
  notes TEXT,
  created_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_cash_ledger_outlet_date
ON cash_ledger(outlet_id, txn_date);

CREATE TABLE IF NOT EXISTS expense_entries (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id),
  expense_date DATE NOT NULL,
  category VARCHAR(100) NOT NULL,
  amount NUMERIC(12,2) NOT NULL,
  note TEXT,
  created_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_expense_entries_outlet_date
ON expense_entries(outlet_id, expense_date);

CREATE UNIQUE INDEX IF NOT EXISTS uq_supplier_master_name
ON supplier_master(outlet_id, lower(supplier_name));

CREATE UNIQUE INDEX IF NOT EXISTS uq_item_master_name_brand
ON item_master(outlet_id, lower(item_name), lower(COALESCE(brand, '')));

CREATE UNIQUE INDEX IF NOT EXISTS uq_item_groups_name
ON item_groups(outlet_id, lower(group_name));

CREATE UNIQUE INDEX IF NOT EXISTS uq_item_subcategories_name
ON item_subcategories(outlet_id, group_id, lower(subcategory_name));

CREATE UNIQUE INDEX IF NOT EXISTS uq_brands_name
ON brands(outlet_id, lower(brand_name));

COMMIT;
      `);
        }
    },
    {
        version: 14,
        description: "Add supplier purchase return and refund tracking",
        up: async (db) => {
            await db.query(`
BEGIN;

CREATE TABLE IF NOT EXISTS supplier_return_headers (
  id SERIAL PRIMARY KEY,
  return_no VARCHAR(30) NOT NULL,
  outlet_id INT NOT NULL REFERENCES outlets(id),
  supplier_id INT NOT NULL REFERENCES supplier_master(id),
  grn_id INT NOT NULL REFERENCES goods_receipts(id),
  return_date DATE NOT NULL,
  total_amount NUMERIC(12,2) DEFAULT 0,
  refunded_amount NUMERIC(12,2) DEFAULT 0,
  status VARCHAR(20) DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','PARTIAL','REFUNDED','CANCELLED')),
  notes TEXT,
  created_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_supplier_return_no
ON supplier_return_headers(outlet_id, return_no);

CREATE INDEX IF NOT EXISTS idx_supplier_return_headers_date
ON supplier_return_headers(outlet_id, return_date);

CREATE TABLE IF NOT EXISTS supplier_return_items (
  id SERIAL PRIMARY KEY,
  return_id INT NOT NULL REFERENCES supplier_return_headers(id) ON DELETE CASCADE,
  receipt_item_id INT NOT NULL REFERENCES goods_receipt_items(id),
  item_id INT REFERENCES item_master(id),
  item_code VARCHAR(30),
  item_name VARCHAR(150),
  unit VARCHAR(20),
  qty NUMERIC(12,2) NOT NULL,
  rate NUMERIC(12,2) NOT NULL,
  amount NUMERIC(12,2) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_supplier_return_items_return
ON supplier_return_items(return_id);

CREATE TABLE IF NOT EXISTS supplier_return_refunds (
  id SERIAL PRIMARY KEY,
  return_id INT NOT NULL REFERENCES supplier_return_headers(id) ON DELETE CASCADE,
  outlet_id INT NOT NULL REFERENCES outlets(id),
  supplier_id INT NOT NULL REFERENCES supplier_master(id),
  refund_date DATE NOT NULL,
  amount NUMERIC(12,2) NOT NULL,
  payment_mode VARCHAR(20)
    CHECK (payment_mode IN ('CASH','CARD','UPI','BANK')),
  reference_no VARCHAR(50),
  notes TEXT,
  created_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_supplier_return_refunds_return
ON supplier_return_refunds(return_id, refund_date);

COMMIT;
      `);
        }
    },
    {
        version: 15,
        description: "Add sales bill revision tracking for reprint and modify flow",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE sales_headers
ADD COLUMN IF NOT EXISTS original_sale_id INT REFERENCES sales_headers(id),
ADD COLUMN IF NOT EXISTS previous_sale_id INT REFERENCES sales_headers(id),
ADD COLUMN IF NOT EXISTS replaced_by_sale_id INT REFERENCES sales_headers(id),
ADD COLUMN IF NOT EXISTS version_no INT DEFAULT 1,
ADD COLUMN IF NOT EXISTS is_latest BOOLEAN DEFAULT TRUE,
ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS modified_by INT REFERENCES users(id),
ADD COLUMN IF NOT EXISTS modified_at TIMESTAMP,
ADD COLUMN IF NOT EXISTS modification_note TEXT;

UPDATE sales_headers
SET original_sale_id = COALESCE(original_sale_id, id),
    version_no = COALESCE(version_no, 1),
    is_latest = COALESCE(is_latest, TRUE),
    is_deleted = COALESCE(is_deleted, FALSE);

ALTER TABLE sales_headers
DROP CONSTRAINT IF EXISTS sales_headers_outlet_id_sale_no_key;

CREATE INDEX IF NOT EXISTS idx_sales_headers_original_sale
ON sales_headers(original_sale_id);

CREATE INDEX IF NOT EXISTS idx_sales_headers_latest_lookup
ON sales_headers(outlet_id, is_latest, is_deleted, sale_date DESC);

CREATE INDEX IF NOT EXISTS idx_sales_headers_sale_no_lookup
ON sales_headers(outlet_id, sale_no);

COMMIT;
      `);
        }
    },
    {
        version: 16,
        description: "Add customer repayments, day opening balances, and credit finance fields",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE sales_headers
ADD COLUMN IF NOT EXISTS initial_amount_paid NUMERIC(12,2) DEFAULT 0;

UPDATE sales_headers
SET initial_amount_paid = COALESCE(initial_amount_paid, amount_paid, 0)
WHERE initial_amount_paid IS NULL
   OR initial_amount_paid = 0;

CREATE TABLE IF NOT EXISTS customer_repayments (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id),
  sale_id INT NOT NULL REFERENCES sales_headers(id) ON DELETE CASCADE,
  payment_date DATE NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  payment_mode VARCHAR(20) NOT NULL,
  reference_no VARCHAR(100),
  note TEXT,
  created_by INT REFERENCES users(id),
  updated_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_customer_repayments_sale
ON customer_repayments(sale_id, payment_date, id);

CREATE INDEX IF NOT EXISTS idx_customer_repayments_outlet_date
ON customer_repayments(outlet_id, payment_date);

CREATE TABLE IF NOT EXISTS daily_opening_balances (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id),
  balance_date DATE NOT NULL,
  opening_balance NUMERIC(12,2) NOT NULL DEFAULT 0,
  note TEXT,
  created_by INT REFERENCES users(id),
  updated_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (outlet_id, balance_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_opening_balances_outlet_date
ON daily_opening_balances(outlet_id, balance_date);

CREATE INDEX IF NOT EXISTS idx_sales_headers_balance_due
ON sales_headers(outlet_id, balance_due, sale_date);

COMMIT;
      `);
        }
    },
    {
        version: 17,
        description: "Expand payment reference storage for multi payment entries",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE sales_headers
ALTER COLUMN payment_reference TYPE TEXT;

COMMIT;
      `);
        }
    },
    {
        version: 18,
        description: "Add customer advances for extra payment carry forward",
        up: async (db) => {
            await db.query(`
BEGIN;

CREATE TABLE IF NOT EXISTS customer_advances (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id),
  source_sale_id INT REFERENCES sales_headers(id) ON DELETE SET NULL,
  customer_name VARCHAR(150),
  customer_phone VARCHAR(20),
  customer_gstin VARCHAR(20),
  advance_date DATE NOT NULL,
  original_amount NUMERIC(12,2) NOT NULL CHECK (original_amount > 0),
  available_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (available_amount >= 0),
  payment_mode VARCHAR(20) NOT NULL,
  reference_no VARCHAR(100),
  note TEXT,
  created_by INT REFERENCES users(id),
  updated_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_customer_advances_customer
ON customer_advances(outlet_id, customer_phone, customer_gstin, advance_date, id);

CREATE INDEX IF NOT EXISTS idx_customer_advances_available
ON customer_advances(outlet_id, available_amount, advance_date);

COMMIT;
      `);
        }
    },
    {
        version: 19,
        description: "Add per-item open close status for purchase orders and requests",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE purchase_order_items
ADD COLUMN IF NOT EXISTS line_status VARCHAR(20) DEFAULT 'CLOSED';

UPDATE purchase_order_items
SET line_status = COALESCE(line_status, 'CLOSED');

ALTER TABLE request_items
ADD COLUMN IF NOT EXISTS line_status VARCHAR(20) DEFAULT 'CLOSED';

UPDATE request_items
SET line_status = COALESCE(line_status, 'CLOSED');

CREATE INDEX IF NOT EXISTS idx_purchase_order_items_line_status
ON purchase_order_items(po_id, line_status);

CREATE INDEX IF NOT EXISTS idx_request_items_line_status
ON request_items(request_id, line_status);

COMMIT;
      `);
        }
    },
    {
        version: 20,
        description: "Allow multiple numbering rows per module by start date",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE numbering_settings
DROP CONSTRAINT IF EXISTS numbering_settings_outlet_id_module_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_numbering_settings_module_start
ON numbering_settings(outlet_id, module, start_date);

COMMIT;
      `);
        }
    },
    {
        version: 21,
        description: "Retailer item-cycle schemes and item advancese",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE sales_schemes
ADD COLUMN IF NOT EXISTS scheme_scope VARCHAR(20) DEFAULT 'ORDER',
ADD COLUMN IF NOT EXISTS item_id INT REFERENCES item_master(id),
ADD COLUMN IF NOT EXISTS free_qty NUMERIC(12,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS cycle_days INT DEFAULT 30,
ADD COLUMN IF NOT EXISTS require_no_gaps BOOLEAN DEFAULT FALSE;

-- Older installs may have sales_schemes without is_active; keep queries/indexes stable.
ALTER TABLE sales_schemes
ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS idx_sales_schemes_scope
ON sales_schemes(outlet_id, scheme_scope, scheme_type, is_active);

COMMIT;
      `);
        }
    },
    {
        version: 22,
        description: "Retailer item-cycle schemes and item advances",
        up: async (db) => {
            await db.query(`
BEGIN;

CREATE TABLE IF NOT EXISTS sales_scheme_customers (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id),
  scheme_id INT NOT NULL REFERENCES sales_schemes(id) ON DELETE CASCADE,
  customer_name VARCHAR(150),
  customer_phone VARCHAR(20),
  customer_gstin VARCHAR(20),
  start_date DATE NOT NULL,
  is_active BOOLEAN DEFAULT TRUE,
  created_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);



CREATE TABLE IF NOT EXISTS customer_item_advances (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id),
  source_sale_id INT REFERENCES sales_headers(id) ON DELETE SET NULL,
  customer_name VARCHAR(150),
  customer_phone VARCHAR(20),
  customer_gstin VARCHAR(20),
  item_id INT NOT NULL REFERENCES item_master(id),
  advance_date DATE NOT NULL,
  original_qty NUMERIC(12,2) NOT NULL CHECK (original_qty > 0),
  available_qty NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (available_qty >= 0),
  rate NUMERIC(12,2) DEFAULT 0,
  note TEXT,
  created_by INT REFERENCES users(id),
  updated_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

COMMIT;
      `);
        }
    },
    {
        version: 23,
        description: "Retailer item-cycle schemes and item advancese",
        up: async (db) => {
            await db.query(`
BEGIN;

CREATE INDEX IF NOT EXISTS idx_sales_scheme_customers_lookup
ON sales_scheme_customers(outlet_id, scheme_id, is_active, customer_phone, customer_gstin, customer_name);

ALTER TABLE sales_items
ADD COLUMN IF NOT EXISTS is_scheme_free BOOLEAN DEFAULT FALSE;

ALTER TABLE sales_items
ADD COLUMN IF NOT EXISTS applied_scheme_id INT REFERENCES sales_schemes(id);

CREATE INDEX IF NOT EXISTS idx_sales_items_scheme_free
ON sales_items(sale_id, is_scheme_free, applied_scheme_id);

CREATE INDEX IF NOT EXISTS idx_customer_item_advances_customer
ON customer_item_advances(outlet_id, customer_phone, customer_gstin, advance_date, id);

CREATE INDEX IF NOT EXISTS idx_customer_item_advances_available
ON customer_item_advances(outlet_id, item_id, available_qty, advance_date);

CREATE INDEX IF NOT EXISTS idx_customer_item_advances_source_sale
ON customer_item_advances(outlet_id, item_id, source_sale_id);

CREATE INDEX IF NOT EXISTS idx_customer_advances_source_sale
ON customer_advances(outlet_id, source_sale_id);

COMMIT;
      `);
        }
    },
    {
        version: 24,
        description: "Track item-advance consumption in sales items",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE sales_items
ADD COLUMN IF NOT EXISTS is_advance_free BOOLEAN DEFAULT FALSE;

ALTER TABLE sales_items
ADD COLUMN IF NOT EXISTS item_advance_qty DECIMAL(12, 2) DEFAULT 0;

ALTER TABLE sales_items
ADD COLUMN IF NOT EXISTS item_advance_amount DECIMAL(12, 2) DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_sales_items_advance_free
ON sales_items(sale_id, is_advance_free);

COMMIT;
      `);
        }
    },
    {
        version: 25,
        description: "Item images and sales image toggle",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE item_master
ADD COLUMN IF NOT EXISTS image_path TEXT;

ALTER TABLE system_settings
ADD COLUMN IF NOT EXISTS enable_item_images_in_sales BOOLEAN DEFAULT FALSE;

COMMIT;
      `);
        }
    },
    {
        version: 26,
        description: "Alter system_settings",
        up: async (db) => {
            await db.query(`
        BEGIN;
        -- Changed to snake_case to match your other columns
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS is_cloud_enabled BOOLEAN DEFAULT FALSE;
        COMMIT;
      `);
        }
    },
    {
        version: 27,
        description: "Milk subscription billing and settlement",
        up: async (db) => {
            await db.query(`
        BEGIN;
      
CREATE TABLE IF NOT EXISTS milk_subscriptions (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id),
  customer_name VARCHAR(150),
  customer_phone VARCHAR(20),
  customer_gstin VARCHAR(20),
  customer_address TEXT,
  item_id INT NOT NULL REFERENCES item_master(id),
  item_name VARCHAR(150),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  daily_allowed_qty NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (daily_allowed_qty >= 0),
  total_payment_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total_payment_amount >= 0),
  scheme_discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  bonus_qty NUMERIC(12,2) NOT NULL DEFAULT 0,
  selected_schemes JSONB NOT NULL DEFAULT '[]'::jsonb,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  active_subscription BOOLEAN NOT NULL DEFAULT TRUE,
  settled_at TIMESTAMP,
  created_by INT REFERENCES users(id),
  updated_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS milk_subscription_schemes (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id),
  subscription_id INT NOT NULL REFERENCES milk_subscriptions(id) ON DELETE CASCADE,
  scheme_type VARCHAR(40) NOT NULL,
  scheme_name VARCHAR(150),
  scheme_value NUMERIC(12,2) NOT NULL DEFAULT 0,
  bonus_qty NUMERIC(12,2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  notes TEXT,
  created_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
        COMMIT;
      `);
        }
    },
    {
        version: 28,
        description: "Milk subscription billing and settlement",
        up: async (db) => {
            await db.query(`
        BEGIN;
      
CREATE TABLE IF NOT EXISTS milk_subscription_settlements (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id),
  subscription_id INT NOT NULL REFERENCES milk_subscriptions(id) ON DELETE CASCADE,
  settlement_no VARCHAR(50),
  settlement_date DATE NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  gross_excess_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  scheme_discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  bonus_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_due NUMERIC(12,2) NOT NULL DEFAULT 0,
  notes TEXT,
  created_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
        COMMIT;
      `);
        }
    },
    {
        version: 29,
        description: "Milk subscription billing and settlement",
        up: async (db) => {
            await db.query(`
BEGIN;


CREATE TABLE IF NOT EXISTS milk_subscription_consumptions (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id),
  subscription_id INT NOT NULL REFERENCES milk_subscriptions(id) ON DELETE CASCADE,
  sale_id INT REFERENCES sales_headers(id) ON DELETE SET NULL,
  sale_no VARCHAR(50),
  txn_date DATE NOT NULL,
  item_id INT NOT NULL REFERENCES item_master(id),
  item_name VARCHAR(150),
  cart_qty NUMERIC(12,2) NOT NULL DEFAULT 0,
  covered_qty NUMERIC(12,2) NOT NULL DEFAULT 0,
  excess_qty NUMERIC(12,2) NOT NULL DEFAULT 0,
  daily_allowed_qty NUMERIC(12,2) NOT NULL DEFAULT 0,
  rate NUMERIC(12,2) NOT NULL DEFAULT 0,
  covered_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  excess_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  settlement_id INT REFERENCES milk_subscription_settlements(id) ON DELETE SET NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  created_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

COMMIT;
      `);
        }
    },
    {
        version: 30,
        description: "Milk subscription billing and settlement",
        up: async (db) => {
            await db.query(`
BEGIN;

CREATE INDEX IF NOT EXISTS idx_milk_subscriptions_customer
ON milk_subscriptions(outlet_id, customer_phone, customer_gstin, customer_name, status, active_subscription);

CREATE INDEX IF NOT EXISTS idx_milk_subscriptions_item
ON milk_subscriptions(outlet_id, item_id, start_date, end_date);

CREATE INDEX IF NOT EXISTS idx_milk_subscription_consumptions_lookup
ON milk_subscription_consumptions(outlet_id, subscription_id, txn_date, item_id, status);

CREATE INDEX IF NOT EXISTS idx_milk_subscription_consumptions_sale
ON milk_subscription_consumptions(outlet_id, sale_id);

CREATE INDEX IF NOT EXISTS idx_milk_subscription_settlements_lookup
ON milk_subscription_settlements(outlet_id, subscription_id, settlement_date);

COMMIT;
      `);
        }
    },
    {
        version: 31,
        description: "Scheme repeat and per-day quantity controls",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE sales_schemes
ADD COLUMN IF NOT EXISTS required_daily_qty NUMERIC(12,2) DEFAULT 0;

ALTER TABLE sales_schemes
ADD COLUMN IF NOT EXISTS repeat_mode VARCHAR(20) DEFAULT 'REPEAT';

ALTER TABLE sales_schemes
ADD COLUMN IF NOT EXISTS apply_timing VARCHAR(20) DEFAULT 'CURRENT_BILL';

ALTER TABLE sales_schemes
ADD COLUMN IF NOT EXISTS auto_select_on_customer BOOLEAN DEFAULT TRUE;

ALTER TABLE sales_schemes
ADD COLUMN IF NOT EXISTS next_purchase_valid_days INT DEFAULT 7;

UPDATE sales_schemes
SET required_daily_qty = COALESCE(required_daily_qty, 0),
    repeat_mode = COALESCE(repeat_mode, 'REPEAT'),
    apply_timing = COALESCE(apply_timing, 'CURRENT_BILL'),
    auto_select_on_customer = COALESCE(auto_select_on_customer, TRUE),
    next_purchase_valid_days = COALESCE(next_purchase_valid_days, 7);

COMMIT;
      `);
        }
    },
    {
        version: 32,
        description: "Track scheme cycle grants for one-time schemes",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE sales_scheme_customers
ADD COLUMN IF NOT EXISTS last_applied_cycle_start DATE;

ALTER TABLE sales_scheme_customers
ADD COLUMN IF NOT EXISTS last_applied_cycle_end DATE;

COMMIT;
      `);
        }
    },
    {
        version: 33,
        description: "Track single-use customer schemes",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE sales_scheme_customers
ADD COLUMN IF NOT EXISTS usage_type VARCHAR(30) DEFAULT 'reusable';

ALTER TABLE sales_scheme_customers
ADD COLUMN IF NOT EXISTS is_consumed BOOLEAN DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_sales_scheme_customers_consumed
ON sales_scheme_customers(outlet_id, scheme_id, usage_type, is_consumed, customer_phone, customer_gstin, customer_name);

COMMIT;
      `);
        }
    },
    {
        version: 34,
        description: "Add subscription settlement payment tracking",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE milk_subscription_settlements
ADD COLUMN IF NOT EXISTS payment_mode VARCHAR(20) DEFAULT 'CASH';

ALTER TABLE milk_subscription_settlements
ADD COLUMN IF NOT EXISTS amount_paid NUMERIC(12,2) DEFAULT 0;

ALTER TABLE milk_subscription_settlements
ADD COLUMN IF NOT EXISTS balance_due NUMERIC(12,2) DEFAULT 0;

ALTER TABLE milk_subscription_settlements
ADD COLUMN IF NOT EXISTS advance_amount NUMERIC(12,2) DEFAULT 0;

UPDATE milk_subscription_settlements
SET payment_mode = COALESCE(payment_mode, 'CASH'),
    amount_paid = COALESCE(amount_paid, 0),
    balance_due = COALESCE(balance_due, 0),
    advance_amount = COALESCE(advance_amount, 0);

COMMIT;
      `);
        }
    },
    {
        version: 35,
        description: "Add sales round-off tracking column",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE sales_headers
ADD COLUMN IF NOT EXISTS round_off_amount NUMERIC(12,2) DEFAULT 0;

UPDATE sales_headers
SET round_off_amount = COALESCE(round_off_amount, 0);

COMMIT;
      `);
        }
    },
    {
        version: 36,
        description: "Loyalty program configuration, ledger, and sales loyalty fields",
        up: async (db) => {
            await db.query(`
BEGIN;

CREATE TABLE IF NOT EXISTS loyalty_master_config (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id),
  program_status BOOLEAN NOT NULL DEFAULT FALSE,
  start_date DATE,
  end_date DATE,
  min_purchase_threshold NUMERIC(12,2) NOT NULL DEFAULT 0,
  earning_ratio NUMERIC(12,2) NOT NULL DEFAULT 1000,
  redemption_value NUMERIC(12,2) NOT NULL DEFAULT 1,
  max_redeem_per_bill INT NOT NULL DEFAULT 0,
  point_expiry_days INT NOT NULL DEFAULT 90,
  created_by INT REFERENCES users(id),
  updated_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (outlet_id)
);

CREATE TABLE IF NOT EXISTS customer_loyalty_ledger (
  id SERIAL PRIMARY KEY,
  outlet_id INT NOT NULL REFERENCES outlets(id),
  customer_name VARCHAR(150),
  customer_phone VARCHAR(20),
  customer_gstin VARCHAR(20),
  customer_key VARCHAR(220) NOT NULL,
  transaction_date TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  transaction_type VARCHAR(20) NOT NULL
    CHECK (transaction_type IN ('EARNED','REDEEMED','EXPIRED')),
  points_delta INT NOT NULL,
  points_balance_after INT NOT NULL DEFAULT 0,
  bill_number VARCHAR(50),
  sale_id INT REFERENCES sales_headers(id) ON DELETE SET NULL,
  expiry_date DATE,
  available_points INT NOT NULL DEFAULT 0,
  source_ledger_id INT REFERENCES customer_loyalty_ledger(id) ON DELETE SET NULL,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by INT REFERENCES users(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_loyalty_customer_lookup
ON customer_loyalty_ledger(outlet_id, customer_key, transaction_date, id);

CREATE INDEX IF NOT EXISTS idx_loyalty_expiry_lookup
ON customer_loyalty_ledger(outlet_id, transaction_type, expiry_date, available_points);

CREATE INDEX IF NOT EXISTS idx_loyalty_sale_lookup
ON customer_loyalty_ledger(outlet_id, sale_id, transaction_type);

CREATE UNIQUE INDEX IF NOT EXISTS uq_loyalty_sale_earned_once
ON customer_loyalty_ledger(outlet_id, sale_id, transaction_type)
WHERE transaction_type IN ('EARNED', 'REDEEMED') AND sale_id IS NOT NULL;

ALTER TABLE sales_headers
ADD COLUMN IF NOT EXISTS loyalty_points_earned INT NOT NULL DEFAULT 0;

ALTER TABLE sales_headers
ADD COLUMN IF NOT EXISTS loyalty_points_redeemed INT NOT NULL DEFAULT 0;

ALTER TABLE sales_headers
ADD COLUMN IF NOT EXISTS loyalty_discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0;

COMMIT;
      `);
        }
    },
    {
        version: 37,
        description: "Pack to loose stock conversion support for item master",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE item_master
ADD COLUMN IF NOT EXISTS pack_qty NUMERIC(12,2) NOT NULL DEFAULT 0;

ALTER TABLE item_master
ADD COLUMN IF NOT EXISTS loose_item_code VARCHAR(30);

CREATE INDEX IF NOT EXISTS idx_item_master_loose_item_code
ON item_master(loose_item_code);

UPDATE item_master
SET pack_qty = COALESCE(pack_qty, 0),
    loose_item_code = NULLIF(TRIM(loose_item_code), '');

COMMIT;
      `);
        }
    },
    {
        version: 38,
        description: "Receiving item remarks support",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE goods_receipt_items
ADD COLUMN IF NOT EXISTS remarks TEXT;

COMMIT;
      `);
        }
    },
    {
        version: 39,
        description: "Add credit_adjusted to supplier_payments and allow CREDIT payment mode",
        up: async (db) => {
            await db.query(`
BEGIN;

ALTER TABLE supplier_payments ADD COLUMN IF NOT EXISTS credit_adjusted NUMERIC(12,2) DEFAULT 0;

ALTER TABLE supplier_payments DROP CONSTRAINT IF EXISTS supplier_payments_payment_mode_check;
ALTER TABLE supplier_payments ADD CONSTRAINT supplier_payments_payment_mode_check CHECK (payment_mode IN ('CASH','CARD','UPI','BANK','CREDIT'));

ALTER TABLE supplier_return_refunds DROP CONSTRAINT IF EXISTS supplier_return_refunds_payment_mode_check;
ALTER TABLE supplier_return_refunds ADD CONSTRAINT supplier_return_refunds_payment_mode_check CHECK (payment_mode IN ('CASH','CARD','UPI','BANK','CREDIT'));

COMMIT;
      `);
        }
    },
    {
        version: 40,
        description: "Add tables for item BOMs and product assembly tracking",
        up: async (db) => {
            await db.query(`
BEGIN;

CREATE TABLE IF NOT EXISTS item_boms (
    id SERIAL PRIMARY KEY,
    outlet_id INT NOT NULL,
    parent_item_id INT NOT NULL REFERENCES item_master(id) ON DELETE CASCADE,
    component_item_id INT NOT NULL REFERENCES item_master(id) ON DELETE CASCADE,
    quantity NUMERIC(12,4) NOT NULL DEFAULT 1.0000,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_item_boms UNIQUE(outlet_id, parent_item_id, component_item_id)
);

CREATE TABLE IF NOT EXISTS assembly_headers (
    id SERIAL PRIMARY KEY,
    outlet_id INT NOT NULL,
    assembly_no VARCHAR(50) NOT NULL,
    assembly_date DATE NOT NULL,
    parent_item_id INT NOT NULL REFERENCES item_master(id),
    qty NUMERIC(12,2) NOT NULL,
    composite_cost NUMERIC(12,2) NOT NULL,
    total_cost NUMERIC(12,2) NOT NULL,
    notes TEXT,
    created_by INT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS assembly_items (
    id SERIAL PRIMARY KEY,
    outlet_id INT NOT NULL,
    assembly_id INT NOT NULL REFERENCES assembly_headers(id) ON DELETE CASCADE,
    component_item_id INT NOT NULL REFERENCES item_master(id),
    qty_required NUMERIC(12,4) NOT NULL,
    qty_used NUMERIC(12,4) NOT NULL,
    rate NUMERIC(12,2) NOT NULL,
    total_cost NUMERIC(12,2) NOT NULL
);

COMMIT;
      `);
        }
    },
    {
        version: 41,
        description: "Add status column to assembly_headers",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE assembly_headers ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'RUNNING';
        COMMIT;
      `);
        }
    },
    {
        version: 42,
        description: "Add sales_credit_notes table for sales returns and credit notes",
        up: async (db) => {
            await db.query(`
        BEGIN;
        CREATE TABLE IF NOT EXISTS sales_credit_notes (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL REFERENCES outlets(id),
            sale_id INTEGER NOT NULL REFERENCES sales_headers(id) ON DELETE CASCADE,
            credit_note_no VARCHAR(50) NOT NULL UNIQUE,
            credit_note_date DATE NOT NULL,
            customer_name VARCHAR(150),
            customer_phone VARCHAR(20),
            customer_gstin VARCHAR(20),
            items JSONB NOT NULL,
            total_qty DECIMAL(12, 2) NOT NULL DEFAULT 0,
            sub_total DECIMAL(12, 2) NOT NULL DEFAULT 0,
            taxable_amount DECIMAL(12, 2) NOT NULL DEFAULT 0,
            cgst_amount DECIMAL(12, 2) NOT NULL DEFAULT 0,
            sgst_amount DECIMAL(12, 2) NOT NULL DEFAULT 0,
            igst_amount DECIMAL(12, 2) NOT NULL DEFAULT 0,
            total_tax DECIMAL(12, 2) NOT NULL DEFAULT 0,
            net_amount DECIMAL(12, 2) NOT NULL DEFAULT 0,
            reason VARCHAR(100),
            status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
            notes TEXT,
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_sales_credit_notes_sale_id ON sales_credit_notes(sale_id);
        CREATE INDEX IF NOT EXISTS idx_sales_credit_notes_outlet_id ON sales_credit_notes(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_sales_credit_notes_credit_note_date ON sales_credit_notes(credit_note_date);
        COMMIT;
      `);
        }
    },
    {
        version: 43,
        description: "Add is_saleable column to item_master",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS is_saleable BOOLEAN DEFAULT TRUE;
        COMMIT;
      `);
        }
    },
    {
        version: 44,
        description: "Add delivery partner and customer order tables",
        up: async (db) => {
            await db.query(`
        BEGIN;

        CREATE TABLE IF NOT EXISTS delivery_partners (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL REFERENCES outlets(id),
            name VARCHAR(100) NOT NULL,
            phone VARCHAR(20) NOT NULL,
            status VARCHAR(20) DEFAULT 'AVAILABLE',
            latitude DECIMAL(10, 6) DEFAULT 0.000000,
            longitude DECIMAL(10, 6) DEFAULT 0.000000,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS customer_orders (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL REFERENCES outlets(id),
            customer_name VARCHAR(150) NOT NULL,
            customer_phone VARCHAR(20) NOT NULL,
            customer_address TEXT NOT NULL,
            items JSONB NOT NULL,
            sub_total DECIMAL(12, 2) DEFAULT 0.00,
            tax_amount DECIMAL(12, 2) DEFAULT 0.00,
            delivery_charge DECIMAL(12, 2) DEFAULT 0.00,
            net_amount DECIMAL(12, 2) DEFAULT 0.00,
            payment_status VARCHAR(20) DEFAULT 'UNPAID',
            status VARCHAR(30) DEFAULT 'PENDING',
            assigned_partner_id INTEGER REFERENCES delivery_partners(id) ON DELETE SET NULL,
            assigned_at TIMESTAMP,
            picked_up_at TIMESTAMP,
            delivered_at TIMESTAMP,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_delivery_partners_outlet ON delivery_partners(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_customer_orders_outlet ON customer_orders(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_customer_orders_status ON customer_orders(status);

        COMMIT;
      `);
        }
    },
    {
        version: 45,
        description: "Add delivery customers table for customer login and history tracking",
        up: async (db) => {
            await db.query(`
        BEGIN;

        CREATE TABLE IF NOT EXISTS delivery_customers (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL REFERENCES outlets(id),
            name VARCHAR(100) NOT NULL,
            phone VARCHAR(20) NOT NULL,
            password_hash VARCHAR(255) NOT NULL,
            address TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT uq_delivery_customers UNIQUE (outlet_id, phone)
        );

        CREATE INDEX IF NOT EXISTS idx_delivery_customers_phone ON delivery_customers(phone);

        COMMIT;
      `);
        }
    },
    {
        version: 46,
        description: "Add payment_mode, commission_amount, and commission_status to customer_orders table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS payment_mode VARCHAR(20) DEFAULT 'CASH';
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS commission_amount DECIMAL(12, 2) DEFAULT 20.00;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS commission_status VARCHAR(30) DEFAULT 'UNPAID';
        COMMIT;
      `);
        }
    },
    {
        version: 47,
        description: "Add return_status, return_type, and refund_status to customer_orders table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS return_status VARCHAR(50) DEFAULT NULL;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS return_type VARCHAR(50) DEFAULT NULL;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS refund_status VARCHAR(50) DEFAULT NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 48,
        description: "Add return_item_id and return_item_name to customer_orders table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS return_item_id INTEGER DEFAULT NULL;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS return_item_name VARCHAR(255) DEFAULT NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 49,
        description: "Add returned_items JSONB column to customer_orders table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS returned_items JSONB DEFAULT NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 50,
        description: "Add password_hash column to delivery_partners table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE delivery_partners ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255) DEFAULT NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 51,
        description: "Add b2b_rate to item_master and gstin to customer_orders",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS b2b_rate NUMERIC(12, 2) DEFAULT 0;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS gstin VARCHAR(50) DEFAULT NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 52,
        description: "Add return_window_days to item_master for per-item return window control",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS return_window_days INTEGER DEFAULT 7;
        COMMIT;
      `);
        }
    },
    {
        version: 53,
        description: "Create outlet_settings table for store settings",
        up: async (db) => {
            await db.query(`
        BEGIN;
        CREATE TABLE IF NOT EXISTS outlet_settings (
          id SERIAL PRIMARY KEY,
          outlet_id INT NOT NULL REFERENCES outlets(id),
          meta_data JSONB DEFAULT '{}',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE (outlet_id)
        );
        COMMIT;
      `);
        }
    },
    {
        version: 54,
        description: "Add charges jsonb column to customer_orders table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS charges JSONB DEFAULT NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 55,
        description: "Add notes column to customer_orders table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS notes TEXT DEFAULT NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 56,
        description: "Add cancellation_reason and feedback columns to customer_orders table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS cancellation_reason TEXT DEFAULT NULL;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS feedback JSONB DEFAULT NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 57,
        description: "Add return_rejection_reason column to customer_orders table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS return_rejection_reason TEXT DEFAULT NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 58,
        description: "Add received_items, original_net_amount, and modification_reason to customer_orders table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS received_items JSONB DEFAULT NULL;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS original_net_amount DECIMAL(12, 2) DEFAULT NULL;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS modification_reason TEXT DEFAULT NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 59,
        description: "Add refund_payment_mode, refund_paid_at, and is_prepaid to customer_orders table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS refund_payment_mode VARCHAR(50) DEFAULT NULL;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS refund_paid_at TIMESTAMP DEFAULT NULL;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS is_prepaid BOOLEAN DEFAULT FALSE;
        COMMIT;
      `);
        }
    },
    {
        version: 60,
        description: "Create WhatsApp configuration, templates, campaigns and message logs tables",
        up: async (db) => {
            await db.query(`
        BEGIN;
        CREATE TABLE IF NOT EXISTS whatsapp_configurations (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          waba_id VARCHAR(255) NOT NULL,
          phone_number_id VARCHAR(255) NOT NULL,
          encrypted_access_token TEXT NOT NULL,
          webhook_verify_token VARCHAR(255) NOT NULL,
          app_secret VARCHAR(255),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(outlet_id)
        );

        CREATE TABLE IF NOT EXISTS whatsapp_templates (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          template_name VARCHAR(255) NOT NULL,
          category VARCHAR(50) NOT NULL,
          language VARCHAR(50) NOT NULL,
          body_text TEXT NOT NULL,
          status VARCHAR(50) DEFAULT 'DRAFT',
          meta_template_id VARCHAR(255),
          header_type VARCHAR(50) DEFAULT 'NONE',
          header_text TEXT,
          footer_text TEXT,
          buttons JSONB DEFAULT NULL,
          variables JSONB DEFAULT NULL,
          is_default_invoice_template BOOLEAN DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(outlet_id, template_name, language)
        );

        CREATE TABLE IF NOT EXISTS whatsapp_campaigns (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          template_id INTEGER NOT NULL REFERENCES whatsapp_templates(id) ON DELETE CASCADE,
          campaign_name VARCHAR(255) NOT NULL,
          total_recipients INTEGER DEFAULT 0,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS whatsapp_logs (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          campaign_id INTEGER REFERENCES whatsapp_campaigns(id) ON DELETE SET NULL,
          recipient_phone VARCHAR(50) NOT NULL,
          message_type VARCHAR(50) NOT NULL,
          delivery_status VARCHAR(50) DEFAULT 'queued',
          meta_message_id VARCHAR(255),
          error_message TEXT,
          retry_count INTEGER DEFAULT 0,
          next_retry_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          variables_mapped JSONB DEFAULT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        COMMIT;
      `);
        }
    },
    {
        version: 61,
        description: "Add cost column to whatsapp_logs table for billing dashboard",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE whatsapp_logs ADD COLUMN IF NOT EXISTS cost DECIMAL(6, 2) DEFAULT 0.00;
        COMMIT;
      `);
        }
    },
    {
        version: 62,
        description: "Create product templates, attributes, and variant mapping tables",
        up: async (db) => {
            await db.query(`
        BEGIN;

        -- 1. Create product_templates table
        CREATE TABLE IF NOT EXISTS product_templates (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
            name VARCHAR(150) NOT NULL,
            item_group VARCHAR(100) NOT NULL,
            sub_category VARCHAR(100) NOT NULL,
            brand VARCHAR(100),
            hsn_sac_code VARCHAR(30),
            tax_type VARCHAR(20) DEFAULT 'GST',
            tax_percent DECIMAL(7, 2) DEFAULT 0.00,
            discount_applicable BOOLEAN DEFAULT TRUE,
            scheme_applicable BOOLEAN DEFAULT TRUE,
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- 2. Create attributes table
        CREATE TABLE IF NOT EXISTS attributes (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
            name VARCHAR(50) NOT NULL,
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT uq_outlet_attribute_name UNIQUE (outlet_id, name)
        );

        -- 3. Create attribute_values table
        CREATE TABLE IF NOT EXISTS attribute_values (
            id SERIAL PRIMARY KEY,
            attribute_id INTEGER NOT NULL REFERENCES attributes(id) ON DELETE CASCADE,
            value VARCHAR(100) NOT NULL,
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT uq_attribute_value UNIQUE (attribute_id, value)
        );

        -- 4. Add product_template_id column to item_master
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS product_template_id INTEGER REFERENCES product_templates(id) ON DELETE SET NULL;

        -- 5. Create variant_attribute_values join table
        CREATE TABLE IF NOT EXISTS variant_attribute_values (
            id SERIAL PRIMARY KEY,
            item_id INTEGER NOT NULL REFERENCES item_master(id) ON DELETE CASCADE,
            attribute_value_id INTEGER NOT NULL REFERENCES attribute_values(id) ON DELETE CASCADE,
            CONSTRAINT uq_variant_attribute UNIQUE (item_id, attribute_value_id)
        );

        -- 6. Create indexes
        CREATE INDEX IF NOT EXISTS idx_product_templates_outlet ON product_templates(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_attributes_outlet ON attributes(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_variant_attribute_values_item ON variant_attribute_values(item_id);
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS notes TEXT DEFAULT NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 56,
        description: "Add cancellation_reason and feedback columns to customer_orders table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS cancellation_reason TEXT DEFAULT NULL;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS feedback JSONB DEFAULT NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 57,
        description: "Add return_rejection_reason column to customer_orders table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS return_rejection_reason TEXT DEFAULT NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 58,
        description: "Add received_items, original_net_amount, and modification_reason to customer_orders table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS received_items JSONB DEFAULT NULL;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS original_net_amount DECIMAL(12, 2) DEFAULT NULL;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS modification_reason TEXT DEFAULT NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 59,
        description: "Add refund_payment_mode, refund_paid_at, and is_prepaid to customer_orders table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS refund_payment_mode VARCHAR(50) DEFAULT NULL;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS refund_paid_at TIMESTAMP DEFAULT NULL;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS is_prepaid BOOLEAN DEFAULT FALSE;
        COMMIT;
      `);
        }
    },
    {
        version: 60,
        description: "Create WhatsApp configuration, templates, campaigns and message logs tables",
        up: async (db) => {
            await db.query(`
        BEGIN;
        CREATE TABLE IF NOT EXISTS whatsapp_configurations (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          waba_id VARCHAR(255) NOT NULL,
          phone_number_id VARCHAR(255) NOT NULL,
          encrypted_access_token TEXT NOT NULL,
          webhook_verify_token VARCHAR(255) NOT NULL,
          app_secret VARCHAR(255),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(outlet_id)
        );

        CREATE TABLE IF NOT EXISTS whatsapp_templates (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          template_name VARCHAR(255) NOT NULL,
          category VARCHAR(50) NOT NULL,
          language VARCHAR(50) NOT NULL,
          body_text TEXT NOT NULL,
          status VARCHAR(50) DEFAULT 'DRAFT',
          meta_template_id VARCHAR(255),
          header_type VARCHAR(50) DEFAULT 'NONE',
          header_text TEXT,
          footer_text TEXT,
          buttons JSONB DEFAULT NULL,
          variables JSONB DEFAULT NULL,
          is_default_invoice_template BOOLEAN DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(outlet_id, template_name, language)
        );

        CREATE TABLE IF NOT EXISTS whatsapp_campaigns (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          template_id INTEGER NOT NULL REFERENCES whatsapp_templates(id) ON DELETE CASCADE,
          campaign_name VARCHAR(255) NOT NULL,
          total_recipients INTEGER DEFAULT 0,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS whatsapp_logs (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          campaign_id INTEGER REFERENCES whatsapp_campaigns(id) ON DELETE SET NULL,
          recipient_phone VARCHAR(50) NOT NULL,
          message_type VARCHAR(50) NOT NULL,
          delivery_status VARCHAR(50) DEFAULT 'queued',
          meta_message_id VARCHAR(255),
          error_message TEXT,
          retry_count INTEGER DEFAULT 0,
          next_retry_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          variables_mapped JSONB DEFAULT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        COMMIT;
      `);
        }
    },
    {
        version: 61,
        description: "Add cost column to whatsapp_logs table for billing dashboard",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE whatsapp_logs ADD COLUMN IF NOT EXISTS cost DECIMAL(6, 2) DEFAULT 0.00;
        COMMIT;
      `);
        }
    },
    {
        version: 62,
        description: "Create product templates, attributes, and variant mapping tables",
        up: async (db) => {
            await db.query(`
        BEGIN;

        -- 1. Create product_templates table
        CREATE TABLE IF NOT EXISTS product_templates (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
            name VARCHAR(150) NOT NULL,
            item_group VARCHAR(100) NOT NULL,
            sub_category VARCHAR(100) NOT NULL,
            brand VARCHAR(100),
            hsn_sac_code VARCHAR(30),
            tax_type VARCHAR(20) DEFAULT 'GST',
            tax_percent DECIMAL(7, 2) DEFAULT 0.00,
            discount_applicable BOOLEAN DEFAULT TRUE,
            scheme_applicable BOOLEAN DEFAULT TRUE,
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- 2. Create attributes table
        CREATE TABLE IF NOT EXISTS attributes (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
            name VARCHAR(50) NOT NULL,
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT uq_outlet_attribute_name UNIQUE (outlet_id, name)
        );

        -- 3. Create attribute_values table
        CREATE TABLE IF NOT EXISTS attribute_values (
            id SERIAL PRIMARY KEY,
            attribute_id INTEGER NOT NULL REFERENCES attributes(id) ON DELETE CASCADE,
            value VARCHAR(100) NOT NULL,
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT uq_attribute_value UNIQUE (attribute_id, value)
        );

        -- 4. Add product_template_id column to item_master
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS product_template_id INTEGER REFERENCES product_templates(id) ON DELETE SET NULL;

        -- 5. Create variant_attribute_values join table
        CREATE TABLE IF NOT EXISTS variant_attribute_values (
            id SERIAL PRIMARY KEY,
            item_id INTEGER NOT NULL REFERENCES item_master(id) ON DELETE CASCADE,
            attribute_value_id INTEGER NOT NULL REFERENCES attribute_values(id) ON DELETE CASCADE,
            CONSTRAINT uq_variant_attribute UNIQUE (item_id, attribute_value_id)
        );

        -- 6. Create indexes
        CREATE INDEX IF NOT EXISTS idx_product_templates_outlet ON product_templates(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_attributes_outlet ON attributes(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_variant_attribute_values_item ON variant_attribute_values(item_id);

        COMMIT;
      `);
        }
    },
    {
        version: 63,
        description: "Add drug_license_no column to property_info table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE property_info ADD COLUMN IF NOT EXISTS drug_license_no VARCHAR(50);
        COMMIT;
      `);
        }
    },
    {
        version: 64,
        description: "Add doctor_name and patient_name columns to sales_headers table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS doctor_name VARCHAR(150);
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS patient_name VARCHAR(150);
        COMMIT;
      `);
        }
    },
    {
        version: 65,
        description: "Add delivery_type to milk_subscriptions and enable_app_subscription to system_settings",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE milk_subscriptions ADD COLUMN IF NOT EXISTS delivery_type VARCHAR(20) DEFAULT 'PICKUP';
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS enable_app_subscription BOOLEAN DEFAULT FALSE;
        COMMIT;
      `);
        }
    },
    {
        version: 66,
        description: "Add rejection_reason column to whatsapp_templates table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE whatsapp_templates ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
        COMMIT;
      `);
        }
    },
    {
        version: 67,
        description: "Add allow_automatic_messages to whatsapp_configurations and scheduled_at to whatsapp_campaigns",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE whatsapp_configurations ADD COLUMN IF NOT EXISTS allow_automatic_messages BOOLEAN DEFAULT TRUE;
        ALTER TABLE whatsapp_campaigns ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMP;
        COMMIT;
      `);
        }
    },
    {
        version: 68,
        description: "Add payment gateway settings to system_settings and payment_gateway_details to customer_orders",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS enable_payment_gateway BOOLEAN DEFAULT FALSE;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS payment_gateway_provider VARCHAR(50) DEFAULT 'SANDBOX';
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS payment_gateway_api_key VARCHAR(255) DEFAULT '';
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS payment_gateway_secret_key VARCHAR(255) DEFAULT '';
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS payment_gateway_details JSONB DEFAULT NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 69,
        description: "Add subscription_allocation snapshot to customer_orders",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS subscription_allocation JSONB DEFAULT NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 70,
        description: "Add coupon fields to customer_orders",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(80) DEFAULT NULL;
        ALTER TABLE customer_orders ADD COLUMN IF NOT EXISTS coupon_discount_amount DECIMAL(12, 2) DEFAULT 0;
        COMMIT;
      `);
        }
    },
    {
        version: 71,
        description: "Add sale_sources and payment_methods tables and sales_headers sale_source column",
        up: async (db) => {
            await db.query(`
        BEGIN;
        
        -- Create sale_sources table
        CREATE TABLE IF NOT EXISTS sale_sources (
          id SERIAL PRIMARY KEY,
          name VARCHAR(100) NOT NULL UNIQUE,
          is_system BOOLEAN DEFAULT FALSE,
          is_active BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        
        -- Seed default sale sources
        INSERT INTO sale_sources (name, is_system, created_at, updated_at) VALUES 
          ('Store', TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), 
          ('App', TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) 
        ON CONFLICT (name) DO NOTHING;

        -- Add sale_source to sales_headers
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS sale_source VARCHAR(100) DEFAULT 'Store';

        -- Create payment_methods table
        CREATE TABLE IF NOT EXISTS payment_methods (
          id SERIAL PRIMARY KEY,
          name VARCHAR(100) NOT NULL UNIQUE,
          is_system BOOLEAN DEFAULT FALSE,
          is_active BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- Seed default payment methods
        INSERT INTO payment_methods (name, is_system, created_at, updated_at) VALUES 
          ('CASH', TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), 
          ('CARD', TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), 
          ('UPI', TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), 
          ('BANK', TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), 
          ('CREDIT', TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) 
        ON CONFLICT (name) DO NOTHING;

        COMMIT;
      `);
        }
    },
    {
        version: 72,
        description: "Create lucky draw campaigns, customer progress, and draw vouchers tables",
        up: async (db) => {
            await db.query(`
        BEGIN;

        -- Create lucky_draw_campaigns table
        CREATE TABLE IF NOT EXISTS lucky_draw_campaigns (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          name VARCHAR(255) NOT NULL,
          status VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
          threshold_amount DECIMAL(12, 2) NOT NULL DEFAULT 2000.00,
          start_date TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          draw_date TIMESTAMP NOT NULL,
          winner_voucher_id INTEGER,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- Create customer_draw_progress table
        CREATE TABLE IF NOT EXISTS customer_draw_progress (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          campaign_id INTEGER NOT NULL REFERENCES lucky_draw_campaigns(id) ON DELETE CASCADE,
          customer_phone VARCHAR(50) NOT NULL,
          customer_name VARCHAR(150),
          accumulated_spend DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT uq_outlet_campaign_customer UNIQUE (outlet_id, campaign_id, customer_phone)
        );

        -- Create draw_vouchers table
        CREATE TABLE IF NOT EXISTS draw_vouchers (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          campaign_id INTEGER NOT NULL REFERENCES lucky_draw_campaigns(id) ON DELETE CASCADE,
          customer_phone VARCHAR(50) NOT NULL,
          customer_name VARCHAR(150),
          sale_id INTEGER REFERENCES sales_headers(id) ON DELETE SET NULL,
          voucher_code VARCHAR(100) NOT NULL UNIQUE,
          is_winner BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- Add winner_voucher_id foreign key constraint to lucky_draw_campaigns table
        ALTER TABLE lucky_draw_campaigns
        ADD CONSTRAINT fk_lucky_draw_winner
        FOREIGN KEY (winner_voucher_id)
        REFERENCES draw_vouchers(id)
        ON DELETE SET NULL;

        -- Create indexes
        CREATE INDEX IF NOT EXISTS idx_lucky_draw_campaigns_outlet ON lucky_draw_campaigns(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_customer_draw_progress_lookup ON customer_draw_progress(outlet_id, campaign_id, customer_phone);
        CREATE INDEX IF NOT EXISTS idx_draw_vouchers_sale ON draw_vouchers(sale_id);
        CREATE INDEX IF NOT EXISTS idx_draw_vouchers_lookup ON draw_vouchers(outlet_id, campaign_id);

        COMMIT;
      `);
        }
    },
    {
        version: 73,
        description: "Add commission, tcs, tds, and net payout columns to sale_sources and sales_headers",
        up: async (db) => {
            await db.query(`
        BEGIN;

        -- Add columns to sale_sources
        ALTER TABLE sale_sources ADD COLUMN IF NOT EXISTS commission_rate DECIMAL(5, 2) DEFAULT 0.00;
        ALTER TABLE sale_sources ADD COLUMN IF NOT EXISTS gst_rate_on_commission DECIMAL(5, 2) DEFAULT 0.00;
        ALTER TABLE sale_sources ADD COLUMN IF NOT EXISTS tds_rate DECIMAL(5, 2) DEFAULT 0.00;
        ALTER TABLE sale_sources ADD COLUMN IF NOT EXISTS tcs_rate DECIMAL(5, 2) DEFAULT 0.00;

        -- Add columns to sales_headers
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS commission_rate DECIMAL(5, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS gst_rate_on_commission DECIMAL(5, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS tds_rate DECIMAL(5, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS tcs_rate DECIMAL(5, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS commission_amount DECIMAL(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS commission_tax_amount DECIMAL(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS tcs_amount DECIMAL(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS tds_amount DECIMAL(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS net_payout DECIMAL(12, 2) DEFAULT 0.00;

        -- Seed standard sale sources Amazon and Flipkart
        INSERT INTO sale_sources (name, is_system, commission_rate, gst_rate_on_commission, tds_rate, tcs_rate, created_at, updated_at)
        VALUES ('Amazon', FALSE, 15.00, 18.00, 1.00, 1.00, NOW(), NOW())
        ON CONFLICT (name) DO UPDATE 
        SET commission_rate = 15.00, gst_rate_on_commission = 18.00, tds_rate = 1.00, tcs_rate = 1.00, updated_at = NOW();

        INSERT INTO sale_sources (name, is_system, commission_rate, gst_rate_on_commission, tds_rate, tcs_rate, created_at, updated_at)
        VALUES ('Flipkart', FALSE, 12.00, 18.00, 1.00, 1.00, NOW(), NOW())
        ON CONFLICT (name) DO UPDATE 
        SET commission_rate = 12.00, gst_rate_on_commission = 18.00, tds_rate = 1.00, tcs_rate = 1.00, updated_at = NOW();

        COMMIT;
      `);
        }
    },
    {
        version: 74,
        description: "Add description column to lucky_draw_campaigns table",
        up: async (db) => {
            await db.query(`
        ALTER TABLE lucky_draw_campaigns
        ADD COLUMN IF NOT EXISTS description TEXT;
      `);
        }
    },
    {
        version: 75,
        description: "Add allow_creditors column to lucky_draw_campaigns table",
        up: async (db) => {
            await db.query(`
        ALTER TABLE lucky_draw_campaigns
        ADD COLUMN IF NOT EXISTS allow_creditors BOOLEAN NOT NULL DEFAULT TRUE;
      `);
        }
    },
    {
        version: 76,
        description: "Create commission_rules table for hierarchical rule engine",
        up: async (db) => {
            await db.query(`
        BEGIN;

        CREATE TABLE IF NOT EXISTS commission_rules (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          platform_id INTEGER NOT NULL REFERENCES sale_sources(id) ON DELETE CASCADE,
          category_id INTEGER REFERENCES item_groups(id) ON DELETE SET NULL,
          product_id INTEGER REFERENCES item_master(id) ON DELETE CASCADE,
          min_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
          max_price DECIMAL(12, 2) NOT NULL DEFAULT 9999999.99,
          percentage_fee DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
          fixed_fee DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
          priority INTEGER NOT NULL DEFAULT 0,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_commission_rules_lookup ON commission_rules (outlet_id, platform_id, is_active);

        COMMIT;
      `);
        }
    },
    {
        version: 77,
        description: "Add applied_rules column to sales_headers",
        up: async (db) => {
            await db.query(`
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS applied_rules VARCHAR(255);
      `);
        }
    },
    {
        version: 78,
        description: "Add commission_percentage_amount and commission_fixed_amount columns to sales_headers",
        up: async (db) => {
            await db.query(`
        ALTER TABLE sales_headers 
        ADD COLUMN IF NOT EXISTS commission_percentage_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
        ADD COLUMN IF NOT EXISTS commission_fixed_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00;
      `);
        }
    },
    {
        version: 79,
        description: "Change item_master unique constraint from (outlet_id, item_name) to (outlet_id, item_name, brand) to allow same item with multiple brands",
        up: async (db) => {
            await db.query(`
        -- Drop the old unique index that only allowed one item per name
        DROP INDEX IF EXISTS uq_item_master_name;

        -- Create new unique index on name + brand combination
        -- Same item name is now allowed as long as the brand is different
        CREATE UNIQUE INDEX IF NOT EXISTS uq_item_master_name_brand
        ON item_master(outlet_id, lower(item_name), lower(COALESCE(brand, '')));
      `);
        }
    },
    {
        version: 80,
        description: "Add created_at column to issue_headers table",
        up: async (db) => {
            await db.query(`
        ALTER TABLE issue_headers ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
      `);
        }
    },
    {
        version: 81,
        description: "Add website, print_mobile, print_email, print_website, and thermal_footer_note columns to property_info table",
        up: async (db) => {
            await db.query(`
        ALTER TABLE property_info 
        ADD COLUMN IF NOT EXISTS website VARCHAR(150),
        ADD COLUMN IF NOT EXISTS print_mobile BOOLEAN DEFAULT TRUE,
        ADD COLUMN IF NOT EXISTS print_email BOOLEAN DEFAULT TRUE,
        ADD COLUMN IF NOT EXISTS print_website BOOLEAN DEFAULT TRUE,
        ADD COLUMN IF NOT EXISTS thermal_footer_note TEXT;
      `);
        }
    },
    {
        version: 82,
        description: "Create professional-grade expense schema (expense_categories, taxes_master, expenses, expense_taxes, expense_deductions) and migrate basic expense entries",
        up: async (db) => {
            await db.query(`
        BEGIN;

        -- 1. Create pgcrypto extension for gen_random_uuid if not exists
        CREATE EXTENSION IF NOT EXISTS "pgcrypto";

        -- 2. Alter cash_ledger.reference_id to type VARCHAR(50)
        ALTER TABLE cash_ledger ALTER COLUMN reference_id TYPE VARCHAR(50);

        -- 3. Create expense_categories table
        CREATE TABLE IF NOT EXISTS expense_categories (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          outlet_id INT NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          user_id INT REFERENCES users(id) ON DELETE SET NULL,
          category_name VARCHAR(255) NOT NULL,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE UNIQUE INDEX IF NOT EXISTS uq_expense_categories_name 
        ON expense_categories(outlet_id, lower(category_name));

        -- 4. Create taxes_master table
        CREATE TABLE IF NOT EXISTS taxes_master (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          outlet_id INT NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          tax_name VARCHAR(255) NOT NULL,
          default_rate DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
          is_editable BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE UNIQUE INDEX IF NOT EXISTS uq_taxes_master_name 
        ON taxes_master(outlet_id, lower(tax_name));

        -- 5. Create expenses table
        CREATE TABLE IF NOT EXISTS expenses (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          outlet_id INT NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          vendor_id INT REFERENCES supplier_master(id) ON DELETE SET NULL,
          category_id UUID REFERENCES expense_categories(id) ON DELETE SET NULL,
          invoice_ref_no VARCHAR(255),
          payment_date DATE NOT NULL,
          payment_method VARCHAR(100) NOT NULL,
          is_tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE,
          base_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
          total_tax_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
          total_deduction_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
          net_payable_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
          expense_note TEXT,
          status VARCHAR(50) NOT NULL DEFAULT 'Paid',
          created_by INT REFERENCES users(id) ON DELETE SET NULL,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        -- 6. Create expense_taxes table
        CREATE TABLE IF NOT EXISTS expense_taxes (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          expense_id UUID NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
          tax_name VARCHAR(255) NOT NULL,
          tax_percentage DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
          tax_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        -- 7. Create expense_deductions table
        CREATE TABLE IF NOT EXISTS expense_deductions (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          expense_id UUID NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
          deduction_type VARCHAR(255) NOT NULL,
          deduction_percentage DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
          deduction_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        -- 8. Seed default categories for all outlets
        INSERT INTO expense_categories (outlet_id, category_name, is_active)
        SELECT o.id, cat.name, true
        FROM outlets o
        CROSS JOIN (
          SELECT 'Office Supplies' AS name UNION ALL
          SELECT 'Marketing' UNION ALL
          SELECT 'Rent' UNION ALL
          SELECT 'Utilities' UNION ALL
          SELECT 'Travel' UNION ALL
          SELECT 'Maintenance' UNION ALL
          SELECT 'Software/Subscriptions' UNION ALL
          SELECT 'Salary' UNION ALL
          SELECT 'Logistics' UNION ALL
          SELECT 'Miscellaneous'
        ) cat
        ON CONFLICT (outlet_id, lower(category_name)) DO NOTHING;

        -- 9. Seed default taxes for all outlets
        INSERT INTO taxes_master (outlet_id, tax_name, default_rate, is_editable)
        SELECT o.id, tax.name, tax.rate, true
        FROM outlets o
        CROSS JOIN (
          SELECT 'CGST' AS name, 9.00 AS rate UNION ALL
          SELECT 'SGST', 9.00 UNION ALL
          SELECT 'IGST', 18.00
        ) tax
        ON CONFLICT (outlet_id, lower(tax_name)) DO NOTHING;

        -- 10. Migrate historical expense entries
        -- 10a. Ensure category strings in expense_entries exist in expense_categories
        INSERT INTO expense_categories (outlet_id, category_name, is_active)
        SELECT DISTINCT outlet_id, category, true
        FROM expense_entries
        ON CONFLICT (outlet_id, lower(category_name)) DO NOTHING;

        -- 10b. Copy from expense_entries into expenses, keeping IDs consistent in the cash ledger
        WITH migrated AS (
          INSERT INTO expenses (
            outlet_id, category_id, base_amount, total_tax_amount, total_deduction_amount,
            net_payable_amount, payment_date, payment_method, expense_note, status,
            created_by, created_at, updated_at
          )
          SELECT 
            e.outlet_id, 
            c.id, 
            e.amount, 
            0.00, 
            0.00, 
            e.amount, 
            e.expense_date, 
            'CASH', 
            e.note, 
            'Paid', 
            e.created_by, 
            e.created_at, 
            e.updated_at
          FROM expense_entries e
          LEFT JOIN expense_categories c ON c.outlet_id = e.outlet_id AND lower(c.category_name) = lower(e.category)
          RETURNING id, outlet_id, base_amount, payment_date, expense_note
        )
        -- Update the cash_ledger entries to point to the new UUIDs
        UPDATE cash_ledger cl
        SET reference_id = m.id::varchar
        FROM migrated m
        WHERE cl.outlet_id = m.outlet_id 
          AND cl.transaction_type = 'EXPENSE'
          AND cl.reference_type = 'EXPENSE'
          AND cl.txn_date::date = m.payment_date
          AND cl.amount_out = m.base_amount;

        COMMIT;
      `);
        }
    },
    {
        version: 83,
        description: "HRMS: Add HR tables for employees, attendance, leaves, payroll, loans, commissions, cashier handovers",
        up: async (db) => {
            await db.query(`
        BEGIN;

        -- ===========================
        -- HR SALARY COMPONENTS
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_salary_components (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          name VARCHAR(150) NOT NULL,
          nature VARCHAR(50) NOT NULL DEFAULT 'Earning',
          type VARCHAR(50) NOT NULL DEFAULT 'Fixed',
          formula VARCHAR(255) NULL,
          is_taxable BOOLEAN NOT NULL DEFAULT TRUE,
          frequency VARCHAR(50) NOT NULL DEFAULT 'Monthly',
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- ===========================
        -- HR PAY STRUCTURES
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_pay_structures (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          name VARCHAR(150) NOT NULL,
          description TEXT NULL,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- ===========================
        -- HR PAY STRUCTURE COMPONENTS (Junction)
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_pay_structure_components (
          id SERIAL PRIMARY KEY,
          pay_structure_id INTEGER NOT NULL REFERENCES hr_pay_structures(id) ON DELETE CASCADE,
          salary_component_id INTEGER NOT NULL REFERENCES hr_salary_components(id) ON DELETE CASCADE
        );

        -- ===========================
        -- HR LEAVE TYPES
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_leave_types (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          name VARCHAR(100) NOT NULL,
          is_paid BOOLEAN NOT NULL DEFAULT TRUE,
          annual_quota INTEGER NOT NULL DEFAULT 14,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- ===========================
        -- HR SHIFTS
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_shifts (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          name VARCHAR(100) NOT NULL,
          start_time TIME NOT NULL,
          end_time TIME NOT NULL,
          grace_period_mins INTEGER NOT NULL DEFAULT 15,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- ===========================
        -- HR DESIGNATIONS
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_designations (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          name VARCHAR(150) NOT NULL,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- ===========================
        -- HR EMPLOYEES
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_employees (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          employee_code VARCHAR(50) NOT NULL,
          full_name VARCHAR(255) NOT NULL,
          contact_email VARCHAR(150) NULL,
          mobile VARCHAR(30) NULL,
          gender VARCHAR(20) NULL,
          date_of_birth DATE NULL,
          blood_group VARCHAR(10) NULL,
          bank_name VARCHAR(150) NULL,
          bank_account_no VARCHAR(100) NULL,
          bank_ifsc VARCHAR(30) NULL,
          hire_date DATE NOT NULL,
          base_salary DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          requires_attendance BOOLEAN NOT NULL DEFAULT TRUE,
          status VARCHAR(50) NOT NULL DEFAULT 'Active',
          kyc_documents JSONB NULL,
          pay_structure_id INTEGER NULL REFERENCES hr_pay_structures(id) ON DELETE SET NULL,
          designation_id INTEGER NULL REFERENCES hr_designations(id) ON DELETE SET NULL,
          shift_id INTEGER NULL REFERENCES hr_shifts(id) ON DELETE SET NULL,
          commission_percent DECIMAL(5,2) NOT NULL DEFAULT 0.00,
          level1_approver_id INTEGER NULL REFERENCES hr_employees(id) ON DELETE SET NULL,
          level2_approver_id INTEGER NULL REFERENCES hr_employees(id) ON DELETE SET NULL,
          terminated_date DATE NULL,
          termination_reason TEXT NULL,
          created_by INTEGER NULL REFERENCES users(id),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT uq_employee_code_outlet UNIQUE (outlet_id, employee_code)
        );

        -- ===========================
        -- HR ATTENDANCE PUNCHES
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_attendance_punches (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          employee_id INTEGER NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
          punch_date DATE NOT NULL,
          punch_in TIMESTAMP NULL,
          punch_out TIMESTAMP NULL,
          hours_worked DECIMAL(5,2) NOT NULL DEFAULT 0.00,
          overtime_hours DECIMAL(5,2) NOT NULL DEFAULT 0.00,
          lateness_mins INTEGER NOT NULL DEFAULT 0,
          status VARCHAR(50) NOT NULL DEFAULT 'Absent',
          punch_source VARCHAR(50) NOT NULL DEFAULT 'Manual',
          updated_by INTEGER NULL REFERENCES users(id),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT uq_employee_punch_date UNIQUE (employee_id, punch_date)
        );

        -- ===========================
        -- HR LEAVE APPLICATIONS
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_leave_applications (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          employee_id INTEGER NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
          leave_type_id INTEGER NOT NULL REFERENCES hr_leave_types(id) ON DELETE CASCADE,
          start_date DATE NOT NULL,
          end_date DATE NOT NULL,
          total_days DECIMAL(4,1) NOT NULL,
          reason TEXT NULL,
          status VARCHAR(50) NOT NULL DEFAULT 'Pending',
          approved_by INTEGER NULL REFERENCES users(id),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- ===========================
        -- HR LEAVE BALANCES
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_leave_balances (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          employee_id INTEGER NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
          leave_type_id INTEGER NOT NULL REFERENCES hr_leave_types(id) ON DELETE CASCADE,
          year INTEGER NOT NULL,
          allocated_quota INTEGER NOT NULL,
          used_quota DECIMAL(4,1) NOT NULL DEFAULT 0.0,
          CONSTRAINT uq_emp_leave_year UNIQUE (employee_id, leave_type_id, year)
        );

        -- ===========================
        -- HR SALARY REVISIONS
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_salary_revisions (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          employee_id INTEGER NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
          previous_salary DECIMAL(12,2) NOT NULL,
          new_salary DECIMAL(12,2) NOT NULL,
          effective_date DATE NOT NULL,
          status VARCHAR(50) NOT NULL DEFAULT 'Pending',
          approved_by INTEGER NULL REFERENCES users(id),
          created_by INTEGER NOT NULL REFERENCES users(id),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- ===========================
        -- HR ARREARS
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_arrears (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          employee_id INTEGER NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
          amount DECIMAL(12,2) NOT NULL,
          reason TEXT NOT NULL,
          payment_month VARCHAR(7) NOT NULL,
          status VARCHAR(50) NOT NULL DEFAULT 'Pending',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- ===========================
        -- HR LOANS
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_loans (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          employee_id INTEGER NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
          loan_amount DECIMAL(12,2) NOT NULL,
          monthly_emi DECIMAL(12,2) NOT NULL,
          remaining_balance DECIMAL(12,2) NOT NULL,
          status VARCHAR(50) NOT NULL DEFAULT 'Active',
          notes TEXT NULL,
          created_by INTEGER NOT NULL REFERENCES users(id),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- ===========================
        -- HR LOAN TRANSACTIONS
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_loan_transactions (
          id SERIAL PRIMARY KEY,
          loan_id INTEGER NOT NULL REFERENCES hr_loans(id) ON DELETE CASCADE,
          transaction_type VARCHAR(50) NOT NULL,
          amount DECIMAL(12,2) NOT NULL,
          transaction_date DATE NOT NULL,
          payroll_run_id INTEGER NULL,
          notes TEXT NULL,
          created_by INTEGER NOT NULL REFERENCES users(id),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- ===========================
        -- HR SALES COMMISSIONS
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_sales_commissions (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          employee_id INTEGER NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
          sale_id INTEGER NOT NULL REFERENCES sales_headers(id) ON DELETE CASCADE,
          sale_amount DECIMAL(12,2) NOT NULL,
          commission_percent DECIMAL(5,2) NOT NULL,
          commission_amount DECIMAL(12,2) NOT NULL,
          status VARCHAR(50) NOT NULL DEFAULT 'Queued',
          payroll_run_id INTEGER NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- ===========================
        -- HR CASHIER HANDOVERS
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_cashier_handovers (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          cashier_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          handover_date DATE NOT NULL,
          expected_cash DECIMAL(12,2) NOT NULL,
          physical_cash DECIMAL(12,2) NOT NULL,
          denominations JSONB NOT NULL DEFAULT '{}',
          variance DECIMAL(12,2) NOT NULL,
          shortage_status VARCHAR(50) NOT NULL DEFAULT 'Logged',
          penalty_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          payroll_run_id INTEGER NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- ===========================
        -- HR PAYROLL RUNS
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_payroll_runs (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          pay_period VARCHAR(7) NOT NULL,
          run_date DATE NOT NULL,
          status VARCHAR(50) NOT NULL DEFAULT 'Draft',
          approved_by INTEGER NULL REFERENCES users(id),
          expense_id UUID NULL,
          total_gross DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          total_deductions DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          total_net DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- ===========================
        -- HR PAYROLL DETAILS
        -- ===========================
        CREATE TABLE IF NOT EXISTS hr_payroll_details (
          id SERIAL PRIMARY KEY,
          payroll_run_id INTEGER NOT NULL REFERENCES hr_payroll_runs(id) ON DELETE CASCADE,
          employee_id INTEGER NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
          base_salary DECIMAL(12,2) NOT NULL,
          prorated_salary DECIMAL(12,2) NOT NULL,
          overtime_pay DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          sales_commission DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          arrears DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          bonuses DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          total_additions DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          shortage_penalties DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          loan_emi DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          statutory_deductions DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          total_deductions DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          gross_pay DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          net_pay DECIMAL(12,2) NOT NULL DEFAULT 0.00,
          components_breakdown JSONB NOT NULL DEFAULT '{}',
          days_present DECIMAL(4,1) NOT NULL DEFAULT 0.0,
          days_absent DECIMAL(4,1) NOT NULL DEFAULT 0.0,
          days_on_leave DECIMAL(4,1) NOT NULL DEFAULT 0.0
        );

        -- ===========================
        -- ALTER sales_headers to add salesman_id
        -- ===========================
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS salesman_id INTEGER NULL REFERENCES hr_employees(id) ON DELETE SET NULL;

        -- ===========================
        -- PERFORMANCE INDEXES
        -- ===========================
        CREATE INDEX IF NOT EXISTS idx_hr_punches ON hr_attendance_punches (outlet_id, employee_id, punch_date);
        CREATE INDEX IF NOT EXISTS idx_hr_leaves ON hr_leave_applications (outlet_id, employee_id, status);
        CREATE INDEX IF NOT EXISTS idx_hr_loans ON hr_loans (outlet_id, employee_id, status);
        CREATE INDEX IF NOT EXISTS idx_hr_payroll_runs ON hr_payroll_runs (outlet_id, pay_period);
        CREATE INDEX IF NOT EXISTS idx_hr_commissions ON hr_sales_commissions (outlet_id, employee_id, status);
        CREATE INDEX IF NOT EXISTS idx_hr_employees ON hr_employees (outlet_id, status);

        COMMIT;
      `);
        }
    },
    {
        version: 84,
        description: "HRMS: Add payroll_start_date column to hr_employees table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS payroll_start_date DATE NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 85,
        description: "HRMS: Add hr_holidays table and weekly_offs column to hr_shifts",
        up: async (db) => {
            await db.query(`
        BEGIN;
        CREATE TABLE IF NOT EXISTS hr_holidays (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          name VARCHAR(150) NOT NULL,
          holiday_date DATE NOT NULL,
          is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT uq_outlet_holiday_date UNIQUE (outlet_id, holiday_date)
        );
        ALTER TABLE hr_shifts ADD COLUMN IF NOT EXISTS weekly_offs JSONB NOT NULL DEFAULT '["Sunday"]';
        COMMIT;
      `);
        }
    },
    {
        version: 86,
        description: "HRMS: Add father_name column to hr_employees table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS father_name VARCHAR(255) NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 87,
        description: "POS Settings: Add enable_salesperson_tagging column to system_settings",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS enable_salesperson_tagging BOOLEAN DEFAULT FALSE;
        COMMIT;
      `);
        }
    },
    {
        version: 88,
        description: "HRMS: Add commission_target_type and commission_target_amount columns to hr_employees",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS commission_target_type VARCHAR(50) NULL;
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS commission_target_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00;
        COMMIT;
      `);
        }
    },
    {
        version: 89,
        description: "HRMS: Add pay_if_unmarked column to hr_employees",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS pay_if_unmarked BOOLEAN NOT NULL DEFAULT FALSE;
        COMMIT;
      `);
        }
    },
    {
        version: 90,
        description: "Restaurant KDS Captain POS, Challans, Credit Notes, SMTP Email, Themes, Recurring Expenses, Multi-Item Subscriptions Integration",
        up: async (db) => {
            await db.query(`
        BEGIN;

        -- Master Tables
        CREATE TABLE IF NOT EXISTS floors (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          name VARCHAR(100) NOT NULL,
          status VARCHAR(20) DEFAULT 'ACTIVE'
        );

        CREATE TABLE IF NOT EXISTS dining_areas (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          name VARCHAR(100) NOT NULL,
          description TEXT,
          status VARCHAR(20) DEFAULT 'ACTIVE'
        );

        CREATE TABLE IF NOT EXISTS table_types (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          name VARCHAR(100) NOT NULL,
          charge_type VARCHAR(20) DEFAULT 'FLAT',
          charge_amount DECIMAL(12, 2) DEFAULT 0.00
        );

        CREATE TABLE IF NOT EXISTS restaurant_printers (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          printer_name VARCHAR(150) NOT NULL,
          printer_type VARCHAR(30) DEFAULT 'NETWORK',
          ip_address VARCHAR(50),
          port INTEGER,
          status VARCHAR(20) DEFAULT 'ACTIVE'
        );

        CREATE TABLE IF NOT EXISTS restaurant_tables (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          floor_id INTEGER REFERENCES floors(id) ON DELETE SET NULL,
          dining_area_id INTEGER REFERENCES dining_areas(id) ON DELETE SET NULL,
          table_type_id INTEGER REFERENCES table_types(id) ON DELETE SET NULL,
          table_name VARCHAR(100) NOT NULL,
          capacity INTEGER DEFAULT 4,
          status VARCHAR(30) DEFAULT 'Available',
          current_guest_count INTEGER DEFAULT 0,
          current_waiter_id INTEGER REFERENCES hr_employees(id) ON DELETE SET NULL,
          current_captain_id INTEGER REFERENCES hr_employees(id) ON DELETE SET NULL,
          active_sale_id INTEGER,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS kitchen_stations (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          station_name VARCHAR(100) NOT NULL,
          printer_id INTEGER REFERENCES restaurant_printers(id) ON DELETE SET NULL,
          status VARCHAR(20) DEFAULT 'ACTIVE'
        );

        CREATE TABLE IF NOT EXISTS table_reservations (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          table_id INTEGER NOT NULL REFERENCES restaurant_tables(id) ON DELETE CASCADE,
          customer_name VARCHAR(150) NOT NULL,
          customer_phone VARCHAR(20) NOT NULL,
          reservation_time TIMESTAMP NOT NULL,
          guest_count INTEGER DEFAULT 1,
          status VARCHAR(30) DEFAULT 'Pending',
          remarks TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS email_configurations (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          smtp_host VARCHAR(255) NOT NULL,
          smtp_port INTEGER NOT NULL,
          smtp_user VARCHAR(255) NOT NULL,
          smtp_pass VARCHAR(255) NOT NULL,
          encryption_type VARCHAR(20) DEFAULT 'TLS',
          from_name VARCHAR(255),
          from_email VARCHAR(255) NOT NULL,
          is_active BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS email_templates (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          template_type VARCHAR(50) NOT NULL,
          subject VARCHAR(255) NOT NULL,
          body_html TEXT NOT NULL,
          is_active BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT uq_outlet_email_template UNIQUE (outlet_id, template_type)
        );

        -- Transactional Tables
        CREATE TABLE IF NOT EXISTS kot_headers (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          kot_no VARCHAR(50) NOT NULL,
          table_id INTEGER REFERENCES restaurant_tables(id) ON DELETE SET NULL,
          service_type VARCHAR(50) DEFAULT 'Dine In',
          status VARCHAR(30) DEFAULT 'New',
          waiter_id INTEGER REFERENCES hr_employees(id) ON DELETE SET NULL,
          captain_id INTEGER REFERENCES hr_employees(id) ON DELETE SET NULL,
          remarks TEXT,
          revision_no INTEGER DEFAULT 1,
          created_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          accepted_time TIMESTAMP,
          cooking_start TIMESTAMP,
          ready_time TIMESTAMP,
          served_time TIMESTAMP,
          closed_time TIMESTAMP,
          sales_header_id INTEGER,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS kot_items (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          kot_header_id INTEGER NOT NULL REFERENCES kot_headers(id) ON DELETE CASCADE,
          item_id INTEGER NOT NULL REFERENCES item_master(id),
          item_name VARCHAR(255) NOT NULL,
          qty DECIMAL(12, 4) NOT NULL DEFAULT 1.0000,
          status VARCHAR(30) DEFAULT 'New',
          item_remark TEXT,
          modifier_details JSONB DEFAULT '[]'::jsonb,
          kitchen_station_id INTEGER REFERENCES kitchen_stations(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS kot_revisions (
          id SERIAL PRIMARY KEY,
          kot_header_id INTEGER NOT NULL REFERENCES kot_headers(id) ON DELETE CASCADE,
          revision_no INTEGER NOT NULL,
          change_details JSONB DEFAULT '[]'::jsonb,
          modified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          modification_reason VARCHAR(255),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS item_modifiers (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          item_master_id INTEGER,
          modifier_name VARCHAR(150) NOT NULL,
          price DECIMAL(12, 2) DEFAULT 0.00,
          is_active BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS stock_taking (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          audit_no VARCHAR(50) NOT NULL,
          audit_date DATE NOT NULL,
          item_code VARCHAR(50) NOT NULL,
          item_name VARCHAR(200) NOT NULL,
          unit VARCHAR(30) DEFAULT 'PCS',
          department VARCHAR(100) DEFAULT 'General',
          system_balance DECIMAL(12, 2) DEFAULT 0.00,
          counted_qty DECIMAL(12, 2) DEFAULT 0.00,
          variance DECIMAL(12, 2) DEFAULT 0.00,
          reason VARCHAR(255) DEFAULT 'Physical Stock Count',
          status VARCHAR(30) DEFAULT 'COMPLETED',
          reconciled_by VARCHAR(100),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS restaurant_audit_trail (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          event_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          action_type VARCHAR(50) NOT NULL,
          description TEXT
        );

        CREATE TABLE IF NOT EXISTS delivery_challan_headers (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          challan_no VARCHAR(50) NOT NULL,
          challan_date TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          customer_name VARCHAR(150),
          customer_phone VARCHAR(20),
          total_qty DECIMAL(12, 2) DEFAULT 0.00,
          status VARCHAR(30) DEFAULT 'Issued',
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS delivery_challan_items (
          id SERIAL PRIMARY KEY,
          challan_id INTEGER NOT NULL REFERENCES delivery_challan_headers(id) ON DELETE CASCADE,
          item_id INTEGER NOT NULL REFERENCES item_master(id),
          item_code VARCHAR(50) NOT NULL,
          item_name VARCHAR(150) NOT NULL,
          qty DECIMAL(12, 2) NOT NULL DEFAULT 1.00,
          unit VARCHAR(30)
        );

        CREATE TABLE IF NOT EXISTS recurring_expenses (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          expense_category_id UUID REFERENCES expense_categories(id) ON DELETE SET NULL,
          description TEXT,
          amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
          frequency VARCHAR(30) DEFAULT 'MONTHLY',
          start_date DATE NOT NULL,
          end_date DATE,
          last_generation_date DATE,
          next_generation_date DATE NOT NULL,
          is_active BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS milk_subscription_items (
          id SERIAL PRIMARY KEY,
          subscription_id INTEGER NOT NULL REFERENCES milk_subscriptions(id) ON DELETE CASCADE,
          item_id INTEGER NOT NULL REFERENCES item_master(id) ON DELETE CASCADE,
          daily_qty DECIMAL(12, 4) NOT NULL DEFAULT 1.0000,
          rate_override DECIMAL(12, 2)
        );

        -- Database Extensions
        ALTER TABLE item_master 
          ADD COLUMN IF NOT EXISTS kitchen_station_id INTEGER REFERENCES kitchen_stations(id) ON DELETE SET NULL,
          ADD COLUMN IF NOT EXISTS printer_location_id INTEGER REFERENCES restaurant_printers(id) ON DELETE SET NULL,
          ADD COLUMN IF NOT EXISTS is_modifier_applicable BOOLEAN DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS is_recipe_based BOOLEAN DEFAULT FALSE;

        ALTER TABLE sales_headers 
          ADD COLUMN IF NOT EXISTS table_id INTEGER REFERENCES restaurant_tables(id) ON DELETE SET NULL,
          ADD COLUMN IF NOT EXISTS waiter_id INTEGER REFERENCES hr_employees(id) ON DELETE SET NULL,
          ADD COLUMN IF NOT EXISTS captain_id INTEGER REFERENCES hr_employees(id) ON DELETE SET NULL,
          ADD COLUMN IF NOT EXISTS restaurant_service_type VARCHAR(50),
          ADD COLUMN IF NOT EXISTS guest_count INTEGER DEFAULT 0,
          ADD COLUMN IF NOT EXISTS credit_note_redeemed_id INTEGER,
          ADD COLUMN IF NOT EXISTS credit_note_amount DECIMAL(12, 2) DEFAULT 0.00;

        ALTER TABLE sales_items 
          ADD COLUMN IF NOT EXISTS item_remark TEXT,
          ADD COLUMN IF NOT EXISTS modifier_details JSONB DEFAULT '[]'::jsonb;

        ALTER TABLE sales_credit_notes 
          ADD COLUMN IF NOT EXISTS remaining_balance DECIMAL(12, 2) DEFAULT 0.00,
          ADD COLUMN IF NOT EXISTS status VARCHAR(30) DEFAULT 'Active';

        -- Make sure remaining_balance is populated for existing credit notes
        UPDATE sales_credit_notes SET remaining_balance = COALESCE(remaining_balance, net_amount) WHERE remaining_balance IS NULL;

        ALTER TABLE system_settings 
          ADD COLUMN IF NOT EXISTS home_bg_image_path VARCHAR(255),
          ADD COLUMN IF NOT EXISTS home_bg_image_size VARCHAR(30) DEFAULT 'Cover',
          ADD COLUMN IF NOT EXISTS home_theme_style VARCHAR(30) DEFAULT 'Standard';

        COMMIT;
      `);
        }
    },
    {
        version: 91,
        description: "Add free_item_id and days_of_week to sales_schemes, and original_rate and scheme_discount_per_unit to sales_items",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE sales_schemes ADD COLUMN IF NOT EXISTS free_item_id INTEGER REFERENCES item_master(id) ON DELETE SET NULL;
        ALTER TABLE sales_schemes ADD COLUMN IF NOT EXISTS days_of_week VARCHAR(255);
        ALTER TABLE sales_items ADD COLUMN IF NOT EXISTS original_rate DECIMAL(12, 2);
        ALTER TABLE sales_items ADD COLUMN IF NOT EXISTS scheme_discount_per_unit DECIMAL(12, 2);
        COMMIT;
      `);
        }
    },
    {
        version: 92,
        description: "Add is_happy_hour to item_master, create happy_hours table, and add applied_happy_hour_id to sales_items",
        up: async (db) => {
            await db.query(`ALTER TABLE item_master ADD COLUMN IF NOT EXISTS is_happy_hour BOOLEAN DEFAULT FALSE`);
            await db.query(`
        CREATE TABLE IF NOT EXISTS happy_hours (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          start_time VARCHAR(10) NOT NULL,
          end_time VARCHAR(10) NOT NULL,
          days_of_week VARCHAR(255),
          buy_qty DECIMAL(12, 4) NOT NULL DEFAULT 2.0000,
          free_qty DECIMAL(12, 4) NOT NULL DEFAULT 1.0000,
          apply_to_all_happy_hour_items BOOLEAN NOT NULL DEFAULT TRUE,
          parent_item_id INTEGER REFERENCES item_master(id) ON DELETE CASCADE,
          free_item_id INTEGER REFERENCES item_master(id) ON DELETE SET NULL,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);
            await db.query(`ALTER TABLE sales_items ADD COLUMN IF NOT EXISTS applied_happy_hour_id INTEGER`);
        }
    },
    {
        version: 93,
        description: "Add mrp to item_master and create bill_value_promos table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS mrp DECIMAL(12, 2) DEFAULT 0.00;

        CREATE TABLE IF NOT EXISTS bill_value_promos (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          name VARCHAR(255) NOT NULL,
          min_bill_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
          target_item_id INTEGER NOT NULL REFERENCES item_master(id) ON DELETE CASCADE,
          discount_value DECIMAL(12, 2) NOT NULL DEFAULT 100.00,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        COMMIT;
      `);
        }
    },
    {
        version: 94,
        description: "Add performance index on cash_ledger(outlet_id, txn_date, id) for O(1) running balance lookup",
        up: async (db) => {
            await db.query(`
        CREATE INDEX IF NOT EXISTS idx_cash_ledger_outlet_date_id
          ON cash_ledger (outlet_id, txn_date DESC, id DESC)
      `);
        }
    },
    {
        version: 95,
        description: "Add location column to item_master table",
        up: async (db) => {
            await db.query(`
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS location VARCHAR(100) DEFAULT 'Kitchen';
      `);
        }
    },
    {
        version: 96,
        description: "Add address and gstin to table_reservations table",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS address TEXT;
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS gstin VARCHAR(20);
        COMMIT;
      `);
        }
    },
    {
        version: 97,
        description: "Add cancel_reason to kot_items table",
        up: async (db) => {
            await db.query(`
        ALTER TABLE kot_items ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
      `);
        }
    },
    {
        version: 98,
        description: "Add kds_dismissed column to kot_headers table",
        up: async (db) => {
            await db.query(`
        ALTER TABLE kot_headers ADD COLUMN IF NOT EXISTS kds_dismissed BOOLEAN DEFAULT FALSE;
      `);
        }
    },
    {
        version: 99,
        description: "Add show_brand_name column to system_settings table",
        up: async (db) => {
            await db.query(`
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS show_brand_name BOOLEAN DEFAULT TRUE;
      `);
        }
    },
    {
        version: 100,
        description: "Add kottype column to kot_headers table",
        up: async (db) => {
            await db.query(`
        ALTER TABLE kot_headers ADD COLUMN IF NOT EXISTS kottype VARCHAR(30) DEFAULT 'g';
      `);
        }
    },
    {
        version: 101,
        description: "Create dedicated customers table and migrate historical unique customer rows from sales_headers",
        up: async (db) => {
            await db.query(`
        BEGIN;
        
        -- 1. Create customers table
        CREATE TABLE IF NOT EXISTS customers (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL,
          customer_name VARCHAR(150),
          customer_phone VARCHAR(20),
          customer_address TEXT,
          customer_gstin VARCHAR(20),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- 2. Create unique index on phone for safety and speed
        CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_outlet_phone 
          ON customers (outlet_id, customer_phone) 
          WHERE customer_phone IS NOT NULL AND customer_phone <> '';

        -- 3. Create normal index on name for quick lookups
        CREATE INDEX IF NOT EXISTS idx_customers_outlet_name 
          ON customers (outlet_id, customer_name);

        -- 4. Migrate existing unique phone-based customer contacts
        INSERT INTO customers (outlet_id, customer_name, customer_phone, customer_address, customer_gstin, created_at, updated_at)
        SELECT DISTINCT ON (outlet_id, COALESCE(customer_phone, ''))
          outlet_id,
          MAX(customer_name),
          customer_phone,
          MAX(customer_address),
          MAX(customer_gstin),
          MIN(sale_date),
          MAX(sale_date)
        FROM sales_headers
        WHERE is_deleted = false AND (customer_phone IS NOT NULL AND customer_phone <> '')
        GROUP BY outlet_id, customer_phone
        ON CONFLICT (outlet_id, customer_phone) WHERE customer_phone IS NOT NULL AND customer_phone <> '' DO NOTHING;

        -- 5. Migrate remaining name-only customer contacts
        INSERT INTO customers (outlet_id, customer_name, customer_phone, customer_address, customer_gstin, created_at, updated_at)
        SELECT DISTINCT ON (outlet_id, COALESCE(customer_name, ''))
          outlet_id,
          customer_name,
          NULL,
          MAX(customer_address),
          MAX(customer_gstin),
          MIN(sale_date),
          MAX(sale_date)
        FROM sales_headers
        WHERE is_deleted = false 
          AND (customer_phone IS NULL OR customer_phone = '') 
          AND (customer_name IS NOT NULL AND customer_name <> '')
        GROUP BY outlet_id, customer_name;

        COMMIT;
      `);
        }
    },
    {
        version: 102,
        description: "Update cash_ledger notes and transaction_type for subscription sales to Advance Adjustment",
        up: async (db) => {
            await db.query(`
        UPDATE cash_ledger
        SET transaction_type = 'ADVANCE_APPLY',
            notes = REPLACE(notes, 'Scheme free quantity expense booked for sale', 'Advance adjusted for subscription sale')
        WHERE (payment_method = 'SUBSCRIPTION' OR notes LIKE '%Scheme free%')
          AND (notes LIKE '%Scheme free%' OR transaction_type = 'SALE_SCHEME_FREE_EXPENSE');
      `);
        }
    },
    {
        version: 103,
        description: "Add max_discount_percent column to users table",
        up: async (db) => {
            await db.query(`
        ALTER TABLE users ADD COLUMN IF NOT EXISTS max_discount_percent NUMERIC(5,2) DEFAULT 100.00;
      `);
        }
    },
    {
        version: 104,
        description: "Add outlet_max_discount_percent column to system_settings table",
        up: async (db) => {
            await db.query(`
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS outlet_max_discount_percent NUMERIC(5,2) DEFAULT 100.00;
      `);
        }
    },
    {
        version: 105,
        description: "Add time_zone column to system_settings table",
        up: async (db) => {
            await db.query(`
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS time_zone VARCHAR(100) DEFAULT 'Asia/Kolkata';
      `);
        }
    },
    {
        version: 106,
        description: "Add multi-currency, payment modes, template configs, and device printer mappings to system_settings",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE system_settings 
          ADD COLUMN IF NOT EXISTS enable_salesperson_tagging BOOLEAN DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS bill_copies_count INTEGER DEFAULT 1,
          ADD COLUMN IF NOT EXISTS show_brand_name BOOLEAN DEFAULT TRUE,
          ADD COLUMN IF NOT EXISTS enable_token_system BOOLEAN DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS token_copies_count INTEGER DEFAULT 1,
          ADD COLUMN IF NOT EXISTS device_printer_mappings JSONB DEFAULT '{}',
          ADD COLUMN IF NOT EXISTS base_currency_code VARCHAR(20) DEFAULT 'KES',
          ADD COLUMN IF NOT EXISTS base_currency_symbol VARCHAR(20) DEFAULT 'KSh',
          ADD COLUMN IF NOT EXISTS currency_symbol_position VARCHAR(20) DEFAULT 'BEFORE',
          ADD COLUMN IF NOT EXISTS currency_decimals INTEGER DEFAULT 2,
          ADD COLUMN IF NOT EXISTS payment_modes JSONB DEFAULT '[{"id":"CASH","name":"Cash","enabled":true},{"id":"CARD","name":"Card","enabled":true},{"id":"MPESA_TILL","name":"M-Pesa Till","enabled":true},{"id":"MPESA_PAYBILL","name":"M-Pesa Paybill","enabled":true},{"id":"BANK_TRANSFER","name":"Bank Transfer","enabled":true}]',
          ADD COLUMN IF NOT EXISTS receipt_template_config JSONB DEFAULT '{}',
          ADD COLUMN IF NOT EXISTS kot_template_config JSONB DEFAULT '{}';
        COMMIT;
      `);
        }
    },
    {
        version: 107,
        description: "Create community_conversations, community_messages, community_message_deleted_users, and community_message_mentions tables",
        up: async (db) => {
            await db.query(`
        BEGIN;
        CREATE TABLE IF NOT EXISTS community_conversations (
            id VARCHAR(120) PRIMARY KEY,
            title VARCHAR(255) NOT NULL,
            description TEXT,
            region_city VARCHAR(100) NOT NULL,
            region_state VARCHAR(100) DEFAULT '',
            is_direct BOOLEAN DEFAULT FALSE,
            direct_recipient_id VARCHAR(100) DEFAULT NULL,
            direct_recipient_name VARCHAR(255) DEFAULT NULL,
            direct_recipient_gstin VARCHAR(30) DEFAULT NULL,
            direct_recipient_phone VARCHAR(30) DEFAULT NULL,
            direct_recipient_city VARCHAR(100) DEFAULT NULL,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_comm_conv_region ON community_conversations(region_city, is_direct);

        CREATE TABLE IF NOT EXISTS community_messages (
            id VARCHAR(120) PRIMARY KEY,
            conversation_id VARCHAR(120) NOT NULL REFERENCES community_conversations(id) ON DELETE CASCADE,
            sender_id VARCHAR(100) NOT NULL,
            sender_name VARCHAR(255) NOT NULL,
            sender_trade_name VARCHAR(255) DEFAULT '',
            sender_city VARCHAR(100) DEFAULT '',
            sender_gstin VARCHAR(30) DEFAULT '',
            sender_phone VARCHAR(30) DEFAULT '',
            content TEXT NOT NULL,
            attachment JSONB DEFAULT NULL,
            is_deleted_for_everyone BOOLEAN DEFAULT FALSE,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_comm_msg_conv_created ON community_messages(conversation_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS community_message_deleted_users (
            message_id VARCHAR(120) NOT NULL REFERENCES community_messages(id) ON DELETE CASCADE,
            user_id VARCHAR(100) NOT NULL,
            deleted_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (message_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS community_message_mentions (
            id SERIAL PRIMARY KEY,
            message_id VARCHAR(120) NOT NULL REFERENCES community_messages(id) ON DELETE CASCADE,
            mentioned_handle VARCHAR(100) NOT NULL,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_comm_mentions_handle ON community_message_mentions(mentioned_handle);
        COMMIT;
      `);
        }
    },
    {
        version: 108,
        description: "Add creator merchant columns to community_conversations",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE community_conversations 
          ADD COLUMN IF NOT EXISTS creator_merchant_id VARCHAR(100) DEFAULT NULL,
          ADD COLUMN IF NOT EXISTS creator_merchant_name VARCHAR(255) DEFAULT NULL,
          ADD COLUMN IF NOT EXISTS creator_merchant_gstin VARCHAR(30) DEFAULT NULL,
          ADD COLUMN IF NOT EXISTS creator_merchant_phone VARCHAR(30) DEFAULT NULL,
          ADD COLUMN IF NOT EXISTS creator_merchant_city VARCHAR(100) DEFAULT NULL;
        COMMIT;
      `);
        }
    },
    {
        version: 109,
        description: "Create custom_states table for custom and international state/region management",
        up: async (db) => {
            await db.query(`
        BEGIN;
        CREATE TABLE IF NOT EXISTS custom_states (
          id SERIAL PRIMARY KEY,
          outlet_id INT NOT NULL,
          country_code VARCHAR(10) NOT NULL DEFAULT 'IN',
          state_name VARCHAR(150) NOT NULL,
          state_code VARCHAR(50) DEFAULT NULL,
          is_custom BOOLEAN DEFAULT TRUE,
          is_active BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          UNIQUE (outlet_id, country_code, state_name)
        );
        CREATE INDEX IF NOT EXISTS idx_custom_states_outlet_country ON custom_states(outlet_id, country_code);
        COMMIT;
      `);
        }
    },
    {
        version: 110,
        description: "Add is_modifier, applicable_item_ids, deduct_raw_item_id, and deduct_qty columns to item_master table for inventory modifier & recipe integration",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE item_master 
          ADD COLUMN IF NOT EXISTS is_modifier BOOLEAN DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS applicable_item_ids TEXT,
          ADD COLUMN IF NOT EXISTS deduct_raw_item_id INTEGER,
          ADD COLUMN IF NOT EXISTS deduct_qty DECIMAL(12, 4) DEFAULT 0;
        COMMIT;
      `);
        }
    },
    {
        version: 111,
        description: "Add modifier_details, modifier_objects, item_remark, and notes columns to sales_items table for modifier persistence",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE sales_items 
          ADD COLUMN IF NOT EXISTS modifier_details JSONB DEFAULT '[]'::jsonb,
          ADD COLUMN IF NOT EXISTS modifier_objects JSONB DEFAULT '[]'::jsonb,
          ADD COLUMN IF NOT EXISTS item_remark TEXT,
          ADD COLUMN IF NOT EXISTS notes TEXT;
        COMMIT;
      `);
        }
    },
    {
        version: 112,
        description: "Add food_type, dietary_type, and is_veg columns to item_master table for dietary preferences and food tags",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE item_master 
          ADD COLUMN IF NOT EXISTS food_type VARCHAR(20) DEFAULT 'VEG',
          ADD COLUMN IF NOT EXISTS dietary_type VARCHAR(20) DEFAULT 'VEG',
          ADD COLUMN IF NOT EXISTS is_veg BOOLEAN DEFAULT TRUE;
        COMMIT;
      `);
        }
    },
    {
        version: 113,
        description: "Add show_in_quick_login and pin_code columns to users table for quick login staff selection",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE users 
          ADD COLUMN IF NOT EXISTS pin_code VARCHAR(100) DEFAULT NULL,
          ADD COLUMN IF NOT EXISTS show_in_quick_login BOOLEAN DEFAULT FALSE;
        COMMIT;
      `);
        }
    },
    {
        version: 114,
        description: "Set default FALSE for show_in_quick_login on users and clear unconfigured admin quick logins",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE users ALTER COLUMN show_in_quick_login SET DEFAULT FALSE;
        UPDATE users SET show_in_quick_login = FALSE WHERE show_in_quick_login IS NULL OR role = 'ADMIN';
        COMMIT;
      `);
        }
    },
    {
        version: 115,
        description: "Add custom_settings column to system_settings table for dynamic integrations and M-Pesa config",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE system_settings 
          ADD COLUMN IF NOT EXISTS custom_settings JSONB DEFAULT '{}'::jsonb;
        COMMIT;
      `);
        }
    },
    {
        version: 116,
        description: "Create plugins_installed and plugin_execution_logs tables for dynamic JS/TS plugin ecosystem",
        up: async (db) => {
            await db.query(`
        BEGIN;
        CREATE TABLE IF NOT EXISTS plugins_installed (
          id VARCHAR(100) NOT NULL,
          outlet_id INT NOT NULL DEFAULT 0,
          name VARCHAR(150) NOT NULL,
          version VARCHAR(50) DEFAULT '1.0.0',
          category VARCHAR(100) DEFAULT 'Integration',
          description TEXT,
          author VARCHAR(150) DEFAULT 'Developer',
          language VARCHAR(20) DEFAULT 'typescript',
          icon VARCHAR(50) DEFAULT 'extension',
          is_active BOOLEAN DEFAULT TRUE,
          is_public BOOLEAN DEFAULT FALSE,
          created_by_outlet_id INT DEFAULT 0,
          config JSONB DEFAULT '{}'::jsonb,
          code_bundle TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id, outlet_id)
        );
        ALTER TABLE plugins_installed ADD COLUMN IF NOT EXISTS is_public BOOLEAN DEFAULT FALSE;
        ALTER TABLE plugins_installed ADD COLUMN IF NOT EXISTS created_by_outlet_id INT DEFAULT 0;

        CREATE TABLE IF NOT EXISTS plugin_execution_logs (
          id BIGSERIAL PRIMARY KEY,
          plugin_id VARCHAR(100) NOT NULL,
          outlet_id INT NOT NULL DEFAULT 0,
          hook_name VARCHAR(100) NOT NULL,
          status VARCHAR(30) NOT NULL,
          execution_time_ms INT DEFAULT 0,
          stdout_log TEXT,
          error_message TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_plugin_logs_plugin ON plugin_execution_logs(plugin_id, outlet_id);
        COMMIT;
      `);
        }
    },
    {
        version: 117,
        description: "Add advance_amount to sales_headers for tracking customer advance deposits on sales",
        up: async (db) => {
            await db.query(`
        BEGIN;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS advance_amount DECIMAL(12, 2) DEFAULT 0;
        COMMIT;
      `);
        }
    },
    {
        version: 118,
        description: "Create Master Control Plane tables: resellers, relationship managers, tenants, outlets, licenses, support desk and data doctor",
        up: async (db) => {
            await db.query(`
        CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

        -- 1. Resellers / Channel Partners
        CREATE TABLE IF NOT EXISTS master_resellers (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            reseller_code VARCHAR(50) UNIQUE NOT NULL,
            company_name VARCHAR(255) NOT NULL,
            contact_name VARCHAR(150) NOT NULL,
            email VARCHAR(255) UNIQUE NOT NULL,
            phone VARCHAR(50) NOT NULL,
            commission_rate NUMERIC(5,2) DEFAULT 15.00,
            allocated_license_credits INT DEFAULT 10,
            password_hash VARCHAR(255),
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 2. Relationship Managers
        CREATE TABLE IF NOT EXISTS master_relationship_managers (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            rm_code VARCHAR(50) UNIQUE NOT NULL,
            full_name VARCHAR(150) NOT NULL,
            email VARCHAR(255) UNIQUE NOT NULL,
            phone VARCHAR(50) NOT NULL,
            whatsapp_number VARCHAR(50) NOT NULL,
            avatar_url TEXT DEFAULT '',
            designation VARCHAR(100) DEFAULT 'Senior Account Specialist',
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 3. Master Tenants (Clients)
        CREATE TABLE IF NOT EXISTS master_tenants (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            client_code VARCHAR(50) UNIQUE NOT NULL,
            legal_name VARCHAR(255) NOT NULL,
            trade_name VARCHAR(255),
            tax_identifier VARCHAR(50) DEFAULT '',
            contact_email VARCHAR(255) NOT NULL,
            contact_phone VARCHAR(50) DEFAULT '',
            reseller_id UUID REFERENCES master_resellers(id) ON DELETE SET NULL,
            rm_id UUID REFERENCES master_relationship_managers(id) ON DELETE SET NULL,
            status VARCHAR(30) DEFAULT 'ACTIVE', -- ACTIVE, SUSPENDED, DEACTIVATED, MAINTENANCE
            db_storage_mode VARCHAR(30) DEFAULT 'SHARED_DB_TENANT_TAGGED',
            db_connection_url TEXT,
            pin_hash VARCHAR(255),
            custom_metadata JSONB DEFAULT '{}'::jsonb,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 4. Master Outlets (Properties)
        CREATE TABLE IF NOT EXISTS master_outlets (
            id BIGSERIAL PRIMARY KEY,
            tenant_id UUID NOT NULL REFERENCES master_tenants(id) ON DELETE CASCADE,
            outlet_code VARCHAR(50) UNIQUE NOT NULL,
            outlet_name VARCHAR(255) NOT NULL,
            outlet_type VARCHAR(50) DEFAULT 'RETAIL',
            city VARCHAR(100),
            state VARCHAR(100),
            country VARCHAR(100) DEFAULT 'India',
            hardware_machine_id VARCHAR(255),
            ip_address VARCHAR(45),
            is_active BOOLEAN DEFAULT TRUE,
            is_kill_switched BOOLEAN DEFAULT FALSE,
            kill_switch_reason TEXT,
            last_ping_at TIMESTAMP WITH TIME ZONE,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 5. Master Licenses & Quotas
        CREATE TABLE IF NOT EXISTS master_licenses (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            tenant_id UUID NOT NULL REFERENCES master_tenants(id) ON DELETE CASCADE,
            license_key VARCHAR(255) UNIQUE NOT NULL,
            tier_name VARCHAR(50) DEFAULT 'PROFESSIONAL',
            max_outlets INT DEFAULT 1,
            max_terminals INT DEFAULT 3,
            valid_from DATE NOT NULL DEFAULT CURRENT_DATE,
            valid_till DATE NOT NULL,
            warning_zone_days INT DEFAULT 15,
            is_perpetual BOOLEAN DEFAULT FALSE,
            status VARCHAR(30) DEFAULT 'ACTIVE',
            signed_jwt_token TEXT,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 6. Support Agents
        CREATE TABLE IF NOT EXISTS support_agents (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            full_name VARCHAR(150) NOT NULL,
            email VARCHAR(255) UNIQUE NOT NULL,
            password_hash VARCHAR(255),
            role_level VARCHAR(20) DEFAULT 'L1',
            is_online BOOLEAN DEFAULT FALSE,
            active_ticket_count INT DEFAULT 0,
            max_concurrent_tickets INT DEFAULT 5,
            specialization VARCHAR(50) DEFAULT 'GENERAL',
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 7. Support Tickets (Outlet-Wise)
        CREATE TABLE IF NOT EXISTS support_tickets (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            ticket_number VARCHAR(50) UNIQUE NOT NULL,
            tenant_id UUID NOT NULL REFERENCES master_tenants(id) ON DELETE CASCADE,
            outlet_id BIGINT NOT NULL,
            subject VARCHAR(255) NOT NULL,
            priority VARCHAR(20) DEFAULT 'MEDIUM',
            status VARCHAR(30) DEFAULT 'OPEN',
            assigned_agent_id UUID REFERENCES support_agents(id) ON DELETE SET NULL,
            client_telemetry JSONB DEFAULT '{}'::jsonb,
            resolution_summary TEXT,
            resolved_at TIMESTAMP WITH TIME ZONE,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 8. Ticket Chat Messages
        CREATE TABLE IF NOT EXISTS ticket_messages (
            id BIGSERIAL PRIMARY KEY,
            ticket_id UUID NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
            sender_type VARCHAR(30) NOT NULL,
            sender_id VARCHAR(100),
            sender_name VARCHAR(150),
            message TEXT NOT NULL,
            diagnostic_payload JSONB,
            attachments JSONB DEFAULT '[]'::jsonb,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 9. Sandboxed Query Audit Logs
        CREATE TABLE IF NOT EXISTS diagnostic_query_audit_logs (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            ticket_id UUID REFERENCES support_tickets(id) ON DELETE SET NULL,
            agent_id UUID REFERENCES support_agents(id) ON DELETE SET NULL,
            tenant_id UUID REFERENCES master_tenants(id) ON DELETE CASCADE,
            outlet_id BIGINT NOT NULL,
            executed_sql TEXT NOT NULL,
            operation_type VARCHAR(20) NOT NULL,
            where_clause_text TEXT NOT NULL,
            row_count_affected INT DEFAULT 0,
            pre_change_snapshot JSONB,
            execution_duration_ms INT DEFAULT 0,
            executed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- System Settings Extension for RM & License Alerts
        ALTER TABLE system_settings
          ADD COLUMN IF NOT EXISTS assigned_rm_id UUID,
          ADD COLUMN IF NOT EXISTS license_warning_days INT DEFAULT 15,
          ADD COLUMN IF NOT EXISTS remote_control_status VARCHAR(30) DEFAULT 'ACTIVE';

        -- SEED INITIAL DATA IF NOT PRESENT
        -- No dummy RM seeded by default. Real RM is only shown if explicitly created and assigned by admin.

        -- Default Reseller
        INSERT INTO master_resellers (reseller_code, company_name, contact_name, email, phone, commission_rate, allocated_license_credits)
        VALUES ('RESELLER-GLOBAL', 'Famalth Partner Network', 'Chief Channel Partner', 'partners@famalth.com', '+91 9876500000', 20.00, 50)
        ON CONFLICT (reseller_code) DO NOTHING;

        -- Default Support Agent
        INSERT INTO support_agents (full_name, email, role_level, is_online, specialization)
        VALUES ('L2 Diagnostic Support Lead', 'support.lead@famalth.com', 'L2', TRUE, 'SQL_DATA_DOCTOR')
        ON CONFLICT (email) DO NOTHING;
      `);
        }
    },
    {
        version: 119,
        description: "Create master_staff_users table for isolated Master Control Plane IAM & Authentication",
        up: async (db) => {
            await db.query(`
        -- 1. Create master_staff_users table
        CREATE TABLE IF NOT EXISTS master_staff_users (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            username VARCHAR(80) UNIQUE NOT NULL,
            email VARCHAR(150) UNIQUE NOT NULL,
            password_hash VARCHAR(255) NOT NULL,
            full_name VARCHAR(150) NOT NULL,
            role VARCHAR(30) NOT NULL DEFAULT 'SUPPORT_AGENT',
            reseller_id UUID REFERENCES master_resellers(id) ON DELETE SET NULL,
            permissions JSONB DEFAULT '[]'::jsonb,
            is_active BOOLEAN DEFAULT TRUE,
            phone VARCHAR(30),
            avatar_url VARCHAR(255),
            last_login_at TIMESTAMP WITH TIME ZONE,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        CREATE INDEX IF NOT EXISTS idx_master_staff_role ON master_staff_users(role);
        CREATE INDEX IF NOT EXISTS idx_master_staff_email ON master_staff_users(email);
        CREATE INDEX IF NOT EXISTS idx_master_staff_username ON master_staff_users(username);

        -- 2. Seed Default Control Plane Operators (Owners, Developers, Resellers, Support Staff)
        -- Primary Super Admin / Software Owner
        INSERT INTO master_staff_users (username, email, password_hash, full_name, role, permissions, is_active)
        VALUES (
            'admin',
            'admin@famalth.com',
            '$2b$10$EiO.wv3U6k1AxOqcNRECcO2uo.IPiCDItAMeBJFAm19lUsneEiGbS',
            'Chief Software Architect',
            'SUPER_ADMIN',
            '["*"]'::jsonb,
            TRUE
        )
        ON CONFLICT (username) DO UPDATE
        SET role = 'SUPER_ADMIN',
            password_hash = '$2b$10$EiO.wv3U6k1AxOqcNRECcO2uo.IPiCDItAMeBJFAm19lUsneEiGbS',
            permissions = '["*"]'::jsonb,
            is_active = TRUE;

        -- Developer Account
        INSERT INTO master_staff_users (username, email, password_hash, full_name, role, permissions, is_active)
        VALUES (
            'devlead',
            'developer@famalth.com',
            '$2b$10$EiO.wv3U6k1AxOqcNRECcO2uo.IPiCDItAMeBJFAm19lUsneEiGbS',
            'Core Platform Developer',
            'DEVELOPER',
            '["read:fleet", "write:fleet", "exec:data_doctor", "read:telemetry", "manage:licenses"]'::jsonb,
            TRUE
        )
        ON CONFLICT (username) DO NOTHING;

        -- Support L2 Specialist
        INSERT INTO master_staff_users (username, email, password_hash, full_name, role, permissions, is_active)
        VALUES (
            'support',
            'support.lead@famalth.com',
            '$2b$10$EiO.wv3U6k1AxOqcNRECcO2uo.IPiCDItAMeBJFAm19lUsneEiGbS',
            'L2 Support Engineer',
            'SUPPORT_AGENT',
            '["read:tickets", "write:tickets", "exec:data_doctor", "read:outlets"]'::jsonb,
            TRUE
        )
        ON CONFLICT (username) DO NOTHING;
      `);
        }
    },
    {
        version: 120,
        description: "Create all missing core application tables (accounting, master control plane, night audit, transfers, branding, notes, refunds, and multi-regime tax engines)",
        up: async (db) => {
            await db.query(`
        -- =========================================================================
        -- MIGRATION 120: CREATE ALL MISSING APPLICATION TABLES
        -- =========================================================================

        -- 1. master_announcements
        CREATE TABLE IF NOT EXISTS master_announcements (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            target_tenant_id UUID REFERENCES master_tenants(id) ON DELETE CASCADE,
            title VARCHAR(255) NOT NULL,
            message TEXT NOT NULL,
            action_link VARCHAR(500),
            action_label VARCHAR(100) DEFAULT 'Learn More',
            badge_text VARCHAR(50) DEFAULT 'Special Offer',
            discount_code VARCHAR(50),
            is_active BOOLEAN DEFAULT TRUE,
            expires_at TIMESTAMP WITH TIME ZONE,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 2. master_invoices
        CREATE TABLE IF NOT EXISTS master_invoices (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            tenant_id UUID REFERENCES master_tenants(id) ON DELETE CASCADE,
            invoice_number VARCHAR(100) UNIQUE NOT NULL,
            billing_period_start DATE NOT NULL,
            billing_period_end DATE NOT NULL,
            due_date DATE NOT NULL,
            subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
            tax_rate NUMERIC(5, 2) DEFAULT 18.00,
            tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
            total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
            status VARCHAR(50) DEFAULT 'ISSUED',
            pdf_data TEXT,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            paid_at TIMESTAMP WITH TIME ZONE
        );

        -- 3. app_branding
        CREATE TABLE IF NOT EXISTS app_branding (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER UNIQUE NOT NULL,
            company_name VARCHAR(255) NOT NULL DEFAULT 'Famalth Technologies',
            product_name VARCHAR(255) NOT NULL DEFAULT 'Famalth Inventory',
            support_email VARCHAR(255) NOT NULL DEFAULT 'help@famalth.com',
            support_website VARCHAR(255) NOT NULL DEFAULT 'www.famalth.com',
            support_phone VARCHAR(80) NOT NULL DEFAULT '+91-00000-00000',
            open_source_notice TEXT NOT NULL DEFAULT 'Famalth Technologies branding is applied across the product. Third-party packages remain available under their respective open-source licenses.',
            powered_by_label VARCHAR(255) NOT NULL DEFAULT 'Powered by Famalth Technologies',
            theme_key VARCHAR(80) NOT NULL DEFAULT 'famalth_classic',
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 4. bank_accounts
        CREATE TABLE IF NOT EXISTS bank_accounts (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL,
            bank_name VARCHAR(150) NOT NULL,
            account_name VARCHAR(150) NOT NULL,
            account_number VARCHAR(50) NOT NULL,
            ifsc_code VARCHAR(20),
            branch_name VARCHAR(100),
            account_type VARCHAR(30) DEFAULT 'CURRENT',
            opening_balance NUMERIC(12, 2) DEFAULT 0.00,
            current_balance NUMERIC(12, 2) DEFAULT 0.00,
            is_active BOOLEAN DEFAULT TRUE,
            is_primary BOOLEAN DEFAULT FALSE,
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- 5. chart_of_accounts
        CREATE TABLE IF NOT EXISTS chart_of_accounts (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL,
            account_code VARCHAR(30),
            account_name VARCHAR(150) NOT NULL,
            group_name VARCHAR(100) NOT NULL,
            nature VARCHAR(30) NOT NULL,
            opening_debit NUMERIC(12, 2) DEFAULT 0.00,
            opening_credit NUMERIC(12, 2) DEFAULT 0.00,
            current_balance NUMERIC(12, 2) DEFAULT 0.00,
            is_system BOOLEAN DEFAULT FALSE,
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- 6. accounting_vouchers
        CREATE TABLE IF NOT EXISTS accounting_vouchers (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL,
            voucher_no VARCHAR(50) NOT NULL,
            voucher_type VARCHAR(30) NOT NULL,
            voucher_date DATE NOT NULL,
            payment_mode VARCHAR(30) DEFAULT 'CASH',
            bank_account_id INTEGER,
            reference_no VARCHAR(100),
            narration TEXT,
            total_debit NUMERIC(12, 2) DEFAULT 0.00,
            total_credit NUMERIC(12, 2) DEFAULT 0.00,
            status VARCHAR(20) DEFAULT 'POSTED',
            created_by INTEGER NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- 7. voucher_lines
        CREATE TABLE IF NOT EXISTS voucher_lines (
            id SERIAL PRIMARY KEY,
            voucher_id INTEGER NOT NULL,
            line_type VARCHAR(20) NOT NULL,
            account_id INTEGER,
            account_name VARCHAR(150) NOT NULL,
            account_type VARCHAR(50) DEFAULT 'GENERAL',
            debit_amount NUMERIC(12, 2) DEFAULT 0.00,
            credit_amount NUMERIC(12, 2) DEFAULT 0.00,
            particulars VARCHAR(255)
        );

        -- 8. business_loans
        CREATE TABLE IF NOT EXISTS business_loans (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL,
            loan_name VARCHAR(150) NOT NULL,
            lender_name VARCHAR(150),
            principal_amount NUMERIC(12, 2) DEFAULT 0.00,
            interest_rate NUMERIC(5, 2) DEFAULT 0.00,
            tenure_months INTEGER DEFAULT 12,
            monthly_emi NUMERIC(12, 2) DEFAULT 0.00,
            remaining_principal NUMERIC(12, 2) DEFAULT 0.00,
            status VARCHAR(30) DEFAULT 'ACTIVE',
            notes TEXT,
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- 9. capital_assets
        CREATE TABLE IF NOT EXISTS capital_assets (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL,
            asset_name VARCHAR(150) NOT NULL,
            asset_category VARCHAR(50) DEFAULT 'FIXED_ASSET',
            purchase_date DATE DEFAULT CURRENT_DATE,
            purchase_cost NUMERIC(12, 2) DEFAULT 0.00,
            current_value NUMERIC(12, 2) DEFAULT 0.00,
            notes TEXT,
            created_by INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        -- 10. user_notes
        CREATE TABLE IF NOT EXISTS user_notes (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL DEFAULT 0,
            user_id INTEGER DEFAULT 1,
            title VARCHAR(255) NOT NULL,
            content TEXT DEFAULT '',
            color_hex VARCHAR(20) DEFAULT '#FEF08A',
            is_pinned BOOLEAN DEFAULT FALSE,
            is_completed BOOLEAN DEFAULT FALSE,
            is_archived BOOLEAN DEFAULT FALSE,
            is_trashed BOOLEAN DEFAULT FALSE,
            deleted_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
            reminder_type VARCHAR(50) DEFAULT 'NONE',
            reminder_date TIMESTAMP WITH TIME ZONE DEFAULT NULL,
            reminder_time VARCHAR(30) DEFAULT NULL,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 11. business_day_status
        CREATE TABLE IF NOT EXISTS business_day_status (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL,
            business_date DATE NOT NULL,
            status VARCHAR(30) NOT NULL DEFAULT 'OPEN',
            opened_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
            closed_at TIMESTAMP WITH TIME ZONE,
            opened_by INTEGER,
            closed_by INTEGER,
            notes TEXT,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 12. night_audit_runs
        CREATE TABLE IF NOT EXISTS night_audit_runs (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL,
            audit_date DATE NOT NULL,
            run_type VARCHAR(20) NOT NULL DEFAULT 'MANUAL',
            status VARCHAR(30) NOT NULL DEFAULT 'IN_PROGRESS',
            gross_sales NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
            total_discounts NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
            total_taxes NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
            net_sales NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
            cash_expected NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
            cash_physical NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
            cash_variance NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
            denominations JSONB DEFAULT '{}'::jsonb,
            open_kot_count INTEGER NOT NULL DEFAULT 0,
            unclosed_shift_count INTEGER NOT NULL DEFAULT 0,
            execution_log JSONB DEFAULT '[]'::jsonb,
            z_report_url VARCHAR(500),
            started_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
            completed_at TIMESTAMP WITH TIME ZONE,
            performed_by INTEGER,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 13. night_audit_details
        CREATE TABLE IF NOT EXISTS night_audit_details (
            id SERIAL PRIMARY KEY,
            audit_run_id INTEGER NOT NULL,
            outlet_id INTEGER NOT NULL,
            section_type VARCHAR(50) NOT NULL,
            detail_key VARCHAR(100) NOT NULL,
            detail_value JSONB NOT NULL DEFAULT '{}'::jsonb,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 14. sales_refunds
        CREATE TABLE IF NOT EXISTS sales_refunds (
            id SERIAL PRIMARY KEY,
            outlet_id INTEGER NOT NULL,
            sale_id INTEGER NOT NULL,
            refund_no VARCHAR(50) NOT NULL,
            refund_date DATE NOT NULL,
            amount_pending NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
            amount_paid NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
            payment_mode VARCHAR(20),
            reference_no VARCHAR(100),
            status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
            notes TEXT,
            created_by INTEGER,
            updated_by INTEGER,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 15. stock_transfer_headers
        CREATE TABLE IF NOT EXISTS stock_transfer_headers (
            id SERIAL PRIMARY KEY,
            transfer_no VARCHAR(50) UNIQUE NOT NULL,
            source_outlet_id INTEGER NOT NULL,
            destination_outlet_id INTEGER NOT NULL,
            status VARCHAR(30) NOT NULL DEFAULT 'DISPATCHED',
            dispatch_date TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
            received_date TIMESTAMP WITH TIME ZONE,
            total_qty NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
            total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
            dispatched_by_user_id INTEGER,
            received_by_user_id INTEGER,
            notes TEXT,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 16. stock_transfer_items
        CREATE TABLE IF NOT EXISTS stock_transfer_items (
            id SERIAL PRIMARY KEY,
            transfer_id INTEGER NOT NULL,
            item_id INTEGER,
            item_code VARCHAR(50) NOT NULL,
            item_name VARCHAR(200),
            transfer_qty NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
            unit_cost NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
            total_cost NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 17. tax_profiles
        CREATE TABLE IF NOT EXISTS tax_profiles (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            outlet_id INTEGER NOT NULL,
            country_code VARCHAR(10) NOT NULL DEFAULT 'US',
            tax_regime VARCHAR(50) NOT NULL DEFAULT 'SALES_TAX',
            default_is_inclusive BOOLEAN DEFAULT FALSE,
            tax_id_label VARCHAR(50) DEFAULT 'Tax ID',
            tax_registration_no VARCHAR(100),
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 18. tax_groups
        CREATE TABLE IF NOT EXISTS tax_groups (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            outlet_id INTEGER NOT NULL,
            tax_profile_id UUID REFERENCES tax_profiles(id) ON DELETE SET NULL,
            group_name VARCHAR(150) NOT NULL,
            group_code VARCHAR(50),
            total_rate NUMERIC(7, 4) NOT NULL DEFAULT 0.0000,
            is_tax_inclusive BOOLEAN DEFAULT FALSE,
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        -- 19. tax_group_components
        CREATE TABLE IF NOT EXISTS tax_group_components (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            tax_group_id UUID NOT NULL REFERENCES tax_groups(id) ON DELETE CASCADE,
            component_code VARCHAR(50) NOT NULL,
            component_name VARCHAR(100) NOT NULL,
            rate NUMERIC(7, 4) NOT NULL DEFAULT 0.0000,
            calculation_order INTEGER DEFAULT 1,
            calculation_type VARCHAR(30) DEFAULT 'FLAT_PERCENT',
            gl_account_code VARCHAR(50),
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );
      `);
        }
    },
    {
        version: 121,
        description: "Comprehensive ALTER TABLE upgrade adding all missing enterprise columns, indexes, and constraints across existing tables",
        up: async (db) => {
            await db.query(`
        -- =========================================================================
        -- MIGRATION 121: ADD ALL MISSING ENTERPRISE COLUMNS ACROSS TABLES
        -- =========================================================================

        -- master_licenses
        ALTER TABLE master_licenses ADD COLUMN IF NOT EXISTS grace_period_days INTEGER DEFAULT 0;
        ALTER TABLE master_licenses ADD COLUMN IF NOT EXISTS subscription_amount NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE master_licenses ADD COLUMN IF NOT EXISTS tax_percentage NUMERIC(5, 2) DEFAULT 18.00;
        ALTER TABLE master_licenses ADD COLUMN IF NOT EXISTS next_payment_date DATE;
        ALTER TABLE master_licenses ADD COLUMN IF NOT EXISTS payment_status VARCHAR(30) DEFAULT 'ACTIVE';
        ALTER TABLE master_licenses ADD COLUMN IF NOT EXISTS last_payment_date DATE;

        -- master_resellers
        ALTER TABLE master_resellers ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255);

        -- customers
        ALTER TABLE customers ADD COLUMN IF NOT EXISTS customer_email VARCHAR(255);

        -- damage_headers
        ALTER TABLE damage_headers ADD COLUMN IF NOT EXISTS approved_by INTEGER;
        ALTER TABLE damage_headers ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP WITH TIME ZONE;
        ALTER TABLE damage_headers ADD COLUMN IF NOT EXISTS rejected_by INTEGER;
        ALTER TABLE damage_headers ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMP WITH TIME ZONE;
        ALTER TABLE damage_headers ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

        -- request_headers
        ALTER TABLE request_headers ADD COLUMN IF NOT EXISTS approved_by INTEGER;
        ALTER TABLE request_headers ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP WITH TIME ZONE;
        ALTER TABLE request_headers ADD COLUMN IF NOT EXISTS rejected_by INTEGER;
        ALTER TABLE request_headers ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMP WITH TIME ZONE;
        ALTER TABLE request_headers ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

        -- delivery_customers
        ALTER TABLE delivery_customers ADD COLUMN IF NOT EXISTS email VARCHAR(255) DEFAULT '';
        ALTER TABLE delivery_customers ADD COLUMN IF NOT EXISTS otp_code VARCHAR(10) DEFAULT '';
        ALTER TABLE delivery_customers ADD COLUMN IF NOT EXISTS otp_expires_at TIMESTAMP WITH TIME ZONE;

        -- email_configurations
        ALTER TABLE email_configurations ADD COLUMN IF NOT EXISTS provider_type VARCHAR(50) DEFAULT 'SMTP';
        ALTER TABLE email_configurations ADD COLUMN IF NOT EXISTS gmail_client_id VARCHAR(255);
        ALTER TABLE email_configurations ADD COLUMN IF NOT EXISTS gmail_client_secret VARCHAR(255);
        ALTER TABLE email_configurations ADD COLUMN IF NOT EXISTS gmail_refresh_token TEXT;
        ALTER TABLE email_configurations ADD COLUMN IF NOT EXISTS resend_api_key VARCHAR(255);

        -- goods_receipt_items
        ALTER TABLE goods_receipt_items ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE goods_receipt_items ADD COLUMN IF NOT EXISTS total_after_tax NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE goods_receipt_items ADD COLUMN IF NOT EXISTS department VARCHAR(100);
        ALTER TABLE goods_receipt_items ADD COLUMN IF NOT EXISTS sale_rate NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE goods_receipt_items ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
        ALTER TABLE goods_receipt_items ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

        -- purchase_order_items
        ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS total_after_tax NUMERIC(12, 2) DEFAULT 0.00;

        -- hr_attendance_punches
        ALTER TABLE hr_attendance_punches ADD COLUMN IF NOT EXISTS leave_type_id INTEGER;

        -- item_master
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS retail_sale_price NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS tax_percent NUMERIC(5, 2) DEFAULT 0.00;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS tax_group_id UUID;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS discount_applicable BOOLEAN DEFAULT TRUE;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS scheme_applicable BOOLEAN DEFAULT TRUE;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS is_recipe_based BOOLEAN DEFAULT FALSE;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS is_tax_inclusive BOOLEAN DEFAULT FALSE;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS applicable_item_ids TEXT;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS deduct_raw_item_id INTEGER;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS deduct_qty NUMERIC(12, 4) DEFAULT 0.0000;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS dietary_type VARCHAR(20) DEFAULT 'VEG';
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS is_veg BOOLEAN DEFAULT TRUE;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS is_modifier BOOLEAN DEFAULT FALSE;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS food_type VARCHAR(20) DEFAULT 'VEG';

        -- item_modifiers
        ALTER TABLE item_modifiers ADD COLUMN IF NOT EXISTS tax_percent NUMERIC(5, 2) DEFAULT 0.00;
        ALTER TABLE item_modifiers ADD COLUMN IF NOT EXISTS inventory_item_id INTEGER;
        ALTER TABLE item_modifiers ADD COLUMN IF NOT EXISTS deduct_qty NUMERIC(12, 4) DEFAULT 0.0000;

        -- kot_headers
        ALTER TABLE kot_headers ADD COLUMN IF NOT EXISTS client_tag VARCHAR(100) DEFAULT 'Bill 1';
        ALTER TABLE kot_headers ADD COLUMN IF NOT EXISTS sub_table VARCHAR(50);

        -- milk_subscriptions
        ALTER TABLE milk_subscriptions ADD COLUMN IF NOT EXISTS delivery_charge_amount NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE milk_subscriptions ADD COLUMN IF NOT EXISTS delivery_charge_gst_percent NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE milk_subscriptions ADD COLUMN IF NOT EXISTS delivery_charge_tax_amount NUMERIC(12, 2) DEFAULT 0.00;

        -- outlets
        ALTER TABLE outlets ADD COLUMN IF NOT EXISTS supervisor_pin VARCHAR(100);
        ALTER TABLE outlets ADD COLUMN IF NOT EXISTS supervisor_pin_type VARCHAR(30) DEFAULT 'STATIC';
        ALTER TABLE outlets ADD COLUMN IF NOT EXISTS parent_outlet_id INTEGER;
        ALTER TABLE outlets ADD COLUMN IF NOT EXISTS is_master BOOLEAN DEFAULT FALSE;
        ALTER TABLE outlets ADD COLUMN IF NOT EXISTS outlet_role VARCHAR(30) DEFAULT 'STORE';

        -- property_info
        ALTER TABLE property_info ADD COLUMN IF NOT EXISTS print_mobile VARCHAR(50) DEFAULT '';
        ALTER TABLE property_info ADD COLUMN IF NOT EXISTS print_email VARCHAR(100) DEFAULT '';
        ALTER TABLE property_info ADD COLUMN IF NOT EXISTS print_website VARCHAR(150) DEFAULT '';
        ALTER TABLE property_info ADD COLUMN IF NOT EXISTS thermal_footer_note TEXT DEFAULT '';
        ALTER TABLE property_info ADD COLUMN IF NOT EXISTS terms_and_conditions TEXT DEFAULT '';
        ALTER TABLE property_info ADD COLUMN IF NOT EXISTS bank_name VARCHAR(150) DEFAULT '';
        ALTER TABLE property_info ADD COLUMN IF NOT EXISTS bank_acc_no VARCHAR(50) DEFAULT '';
        ALTER TABLE property_info ADD COLUMN IF NOT EXISTS bank_ifsc VARCHAR(30) DEFAULT '';
        ALTER TABLE property_info ADD COLUMN IF NOT EXISTS upi_id VARCHAR(100) DEFAULT '';
        ALTER TABLE property_info ADD COLUMN IF NOT EXISTS upi_payee_name VARCHAR(150) DEFAULT '';
        ALTER TABLE property_info ADD COLUMN IF NOT EXISTS print_bank_details BOOLEAN DEFAULT FALSE;
        ALTER TABLE property_info ADD COLUMN IF NOT EXISTS print_upi_qr BOOLEAN DEFAULT FALSE;
        ALTER TABLE property_info ADD COLUMN IF NOT EXISTS print_digital_signature BOOLEAN DEFAULT FALSE;

        -- recurring_expenses
        ALTER TABLE recurring_expenses ADD COLUMN IF NOT EXISTS remind_days_before INTEGER DEFAULT 7;

        -- restaurant_tables
        ALTER TABLE restaurant_tables ADD COLUMN IF NOT EXISTS assigned_user_id INTEGER;
        ALTER TABLE restaurant_tables ADD COLUMN IF NOT EXISTS assigned_user_name VARCHAR(150);
        ALTER TABLE restaurant_tables ADD COLUMN IF NOT EXISTS x_coordinate NUMERIC(10, 2) DEFAULT 0.00;
        ALTER TABLE restaurant_tables ADD COLUMN IF NOT EXISTS y_coordinate NUMERIC(10, 2) DEFAULT 0.00;

        -- sales_headers
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS table_id INTEGER;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS change_amount NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS balance_due NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS order_type VARCHAR(50) DEFAULT 'DINE_IN';
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS billing_tax_mode VARCHAR(30) DEFAULT 'EXCLUSIVE';
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS bill_format VARCHAR(30) DEFAULT 'STANDARD';
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS tax_percent NUMERIC(5, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS taxable_amount NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS cgst_amount NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS sgst_amount NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS igst_amount NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS total_tax NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS tax_breakup JSONB DEFAULT '[]'::jsonb;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS charges JSONB DEFAULT '[]'::jsonb;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS charge_total NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS charge_tax_total NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS coupon_discount_amount NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS voucher_label VARCHAR(100);
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS previous_sale_id INTEGER;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS replaced_by_sale_id INTEGER;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS version_no INTEGER DEFAULT 1;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS is_latest BOOLEAN DEFAULT TRUE;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS modified_by INTEGER;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS modified_at TIMESTAMP WITH TIME ZONE;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS modification_note TEXT;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS commission_fixed_amount NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS token_no VARCHAR(50);
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS client_tag VARCHAR(100);
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS sub_table VARCHAR(50);

        -- sales_items
        ALTER TABLE sales_items ADD COLUMN IF NOT EXISTS tax_percent NUMERIC(5, 2) DEFAULT 0.00;
        ALTER TABLE sales_items ADD COLUMN IF NOT EXISTS discount_applicable BOOLEAN DEFAULT TRUE;
        ALTER TABLE sales_items ADD COLUMN IF NOT EXISTS scheme_applicable BOOLEAN DEFAULT TRUE;
        ALTER TABLE sales_items ADD COLUMN IF NOT EXISTS taxable_amount NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_items ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_items ADD COLUMN IF NOT EXISTS line_total NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_items ADD COLUMN IF NOT EXISTS tax_breakup JSONB DEFAULT '[]'::jsonb;
        ALTER TABLE sales_items ADD COLUMN IF NOT EXISTS modifier_objects JSONB DEFAULT '[]'::jsonb;
        ALTER TABLE sales_items ADD COLUMN IF NOT EXISTS notes TEXT;

        -- sales_schemes
        ALTER TABLE sales_schemes ADD COLUMN IF NOT EXISTS item_id INTEGER;
        ALTER TABLE sales_schemes ADD COLUMN IF NOT EXISTS free_qty NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE sales_schemes ADD COLUMN IF NOT EXISTS cycle_days INTEGER DEFAULT 0;
        ALTER TABLE sales_schemes ADD COLUMN IF NOT EXISTS require_no_gaps BOOLEAN DEFAULT FALSE;

        -- supplier_master
        ALTER TABLE supplier_master ADD COLUMN IF NOT EXISTS email VARCHAR(150);
        ALTER TABLE supplier_master ADD COLUMN IF NOT EXISTS gstin VARCHAR(50);
        ALTER TABLE supplier_master ADD COLUMN IF NOT EXISTS opening_balance NUMERIC(12, 2) DEFAULT 0.00;

        -- system_settings
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS default_printer_name VARCHAR(150);
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS default_printer_url VARCHAR(255);
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS billing_tax_mode VARCHAR(30) DEFAULT 'EXCLUSIVE';
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS bill_format VARCHAR(30) DEFAULT 'STANDARD';
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS default_charges JSONB DEFAULT '[]'::jsonb;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS merchant_upi_id VARCHAR(255) DEFAULT '';
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS sub_delivery_charge_enabled BOOLEAN DEFAULT FALSE;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS sub_delivery_charge_name VARCHAR(255) DEFAULT 'Subscription Delivery';
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS sub_delivery_charge_amount NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS sub_delivery_charge_type VARCHAR(50) DEFAULT 'FLAT';
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS sub_delivery_charge_gst_percent NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS sub_delivery_free_above NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS bill_copies_count INTEGER DEFAULT 1;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS enable_token_system BOOLEAN DEFAULT FALSE;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS token_copies_count INTEGER DEFAULT 1;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS device_printer_mappings JSONB DEFAULT '{}'::jsonb;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS base_currency_code VARCHAR(20) DEFAULT 'KES';
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS base_currency_symbol VARCHAR(20) DEFAULT 'KSh';
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS currency_symbol_position VARCHAR(20) DEFAULT 'BEFORE';
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS currency_decimals INTEGER DEFAULT 2;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS payment_modes JSONB DEFAULT '[]'::jsonb;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS receipt_template_config JSONB DEFAULT '{}'::jsonb;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS a4_template_config JSONB DEFAULT '{}'::jsonb;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS a5_template_config JSONB DEFAULT '{}'::jsonb;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS kot_template_config JSONB DEFAULT '{}'::jsonb;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS token_template_config JSONB DEFAULT '{}'::jsonb;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS restaurant_settlement_mode VARCHAR(30) DEFAULT 'DIRECT';

        -- users
        ALTER TABLE users ADD COLUMN IF NOT EXISTS show_in_quick_login BOOLEAN DEFAULT FALSE;
      `);
        }
    },
    {
        version: 122,
        description: "Add round_off and round_off_amount columns to goods_receipts, purchase_orders, supplier_payments, and supplier_bills",
        up: async (db) => {
            await db.query(`
        ALTER TABLE goods_receipts ADD COLUMN IF NOT EXISTS round_off_amount NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS round_off_amount NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE supplier_payments ADD COLUMN IF NOT EXISTS round_off NUMERIC(12, 2) DEFAULT 0.00;
        ALTER TABLE supplier_bills ADD COLUMN IF NOT EXISTS round_off_amount NUMERIC(12, 2) DEFAULT 0.00;
      `);
        }
    },
    {
        version: 123,
        description: "Add staff login QR token, clinic appointments, service quota subscriptions, table reservations expansion, and USB mobile push settings",
        up: async (db) => {
            await db.query(`
        -- 1. Users login QR token
        ALTER TABLE users ADD COLUMN IF NOT EXISTS login_qr_token VARCHAR(255);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_users_login_qr_token ON users(login_qr_token) WHERE login_qr_token IS NOT NULL;

        -- 2. Service Quota Subscriptions (e.g. Clinic / Therapy / Sessions)
        ALTER TABLE milk_subscriptions ADD COLUMN IF NOT EXISTS subscription_type VARCHAR(40) DEFAULT 'DAILY_QTY';
        ALTER TABLE milk_subscriptions ADD COLUMN IF NOT EXISTS total_allowed_services INTEGER DEFAULT 0;
        ALTER TABLE milk_subscriptions ADD COLUMN IF NOT EXISTS services_consumed INTEGER DEFAULT 0;
        ALTER TABLE milk_subscriptions ADD COLUMN IF NOT EXISTS service_unit_name VARCHAR(50) DEFAULT 'Services';
        ALTER TABLE milk_subscriptions ADD COLUMN IF NOT EXISTS per_service_price NUMERIC(12, 2) DEFAULT 0.00;

        ALTER TABLE milk_subscription_consumptions ADD COLUMN IF NOT EXISTS consumption_type VARCHAR(40) DEFAULT 'DAILY_QTY';
        ALTER TABLE milk_subscription_consumptions ADD COLUMN IF NOT EXISTS is_paid_visit BOOLEAN DEFAULT FALSE;

        -- 3. Clinic Appointments & Prescriptions
        CREATE TABLE IF NOT EXISTS clinic_appointments (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL REFERENCES outlets(id),
          patient_id INTEGER,
          patient_name VARCHAR(150) NOT NULL,
          patient_phone VARCHAR(20) NOT NULL,
          patient_email VARCHAR(150),
          patient_age INTEGER,
          patient_gender VARCHAR(20),
          appointment_date DATE NOT NULL,
          appointment_time VARCHAR(20) NOT NULL,
          doctor_name VARCHAR(150),
          department VARCHAR(100),
          reason_for_visit TEXT,
          status VARCHAR(30) DEFAULT 'SCHEDULED',
          visited_at TIMESTAMP WITH TIME ZONE,
          prescription_notes TEXT,
          prescribed_medicines JSONB DEFAULT '[]'::jsonb,
          billing_sale_id INTEGER,
          billing_status VARCHAR(30) DEFAULT 'PENDING',
          source VARCHAR(30) DEFAULT 'POS',
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_clinic_appointments_outlet_date ON clinic_appointments(outlet_id, appointment_date);
        CREATE INDEX IF NOT EXISTS idx_clinic_appointments_patient ON clinic_appointments(outlet_id, patient_phone);

        -- 4. Restaurant Table Booking from Home
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS customer_email VARCHAR(150);
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS reservation_date DATE;
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS source VARCHAR(30) DEFAULT 'IN_HOUSE';

        -- 5. System Settings for Clinic & USB Mobile
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS enable_clinic_module BOOLEAN DEFAULT FALSE;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS allow_public_appointments BOOLEAN DEFAULT TRUE;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS allow_public_table_booking BOOLEAN DEFAULT TRUE;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS usb_mobile_push_enabled BOOLEAN DEFAULT FALSE;
      `);
        }
    },
    {
        version: 124,
        description: "Doctor directory public listing by city, specialty, verification badge, and patient email verification",
        up: async (db) => {
            await db.query(`
        -- 1. Doctor Profile columns on users
        ALTER TABLE users ADD COLUMN IF NOT EXISTS speciality VARCHAR(100);
        ALTER TABLE users ADD COLUMN IF NOT EXISTS qualification VARCHAR(100);
        ALTER TABLE users ADD COLUMN IF NOT EXISTS experience_years INTEGER DEFAULT 0;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS consultation_fee NUMERIC(10,2) DEFAULT 0.00;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS is_public_listed BOOLEAN DEFAULT TRUE;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS is_verified_badge BOOLEAN DEFAULT TRUE;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS doctor_city VARCHAR(100);
        ALTER TABLE users ADD COLUMN IF NOT EXISTS doctor_bio TEXT;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS available_days VARCHAR(100) DEFAULT 'Mon,Tue,Wed,Thu,Fri,Sat';

        -- 2. Patient email verification on customers
        ALTER TABLE customers ADD COLUMN IF NOT EXISTS is_email_verified BOOLEAN DEFAULT FALSE;
        ALTER TABLE customers ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMP;

        -- 3. Clinic appointments doctor and email verification link
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS doctor_id INTEGER;
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS consultation_fee NUMERIC(10,2) DEFAULT 0.00;
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS is_email_verified BOOLEAN DEFAULT FALSE;
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS email_otp_verified_at TIMESTAMP;
      `);
        }
    },
    {
        version: 125,
        description: "HRMS module & Biometric Attendance device integration, attendance excel import support",
        up: async (db) => {
            await db.query(`
        -- 1. Biometric Devices Table
        CREATE TABLE IF NOT EXISTS hr_biometric_devices (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL,
          device_name VARCHAR(150) NOT NULL,
          ip_address VARCHAR(100) NOT NULL,
          port INTEGER DEFAULT 4370,
          machine_id VARCHAR(100) DEFAULT '1',
          protocol VARCHAR(50) DEFAULT 'STANDALONE_TCP',
          push_api_key VARCHAR(255),
          is_active BOOLEAN DEFAULT TRUE,
          last_sync_at TIMESTAMP,
          last_ping_status VARCHAR(50) DEFAULT 'OFFLINE',
          total_punches_synced INTEGER DEFAULT 0,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_hr_biometric_outlet ON hr_biometric_devices(outlet_id);

        -- 2. System settings module flags
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS enable_hrms_module BOOLEAN DEFAULT FALSE;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS enable_retail_billing BOOLEAN DEFAULT TRUE;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS enable_restaurant_module BOOLEAN DEFAULT TRUE;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS enable_inventory_module BOOLEAN DEFAULT TRUE;

        -- 3. Punch import tracking on hr_attendance_punches
        ALTER TABLE hr_attendance_punches ADD COLUMN IF NOT EXISTS remarks TEXT;
        ALTER TABLE hr_attendance_punches ADD COLUMN IF NOT EXISTS biometric_device_id INTEGER;
      `);
        }
    },
    {
        version: 126,
        description: "Multi-outlet tenancy performance indexes: enforce index scans for outlet-scoped data queries across inventory, sales, dining, and finance",
        up: async (db) => {
            await db.query(`
        -- Multi-Outlet High-Performance Isolation B-Tree Indexes
        CREATE INDEX IF NOT EXISTS idx_item_master_outlet_id ON item_master(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_stock_ledger_outlet_id ON stock_ledger(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_kot_headers_outlet_id ON kot_headers(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_goods_receipts_outlet_id ON goods_receipts(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_purchase_orders_outlet_id ON purchase_orders(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_supplier_bills_outlet_id ON supplier_bills(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_supplier_payments_outlet_id ON supplier_payments(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_expenses_outlet_id ON expenses(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_restaurant_tables_outlet_id ON restaurant_tables(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_table_reservations_outlet_id ON table_reservations(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_customers_outlet_id ON customers(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_sales_headers_outlet_id ON sales_headers(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_hr_employees_outlet_id ON hr_employees(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_accounting_vouchers_outlet_id ON accounting_vouchers(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_user_notes_outlet_id ON user_notes(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_bank_accounts_outlet_id ON bank_accounts(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_system_settings_outlet_id ON system_settings(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_damage_headers_outlet_id ON damage_headers(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_return_headers_outlet_id ON return_headers(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_stock_taking_outlet_id ON stock_taking(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_supplier_master_outlet_id ON supplier_master(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_milk_subscriptions_outlet_id ON milk_subscriptions(outlet_id);
      `);
        }
    },
    {
        version: 127,
        description: "Parity synchronization: add missing clinic OPD session & payment columns, restaurant table active flag, doctor public profiles, lab master, developer keys, and third-party orders schema",
        up: async (db) => {
            await db.query(`
        -- 1. Table: clinic_appointments (Ensure all OPD clinical, billing, package, session & vital sign columns exist)
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS attended_by_doctor_id INTEGER;
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS attended_by_doctor_name VARCHAR(150);
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS prescription_file_url TEXT;
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS diagnosis TEXT;
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS vital_signs JSONB DEFAULT '{}'::jsonb;
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS billing_sale_no VARCHAR(50);
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS payment_status VARCHAR(30) DEFAULT 'UNPAID';
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS payment_mode VARCHAR(50);
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(10, 2) DEFAULT 0.00;
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS package_name VARCHAR(150);
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS session_number INTEGER DEFAULT 0;
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS total_package_sessions INTEGER DEFAULT 0;
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS token_number INTEGER DEFAULT 1;
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS is_package_session BOOLEAN DEFAULT FALSE;
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS refund_amount NUMERIC(10, 2) DEFAULT 0.00;
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS refund_mode VARCHAR(50);
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP;

        -- 2. Table: restaurant_tables (Ensure table active status flag exists)
        ALTER TABLE restaurant_tables ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

        -- 3. Table: users (Doctor registration, WhatsApp & clinic public listing preferences)
        ALTER TABLE users ADD COLUMN IF NOT EXISTS registration_no VARCHAR(100);
        ALTER TABLE users ADD COLUMN IF NOT EXISTS whatsapp_no VARCHAR(50);
        ALTER TABLE users ADD COLUMN IF NOT EXISTS public_display_options JSONB DEFAULT '{"show_clinic_name": true, "show_doctor_name": true, "show_address": true, "show_phone": true, "show_whatsapp": true, "show_email": true, "show_fees": true}'::jsonb;

        -- 4. Table: clinic_test_master (Lab & diagnostic test catalog)
        CREATE TABLE IF NOT EXISTS clinic_test_master (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL,
          test_name VARCHAR(150) NOT NULL,
          category VARCHAR(100) DEFAULT 'CUSTOM',
          default_unit VARCHAR(50) DEFAULT '',
          normal_range VARCHAR(100) DEFAULT '',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_clinic_test_master_outlet ON clinic_test_master(outlet_id);

        -- 5. Tables: Community Blocked, Channel Exited & Joined Channel Relations
        CREATE TABLE IF NOT EXISTS community_blocked_users (
          id SERIAL PRIMARY KEY,
          user_id VARCHAR(100) NOT NULL,
          blocked_user_id VARCHAR(100) NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(user_id, blocked_user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_comm_blocked_user ON community_blocked_users(user_id);

        CREATE TABLE IF NOT EXISTS community_channel_exited_users (
          id SERIAL PRIMARY KEY,
          channel_id VARCHAR(100) NOT NULL,
          user_id VARCHAR(100) NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(channel_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_comm_channel_exited ON community_channel_exited_users(channel_id, user_id);

        CREATE TABLE IF NOT EXISTS community_joined_channels (
          id SERIAL PRIMARY KEY,
          channel_id VARCHAR(100) NOT NULL,
          user_id VARCHAR(100) NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(channel_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_comm_joined_channels ON community_joined_channels(channel_id, user_id);

        -- 6. Tables: Developer Ecosystem (OpenAPI API Keys & Webhooks)
        CREATE TABLE IF NOT EXISTS developer_api_keys (
          id VARCHAR(100) PRIMARY KEY,
          outlet_id INT NOT NULL DEFAULT 0,
          key_name VARCHAR(150) NOT NULL,
          api_key VARCHAR(100) UNIQUE NOT NULL,
          client_id VARCHAR(100) UNIQUE NOT NULL,
          client_secret VARCHAR(100) NOT NULL,
          scopes JSONB DEFAULT '["orders:read", "billing:read", "reports:read"]'::jsonb,
          is_active BOOLEAN DEFAULT TRUE,
          last_used_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_dev_api_keys_outlet ON developer_api_keys(outlet_id);
        CREATE INDEX IF NOT EXISTS idx_dev_api_keys_api_key ON developer_api_keys(api_key);
        CREATE INDEX IF NOT EXISTS idx_dev_api_keys_client_id ON developer_api_keys(client_id);

        CREATE TABLE IF NOT EXISTS developer_webhooks (
          id VARCHAR(100) PRIMARY KEY,
          outlet_id INT NOT NULL DEFAULT 0,
          topic VARCHAR(100) NOT NULL,
          target_url TEXT NOT NULL,
          secret VARCHAR(100) NOT NULL,
          is_active BOOLEAN DEFAULT TRUE,
          failure_count INT DEFAULT 0,
          last_triggered_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_dev_webhooks_outlet ON developer_webhooks(outlet_id);

        -- 7. Table: third_party_orders (Isolated Multi-Channel Aggregator Orders)
        CREATE TABLE IF NOT EXISTS third_party_orders (
          id VARCHAR(64) PRIMARY KEY,
          outlet_id INTEGER NOT NULL DEFAULT 0,
          plugin_id VARCHAR(64) NOT NULL,
          source_tag VARCHAR(64) NOT NULL DEFAULT 'EXTERNAL',
          external_order_id VARCHAR(128) NOT NULL,
          order_number VARCHAR(128),
          customer_name VARCHAR(255),
          customer_phone VARCHAR(64),
          customer_email VARCHAR(255),
          financial_status VARCHAR(64) DEFAULT 'PAID',
          fulfillment_status VARCHAR(64) DEFAULT 'UNFULFILLED',
          total_amount NUMERIC(12, 2) DEFAULT 0.00,
          currency VARCHAR(16) DEFAULT 'INR',
          line_items JSONB,
          raw_payload JSONB,
          is_billed BOOLEAN DEFAULT FALSE,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT uq_outlet_source_order UNIQUE (outlet_id, source_tag, external_order_id)
        );
        CREATE INDEX IF NOT EXISTS idx_third_party_orders_outlet ON third_party_orders (outlet_id, source_tag);
        CREATE INDEX IF NOT EXISTS idx_third_party_orders_created ON third_party_orders (created_at DESC);
      `);
        }
    },
    {
        version: 128,
        description: "Support Console and Fleet Transportation ecosystem: add support ticket read status columns, transport vehicles & drivers tables, and delivery challan logistics columns",
        up: async (db) => {
            await db.query(`
        -- 1. Support Console / Owner Console (Resolves missing is_read_by_support from image error)
        ALTER TABLE ticket_messages ADD COLUMN IF NOT EXISTS is_read_by_support BOOLEAN DEFAULT FALSE;
        ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS last_read_by_support_at TIMESTAMP WITH TIME ZONE;
        CREATE INDEX IF NOT EXISTS idx_ticket_messages_read_support ON ticket_messages(ticket_id, is_read_by_support);

        -- 2. Transportation & Fleet Management Tables
        CREATE TABLE IF NOT EXISTS transport_vehicles (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL,
          vehicle_number VARCHAR(50) NOT NULL,
          vehicle_type VARCHAR(50) NOT NULL DEFAULT 'Truck',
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
        CREATE INDEX IF NOT EXISTS idx_transport_vehicles_outlet ON transport_vehicles(outlet_id, is_active);
        CREATE INDEX IF NOT EXISTS idx_transport_vehicles_status ON transport_vehicles(status);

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
        CREATE INDEX IF NOT EXISTS idx_transport_drivers_outlet ON transport_drivers(outlet_id, is_active);
        CREATE INDEX IF NOT EXISTS idx_transport_drivers_status ON transport_drivers(status);

        -- 3. Delivery Challan Logistics & Trip Columns
        ALTER TABLE delivery_challan_headers ADD COLUMN IF NOT EXISTS vehicle_id INTEGER;
        ALTER TABLE delivery_challan_headers ADD COLUMN IF NOT EXISTS vehicle_number VARCHAR(50);
        ALTER TABLE delivery_challan_headers ADD COLUMN IF NOT EXISTS vehicle_type VARCHAR(50);
        ALTER TABLE delivery_challan_headers ADD COLUMN IF NOT EXISTS driver_id INTEGER;
        ALTER TABLE delivery_challan_headers ADD COLUMN IF NOT EXISTS driver_name VARCHAR(100);
        ALTER TABLE delivery_challan_headers ADD COLUMN IF NOT EXISTS driver_phone VARCHAR(30);
        ALTER TABLE delivery_challan_headers ADD COLUMN IF NOT EXISTS trip_id VARCHAR(50);
        ALTER TABLE delivery_challan_headers ADD COLUMN IF NOT EXISTS delivery_status VARCHAR(30) DEFAULT 'PENDING';
        ALTER TABLE delivery_challan_headers ADD COLUMN IF NOT EXISTS delivery_otp VARCHAR(10);
        ALTER TABLE delivery_challan_headers ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMP;
        ALTER TABLE delivery_challan_headers ADD COLUMN IF NOT EXISTS delivered_by_remark TEXT;
        ALTER TABLE delivery_challan_headers ADD COLUMN IF NOT EXISTS delivery_proof TEXT;
        ALTER TABLE delivery_challan_headers ADD COLUMN IF NOT EXISTS e_way_bill_no VARCHAR(50);
        ALTER TABLE delivery_challan_headers ADD COLUMN IF NOT EXISTS destination_address TEXT;

        CREATE INDEX IF NOT EXISTS idx_delivery_challan_trip_id ON delivery_challan_headers(trip_id);
        CREATE INDEX IF NOT EXISTS idx_delivery_challan_delivery_status ON delivery_challan_headers(delivery_status);
        CREATE INDEX IF NOT EXISTS idx_delivery_challan_vehicle ON delivery_challan_headers(vehicle_id);
        CREATE INDEX IF NOT EXISTS idx_delivery_challan_driver ON delivery_challan_headers(driver_id);
      `);
        }
    },
    {
        version: 129,
        description: 'Add HRMS Offices, Geofencing, Employee Credentials, and Geotagged Attendance Columns',
        up: async (db) => {
            await db.query(`
        -- 1. HRMS Offices Master with Geolocation Coordinates & Radius
        CREATE TABLE IF NOT EXISTS hr_offices (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL DEFAULT 1,
          office_code VARCHAR(50) NOT NULL,
          office_name VARCHAR(255) NOT NULL,
          address TEXT,
          city VARCHAR(100),
          state VARCHAR(100),
          pincode VARCHAR(20),
          latitude DECIMAL(10, 7) DEFAULT 0.0,
          longitude DECIMAL(10, 7) DEFAULT 0.0,
          radius_meters INTEGER DEFAULT 150,
          is_active BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_hr_offices_outlet ON hr_offices(outlet_id, is_active);

        -- 2. Link Employees to Offices and Credentials
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS office_id INTEGER;
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255);
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS reset_otp VARCHAR(10);
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS reset_otp_expires_at TIMESTAMPTZ;
        ALTER TABLE hr_employees ALTER COLUMN reset_otp_expires_at TYPE TIMESTAMPTZ;
        CREATE INDEX IF NOT EXISTS idx_hr_employees_office_id ON hr_employees(office_id);

        -- 3. Geotagged Punches in Attendance
        ALTER TABLE hr_attendance_punches ADD COLUMN IF NOT EXISTS office_id INTEGER;
        ALTER TABLE hr_attendance_punches ADD COLUMN IF NOT EXISTS checkin_latitude DECIMAL(10, 7);
        ALTER TABLE hr_attendance_punches ADD COLUMN IF NOT EXISTS checkin_longitude DECIMAL(10, 7);
        ALTER TABLE hr_attendance_punches ADD COLUMN IF NOT EXISTS checkin_distance_meters DECIMAL(10, 2);
        ALTER TABLE hr_attendance_punches ADD COLUMN IF NOT EXISTS checkout_latitude DECIMAL(10, 7);
        ALTER TABLE hr_attendance_punches ADD COLUMN IF NOT EXISTS checkout_longitude DECIMAL(10, 7);
        ALTER TABLE hr_attendance_punches ADD COLUMN IF NOT EXISTS checkout_distance_meters DECIMAL(10, 2);
        ALTER TABLE hr_attendance_punches ADD COLUMN IF NOT EXISTS is_geofence_compliant BOOLEAN DEFAULT TRUE;
        ALTER TABLE hr_attendance_punches ADD COLUMN IF NOT EXISTS early_departure_mins INTEGER DEFAULT 0;
        CREATE INDEX IF NOT EXISTS idx_hr_attendance_punches_office ON hr_attendance_punches(office_id);

        -- 4. Office linkage for HR Masters and Payroll
        ALTER TABLE hr_designations ADD COLUMN IF NOT EXISTS office_id INTEGER;
        CREATE INDEX IF NOT EXISTS idx_hr_designations_office ON hr_designations(office_id);
        ALTER TABLE hr_shifts ADD COLUMN IF NOT EXISTS office_id INTEGER;
        CREATE INDEX IF NOT EXISTS idx_hr_shifts_office ON hr_shifts(office_id);
        ALTER TABLE hr_leave_types ADD COLUMN IF NOT EXISTS office_id INTEGER;
        CREATE INDEX IF NOT EXISTS idx_hr_leave_types_office ON hr_leave_types(office_id);
        ALTER TABLE hr_salary_components ADD COLUMN IF NOT EXISTS office_id INTEGER;
        CREATE INDEX IF NOT EXISTS idx_hr_salary_components_office ON hr_salary_components(office_id);
        ALTER TABLE hr_pay_structures ADD COLUMN IF NOT EXISTS office_id INTEGER;
        CREATE INDEX IF NOT EXISTS idx_hr_pay_structures_office ON hr_pay_structures(office_id);
        ALTER TABLE hr_payroll_runs ADD COLUMN IF NOT EXISTS office_id INTEGER;
        CREATE INDEX IF NOT EXISTS idx_hr_payroll_runs_office ON hr_payroll_runs(office_id);

        -- 5. Default Office Seed
        INSERT INTO hr_offices (outlet_id, office_code, office_name, address, city, state, pincode, latitude, longitude, radius_meters)
        SELECT 1, 'HO-01', 'Head Office - Dehradun', 'Rajpur Road', 'Dehradun', 'Uttarakhand', '248001', 30.3165000, 78.0322000, 200
        WHERE NOT EXISTS (SELECT 1 FROM hr_offices WHERE office_code = 'HO-01');

        UPDATE hr_employees SET office_id = (SELECT id FROM hr_offices ORDER BY id ASC LIMIT 1) WHERE office_id IS NULL;
      `);
        }
    },
    {
        version: 130,
        description: 'Ensure 100% column parity across HRMS device binding, punch tracking, inventory rates, PO approvals, returns, and clinic settings',
        up: async (db) => {
            await db.query(`
        -- 1. HRMS Punches & Devices
        ALTER TABLE hr_attendance_punches ADD COLUMN IF NOT EXISTS device_id VARCHAR(255);
        ALTER TABLE hr_attendance_punches ADD COLUMN IF NOT EXISTS device_info TEXT;
        ALTER TABLE hr_attendance_punches ADD COLUMN IF NOT EXISTS remarks TEXT;
        ALTER TABLE hr_attendance_punches ADD COLUMN IF NOT EXISTS biometric_device_id INTEGER;

        -- 2. HRMS Employees & Device Binding & Security
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS bound_device_id VARCHAR(255);
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS bound_device_info TEXT;
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS office_id INTEGER;
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255);
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS reset_otp VARCHAR(10);
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS reset_otp_expires_at TIMESTAMPTZ;

        -- 3. Item Master Rates & Costing
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS average_rate DECIMAL(12, 2) DEFAULT 0.00;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS opening_rate DECIMAL(12, 2) DEFAULT NULL;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS is_recipe_based BOOLEAN DEFAULT FALSE;
        ALTER TABLE item_master ADD COLUMN IF NOT EXISTS is_tax_inclusive BOOLEAN DEFAULT FALSE;

        -- 4. Purchase Orders Approval Workflow
        ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS approval_status VARCHAR(20) DEFAULT 'APPROVED';
        ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS approved_by INTEGER;
        ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
        ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS rejected_by INTEGER;
        ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
        ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

        -- 5. Inventory Returns, Stock Taking & Brand tracking
        ALTER TABLE return_items ADD COLUMN IF NOT EXISTS tax DECIMAL(5, 2) DEFAULT 0.00;
        ALTER TABLE return_items ADD COLUMN IF NOT EXISTS tax_amount DECIMAL(12, 2) DEFAULT 0.00;
        ALTER TABLE return_items ADD COLUMN IF NOT EXISTS amount DECIMAL(12, 2);
        ALTER TABLE return_items ADD COLUMN IF NOT EXISTS total_after_tax DECIMAL(12, 2);
        ALTER TABLE stock_taking ADD COLUMN IF NOT EXISTS brand VARCHAR(150);
        ALTER TABLE supplier_return_items ADD COLUMN IF NOT EXISTS brand VARCHAR(150);
        ALTER TABLE supplier_return_items ADD COLUMN IF NOT EXISTS tax DECIMAL(5, 2) DEFAULT 0.00;
        ALTER TABLE supplier_return_items ADD COLUMN IF NOT EXISTS tax_amount DECIMAL(12, 2) DEFAULT 0.00;
        ALTER TABLE supplier_return_items ADD COLUMN IF NOT EXISTS total_after_tax DECIMAL(12, 2);

        -- 6. System Settings & Clinic Operations
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS clinic_closed_today BOOLEAN DEFAULT FALSE;
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS clinic_closed_date VARCHAR(20) DEFAULT '';
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS clinic_closed_reason TEXT DEFAULT '';

        -- 7. Customers Email Verification
        ALTER TABLE customers ADD COLUMN IF NOT EXISTS is_email_verified BOOLEAN DEFAULT FALSE;
        ALTER TABLE customers ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;

        -- 8. Restaurant, Sales & KOT Revisions
        ALTER TABLE sales_items ADD COLUMN IF NOT EXISTS original_qty DECIMAL(12, 4);
        ALTER TABLE kot_headers ADD COLUMN IF NOT EXISTS guest_count INTEGER;
        ALTER TABLE kot_revisions ADD COLUMN IF NOT EXISTS reason VARCHAR(255);
        ALTER TABLE kot_revisions ADD COLUMN IF NOT EXISTS snapshot JSONB;
        ALTER TABLE property_info ADD COLUMN IF NOT EXISTS business_module VARCHAR(50) DEFAULT 'ALL';
        ALTER TABLE property_info ADD COLUMN IF NOT EXISTS outlet_module VARCHAR(50) DEFAULT 'ALL';

        -- 9. Supplier Bills & Inventory Issues
        ALTER TABLE supplier_bills ADD COLUMN IF NOT EXISTS remarks TEXT;
        ALTER TABLE milk_subscription_consumptions ADD COLUMN IF NOT EXISTS notes TEXT;
        ALTER TABLE issue_items ADD COLUMN IF NOT EXISTS item_code VARCHAR(100);

        -- 10. HRMS Additional Tables & Columns
        ALTER TABLE hr_salary_components ADD COLUMN IF NOT EXISTS created_by INTEGER;
        ALTER TABLE hr_leave_types ADD COLUMN IF NOT EXISTS created_by INTEGER;
        ALTER TABLE hr_leave_applications ADD COLUMN IF NOT EXISTS created_by INTEGER;
        ALTER TABLE hr_payroll_runs ADD COLUMN IF NOT EXISTS created_by INTEGER;
        ALTER TABLE hr_cashier_handovers ADD COLUMN IF NOT EXISTS created_by INTEGER;
        ALTER TABLE hr_loan_transactions ADD COLUMN IF NOT EXISTS outlet_id INTEGER;
        ALTER TABLE outlet_settings ADD COLUMN IF NOT EXISTS settings JSONB DEFAULT '{}';
      `);
        }
    },
    {
        version: 131,
        description: 'Add driver credentials, password, tracking, and multi-challan fleet support',
        up: async (db) => {
            await db.query(`
        ALTER TABLE transport_drivers ADD COLUMN IF NOT EXISTS email VARCHAR(100);
        ALTER TABLE transport_drivers ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255);
        ALTER TABLE transport_drivers ADD COLUMN IF NOT EXISTS last_latitude NUMERIC(10, 6);
        ALTER TABLE transport_drivers ADD COLUMN IF NOT EXISTS last_longitude NUMERIC(10, 6);
        ALTER TABLE transport_drivers ADD COLUMN IF NOT EXISTS last_location_address TEXT;
        ALTER TABLE transport_drivers ADD COLUMN IF NOT EXISTS last_location_updated TIMESTAMP;
        ALTER TABLE transport_drivers ADD COLUMN IF NOT EXISTS reset_otp VARCHAR(10);
        ALTER TABLE transport_drivers ADD COLUMN IF NOT EXISTS reset_otp_expires_at TIMESTAMPTZ;
        ALTER TABLE transport_drivers ADD COLUMN IF NOT EXISTS total_consignments_completed INTEGER DEFAULT 0;

        CREATE TABLE IF NOT EXISTS transport_driver_locations (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL,
          driver_id INTEGER NOT NULL,
          trip_id VARCHAR(50),
          latitude NUMERIC(10, 6) NOT NULL,
          longitude NUMERIC(10, 6) NOT NULL,
          address TEXT,
          battery_level INTEGER,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_driver_locations_driver ON transport_driver_locations(driver_id, created_at);
      `);
        }
    },
    {
        version: 132,
        description: 'Add hr_departments, hr_employees department columns, hr_penalties, and outlet_storage_quotas',
        up: async (db) => {
            await db.query(`
        CREATE TABLE IF NOT EXISTS hr_departments (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL,
          office_id INTEGER,
          department_name VARCHAR(100) NOT NULL,
          department_code VARCHAR(50),
          description TEXT,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_by INTEGER,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_hr_departments_outlet ON hr_departments(outlet_id);

        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS department_id INTEGER;
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS department VARCHAR(100);

        CREATE TABLE IF NOT EXISTS hr_penalties (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL,
          employee_id INTEGER NOT NULL,
          amount NUMERIC(12, 2) NOT NULL,
          reason VARCHAR(255),
          category VARCHAR(100) DEFAULT 'Disciplinary',
          penalty_date DATE NOT NULL DEFAULT CURRENT_DATE,
          pay_period VARCHAR(20),
          status VARCHAR(50) NOT NULL DEFAULT 'Pending',
          created_by INTEGER,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_hr_penalties_outlet_emp ON hr_penalties(outlet_id, employee_id);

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
          plan_expires_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `);
        }
    },
    {
        version: 133,
        description: 'Normalize legacy Famalth Inventory product_name to FAMALTH LYNX in app_branding',
        up: async (db) => {
            await db.query(`
        UPDATE app_branding
        SET product_name = 'FAMALTH LYNX'
        WHERE LOWER(TRIM(product_name)) = 'famalth inventory';
      `);
        }
    },
    {
        version: 134,
        description: 'Add office_id column to hr_holidays for office-specific or all-office holidays',
        up: async (db) => {
            await db.query(`
        ALTER TABLE hr_holidays ADD COLUMN IF NOT EXISTS office_id INTEGER;
      `);
        }
    },
    {
        version: 135,
        description: 'Add cloud_backup_snapshots table to persist .fambak backups in PostgreSQL across redeploys',
        up: async (db) => {
            await db.query(`
        CREATE TABLE IF NOT EXISTS cloud_backup_snapshots (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL DEFAULT 0,
          outlet_code VARCHAR(64) NOT NULL,
          filename VARCHAR(255) NOT NULL UNIQUE,
          scope VARCHAR(20) NOT NULL DEFAULT 'OUTLET',
          size_bytes INTEGER NOT NULL DEFAULT 0,
          file_base64 TEXT NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_cloud_backup_snapshots_outlet ON cloud_backup_snapshots(outlet_code, created_at DESC);
      `);
        }
    },
    {
        version: 136,
        description: 'Add monthly_stock_closings table for month-on-month auto stock closing and purge protection',
        up: async (db) => {
            await db.query(`
        CREATE TABLE IF NOT EXISTS monthly_stock_closings (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL,
          item_code VARCHAR(100) NOT NULL,
          month_key VARCHAR(7) NOT NULL,
          opening_qty DECIMAL(14, 4) NOT NULL DEFAULT 0,
          total_in DECIMAL(14, 4) NOT NULL DEFAULT 0,
          total_out DECIMAL(14, 4) NOT NULL DEFAULT 0,
          closing_qty DECIMAL(14, 4) NOT NULL DEFAULT 0,
          closing_value DECIMAL(14, 4) NOT NULL DEFAULT 0,
          closed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE (outlet_id, item_code, month_key)
        );
        CREATE INDEX IF NOT EXISTS idx_monthly_stock_closings_outlet_month ON monthly_stock_closings(outlet_id, month_key DESC);
      `);
        }
    },
    {
        version: 137,
        description: 'Add pan_number, esi_number, pf_uan_number columns to hr_employees',
        up: async (db) => {
            await db.query(`
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS pan_number VARCHAR(30);
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS esi_number VARCHAR(50);
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS pf_uan_number VARCHAR(50);
      `);
        }
    },
    {
        version: 138,
        description: 'Add loan approval and payment tracking columns to hr_loans',
        up: async (db) => {
            await db.query(`
        ALTER TABLE hr_loans ADD COLUMN IF NOT EXISTS payment_method VARCHAR(50);
        ALTER TABLE hr_loans ADD COLUMN IF NOT EXISTS payment_status VARCHAR(30) DEFAULT 'UNPAID';
        ALTER TABLE hr_loans ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP;
        ALTER TABLE hr_loans ADD COLUMN IF NOT EXISTS approved_by INTEGER;
        ALTER TABLE hr_loans ADD COLUMN IF NOT EXISTS paid_at TIMESTAMP;
        ALTER TABLE hr_loans ADD COLUMN IF NOT EXISTS paid_by INTEGER;
      `);
        }
    },
    {
        version: 139,
        description: 'Add event, menu items, multi-table, and quotation charge columns to table_reservations',
        up: async (db) => {
            await db.query(`
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS table_ids JSONB DEFAULT '[]';
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS table_names TEXT;
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS event_type VARCHAR(60) DEFAULT 'Dining';
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS custom_event_name VARCHAR(150);
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS menu_items JSONB DEFAULT '[]';
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS hall_charges DECIMAL(12, 2) DEFAULT 0;
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS items_total DECIMAL(12, 2) DEFAULT 0;
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS booking_amount DECIMAL(12, 2) DEFAULT 0;
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS advance_paid DECIMAL(12, 2) DEFAULT 0;
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS total_cost DECIMAL(12, 2) DEFAULT 0;
      `);
        }
    },
    {
        version: 140,
        description: 'Add venue count/rate, per-person pricing, multi-slot duration, and cancellation reason to table_reservations',
        up: async (db) => {
            await db.query(`
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS hall_count INTEGER DEFAULT 1;
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS hall_rate DECIMAL(12, 2) DEFAULT 0;
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS pricing_mode VARCHAR(30) DEFAULT 'VENUE_AND_FOOD';
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS per_person_rate DECIMAL(12, 2) DEFAULT 0;
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS selected_slots JSONB DEFAULT '[]';
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS duration_hours INTEGER DEFAULT 1;
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;
      `);
        }
    },
    {
        version: 141,
        description: 'Add payment_mode to table_reservations and patient_address to clinic_appointments',
        up: async (db) => {
            await db.query(`
        ALTER TABLE table_reservations ADD COLUMN IF NOT EXISTS payment_mode VARCHAR(50);
        ALTER TABLE clinic_appointments ADD COLUMN IF NOT EXISTS patient_address TEXT;
      `);
        }
    },
    {
        version: 142,
        description: 'Add reservation refund columns to sales_refunds and qualification/experience/offer_letter columns to hr_employees',
        up: async (db) => {
            await db.query(`
        ALTER TABLE sales_refunds ALTER COLUMN sale_id DROP NOT NULL;
        ALTER TABLE sales_refunds ADD COLUMN IF NOT EXISTS reservation_id INTEGER;
        ALTER TABLE sales_refunds ADD COLUMN IF NOT EXISTS party_name VARCHAR(255);
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS qualification VARCHAR(255);
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS experience_type VARCHAR(50);
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS work_experience_history JSONB DEFAULT '[]';
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS total_experience_years NUMERIC(5,2) DEFAULT 0;
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS offer_letter_content TEXT;
      `);
        }
    },
    {
        version: 143,
        description: 'Create hr_offer_letter_templates table and add offer_letter_template_id to hr_employees',
        up: async (db) => {
            await db.query(`
        CREATE TABLE IF NOT EXISTS hr_offer_letter_templates (
          id SERIAL PRIMARY KEY,
          outlet_id INTEGER NOT NULL,
          template_name VARCHAR(150) NOT NULL,
          is_default BOOLEAN NOT NULL DEFAULT FALSE,
          page1_title VARCHAR(255),
          page1_body TEXT,
          page2_title VARCHAR(255),
          page2_body TEXT,
          page3_title VARCHAR(255),
          page3_body TEXT,
          page4_title VARCHAR(255),
          page4_body TEXT,
          training_type VARCHAR(30) DEFAULT 'Paid',
          training_duration_days INTEGER DEFAULT 30,
          probation_months INTEGER DEFAULT 3,
          notice_period_days INTEGER DEFAULT 30,
          notice_salary_policy TEXT,
          before_resign_policy TEXT,
          increment_rule TEXT,
          global_company_policy TEXT,
          hr_signatory_name VARCHAR(150),
          hr_signatory_title VARCHAR(150),
          hr_signature_base64 TEXT,
          company_signatory_name VARCHAR(150),
          company_signatory_title VARCHAR(150),
          company_stamp_base64 TEXT,
          show_verified_stamp BOOLEAN NOT NULL DEFAULT TRUE,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          created_by INTEGER,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );
        ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS offer_letter_template_id INTEGER;
      `);
        }
    },
    {
        version: 144,
        description: 'Identify clinic therapy packages by source module',
        up: async (db) => {
            await db.query(`
        ALTER TABLE milk_subscriptions ADD COLUMN IF NOT EXISTS source_module VARCHAR(20);
        UPDATE milk_subscriptions
        SET source_module = CASE
          WHEN subscription_type = 'MONTHLY_SERVICES'
            AND service_unit_name = 'Sessions'
            AND delivery_type = 'STORE'
            AND daily_allowed_qty = 0
            AND total_allowed_services > 0 THEN 'CLINIC'
          ELSE 'RETAIL'
        END
        WHERE source_module IS NULL;
        ALTER TABLE milk_subscriptions
          ALTER COLUMN source_module SET DEFAULT 'RETAIL',
          ALTER COLUMN source_module SET NOT NULL;
      `);
        }
    },
    {
        version: 145,
        description: 'Create hr_resignations table for employee app resignation requests and auto-termination',
        up: async (db) => {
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
    },
    {
        version: 146,
        description: 'Create partner claims and consent audit tables',
        up: async (db) => {
            await db.transaction(async (transaction) => {
                await db.query(`
          ALTER TABLE master_resellers ADD COLUMN IF NOT EXISTS kyc_status text NOT NULL DEFAULT 'PENDING';
          ALTER TABLE master_resellers ADD COLUMN IF NOT EXISTS fraud_strikes integer NOT NULL DEFAULT 0 CHECK (fraud_strikes >= 0);
          CREATE TABLE IF NOT EXISTS master_partner_claims (
           id uuid PRIMARY KEY,
           tenant_id uuid NOT NULL REFERENCES master_tenants(id),
           reseller_id uuid NOT NULL REFERENCES master_resellers(id),
           requested_by uuid NOT NULL REFERENCES master_staff_users(id),
           status text NOT NULL DEFAULT 'PENDING_CLIENT' CHECK (status IN ('PENDING_CLIENT','CLIENT_VERIFIED','CLIENT_REJECTED','APPROVED','ADMIN_REJECTED','EXPIRED')),
           note text,
           created_at timestamptz NOT NULL DEFAULT now(),
           verified_at timestamptz,
           verification_method text,
           decided_at timestamptz,
           decided_by uuid REFERENCES master_staff_users(id),
           CHECK (status NOT IN ('CLIENT_VERIFIED','APPROVED') OR verified_at IS NOT NULL)
          );
          CREATE UNIQUE INDEX IF NOT EXISTS master_partner_claims_pending_tenant ON master_partner_claims(tenant_id) WHERE status IN ('PENDING_CLIENT','CLIENT_VERIFIED');
          CREATE INDEX IF NOT EXISTS master_partner_claims_reseller ON master_partner_claims(reseller_id,created_at DESC);
          CREATE TABLE IF NOT EXISTS master_partner_claim_challenges (
           claim_id uuid PRIMARY KEY REFERENCES master_partner_claims(id),
           secret_digest text NOT NULL,
           expires_at timestamptz NOT NULL,
           attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
           consumed_at timestamptz
          );
          CREATE TABLE IF NOT EXISTS master_partner_claim_events (
           id bigserial PRIMARY KEY,
           claim_id uuid NOT NULL REFERENCES master_partner_claims(id),
           event_type text NOT NULL,
           actor_type text NOT NULL,
           actor_id text,
           created_at timestamptz NOT NULL DEFAULT now()
          );
          ALTER TABLE master_partner_claim_events ADD COLUMN IF NOT EXISTS detail text;
        `, { transaction });
            });
        }
    },
    {
        version: 147,
        description: 'Record license renewal history',
        up: async (db) => {
            await db.transaction(async (transaction) => {
                await db.query(`
          CREATE TABLE IF NOT EXISTS master_license_renewals (
            id bigserial PRIMARY KEY,
            tenant_id uuid NOT NULL REFERENCES master_tenants(id) ON DELETE CASCADE,
            previous_expiry date NOT NULL,
            renewed_until date NOT NULL,
            days_added integer NOT NULL CHECK (days_added > 0),
            renewed_at timestamptz NOT NULL DEFAULT statement_timestamp(),
            invoice_id uuid REFERENCES master_invoices(id) ON DELETE SET NULL
          );
          CREATE INDEX IF NOT EXISTS master_license_renewals_tenant
            ON master_license_renewals (tenant_id, renewed_at DESC, id DESC);
          CREATE OR REPLACE FUNCTION record_master_license_renewal() RETURNS trigger AS $$
          DECLARE
            renewal_start date := GREATEST(OLD.valid_till, (statement_timestamp() AT TIME ZONE 'UTC')::date);
          BEGIN
            IF NEW.valid_till > renewal_start THEN
              INSERT INTO master_license_renewals (tenant_id, previous_expiry, renewed_until, days_added, invoice_id)
              VALUES (NEW.tenant_id, OLD.valid_till, NEW.valid_till, NEW.valid_till - renewal_start,
                      NULLIF(current_setting('famalth.renewal_invoice_id', true), '')::uuid);
            END IF;
            RETURN NEW;
          END;
          $$ LANGUAGE plpgsql;
          DROP TRIGGER IF EXISTS record_master_license_renewal ON master_licenses;
          CREATE TRIGGER record_master_license_renewal
            AFTER UPDATE OF valid_till ON master_licenses FOR EACH ROW
            WHEN (NEW.valid_till > OLD.valid_till) EXECUTE FUNCTION record_master_license_renewal();
        `, { transaction });
            });
        }
    },
    {
        version: 148,
        description: 'Save the registered country for each outlet',
        up: async (db) => {
            await db.query('ALTER TABLE outlets ADD COLUMN IF NOT EXISTS country VARCHAR(100)');
        }
    },
    {
        version: 149,
        description: 'Track individual and organization partner onboarding',
        up: async (db) => {
            await db.transaction(async (transaction) => {
                await db.query(`
          ALTER TABLE master_resellers ADD COLUMN IF NOT EXISTS account_type VARCHAR(20)
            CHECK (account_type IN ('INDIVIDUAL', 'ORGANIZATION'));
          ALTER TABLE master_resellers ADD COLUMN IF NOT EXISTS country VARCHAR(100);
          CREATE TABLE IF NOT EXISTS master_partner_applications (
            id UUID PRIMARY KEY,
            email VARCHAR(150) UNIQUE NOT NULL,
            account_type VARCHAR(20) NOT NULL CHECK (account_type IN ('INDIVIDUAL', 'ORGANIZATION')),
            full_name VARCHAR(150) NOT NULL,
            organization_name VARCHAR(255),
            phone VARCHAR(30) NOT NULL,
            country VARCHAR(100) NOT NULL,
            status VARCHAR(30) NOT NULL DEFAULT 'PENDING_EMAIL' CHECK (status IN (
              'PENDING_EMAIL', 'PENDING_ACCESS_APPROVAL', 'KYC_REQUIRED', 'PENDING_KYC_APPROVAL',
              'ACTIVE_RESELLER', 'REJECTED'
            )),
            otp_hash TEXT,
            otp_expires_at TIMESTAMPTZ,
            otp_attempts SMALLINT NOT NULL DEFAULT 0 CHECK (otp_attempts BETWEEN 0 AND 5),
            password_hash TEXT,
            kyc_reference VARCHAR(100),
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            verified_at TIMESTAMPTZ,
            reviewed_by UUID REFERENCES master_staff_users(id) ON DELETE SET NULL,
            reviewed_at TIMESTAMPTZ
          );
        `, { transaction });
            });
        }
    },
    {
        version: 150,
        description: 'Track client-initiated partner transfer tickets',
        up: async (db) => {
            await db.query(`
        CREATE TABLE IF NOT EXISTS master_partner_transfers (
          id UUID PRIMARY KEY,
          tenant_id UUID NOT NULL REFERENCES master_tenants(id) ON DELETE CASCADE,
          current_reseller_id UUID NOT NULL REFERENCES master_resellers(id),
          requested_reseller_id UUID NOT NULL REFERENCES master_resellers(id),
          requested_by TEXT NOT NULL,
          reason TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'DECLINED')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          reviewed_at TIMESTAMPTZ,
          reviewed_by UUID REFERENCES master_staff_users(id),
          CHECK (current_reseller_id <> requested_reseller_id)
        );
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'master_partner_transfers_pending') THEN
            CREATE UNIQUE INDEX master_partner_transfers_pending
              ON master_partner_transfers (tenant_id) WHERE status = 'PENDING';
          END IF;
        END $$;
      `);
        }
    },
    {
        version: 151,
        description: 'Store claim email codes and review evidence',
        up: async (db) => {
            await db.query(`
        ALTER TABLE master_partner_claim_challenges ADD COLUMN IF NOT EXISTS recipient_email TEXT;
        ALTER TABLE master_partner_claim_challenges
          ADD COLUMN IF NOT EXISTS otp_hash TEXT,
          ADD COLUMN IF NOT EXISTS otp_expires_at TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5);
        CREATE TABLE IF NOT EXISTS master_partner_claim_proofs (
          claim_id UUID PRIMARY KEY REFERENCES master_partner_claims(id) ON DELETE CASCADE,
          proof_type TEXT NOT NULL CHECK (proof_type IN ('PAYMENT_PROOF', 'SIGNED_ONBOARDING_SLIP')),
          media_type TEXT NOT NULL CHECK (media_type IN ('application/pdf', 'image/png', 'image/jpeg')),
          content BYTEA NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 2097152),
          uploaded_by UUID NOT NULL REFERENCES master_staff_users(id),
          uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `);
        }
    },
    {
        version: 152,
        description: 'Store reseller client activation invitations',
        up: async (db) => {
            await db.query(`
        CREATE TABLE IF NOT EXISTS master_partner_client_invites (
          id UUID PRIMARY KEY,
          reseller_id UUID NOT NULL REFERENCES master_resellers(id),
          owner_email VARCHAR(150) NOT NULL,
          token_digest TEXT UNIQUE NOT NULL,
          created_by UUID NOT NULL REFERENCES master_staff_users(id),
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          expires_at TIMESTAMPTZ NOT NULL,
          consumed_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS master_partner_client_invites_reseller
          ON master_partner_client_invites(reseller_id, created_at DESC);
      `);
        }
    },
    {
        version: 153,
        description: 'Default Famalth client billing to Beta',
        up: async (db) => {
            await db.query(`
        CREATE TABLE IF NOT EXISTS master_billing_mode (
          singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
          released BOOLEAN NOT NULL DEFAULT FALSE,
          updated_by UUID,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        INSERT INTO master_billing_mode (singleton) VALUES (TRUE) ON CONFLICT DO NOTHING;
      `);
        }
    },
    {
        version: 154,
        description: 'Store organization partner Tax IDs',
        up: async (db) => {
            await db.query('ALTER TABLE master_partner_applications ADD COLUMN IF NOT EXISTS tax_id VARCHAR(100)');
        }
    },
    {
        version: 155,
        description: 'Preserve partner rejection dates after reopening',
        up: async (db) => {
            await db.query(`
        ALTER TABLE master_partner_applications ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
        UPDATE master_partner_applications SET rejected_at = reviewed_at
        WHERE status = 'REJECTED' AND rejected_at IS NULL;
      `);
        }
    },
    {
        version: 156,
        description: 'Repair placeholder tenant emails from primary outlet registration',
        up: async (db) => {
            await db.query(`
        UPDATE master_tenants AS tenant
        SET contact_email = trim(outlet.contact_email)
        FROM outlets AS outlet
        WHERE outlet.outlet_code = tenant.client_code
          AND (trim(tenant.contact_email) = '' OR lower(trim(tenant.contact_email)) LIKE '%@%.local'
               OR lower(trim(tenant.contact_email)) = 'admin@client.com')
          AND trim(outlet.contact_email) LIKE '%@%.%'
          AND lower(trim(outlet.contact_email)) NOT LIKE '%@%.local'
          AND lower(trim(outlet.contact_email)) <> 'admin@client.com';
      `);
        }
    },
    {
        version: 157,
        description: 'Store partner payout accounts and invoice settlements',
        up: async (db) => {
            await db.query(`
        CREATE TABLE IF NOT EXISTS master_partner_bank_accounts (
          id UUID PRIMARY KEY, reseller_id UUID NOT NULL REFERENCES master_resellers(id),
          bank_name TEXT NOT NULL, account_last_four TEXT NOT NULL, encrypted_details TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','REPLACED')),
          submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(), reviewed_at TIMESTAMPTZ,
          reviewed_by UUID REFERENCES master_staff_users(id)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS partner_bank_one_per_status
          ON master_partner_bank_accounts(reseller_id, status) WHERE status IN ('APPROVED','PENDING');
        CREATE TABLE IF NOT EXISTS master_partner_payouts (
          id UUID PRIMARY KEY, invoice_id UUID NOT NULL UNIQUE REFERENCES master_invoices(id),
          reseller_id UUID NOT NULL REFERENCES master_resellers(id),
          bank_account_id UUID NOT NULL REFERENCES master_partner_bank_accounts(id),
          client_code TEXT NOT NULL, billing_month TEXT NOT NULL,
          pre_tax_revenue NUMERIC(18,2) NOT NULL, commission_rate NUMERIC(5,2) NOT NULL,
          amount NUMERIC(18,2) NOT NULL, currency CHAR(3) NOT NULL,
          transfer_reference TEXT NOT NULL, paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          paid_by UUID NOT NULL REFERENCES master_staff_users(id)
        );
      `);
        }
    },
    {
        version: 158,
        description: 'Repair skipped partner, registration and billing migrations',
        up: async (db) => {
            // Older runners could advance the schema version after a migration failed.
            // These migrations can be reapplied safely and run in dependency order.
            for (const migration of exports.migrations) {
                if (migration.version >= 146 && migration.version <= 157) {
                    try {
                        await migration.up(db);
                    }
                    catch (err) {
                        const msg = String(err?.message || '');
                        if (err?.original?.code === '42501' || msg.includes('must be owner of table')) {
                            console.warn(`⚠️ Migration 158 skipped re-applying ${migration.version} (${msg})`);
                        }
                        else {
                            throw err;
                        }
                    }
                }
            }
        }
    },
    {
        version: 159,
        description: 'Provision tax compliance and Notes schema through migrations',
        up: async (db) => {
            await db.query(`
            CREATE TABLE IF NOT EXISTS tax_compliance_configs (
                id SERIAL PRIMARY KEY,
                outlet_id INTEGER NOT NULL,
                gstin VARCHAR(20),
                legal_name VARCHAR(150),
                trade_name VARCHAR(150),
                pan_number VARCHAR(15),
                gst_username VARCHAR(100),
                gsp_provider VARCHAR(50) DEFAULT 'SANDBOX',
                gsp_client_id VARCHAR(150),
                gsp_client_secret TEXT,
                eri_provider VARCHAR(50) DEFAULT 'STANDARD',
                eri_client_id VARCHAR(150),
                eri_client_secret TEXT,
                is_sandbox BOOLEAN DEFAULT TRUE,
                auto_sync_enabled BOOLEAN DEFAULT FALSE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS tax_filing_logs (
                id SERIAL PRIMARY KEY,
                outlet_id INTEGER NOT NULL,
                filing_type VARCHAR(30) NOT NULL,
                return_period VARCHAR(20) NOT NULL,
                financial_year VARCHAR(20),
                filing_mode VARCHAR(30) DEFAULT 'DIRECT_GSP_API',
                status VARCHAR(30) DEFAULT 'FILED',
                ack_number VARCHAR(100),
                filing_response JSONB,
                taxable_turnover NUMERIC(14,2) DEFAULT 0.00,
                total_tax_liability NUMERIC(14,2) DEFAULT 0.00,
                created_by INTEGER,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            ALTER TABLE user_notes
              ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now(),
              ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now(),
              ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMPTZ,
              ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMPTZ;
            UPDATE user_notes SET
              "createdAt" = COALESCE("createdAt", created_at, now()),
              "updatedAt" = COALESCE("updatedAt", updated_at, now())
            WHERE "createdAt" IS NULL OR "updatedAt" IS NULL;
            ALTER TABLE user_notes
              ALTER COLUMN "createdAt" SET DEFAULT now(),
              ALTER COLUMN "updatedAt" SET DEFAULT now();
      `);
        }
    },
    {
        version: 160,
        description: 'Scope sale_sources and payment_methods per outlet_id',
        up: async (db) => {
            await db.query(`
        ALTER TABLE sale_sources ADD COLUMN IF NOT EXISTS outlet_id INTEGER DEFAULT 1;
        UPDATE sale_sources SET outlet_id = 1 WHERE outlet_id IS NULL;
        ALTER TABLE sale_sources ALTER COLUMN outlet_id SET NOT NULL;
        ALTER TABLE sale_sources DROP CONSTRAINT IF EXISTS sale_sources_name_key;
        ALTER TABLE sale_sources DROP CONSTRAINT IF EXISTS sale_sources_name_unique;
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sale_sources_outlet_name_unique') THEN
            ALTER TABLE sale_sources ADD CONSTRAINT sale_sources_outlet_name_unique UNIQUE (outlet_id, name);
          END IF;
        END $$;

        ALTER TABLE payment_methods ADD COLUMN IF NOT EXISTS outlet_id INTEGER DEFAULT 1;
        UPDATE payment_methods SET outlet_id = 1 WHERE outlet_id IS NULL;
        ALTER TABLE payment_methods ALTER COLUMN outlet_id SET NOT NULL;
        ALTER TABLE payment_methods DROP CONSTRAINT IF EXISTS payment_methods_name_key;
        ALTER TABLE payment_methods DROP CONSTRAINT IF EXISTS payment_methods_name_unique;
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_methods_outlet_name_unique') THEN
            ALTER TABLE payment_methods ADD CONSTRAINT payment_methods_outlet_name_unique UNIQUE (outlet_id, name);
          END IF;
        END $$;
      `);
        }
    },
    {
        version: 161,
        description: 'Add share_contact_info to system_settings and clean orphaned stock transfer rows',
        up: async (db) => {
            await db.query(`
        ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS share_contact_info BOOLEAN DEFAULT TRUE;
        DELETE FROM stock_transfer_items WHERE transfer_id NOT IN (SELECT id FROM stock_transfer_headers);
        DELETE FROM stock_transfer_headers h WHERE NOT EXISTS (SELECT 1 FROM stock_transfer_items i WHERE i.transfer_id = h.id);
      `);
        }
    },
    {
        version: 162,
        description: 'Add tax_id to master_resellers and create master_partner_profile_requests table',
        up: async (db) => {
            await db.query(`
        ALTER TABLE master_resellers ADD COLUMN IF NOT EXISTS tax_id VARCHAR(100);
        CREATE TABLE IF NOT EXISTS master_partner_profile_requests (
          id UUID PRIMARY KEY,
          reseller_id UUID NOT NULL REFERENCES master_resellers(id) ON DELETE CASCADE,
          company_name VARCHAR(255),
          contact_name VARCHAR(150),
          phone VARCHAR(50),
          country VARCHAR(100),
          tax_id VARCHAR(100),
          account_type VARCHAR(30),
          status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
          notes TEXT,
          reviewed_by UUID,
          reviewed_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `);
        }
    },
    {
        version: 163,
        description: 'Add address to master_resellers and master_partner_profile_requests and create master_partner_profile_documents table',
        up: async (db) => {
            await db.query(`
        ALTER TABLE master_resellers ADD COLUMN IF NOT EXISTS address TEXT;
        ALTER TABLE master_partner_profile_requests ADD COLUMN IF NOT EXISTS address TEXT;
        CREATE TABLE IF NOT EXISTS master_partner_profile_documents (
          id UUID PRIMARY KEY,
          reseller_id UUID NOT NULL REFERENCES master_resellers(id) ON DELETE CASCADE,
          profile_request_id UUID REFERENCES master_partner_profile_requests(id) ON DELETE SET NULL,
          document_type VARCHAR(60) NOT NULL DEFAULT 'TAX_ID_PROOF',
          file_name VARCHAR(255) NOT NULL,
          mime_type VARCHAR(100) NOT NULL,
          file_size INT NOT NULL,
          content_bytes BYTEA NOT NULL,
          verification_status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
          verified_at TIMESTAMPTZ,
          expires_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS idx_partner_profile_docs_reseller ON master_partner_profile_documents(reseller_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_partner_profile_docs_expires ON master_partner_profile_documents(expires_at) WHERE expires_at IS NOT NULL;
      `);
        }
    },
    {
        version: 164,
        description: 'Create master_partner_commission_requests table for higher revenue share requests',
        up: async (db) => {
            await db.query(`
        CREATE TABLE IF NOT EXISTS master_partner_commission_requests (
          id UUID PRIMARY KEY,
          reseller_id UUID NOT NULL REFERENCES master_resellers(id) ON DELETE CASCADE,
          current_rate NUMERIC(5,2) NOT NULL,
          requested_rate NUMERIC(5,2) NOT NULL,
          approved_rate NUMERIC(5,2),
          reason TEXT,
          admin_note TEXT,
          status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
          reviewed_by UUID,
          reviewed_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS idx_partner_commission_req_reseller ON master_partner_commission_requests(reseller_id, created_at DESC);
      `);
        }
    },
    {
        version: 165,
        description: 'Add address column to master_partner_applications',
        up: async (db) => {
            try {
                await db.query(`
          ALTER TABLE master_partner_applications ADD COLUMN IF NOT EXISTS address TEXT;
        `);
            }
            catch (err) {
                const msg = String(err?.message || '');
                if (err?.original?.code === '42501' || msg.includes('must be owner of table')) {
                    console.warn(`⚠️ Migration 165 skipped altering master_partner_applications (${msg})`);
                }
                else {
                    throw err;
                }
            }
        }
    },
    {
        version: 166,
        description: 'Ensure outlets.is_distributor and system_settings.share_contact_info columns exist',
        up: async (db) => {
            try {
                await db.query(`
          ALTER TABLE outlets ADD COLUMN IF NOT EXISTS is_distributor BOOLEAN DEFAULT FALSE;
          ALTER TABLE system_settings ADD COLUMN IF NOT EXISTS share_contact_info BOOLEAN DEFAULT TRUE;
        `);
            }
            catch (err) {
                const msg = String(err?.message || '');
                if (err?.original?.code === '42501' || msg.includes('must be owner of table')) {
                    console.warn(`⚠️ Migration 166 skipped altering outlets/system_settings (${msg})`);
                }
                else {
                    throw err;
                }
            }
        }
    },
    {
        version: 167,
        description: 'Snapshot the transaction currency on new sales',
        up: async (db) => {
            await db.query(`
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS currency_code VARCHAR(3);

        CREATE OR REPLACE FUNCTION snapshot_sale_currency() RETURNS trigger AS $$
        DECLARE
          registered_country TEXT;
          registered_country_name TEXT;
          billing_country_setting TEXT;
          configured_currency TEXT;
        BEGIN
          IF NEW.currency_code IS NOT NULL THEN RETURN NEW; END IF;

          SELECT UPPER(TRIM(o.country)), TRIM(o.country), UPPER(TRIM(s.billing_country)),
                 UPPER(TRIM(s.base_currency_code))
          INTO registered_country, registered_country_name, billing_country_setting, configured_currency
          FROM outlets o
          LEFT JOIN system_settings s ON s.outlet_id = o.id
          WHERE o.id = NEW.outlet_id;

          IF COALESCE(registered_country, '') NOT IN ('IN','IND','INDIA') THEN
            IF NULLIF(TRIM(NEW.billing_country), '') IS NULL OR
               UPPER(TRIM(NEW.billing_country)) IN ('IN','IND','INDIA') THEN
              NEW.billing_country := COALESCE(NULLIF(registered_country_name, ''), '');
            END IF;
            IF UPPER(COALESCE(NEW.billing_tax_mode, '')) ~ '(CGST|SGST|IGST|INTER.?STATE)' THEN
              NEW.billing_tax_mode := 'EXCLUSIVE';
            END IF;
          END IF;

          IF configured_currency ~ '^[A-Z]{3}$' AND configured_currency <> 'XXX'
              AND (registered_country IS NULL OR registered_country = '' OR
                   registered_country IN ('IN','IND','INDIA') OR
                   billing_country_setting NOT IN ('','IN','IND','INDIA'))
          THEN
            NEW.currency_code := configured_currency;
          ELSE
            NEW.currency_code := CASE
              WHEN registered_country IN ('US','USA','UNITED STATES','UNITED STATES OF AMERICA') THEN 'USD'
              WHEN registered_country IN ('CN','CHINA','PRC') THEN 'CNY'
              WHEN registered_country IN ('DE','GERMANY','FR','FRANCE','IT','ITALY') THEN 'EUR'
              WHEN registered_country IN ('JP','JAPAN') THEN 'JPY'
              WHEN registered_country IN ('GB','UK','UNITED KINGDOM') THEN 'GBP'
              WHEN registered_country IN ('IN','IND','INDIA') THEN 'INR'
              WHEN registered_country IN ('RU','RUSSIA','RUSSIAN FEDERATION') THEN 'RUB'
              WHEN registered_country IN ('CA','CANADA') THEN 'CAD'
              WHEN registered_country IN ('KE','KENYA') THEN 'KES'
              WHEN registered_country IN ('AE','UAE','UNITED ARAB EMIRATES') THEN 'AED'
              WHEN registered_country IN ('AU','AUSTRALIA') THEN 'AUD'
              ELSE NULL
            END;
          END IF;
          RETURN NEW;
        END
        $$ LANGUAGE plpgsql;

        DROP TRIGGER IF EXISTS snapshot_sale_currency ON sales_headers;
        CREATE TRIGGER snapshot_sale_currency BEFORE INSERT ON sales_headers
          FOR EACH ROW EXECUTE FUNCTION snapshot_sale_currency();
      `);
        }
    },
    {
        version: 168,
        description: 'Correct GST filing history recorded by the legacy simulator',
        up: async (db) => {
            await db.query(`
        ALTER TABLE tax_filing_logs ALTER COLUMN status SET DEFAULT 'PENDING';

        UPDATE tax_filing_logs
        SET status = 'SIMULATED'
        WHERE filing_type = 'GSTR1'
          AND filing_mode = 'DIRECT_GSP_API'
          AND status = 'FILED'
          AND ack_number ~ '^GSTN-ACK-[0-9A-Z]+-[0-9]{4}$';
      `);
        }
    },
    {
        version: 169,
        description: 'Store outlet tax rules and transaction tax snapshots',
        up: async (db) => {
            await db.query(`
        ALTER TABLE outlets ADD COLUMN IF NOT EXISTS local_tax_settings JSONB;
        ALTER TABLE sales_headers ADD COLUMN IF NOT EXISTS local_tax_snapshot JSONB;
        ALTER TABLE sales_credit_notes ADD COLUMN IF NOT EXISTS local_tax_snapshot JSONB;

        CREATE OR REPLACE FUNCTION require_local_sale_tax_snapshot() RETURNS trigger AS $$
        BEGIN
          IF NEW.status NOT IN ('COMPLETED', 'RETURNED')
             OR NEW.local_tax_snapshot IS NOT NULL THEN RETURN NEW; END IF;
          IF TG_OP = 'UPDATE' AND OLD.status IN ('COMPLETED', 'RETURNED') THEN RETURN NEW; END IF;
          IF EXISTS (SELECT 1 FROM outlets WHERE id = NEW.outlet_id
                     AND local_tax_settings->'enabled' = 'true'::jsonb) THEN
            RAISE EXCEPTION 'Finalize this sale through a checkout that validates the outlet tax rules.';
          END IF;
          RETURN NEW;
        END
        $$ LANGUAGE plpgsql;
        DROP TRIGGER IF EXISTS require_local_sale_tax_snapshot ON sales_headers;
        CREATE TRIGGER require_local_sale_tax_snapshot BEFORE INSERT OR UPDATE OF status ON sales_headers
          FOR EACH ROW EXECUTE FUNCTION require_local_sale_tax_snapshot();

        CREATE OR REPLACE FUNCTION copy_return_tax_snapshot() RETURNS trigger AS $$
        BEGIN
          SELECT local_tax_snapshot INTO NEW.local_tax_snapshot
          FROM sales_headers WHERE id = NEW.sale_id AND outlet_id = NEW.outlet_id;
          RETURN NEW;
        END
        $$ LANGUAGE plpgsql;
        DROP TRIGGER IF EXISTS copy_return_tax_snapshot ON sales_credit_notes;
        CREATE TRIGGER copy_return_tax_snapshot BEFORE INSERT ON sales_credit_notes
          FOR EACH ROW EXECUTE FUNCTION copy_return_tax_snapshot();
      `);
        }
    },
    {
        version: 170,
        description: 'Remove legacy global uniqueness from outlet sale sources and payment methods',
        up: async (db) => {
            await db.query(`
        DO $$
        DECLARE legacy RECORD;
        BEGIN
          FOR legacy IN
            SELECT ns.nspname AS schema_name, tbl.relname AS table_name, idx.relname AS index_name, con.conname
            FROM pg_index i
            JOIN pg_class tbl ON tbl.oid = i.indrelid
            JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
            JOIN pg_class idx ON idx.oid = i.indexrelid
            JOIN pg_attribute a ON a.attrelid = tbl.oid AND a.attnum = i.indkey[0]
            LEFT JOIN pg_constraint con ON con.conindid = i.indexrelid
              AND con.conrelid = tbl.oid AND con.contype = 'u'
            WHERE ns.nspname = current_schema()
              AND tbl.relname IN ('sale_sources', 'payment_methods')
              AND i.indisunique AND NOT i.indisprimary AND i.indnkeyatts = 1
              AND a.attname = 'name' AND i.indpred IS NULL
          LOOP
            IF legacy.conname IS NOT NULL THEN
              EXECUTE format('ALTER TABLE %I.%I DROP CONSTRAINT %I',
                legacy.schema_name, legacy.table_name, legacy.conname);
            ELSE
              EXECUTE format('DROP INDEX %I.%I', legacy.schema_name, legacy.index_name);
            END IF;
          END LOOP;
        END $$;
      `);
        }
    },
    {
        version: 171,
        description: 'Persist one-time email challenges for linked outlet sign-in',
        up: async (db) => {
            await db.query(`
        CREATE TABLE IF NOT EXISTS outlet_switch_otps (
          source_outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          source_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          target_outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          session_hash VARCHAR(64) NOT NULL,
          email VARCHAR(254) NOT NULL,
          nonce UUID NOT NULL UNIQUE,
          code_hash VARCHAR(60) NOT NULL,
          requested_at TIMESTAMPTZ NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL,
          attempts_left SMALLINT NOT NULL CHECK (attempts_left BETWEEN 0 AND 5),
          delivered_at TIMESTAMPTZ,
          used_at TIMESTAMPTZ,
          PRIMARY KEY (source_outlet_id, source_user_id, target_outlet_id)
        );
      `);
        }
    },
    {
        version: 172,
        description: 'Repair timestamps for existing outlet sale sources and payment methods',
        up: async (db) => {
            await db.query(`
        ALTER TABLE sale_sources
          ADD COLUMN IF NOT EXISTS created_at TIMESTAMP,
          ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP,
          ALTER COLUMN created_at SET DEFAULT CURRENT_TIMESTAMP,
          ALTER COLUMN updated_at SET DEFAULT CURRENT_TIMESTAMP;
        ALTER TABLE payment_methods
          ADD COLUMN IF NOT EXISTS created_at TIMESTAMP,
          ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP,
          ALTER COLUMN created_at SET DEFAULT CURRENT_TIMESTAMP,
          ALTER COLUMN updated_at SET DEFAULT CURRENT_TIMESTAMP;

        UPDATE sale_sources SET created_at = COALESCE(created_at, updated_at, CURRENT_TIMESTAMP),
          updated_at = COALESCE(updated_at, created_at, CURRENT_TIMESTAMP)
        WHERE created_at IS NULL OR updated_at IS NULL;
        UPDATE payment_methods SET created_at = COALESCE(created_at, updated_at, CURRENT_TIMESTAMP),
          updated_at = COALESCE(updated_at, created_at, CURRENT_TIMESTAMP)
        WHERE created_at IS NULL OR updated_at IS NULL;

        ALTER TABLE sale_sources ALTER COLUMN created_at SET NOT NULL, ALTER COLUMN updated_at SET NOT NULL;
        ALTER TABLE payment_methods ALTER COLUMN created_at SET NOT NULL, ALTER COLUMN updated_at SET NOT NULL;
      `);
        }
    },
    {
        version: 173,
        description: 'Track the receiving batch selected for a sale line',
        up: async (db) => {
            await db.query(`
        ALTER TABLE sales_items ADD COLUMN IF NOT EXISTS grn_item_id INTEGER
            REFERENCES goods_receipt_items(id) ON DELETE SET NULL;
        CREATE INDEX IF NOT EXISTS idx_sales_items_grn_item
            ON sales_items(grn_item_id) WHERE grn_item_id IS NOT NULL;
      `);
        }
    },
    {
        version: 174,
        description: 'Align stock ledger identifier lengths with the property model',
        up: async (db) => {
            await db.query(`
        ALTER TABLE stock_ledger
          ALTER COLUMN item_code TYPE VARCHAR(255),
          ALTER COLUMN txn_type TYPE VARCHAR(255),
          ALTER COLUMN ref_no TYPE VARCHAR(255);
      `);
        }
    },
    {
        version: 175,
        description: 'Preserve stock transfers with an unresolved destination link during outlet migration',
        up: async (db) => {
            await db.query(`
        CREATE TABLE IF NOT EXISTS deferred_migration_stock_transfers (
          outlet_id INTEGER NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
          transfer_no VARCHAR(50) NOT NULL,
          peer_outlet_code VARCHAR(64),
          header JSONB NOT NULL,
          items JSONB NOT NULL,
          captured_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (outlet_id, transfer_no)
        );
      `);
        }
    }
];
exports.default = exports.migrations;
