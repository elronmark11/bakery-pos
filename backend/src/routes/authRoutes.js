const express = require('express');
const router = express.Router();
const authenticate = require('../middleware/auth');
const { login, logout } = require('../controllers/authController');

router.post('/login', login);
router.post('/logout', authenticate, logout);

module.exports = router;
