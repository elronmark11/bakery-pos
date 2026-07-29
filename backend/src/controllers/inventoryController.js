const pool = require('../config/db');

// GET /api/inventory?branch_id=1 - current stock levels for a branch
// Admin/Owner may omit branch_id to see all branches.
async function getInventory(req, res) {
    const branchId = req.query.branch_id || req.user.branch_id;

    try {
        let query = `
            SELECT i.inventory_id, i.branch_id, b.branch_name,
                   i.product_id, p.product_name, u.unit_name AS base_unit,
                   i.quantity_on_hand, i.reorder_level,
                   (i.quantity_on_hand <= i.reorder_level) AS is_low_stock
            FROM inventory i
            JOIN products p ON i.product_id = p.product_id
            JOIN branches b ON i.branch_id = b.branch_id
            JOIN units u ON p.base_unit_id = u.unit_id
        `;
        const params = [];

        if (branchId) {
            query += ' WHERE i.branch_id = ?';
            params.push(branchId);
        }
        query += ' ORDER BY p.product_name';

        const [rows] = await pool.query(query, params);
        res.json(rows);
    } catch (err) {
        console.error('Get inventory error:', err);
        res.status(500).json({ error: 'Failed to fetch inventory.' });
    }
}

// GET /api/inventory/low-stock?branch_id=1
async function getLowStock(req, res) {
    const branchId = req.query.branch_id || req.user.branch_id;
    try {
        const [rows] = await pool.query(`
            SELECT i.branch_id, b.branch_name, i.product_id, p.product_name,
                   i.quantity_on_hand, i.reorder_level
            FROM inventory i
            JOIN products p ON i.product_id = p.product_id
            JOIN branches b ON i.branch_id = b.branch_id
            WHERE i.quantity_on_hand <= i.reorder_level
            ${branchId ? 'AND i.branch_id = ?' : ''}
            ORDER BY i.quantity_on_hand ASC
        `, branchId ? [branchId] : []);
        res.json(rows);
    } catch (err) {
        console.error('Low stock error:', err);
        res.status(500).json({ error: 'Failed to fetch low stock items.' });
    }
}

module.exports = { getInventory, getLowStock };
