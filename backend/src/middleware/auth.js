const jwt = require('jsonwebtoken');

// Verifies the JWT sent by the frontend and attaches the user info to req.user
function authenticate(req, res, next) {
    const header = req.headers['authorization'];
    const token = header && header.split(' ')[1]; // expects "Bearer <token>"

    if (!token) {
        return res.status(401).json({ error: 'No token provided. Please log in.' });
    }

    jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
        if (err) {
            return res.status(403).json({ error: 'Invalid or expired token.' });
        }
        // decoded contains: user_id, username, role_name, branch_id
        req.user = decoded;
        next();
    });
}

module.exports = authenticate;
