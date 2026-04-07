// PodCraft - Shared Utilities

const API_BASE = '/api';

// Auth helpers
function getToken() {
  return localStorage.getItem('podcraft_token');
}

function setToken(token) {
  localStorage.setItem('podcraft_token', token);
}

function clearToken() {
  localStorage.removeItem('podcraft_token');
  localStorage.removeItem('podcraft_user');
}

function getUser() {
  const u = localStorage.getItem('podcraft_user');
  return u ? JSON.parse(u) : null;
}

function setUser(user) {
  localStorage.setItem('podcraft_user', JSON.stringify(user));
}

function isLoggedIn() {
  return !!getToken();
}

function requireAuth() {
  if (!isLoggedIn()) {
    window.location.href = '/';
    return false;
  }
  return true;
}

// API helper
async function api(path, options = {}) {
  const token = getToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: { ...headers, ...options.headers },
  });

  if (res.status === 401) {
    clearToken();
    window.location.href = '/';
    return null;
  }

  return res.json();
}

// UUID generator
function uuid() {
  return crypto.randomUUID();
}

// Format duration
function formatDuration(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// Format date
function formatDate(dateStr) {
  return new Date(dateStr).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric'
  });
}
