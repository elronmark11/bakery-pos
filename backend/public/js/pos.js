requireLogin();

const user = getUser();
document.getElementById('whoLabel').textContent = `${user.full_name} · ${user.role_name}`;

let allProducts = [];
let cart = []; // { product_id, unit_id, name, unit_price, quantity }
let selectedMethod = 'cash';

// ---------- Load products ----------
async function loadProducts() {
    try {
        allProducts = await apiRequest('/products');
        renderProductGrid(allProducts);
    } catch (err) {
        document.getElementById('productGrid').innerHTML =
            `<p style="color:#B0472F;">${err.message}</p>`;
    }
}

function renderProductGrid(products) {
    const grid = document.getElementById('productGrid');
    if (products.length === 0) {
        grid.innerHTML = '<p style="color:#7A6A57;">No products found.</p>';
        return;
    }
    grid.innerHTML = products.map(p => `
        <div class="product-tile" data-id="${p.product_id}">
            <div class="name">${p.product_name}</div>
            <div class="price">₱${Number(p.selling_price).toFixed(2)} / ${p.base_unit_name}</div>
        </div>
    `).join('');

    grid.querySelectorAll('.product-tile').forEach(tile => {
        tile.addEventListener('click', () => {
            const product = products.find(p => p.product_id == tile.dataset.id);
            addToCart(product);
        });
    });
}

document.getElementById('searchInput').addEventListener('input', (e) => {
    const term = e.target.value.toLowerCase();
    renderProductGrid(allProducts.filter(p => p.product_name.toLowerCase().includes(term)
        || (p.barcode && p.barcode.includes(term))));
});

// Enter key on search = barcode scan (most scanners act as keyboard + Enter)
document.getElementById('searchInput').addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    const code = e.target.value.trim();
    if (!code) return;
    try {
        const product = await apiRequest(`/products/barcode/${encodeURIComponent(code)}`);
        // Barcode lookup doesn't include base_unit_name; fall back to a generic label
        addToCart({ ...product, base_unit_name: product.base_unit_name || 'unit' });
        e.target.value = '';
    } catch (err) {
        showError(err.message);
    }
});

// ---------- Cart ----------
function addToCart(product) {
    const existing = cart.find(c => c.product_id === product.product_id);
    if (existing) {
        existing.quantity += 1;
    } else {
        cart.push({
            product_id: product.product_id,
            unit_id: product.base_unit_id,
            name: product.product_name,
            unit_price: Number(product.selling_price),
            quantity: 1
        });
    }
    renderCart();
}

function changeQty(productId, delta) {
    const item = cart.find(c => c.product_id === productId);
    if (!item) return;
    item.quantity += delta;
    if (item.quantity <= 0) cart = cart.filter(c => c.product_id !== productId);
    renderCart();
}

function removeItem(productId) {
    cart = cart.filter(c => c.product_id !== productId);
    renderCart();
}

function renderCart() {
    const container = document.getElementById('cartItems');
    if (cart.length === 0) {
        container.innerHTML = '<div class="empty-cart">Tap a product to add it to the sale.</div>';
    } else {
        container.innerHTML = cart.map(item => `
            <div class="cart-row">
                <div>
                    <div style="font-weight:600;">${item.name}</div>
                    <div style="color:#7A6A57; font-size:12px;">₱${item.unit_price.toFixed(2)} each</div>
                </div>
                <div class="qty-controls" style="display:flex; align-items:center; gap:8px;">
                    <button onclick="changeQty(${item.product_id}, -1)">−</button>
                    <span>${item.quantity}</span>
                    <button onclick="changeQty(${item.product_id}, 1)">+</button>
                    <button class="remove-btn" onclick="removeItem(${item.product_id})">✕</button>
                </div>
            </div>
        `).join('');
    }
    updateTotals();
}

