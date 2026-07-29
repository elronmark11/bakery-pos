const pool = require('../config/db');

// GET /api/products - list all active products with their category, base unit, and alternate units
async function listProducts(req, res) {
    try {
        const [products] = await pool.query(`
            SELECT p.product_id, p.product_name, p.barcode, p.category_id, c.category_name,
                   p.base_unit_id, bu.unit_name AS base_unit_name,
                   p.cost_price, p.selling_price, p.is_ingredient, p.is_produced, p.is_jug_product, p.is_active
            FROM products p
            JOIN categories c ON p.category_id = c.category_id
            JOIN units bu ON p.base_unit_id = bu.unit_id
            WHERE p.is_active = TRUE
            ORDER BY p.product_name
        `);

        const [productUnits] = await pool.query(`
            SELECT pu.product_id, pu.unit_id, u.unit_name, pu.conversion_to_base,
                   pu.selling_price, pu.is_default_sale_unit
            FROM product_units pu
            JOIN units u ON pu.unit_id = u.unit_id
        `);

        const productsWithUnits = products.map(p => ({
            ...p,
            sale_units: productUnits.filter(pu => pu.product_id === p.product_id)
        }));

        res.json(productsWithUnits);
    } catch (err) {
        console.error('List products error:', err);
        res.status(500).json({ error: 'Failed to fetch products.' });
    }
}

// GET /api/products/barcode/:code - used by POS barcode scanning
async function getByBarcode(req, res) {
    try {
        const [rows] = await pool.query(
            `SELECT product_id, product_name, barcode, base_unit_id, cost_price, selling_price
             FROM products WHERE barcode = ? AND is_active = TRUE`,
            [req.params.code]
        );
        if (rows.length === 0) {
            return res.status(404).json({ error: 'Product not found for this barcode.' });
        }
        res.json(rows[0]);
    } catch (err) {
        console.error('Barcode lookup error:', err);
        res.status(500).json({ error: 'Failed to look up barcode.' });
    }
}

// POST /api/products - create a new product (Admin, Product Encoder)
async function createProduct(req, res) {
    const { product_name, category_id, barcode, base_unit_id, cost_price, selling_price,
            is_ingredient, is_produced, is_jug_product, sale_units } = req.body;

    if (!product_name || !category_id || !base_unit_id) {
        return res.status(400).json({ error: 'product_name, category_id, and base_unit_id are required.' });
    }

    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const [result] = await conn.query(
            `INSERT INTO products
                (product_name, category_id, barcode, base_unit_id, cost_price, selling_price,
                 is_ingredient, is_produced, is_jug_product, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [product_name, category_id, barcode || null, base_unit_id,
             cost_price || 0, selling_price || 0,
             !!is_ingredient, !!is_produced, !!is_jug_product, req.user.user_id]
        );

        const productId = result.insertId;

        // Optional alternate selling units (e.g. pack, case) passed as an array
        if (Array.isArray(sale_units)) {
            for (const su of sale_units) {
                await conn.query(
                    `INSERT INTO product_units (product_id, unit_id, conversion_to_base, selling_price, is_default_sale_unit)
                     VALUES (?, ?, ?, ?, ?)`,
                    [productId, su.unit_id, su.conversion_to_base, su.selling_price, !!su.is_default_sale_unit]
                );
            }
        }

        await conn.commit();
        res.status(201).json({ product_id: productId, message: 'Product created.' });
    } catch (err) {
        await conn.rollback();
        console.error('Create product error:', err);
        res.status(500).json({ error: 'Failed to create product.' });
    } finally {
        conn.release();
    }
}

// PUT /api/products/:id - edit a product
async function updateProduct(req, res) {
    const { product_name, category_id, barcode, cost_price, selling_price, is_active } = req.body;
    try {
        await pool.query(
            `UPDATE products SET
                product_name = COALESCE(?, product_name),
                category_id  = COALESCE(?, category_id),
                barcode      = COALESCE(?, barcode),
                cost_price   = COALESCE(?, cost_price),
                selling_price = COALESCE(?, selling_price),
                is_active    = COALESCE(?, is_active)
             WHERE product_id = ?`,
            [product_name, category_id, barcode, cost_price, selling_price, is_active, req.params.id]
        );
        res.json({ message: 'Product updated.' });
    } catch (err) {
        console.error('Update product error:', err);
        res.status(500).json({ error: 'Failed to update product.' });
    }
}

// DELETE /api/products/:id - soft delete (keeps history intact)
async function deleteProduct(req, res) {
    try {
        await pool.query(`UPDATE products SET is_active = FALSE WHERE product_id = ?`, [req.params.id]);
        res.json({ message: 'Product deactivated.' });
    } catch (err) {
        console.error('Delete product error:', err);
        res.status(500).json({ error: 'Failed to delete product.' });
    }
}

module.exports = { listProducts, getByBarcode, createProduct, updateProduct, deleteProduct };
