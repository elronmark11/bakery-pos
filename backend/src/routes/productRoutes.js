const express = require('express');
const router = express.Router();
const authenticate = require('../middleware/auth');
const allowRoles = require('../middleware/roleCheck');
const {
    listProducts, getByBarcode, createProduct, updateProduct, deleteProduct
} = require('../controllers/productController');

router.use(authenticate); // every route below requires login

router.get('/', listProducts);
router.get('/barcode/:code', getByBarcode);
router.post('/', allowRoles('Admin', 'Product Encoder'), createProduct);
router.put('/:id', allowRoles('Admin', 'Product Encoder'), updateProduct);
router.delete('/:id', allowRoles('Admin', 'Product Encoder'), deleteProduct);

module.exports = router;
