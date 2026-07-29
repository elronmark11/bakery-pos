// Usage: router.post('/products', authenticate, allowRoles('Admin', 'Product Encoder'), createProduct)
function allowRoles(...allowedRoles) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ error: 'Not authenticated.' });
        }
        if (!allowedRoles.includes(req.user.role_name)) {
            return res.status(403).json({
                error: `Access denied. Requires one of: ${allowedRoles.join(', ')}`
            });
        }
        next();
    };
}

module.exports = allowRoles;
