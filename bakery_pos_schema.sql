-- =====================================================================
-- BAKERY / STORE POS, INVENTORY, PEDDLING & MULTI-BRANCH SYSTEM
-- Full MySQL Database Schema
-- =====================================================================
-- Engine/charset defaults
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE DATABASE IF NOT EXISTS bakery_pos_db CHARACTER SET utf8mb4;
USE bakery_pos_db;

-- =====================================================================
-- 1. BRANCHES (referenced by nearly everything, so defined first)
-- =====================================================================
CREATE TABLE branches (
    branch_id       INT PRIMARY KEY AUTO_INCREMENT,
    branch_name     VARCHAR(100) NOT NULL,
    address         VARCHAR(255),
    contact_number  VARCHAR(50),
    is_main_branch  BOOLEAN DEFAULT FALSE,
    is_active       BOOLEAN DEFAULT TRUE,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- =====================================================================
-- 2. USER MANAGEMENT (login/logout, roles, RBAC)
-- =====================================================================
CREATE TABLE roles (
    role_id     INT PRIMARY KEY AUTO_INCREMENT,
    role_name   VARCHAR(50) NOT NULL UNIQUE  -- Admin, Owner, Cashier, Product Encoder, Baker
);

CREATE TABLE permissions (
    permission_id   INT PRIMARY KEY AUTO_INCREMENT,
    permission_key  VARCHAR(100) NOT NULL UNIQUE, -- e.g. 'pos.sell', 'inventory.edit', 'reports.view'
    description     VARCHAR(255)
);

CREATE TABLE role_permissions (
    role_id         INT NOT NULL,
    permission_id   INT NOT NULL,
    PRIMARY KEY (role_id, permission_id),
    FOREIGN KEY (role_id) REFERENCES roles(role_id) ON DELETE CASCADE,
    FOREIGN KEY (permission_id) REFERENCES permissions(permission_id) ON DELETE CASCADE
);

CREATE TABLE users (
    user_id         INT PRIMARY KEY AUTO_INCREMENT,
    username        VARCHAR(50) NOT NULL UNIQUE,
    password_hash   VARCHAR(255) NOT NULL,
    full_name       VARCHAR(150) NOT NULL,
    role_id         INT NOT NULL,
    branch_id       INT,                     -- home branch (NULL for Admin/Owner who see all)
    is_active       BOOLEAN DEFAULT TRUE,
    last_login_at   DATETIME,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (role_id) REFERENCES roles(role_id),
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id)
);

CREATE TABLE user_sessions (
    session_id      INT PRIMARY KEY AUTO_INCREMENT,
    user_id         INT NOT NULL,
    login_at        DATETIME DEFAULT CURRENT_TIMESTAMP,
    logout_at       DATETIME,
    ip_address      VARCHAR(45),
    FOREIGN KEY (user_id) REFERENCES users(user_id)
);

-- =====================================================================
-- 3. PRODUCT MANAGEMENT (categories, units, products)
-- =====================================================================
CREATE TABLE categories (
    category_id     INT PRIMARY KEY AUTO_INCREMENT,
    category_name   VARCHAR(100) NOT NULL UNIQUE -- Bakery, Grocery, Frozen, Ingredients, Beverages, Water Supplies
);

CREATE TABLE units (
    unit_id     INT PRIMARY KEY AUTO_INCREMENT,
    unit_name   VARCHAR(50) NOT NULL UNIQUE -- piece, pack, kg, case, gram, jug
);

CREATE TABLE products (
    product_id      INT PRIMARY KEY AUTO_INCREMENT,
    product_name    VARCHAR(150) NOT NULL,
    category_id     INT NOT NULL,
    barcode         VARCHAR(100) UNIQUE,
    base_unit_id    INT NOT NULL,           -- smallest tracked unit (inventory is stored in this unit)
    is_ingredient   BOOLEAN DEFAULT FALSE,  -- true for flour, sugar, yeast, etc.
    is_produced     BOOLEAN DEFAULT FALSE,  -- true for bread items made via production
    is_jug_product  BOOLEAN DEFAULT FALSE,  -- true for brand-new water jugs sold as inventory
    cost_price      DECIMAL(12,2) DEFAULT 0,
    selling_price   DECIMAL(12,2) DEFAULT 0,
    is_active       BOOLEAN DEFAULT TRUE,
    created_by      INT,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (category_id) REFERENCES categories(category_id),
    FOREIGN KEY (base_unit_id) REFERENCES units(unit_id),
    FOREIGN KEY (created_by) REFERENCES users(user_id)
);

