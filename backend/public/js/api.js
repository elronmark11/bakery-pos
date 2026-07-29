// The frontend is served by the same Express app as the API, so a relative
// path works both locally (http://localhost:4000) and once deployed
// (https://your-app-name.up.railway.app) — no URL to change after deploy.
const API_BASE = '/api';

function getToken() { return localStorage.getItem('token'); }
function getUser() { return JSON.parse(localStorage.getItem('user') || 'null'); }
function getSessionId() { return localStorage.getItem('session_id'); }

async function apiRequest(path, options = {}) {
    const token = getToken();
    const headers = {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {})
    };

    const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
    const data = await res.json().catch(() => ({}));

    if (res.status === 401 || res.status === 403) {
        // Token missing/expired/insufficient role -> send back to login
        if (res.status === 401) {
            localStorage.clear();
            window.location.href = 'login.html';
        }
        throw new Error(data.error || 'Access denied.');
    }
    if (!res.ok) {
        throw new Error(data.error || 'Something went wrong.');
    }
    return data;
}

function requireLogin() {
    if (!getToken()) window.location.href = 'login.html';
}
