// MySQL connection pool.
// Using a pool (not a single connection) so multiple branch devices
// hitting the API at the same time don't block each other.
require('dotenv').config();
const mysql = require('mysql2/promise');

const pool = mysql.createPool({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    decimalNumbers: true, // return DECIMAL columns as JS numbers instead of strings
    // Most hosted MySQL providers (Railway, PlanetScale, etc.) require SSL.
    // Set DB_SSL=true in .env when connecting to one of those.
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined
});

module.exports = pool;
