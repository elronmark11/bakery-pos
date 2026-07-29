const pool = require('../config/db');

/**
 * POST /api/sales
 * body: {
 *   branch_id, customer_id (required if payment_method = 'pay_later'),
 *   payment_method: 'cash' | 'gcash' | 'card' | 'pay_later',
 *   amount_paid, discount_amount,
 *   items: [{ product_id, unit_id, quantity, unit_price }]
 * }
 *
 * This is the core POS action: it validates stock, records the sale,
 * deducts inventory (converted to base units), logs a stock_movements
 * row per item, and (for pay_later) opens a credit_transactions charge.
 * Everything happens in one DB transaction so a failure never leaves
 * inventory and sales out of sync.
 */
async function createSale(req, res) {
    const { branch_id, customer_id, payment_method, amount_paid, discount_amount, items } = req.body;

    if (!branch_id || !payment_method || !Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'branch_id, payment_method, and at least one item are required.' });
    }
    if (payment_method === 'pay_later' && !customer_id) {
        return res.status(400).json({ error: 'customer_id is required for Pay Later sales.' });
    }

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        // 1. Compute totals and validate stock for every item first (fail fast, before writing anything)
        let subtotal = 0;
        const resolvedItems = [];

        for (const item of items) {
            const [unitRows] = await conn.query(
                `SELECT conversion_to_base FROM product_units WHERE product_id = ? AND unit_id = ?`,
                [item.product_id, item.unit_id]
            );
            // If the sale unit IS the base unit, conversion is 1
            const [prodRows] = await conn.query(
                `SELECT base_unit_id FROM products WHERE product_id = ?`, [item.product_id]
            );
            if (prodRows.length === 0) throw new Error(`Product ${item.product_id} not found.`);

            const conversion = (prodRows[0].base_unit_id === item.unit_id)
                ? 1
                : (unitRows[0] ? unitRows[0].conversion_to_base : null);

            if (conversion === null) {
                throw new Error(`No unit conversion found for product ${item.product_id} in the selected unit.`);
            }

            const qtyInBaseUnit = item.quantity * conversion;
            const lineTotal = item.quantity * item.unit_price;
            subtotal += lineTotal;

            const [[stockRow]] = await conn.query(
                `SELECT quantity_on_hand FROM inventory WHERE product_id = ? AND branch_id = ? FOR UPDATE`,
                [item.product_id, branch_id]
            );
            if (!stockRow || stockRow.quantity_on_hand < qtyInBaseUnit) {
                throw new Error(`Insufficient stock for product ${item.product_id}.`);
            }

            resolvedItems.push({ ...item, qtyInBaseUnit, lineTotal });
        }

        const discount = discount_amount || 0;
        const totalAmount = subtotal - discount;
        const paid = payment_method === 'pay_later' ? 0 : (amount_paid ?? totalAmount);
        const changeAmount = payment_method === 'pay_later' ? 0 : Math.max(0, paid - totalAmount);

        if (payment_method !== 'pay_later' && paid < totalAmount) {
            throw new Error('Amount paid is less than the total amount.');
        }

        // 2. Insert the sale header
        const [saleResult] = await conn.query(
            `INSERT INTO sales (branch_id, cashier_id, customer_id, subtotal, discount_amount,
                                 total_amount, amount_paid, change_amount, payment_method)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [branch_id, req.user.user_id, customer_id || null, subtotal, discount,
             totalAmount, paid, changeAmount, payment_method]
        );
        const saleId = saleResult.insertId;

        // 3. Insert line items, deduct inventory, log stock movements
        for (const item of resolvedItems) {
            await conn.query(
                `INSERT INTO sale_items (sale_id, product_id, unit_id, quantity, unit_price)
                 VALUES (?, ?, ?, ?, ?)`,
                [saleId, item.product_id, item.unit_id, item.quantity, item.unit_price]
            );

            await conn.query(
                `UPDATE inventory SET quantity_on_hand = quantity_on_hand - ?
                 WHERE product_id = ? AND branch_id = ?`,
                [item.qtyInBaseUnit, item.product_id, branch_id]
            );

            const [[{ quantity_on_hand: balanceAfter }]] = await conn.query(
                `SELECT quantity_on_hand FROM inventory WHERE product_id = ? AND branch_id = ?`,
                [item.product_id, branch_id]
            );

            await conn.query(
                `INSERT INTO stock_movements
                    (product_id, branch_id, movement_type, quantity, reference_type, reference_id, balance_after, created_by)
                 VALUES (?, ?, 'sale', ?, 'sale', ?, ?, ?)`,
                [item.product_id, branch_id, item.qtyInBaseUnit, saleId, balanceAfter, req.user.user_id]
            );

            // Low stock alert
            const [[invRow]] = await conn.query(
                `SELECT reorder_level FROM inventory WHERE product_id = ? AND branch_id = ?`,
                [item.product_id, branch_id]
            );
            if (invRow && balanceAfter <= invRow.reorder_level) {
                await conn.query(
                    `INSERT INTO alerts (branch_id, alert_type, reference_type, reference_id, message)
                     VALUES (?, 'low_stock', 'product', ?, ?)`,
                    [branch_id, item.product_id, `Low stock for product ${item.product_id} at branch ${branch_id}.`]
                );
            }
        }

        // 4. Pay Later: open a credit charge
        if (payment_method === 'pay_later') {
            await conn.query(
                `INSERT INTO credit_transactions (customer_id, branch_id, sale_id, txn_type, amount, recorded_by)
                 VALUES (?, ?, ?, 'charge', ?, ?)`,
                [customer_id, branch_id, saleId, totalAmount, req.user.user_id]
            );
        }

        // 5. Generate receipt number and record it
        const receiptNumber = `RCPT-${branch_id}-${Date.now()}`;
        await conn.query(
            `INSERT INTO receipts (sale_id, receipt_number) VALUES (?, ?)`,
            [saleId, receiptNumber]
        );

        // 6. Large transaction alert (threshold: adjust to your business, here 5000)
        if (totalAmount >= 5000) {
            await conn.query(
                `INSERT INTO alerts (branch_id, alert_type, reference_type, reference_id, message)
                 VALUES (?, 'large_transaction', 'sale', ?, ?)`,
                [branch_id, saleId, `Large transaction of ${totalAmount} recorded (sale #${saleId}).`]
            );
        }

        await conn.commit();

        res.status(201).json({
            sale_id: saleId,
            receipt_number: receiptNumber,
            subtotal, discount_amount: discount, total_amount: totalAmount,
            amount_paid: paid, change_amount: changeAmount
        });
    } catch (err) {
        await conn.rollback();
        console.error('Create sale error:', err);
        res.status(400).json({ error: err.message || 'Failed to process sale.' });
    } finally {
        conn.release();
    }
}

