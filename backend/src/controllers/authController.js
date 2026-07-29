const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');

// POST /api/auth/login
async function login(req, res) {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.status(400).json({ error: 'Username and password are required.' });
    }

    try {
        const [rows] = await pool.query(
            `SELECT u.user_id, u.username, u.password_hash, u.full_name,
                    u.branch_id, u.is_active, r.role_name
             FROM users u
             JOIN roles r ON u.role_id = r.role_id
             WHERE u.username = ?`,
            [username]
        );

        if (rows.length === 0) {
            return res.status(401).json({ error: 'Invalid username or password.' });
        }

        const user = rows[0];

        if (!user.is_active) {
            return res.status(403).json({ error: 'This account has been deactivated.' });
        }

        const passwordMatches = await bcrypt.compare(password, user.password_hash);
        if (!passwordMatches) {
            return res.status(401).json({ error: 'Invalid username or password.' });
        }

        const token = jwt.sign(
            {
                user_id: user.user_id,
                username: user.username,
                full_name: user.full_name,
                role_name: user.role_name,
                branch_id: user.branch_id
            },
            process.env.JWT_SECRET,
            { expiresIn: process.env.JWT_EXPIRES_IN || '8h' }
        );

        // Log the session and update last_login_at
        const [sessionResult] = await pool.query(
            `INSERT INTO user_sessions (user_id, ip_address) VALUES (?, ?)`,
            [user.user_id, req.ip]
        );
        await pool.query(`UPDATE users SET last_login_at = NOW() WHERE user_id = ?`, [user.user_id]);

        res.json({
            token,
            session_id: sessionResult.insertId,
            user: {
                user_id: user.user_id,
                username: user.username,
                full_name: user.full_name,
                role_name: user.role_name,
                branch_id: user.branch_id
            }
        });
    } catch (err) {
        console.error('Login error:', err);
        res.status(500).json({ error: 'Server error during login.' });
    }
}

// POST /api/auth/logout
async function logout(req, res) {
    const { session_id } = req.body;
    try {
        if (session_id) {
            await pool.query(
                `UPDATE user_sessions SET logout_at = NOW() WHERE session_id = ? AND user_id = ?`,
                [session_id, req.user.user_id]
            );
        }
        res.json({ message: 'Logged out successfully.' });
    } catch (err) {
        console.error('Logout error:', err);
        res.status(500).json({ error: 'Server error during logout.' });
    }
}

module.exports = { login, logout };
