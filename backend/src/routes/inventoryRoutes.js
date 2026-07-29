const express = require('express');
const router = express.Router();
const authenticate = require('../middleware/auth');
const { getInventory, getLowStock } = require('../controllers/inventoryController');

router.use(authenticate);

router.get('/', getInventory);
router.get('/low-stock', getLowStock);

module.exports = router;