// GET /api/sales/:id - full sale detail, used for receipt reprint
async function getSale(req, res) {
    try {
        const [[sale]] = await pool.query(
            `SELECT s.*, r.receipt_number, r.printed_count, u.full_name AS cashier_name
             FROM sales s
             LEFT JOIN receipts r ON r.sale_id = s.sale_id
             JOIN users u ON u.user_id = s.cashier_id
             WHERE s.sale_id = ?`, [req.params.id]
        );
        if (!sale) return res.status(404).json({ error: 'Sale not found.' });

        const [items] = await pool.query(
            `SELECT si.*, p.product_name, u.unit_name
             FROM sale_items si
             JOIN products p ON si.product_id = p.product_id
             JOIN units u ON si.unit_id = u.unit_id
             WHERE si.sale_id = ?`, [req.params.id]
        );

        res.json({ ...sale, items });
    } catch (err) {
        console.error('Get sale error:', err);
        res.status(500).json({ error: 'Failed to fetch sale.' });
    }
}

// POST /api/sales/:id/reprint - increments the printed_count on the receipt
async function reprintReceipt(req, res) {
    try {
        await pool.query(
            `UPDATE receipts SET printed_count = printed_count + 1, last_printed_at = NOW()
             WHERE sale_id = ?`, [req.params.id]
        );
        res.json({ message: 'Receipt reprint logged.' });
    } catch (err) {
        console.error('Reprint error:', err);
        res.status(500).json({ error: 'Failed to log reprint.' });
    }
}

module.exports = { createSale, getSale, reprintReceipt };