function updateTotals() {
    const subtotal = cart.reduce((sum, i) => sum + i.unit_price * i.quantity, 0);
    const discount = Number(document.getElementById('discountInput').value) || 0;
    const total = Math.max(0, subtotal - discount);

    document.getElementById('subtotalLabel').textContent = `₱${subtotal.toFixed(2)}`;
    document.getElementById('totalLabel').textContent = `₱${total.toFixed(2)}`;
    updateChange();
}

document.getElementById('discountInput').addEventListener('input', updateTotals);
document.getElementById('amountPaid').addEventListener('input', updateChange);

function updateChange() {
    const subtotal = cart.reduce((sum, i) => sum + i.unit_price * i.quantity, 0);
    const discount = Number(document.getElementById('discountInput').value) || 0;
    const total = Math.max(0, subtotal - discount);
    const paid = Number(document.getElementById('amountPaid').value) || 0;
    const changeDisplay = document.getElementById('changeDisplay');

    if (selectedMethod === 'pay_later') {
        changeDisplay.textContent = '';
        return;
    }
    const change = paid - total;
    changeDisplay.textContent = paid > 0 ? `Change: ₱${Math.max(0, change).toFixed(2)}` : '';
}

// ---------- Payment method selection ----------
document.getElementById('paymentMethods').addEventListener('click', (e) => {
    if (e.target.tagName !== 'BUTTON') return;
    selectedMethod = e.target.dataset.method;
    document.querySelectorAll('#paymentMethods button').forEach(b => b.classList.remove('selected'));
    e.target.classList.add('selected');

    document.getElementById('cashPaidRow').style.display = selectedMethod === 'pay_later' ? 'none' : 'block';
    document.getElementById('customerRow').style.display = selectedMethod === 'pay_later' ? 'block' : 'none';
    updateChange();
});

// ---------- Checkout ----------
function showError(msg) {
    const banner = document.getElementById('posError');
    banner.textContent = msg;
    banner.style.display = 'block';
    setTimeout(() => { banner.style.display = 'none'; }, 5000);
}

document.getElementById('chargeBtn').addEventListener('click', async () => {
    if (cart.length === 0) { showError('Add at least one item to the sale.'); return; }

    const discount = Number(document.getElementById('discountInput').value) || 0;
    const amountPaid = Number(document.getElementById('amountPaid').value) || 0;
    const customerId = Number(document.getElementById('customerId').value) || null;

    if (selectedMethod === 'pay_later' && !customerId) {
        showError('Customer ID is required for Pay Later.');
        return;
    }

    const payload = {
        branch_id: user.branch_id,
        payment_method: selectedMethod,
        discount_amount: discount,
        amount_paid: amountPaid,
        customer_id: customerId,
        items: cart.map(i => ({
            product_id: i.product_id,
            unit_id: i.unit_id,
            quantity: i.quantity,
            unit_price: i.unit_price
        }))
    };

    const btn = document.getElementById('chargeBtn');
    btn.disabled = true;
    btn.textContent = 'Processing…';

    try {
        const result = await apiRequest('/sales', { method: 'POST', body: JSON.stringify(payload) });
        alert(`Sale complete.\nReceipt: ${result.receipt_number}\nTotal: ₱${result.total_amount.toFixed(2)}\nChange: ₱${result.change_amount.toFixed(2)}`);

        cart = [];
        document.getElementById('discountInput').value = 0;
        document.getElementById('amountPaid').value = '';
        document.getElementById('customerId').value = '';
        renderCart();
        loadProducts(); // refresh stock-derived views if shown later
    } catch (err) {
        showError(err.message);
    } finally {
        btn.disabled = false;
        btn.textContent = 'Charge';
    }
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
    try {
        await apiRequest('/auth/logout', {
            method: 'POST',
            body: JSON.stringify({ session_id: getSessionId() })
        });
    } catch (_) { /* proceed with local logout regardless */ }
    localStorage.clear();
    window.location.href = 'login.html';
});

loadProducts();