-- Alternate selling units per product (e.g. sold by piece, pack of 6, or case of 24)
CREATE TABLE product_units (
    product_unit_id     INT PRIMARY KEY AUTO_INCREMENT,
    product_id          INT NOT NULL,
    unit_id             INT NOT NULL,
    conversion_to_base  DECIMAL(12,4) NOT NULL, -- e.g. 1 pack = 6 base units
    selling_price       DECIMAL(12,2) NOT NULL,
    is_default_sale_unit BOOLEAN DEFAULT FALSE,
    FOREIGN KEY (product_id) REFERENCES products(product_id) ON DELETE CASCADE,
    FOREIGN KEY (unit_id) REFERENCES units(unit_id),
    UNIQUE KEY uq_product_unit (product_id, unit_id)
);

-- =====================================================================
-- 4. INVENTORY MANAGEMENT
-- =====================================================================
CREATE TABLE inventory (
    inventory_id    INT PRIMARY KEY AUTO_INCREMENT,
    product_id      INT NOT NULL,
    branch_id       INT NOT NULL,
    quantity_on_hand DECIMAL(14,4) NOT NULL DEFAULT 0, -- stored in base_unit
    reorder_level   DECIMAL(14,4) DEFAULT 0,
    updated_at      DATETIME ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_product_branch (product_id, branch_id),
    FOREIGN KEY (product_id) REFERENCES products(product_id),
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id)
);

-- Ledger of every stock change, whatever the source (sale, production, issuance, transfer, adjustment)
CREATE TABLE stock_movements (
    movement_id     BIGINT PRIMARY KEY AUTO_INCREMENT,
    product_id      INT NOT NULL,
    branch_id       INT NOT NULL,
    movement_type   ENUM('sale','production_in','production_out','issuance_out',
                          'transfer_in','transfer_out','adjustment_in','adjustment_out',
                          'peddling_out','peddling_return') NOT NULL,
    quantity        DECIMAL(14,4) NOT NULL, -- always positive; direction implied by movement_type
    reference_type  VARCHAR(50),   -- e.g. 'sale', 'production_batch', 'issuance', 'stock_transfer'
    reference_id    BIGINT,
    balance_after   DECIMAL(14,4), -- optional snapshot for auditing
    created_by      INT,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (product_id) REFERENCES products(product_id),
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
    FOREIGN KEY (created_by) REFERENCES users(user_id)
);

-- =====================================================================
-- 5. BREAD PRODUCTION (ingredient tracking, recipes, cost per bread)
-- =====================================================================
CREATE TABLE recipes (
    recipe_id       INT PRIMARY KEY AUTO_INCREMENT,
    product_id      INT NOT NULL,       -- the bread product being produced
    recipe_name     VARCHAR(150),
    yield_quantity  DECIMAL(12,4) NOT NULL, -- how many base units one batch produces
    is_active       BOOLEAN DEFAULT TRUE,
    FOREIGN KEY (product_id) REFERENCES products(product_id)
);

