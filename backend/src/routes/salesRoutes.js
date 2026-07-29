const express = require('express');
const router = express.Router();
const authenticate = require('../middleware/auth');
const allowRoles = require('../middleware/roleCheck');
const { createSale, getSale, reprintReceipt } = require('../controllers/salesController');

router.use(authenticate);

router.post('/', allowRoles('Admin', 'Owner', 'Cashier'), createSale);
router.get('/:id', getSale);
router.post('/:id/reprint', allowRoles('Admin', 'Owner', 'Cashier'), reprintReceipt);

module.exports = router;
