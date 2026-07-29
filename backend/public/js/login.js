document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();

    const btn = document.getElementById('loginBtn');
    const errorBanner = document.getElementById('errorBanner');
    errorBanner.style.display = 'none';
    btn.disabled = true;
    btn.textContent = 'Signing in…';

    try {
        const res = await fetch(`${API_BASE}/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                username: document.getElementById('username').value.trim(),
                password: document.getElementById('password').value
            })
        });
        const data = await res.json();

        if (!res.ok) throw new Error(data.error || 'Login failed.');

        localStorage.setItem('token', data.token);
        localStorage.setItem('user', JSON.stringify(data.user));
        localStorage.setItem('session_id', data.session_id);

        window.location.href = 'pos.html';
    } catch (err) {
        errorBanner.textContent = err.message;
        errorBanner.style.display = 'block';
    } finally {
        btn.disabled = false;
        btn.textContent = 'Sign in';
    }
});