CREATE TABLE recipe_ingredients (
    recipe_ingredient_id INT PRIMARY KEY AUTO_INCREMENT,
    recipe_id       INT NOT NULL,
    ingredient_id   INT NOT NULL,        -- FK to products where is_ingredient = true
    grams_required  DECIMAL(12,4) NOT NULL, -- standard quantity per batch (in ingredient's base unit)
    FOREIGN KEY (recipe_id) REFERENCES recipes(recipe_id) ON DELETE CASCADE,
    FOREIGN KEY (ingredient_id) REFERENCES products(product_id)
);

CREATE TABLE production_batches (
    batch_id            BIGINT PRIMARY KEY AUTO_INCREMENT,
    recipe_id           INT NOT NULL,
    branch_id           INT NOT NULL,
    baker_id            INT NOT NULL,
    production_date     DATETIME DEFAULT CURRENT_TIMESTAMP,
    quantity_produced    DECIMAL(12,4) NOT NULL,
    total_ingredient_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
    cost_per_unit        DECIMAL(12,4) GENERATED ALWAYS AS
                           (CASE WHEN quantity_produced > 0
                                 THEN total_ingredient_cost / quantity_produced ELSE 0 END) STORED,
    notes                VARCHAR(255),
    FOREIGN KEY (recipe_id) REFERENCES recipes(recipe_id),
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
    FOREIGN KEY (baker_id) REFERENCES users(user_id)
);

-- Actual grams used per ingredient for this specific batch (baker's real input, may differ from recipe standard)
CREATE TABLE production_batch_ingredients (
    batch_ingredient_id INT PRIMARY KEY AUTO_INCREMENT,
    batch_id        BIGINT NOT NULL,
    ingredient_id   INT NOT NULL,
    grams_used      DECIMAL(12,4) NOT NULL,
    unit_cost       DECIMAL(12,4) NOT NULL,   -- ingredient cost per gram/unit at time of production
    total_cost      DECIMAL(12,2) GENERATED ALWAYS AS (grams_used * unit_cost) STORED,
    FOREIGN KEY (batch_id) REFERENCES production_batches(batch_id) ON DELETE CASCADE,
    FOREIGN KEY (ingredient_id) REFERENCES products(product_id)
);

-- =====================================================================
-- 6. CUSTOMERS (used by pay-later, jug borrowing, services)
-- =====================================================================
CREATE TABLE customers (
    customer_id     INT PRIMARY KEY AUTO_INCREMENT,
    full_name       VARCHAR(150) NOT NULL,
    contact_number  VARCHAR(50),
    address         VARCHAR(255),
    credit_limit    DECIMAL(12,2) DEFAULT 0,
    is_active       BOOLEAN DEFAULT TRUE,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- =====================================================================
-- 7. POS SALES
-- =====================================================================
CREATE TABLE sales (
    sale_id         BIGINT PRIMARY KEY AUTO_INCREMENT,
    branch_id       INT NOT NULL,
    cashier_id      INT NOT NULL,
    customer_id     INT,                 -- nullable, required if payment_method = pay_later
    sale_date       DATETIME DEFAULT CURRENT_TIMESTAMP,
    subtotal        DECIMAL(12,2) NOT NULL DEFAULT 0,
    discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
    total_amount    DECIMAL(12,2) NOT NULL DEFAULT 0,
    amount_paid     DECIMAL(12,2) NOT NULL DEFAULT 0,
    change_amount   DECIMAL(12,2) NOT NULL DEFAULT 0,
    payment_method  ENUM('cash','gcash','card','pay_later') NOT NULL,
    status          ENUM('completed','voided','refunded') DEFAULT 'completed',
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
    FOREIGN KEY (cashier_id) REFERENCES users(user_id),
    FOREIGN KEY (customer_id) REFERENCES customers(customer_id)
);

CREATE TABLE sale_items (
    sale_item_id    BIGINT PRIMARY KEY AUTO_INCREMENT,
    sale_id         BIGINT NOT NULL,
    product_id      INT NOT NULL,
    unit_id         INT NOT NULL,        -- unit the item was sold in (piece/pack/kg/case)
    quantity        DECIMAL(12,4) NOT NULL,
    unit_price      DECIMAL(12,2) NOT NULL,
    line_total      DECIMAL(12,2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
    FOREIGN KEY (sale_id) REFERENCES sales(sale_id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(product_id),
    FOREIGN KEY (unit_id) REFERENCES units(unit_id)
);

CREATE TABLE receipts (
    receipt_id      BIGINT PRIMARY KEY AUTO_INCREMENT,
    sale_id         BIGINT NOT NULL UNIQUE,
    receipt_number  VARCHAR(50) NOT NULL UNIQUE,
    printed_count   INT DEFAULT 1,
    last_printed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (sale_id) REFERENCES sales(sale_id)
);

-- =====================================================================
-- 8. PEDDLING MODULE
-- =====================================================================
CREATE TABLE peddlers (
    peddler_id      INT PRIMARY KEY AUTO_INCREMENT,
    full_name       VARCHAR(150) NOT NULL,
    contact_number  VARCHAR(50),
    peddling_type   ENUM('bread','coke','water','multi') DEFAULT 'multi',
    share_percentage DECIMAL(5,2) DEFAULT 0, -- applies to bread peddling
    is_active       BOOLEAN DEFAULT TRUE
);

-- Bread peddling (with peddler share)
CREATE TABLE bread_peddling (
    peddling_id     BIGINT PRIMARY KEY AUTO_INCREMENT,
    branch_id       INT NOT NULL,
    peddler_id      INT NOT NULL,
    product_id      INT NOT NULL,        -- which bread product
    peddling_date   DATE NOT NULL,
    released_qty    DECIMAL(12,4) NOT NULL,
    returned_qty    DECIMAL(12,4) NOT NULL DEFAULT 0,
    sold_qty        DECIMAL(12,4) GENERATED ALWAYS AS (released_qty - returned_qty) STORED,
    unit_price      DECIMAL(12,2) NOT NULL,
    sales_amount    DECIMAL(12,2) GENERATED ALWAYS AS ((released_qty - returned_qty) * unit_price) STORED,
    expenses        DECIMAL(12,2) NOT NULL DEFAULT 0,
    net_amount      DECIMAL(12,2) GENERATED ALWAYS AS
                       (((released_qty - returned_qty) * unit_price) - expenses) STORED,
    peddler_share_amount DECIMAL(12,2) NOT NULL DEFAULT 0,  -- computed in app layer from share_percentage
    business_income DECIMAL(12,2) NOT NULL DEFAULT 0,       -- net_amount - peddler_share_amount
    status          ENUM('open','settled') DEFAULT 'open',
    recorded_by     INT,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
    FOREIGN KEY (peddler_id) REFERENCES peddlers(peddler_id),
    FOREIGN KEY (product_id) REFERENCES products(product_id),
    FOREIGN KEY (recorded_by) REFERENCES users(user_id)
);

-- Coke peddling (no share, but tracks unpaid)
CREATE TABLE coke_peddling (
    peddling_id     BIGINT PRIMARY KEY AUTO_INCREMENT,
    branch_id       INT NOT NULL,
    peddler_id      INT NOT NULL,
    product_id      INT NOT NULL,
    peddling_date   DATE NOT NULL,
    released_qty    DECIMAL(12,4) NOT NULL,
    returned_qty    DECIMAL(12,4) NOT NULL DEFAULT 0,
    unpaid_qty      DECIMAL(12,4) NOT NULL DEFAULT 0,
    unit_price      DECIMAL(12,2) NOT NULL,
    sold_qty        DECIMAL(12,4) GENERATED ALWAYS AS (released_qty - returned_qty) STORED,
    sales_amount    DECIMAL(12,2) GENERATED ALWAYS AS ((released_qty - returned_qty) * unit_price) STORED,
    expenses        DECIMAL(12,2) NOT NULL DEFAULT 0,
    profit          DECIMAL(12,2) GENERATED ALWAYS AS
                       (((released_qty - returned_qty) * unit_price) - expenses) STORED,
    status          ENUM('open','settled') DEFAULT 'open',
    recorded_by     INT,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
    FOREIGN KEY (peddler_id) REFERENCES peddlers(peddler_id),
    FOREIGN KEY (product_id) REFERENCES products(product_id),
    FOREIGN KEY (recorded_by) REFERENCES users(user_id)
);

-- Water (jug) sales - simple daily tally
CREATE TABLE water_sales (
    water_sale_id   BIGINT PRIMARY KEY AUTO_INCREMENT,
    branch_id       INT NOT NULL,
    sale_date       DATE NOT NULL,
    jugs_sold       DECIMAL(12,4) NOT NULL,
    total_amount    DECIMAL(12,2) NOT NULL,
    unpaid_amount   DECIMAL(12,2) NOT NULL DEFAULT 0,
    recorded_by     INT,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
    FOREIGN KEY (recorded_by) REFERENCES users(user_id)
);

-- =====================================================================
-- 9. WATER SYSTEM (borrowed jug tracking, separate from jug product sales)
-- =====================================================================
CREATE TABLE jug_transactions (
    jug_txn_id      BIGINT PRIMARY KEY AUTO_INCREMENT,
    branch_id       INT NOT NULL,
    customer_id     INT,                  -- who borrowed/returned, nullable for anonymous
    txn_type        ENUM('borrow_out','return_in') NOT NULL,
    jug_qty         INT NOT NULL,
    txn_date        DATETIME DEFAULT CURRENT_TIMESTAMP,
    notes           VARCHAR(255),
    recorded_by     INT,
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
    FOREIGN KEY (customer_id) REFERENCES customers(customer_id),
    FOREIGN KEY (recorded_by) REFERENCES users(user_id)
);
-- Borrowed-and-unreturned balance per branch/customer is computed as:
-- SUM(borrow_out) - SUM(return_in) grouped by branch_id (and customer_id if tracked per-customer)
-- Brand-new jugs sold outright are just a normal product row in `products`/`inventory` (is_jug_product = TRUE)

-- =====================================================================
-- 10. PAY LATER (CREDIT SYSTEM)
-- =====================================================================
CREATE TABLE credit_transactions (
    credit_txn_id   BIGINT PRIMARY KEY AUTO_INCREMENT,
    customer_id     INT NOT NULL,
    branch_id       INT NOT NULL,
    sale_id         BIGINT,               -- linked sale if the charge originated from POS
    txn_type        ENUM('charge','payment') NOT NULL,
    amount          DECIMAL(12,2) NOT NULL,
    txn_date        DATETIME DEFAULT CURRENT_TIMESTAMP,
    due_date        DATE,
    status          ENUM('pending','partially_paid','paid','overdue') DEFAULT 'pending',
    recorded_by     INT,
    notes           VARCHAR(255),
    FOREIGN KEY (customer_id) REFERENCES customers(customer_id),
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
    FOREIGN KEY (sale_id) REFERENCES sales(sale_id),
    FOREIGN KEY (recorded_by) REFERENCES users(user_id)
);
-- Customer running balance = SUM(charge) - SUM(payment) grouped by customer_id
-- Overdue = status derived from due_date < CURRENT_DATE AND balance > 0 (app/report logic or a scheduled job)

-- =====================================================================
-- 11. SERVICES (electric bill, GCash cash-in/out, card cash-out)
-- =====================================================================
CREATE TABLE service_transactions (
    service_txn_id  BIGINT PRIMARY KEY AUTO_INCREMENT,
    branch_id       INT NOT NULL,
    service_type    ENUM('electric_bill','gcash_cash_in','gcash_cash_out','card_cash_out') NOT NULL,
    customer_name   VARCHAR(150),
    base_amount     DECIMAL(12,2) NOT NULL,
    charge_fee      DECIMAL(12,2) NOT NULL DEFAULT 0,
    total_amount    DECIMAL(12,2) GENERATED ALWAYS AS (base_amount + charge_fee) STORED,
    txn_date        DATETIME DEFAULT CURRENT_TIMESTAMP,
    recorded_by     INT,
    notes           VARCHAR(255),
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
    FOREIGN KEY (recorded_by) REFERENCES users(user_id)
);

-- =====================================================================
-- 12. EXPENSES MANAGEMENT
-- =====================================================================
CREATE TABLE expense_categories (
    expense_category_id INT PRIMARY KEY AUTO_INCREMENT,
    category_name       VARCHAR(100) NOT NULL UNIQUE -- inventory, fuel, utilities, maintenance, etc.
);

CREATE TABLE expenses (
    expense_id      BIGINT PRIMARY KEY AUTO_INCREMENT,
    branch_id       INT NOT NULL,
    expense_category_id INT NOT NULL,
    amount          DECIMAL(12,2) NOT NULL,
    description     VARCHAR(255),
    expense_date    DATE NOT NULL,
    recorded_by     INT,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
    FOREIGN KEY (expense_category_id) REFERENCES expense_categories(expense_category_id),
    FOREIGN KEY (recorded_by) REFERENCES users(user_id)
);

-- =====================================================================
-- 13. CASH FUND (PARCEL SYSTEM)
-- =====================================================================
CREATE TABLE cash_fund_sessions (
    session_id      BIGINT PRIMARY KEY AUTO_INCREMENT,
    branch_id       INT NOT NULL,
    session_date    DATE NOT NULL,
    opened_by       INT NOT NULL,
    opening_cash    DECIMAL(12,2) NOT NULL,
    closing_cash    DECIMAL(12,2),          -- physically counted cash at close
    expected_cash   DECIMAL(12,2),          -- opening + cash sales + cash_in - expenses - cash_out
    discrepancy     DECIMAL(12,2) GENERATED ALWAYS AS (closing_cash - expected_cash) STORED,
    closed_by       INT,
    closed_at       DATETIME,
    status          ENUM('open','closed') DEFAULT 'open',
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
    FOREIGN KEY (opened_by) REFERENCES users(user_id),
    FOREIGN KEY (closed_by) REFERENCES users(user_id),
    UNIQUE KEY uq_branch_session_date (branch_id, session_date)
);

-- Every cash movement within a session (references sales/expenses/services for traceability)
CREATE TABLE cash_fund_movements (
    movement_id     BIGINT PRIMARY KEY AUTO_INCREMENT,
    session_id      BIGINT NOT NULL,
    movement_type   ENUM('cash_sale','expense','cash_in','cash_out','issuance_cash') NOT NULL,
    amount          DECIMAL(12,2) NOT NULL,
    reference_type  VARCHAR(50),
    reference_id    BIGINT,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (session_id) REFERENCES cash_fund_sessions(session_id) ON DELETE CASCADE
);

-- =====================================================================
-- 14. KITCHEN / INTERNAL ISSUANCE
-- =====================================================================
CREATE TABLE issuances (
    issuance_id     BIGINT PRIMARY KEY AUTO_INCREMENT,
    branch_id       INT NOT NULL,
    issuance_type   ENUM('item','cash') NOT NULL,
    issued_to       VARCHAR(150),          -- e.g. "Kitchen", staff name
    issued_by       INT NOT NULL,
    issuance_date   DATETIME DEFAULT CURRENT_TIMESTAMP,
    notes           VARCHAR(255),
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id),
    FOREIGN KEY (issued_by) REFERENCES users(user_id)
);

CREATE TABLE issuance_items (
    issuance_item_id INT PRIMARY KEY AUTO_INCREMENT,
    issuance_id     BIGINT NOT NULL,
    product_id      INT NOT NULL,
    quantity        DECIMAL(12,4) NOT NULL,
    FOREIGN KEY (issuance_id) REFERENCES issuances(issuance_id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(product_id)
);

CREATE TABLE issuance_cash (
    issuance_cash_id INT PRIMARY KEY AUTO_INCREMENT,
    issuance_id     BIGINT NOT NULL UNIQUE,
    amount          DECIMAL(12,2) NOT NULL,
    purpose         VARCHAR(255),
    FOREIGN KEY (issuance_id) REFERENCES issuances(issuance_id) ON DELETE CASCADE
);

-- =====================================================================
-- 15. MULTI-BRANCH: STOCK TRANSFERS
-- =====================================================================
CREATE TABLE stock_transfers (
    transfer_id     BIGINT PRIMARY KEY AUTO_INCREMENT,
    product_id      INT NOT NULL,
    from_branch_id  INT NOT NULL,
    to_branch_id    INT NOT NULL,
    quantity        DECIMAL(12,4) NOT NULL,
    transfer_date   DATETIME DEFAULT CURRENT_TIMESTAMP,
    requested_by    INT NOT NULL,
    approved_by     INT,
    status          ENUM('pending','in_transit','completed','rejected') DEFAULT 'pending',
    notes           VARCHAR(255),
    FOREIGN KEY (product_id) REFERENCES products(product_id),
    FOREIGN KEY (from_branch_id) REFERENCES branches(branch_id),
    FOREIGN KEY (to_branch_id) REFERENCES branches(branch_id),
    FOREIGN KEY (requested_by) REFERENCES users(user_id),
    FOREIGN KEY (approved_by) REFERENCES users(user_id)
);

-- =====================================================================
-- 16. AUDIT / HISTORY LOG
-- =====================================================================
CREATE TABLE audit_logs (
    log_id          BIGINT PRIMARY KEY AUTO_INCREMENT,
    user_id         INT,
    branch_id       INT,
    action_type     VARCHAR(50) NOT NULL,   -- e.g. 'CREATE','UPDATE','DELETE','LOGIN','LOGOUT','VOID_SALE'
    table_name      VARCHAR(100),
    record_id       BIGINT,
    old_value       JSON,
    new_value       JSON,
    ip_address      VARCHAR(45),
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(user_id),
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id)
);

-- =====================================================================
-- 17. ALERTS (low stock, large transactions, overdue credit)
-- =====================================================================
CREATE TABLE alerts (
    alert_id        BIGINT PRIMARY KEY AUTO_INCREMENT,
    branch_id       INT,
    alert_type      ENUM('low_stock','large_transaction','overdue_credit') NOT NULL,
    reference_type  VARCHAR(50),
    reference_id    BIGINT,
    message         VARCHAR(255) NOT NULL,
    is_resolved     BOOLEAN DEFAULT FALSE,
    created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
    resolved_at     DATETIME,
    FOREIGN KEY (branch_id) REFERENCES branches(branch_id)
);

SET FOREIGN_KEY_CHECKS = 1;

-- =====================================================================
-- SEED DATA: roles, units, base categories (safe starting point)
-- =====================================================================
INSERT INTO roles (role_name) VALUES
    ('Admin'), ('Owner'), ('Cashier'), ('Product Encoder'), ('Baker');

INSERT INTO units (unit_name) VALUES
    ('piece'), ('pack'), ('kg'), ('case'), ('gram'), ('jug');

INSERT INTO categories (category_name) VALUES
    ('Bakery'), ('Grocery'), ('Frozen'), ('Ingredients'), ('Beverages'), ('Water Supplies');

INSERT INTO expense_categories (category_name) VALUES
    ('Inventory'), ('Fuel'), ('Utilities'), ('Maintenance'), ('Salaries'), ('Miscellaneous');
