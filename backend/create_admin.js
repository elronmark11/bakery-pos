// One-time helper to create your first Admin login.
// Run: node create_admin.js <username> <password> <full_name> <branch_id>
// Example: node create_admin.js admin MyStrongPass123 "Norl Owner" 1
require('dotenv').config();
const bcrypt = require('bcrypt');
const pool = require('./src/config/db');

async function main() {
    const [username, password, fullName, branchId] = process.argv.slice(2);
    if (!username || !password || !fullName) {
        console.log('Usage: node create_admin.js <username> <password> <full_name> [branch_id]');
        process.exit(1);
    }

    const hash = await bcrypt.hash(password, 10);

    const [[role]] = await pool.query(`SELECT role_id FROM roles WHERE role_name = 'Admin'`);
    if (!role) {
        console.error('Admin role not found. Make sure you ran bakery_pos_schema.sql first.');
        process.exit(1);
    }

    await pool.query(
        `INSERT INTO users (username, password_hash, full_name, role_id, branch_id)
         VALUES (?, ?, ?, ?, ?)`,
        [username, hash, fullName, role.role_id, branchId || null]
    );

    console.log(`Admin user "${username}" created successfully.`);
    process.exit(0);
}

main().catch(err => { console.error(err); process.exit(1); });
