// ---------------------------------------------------------------------------
// REST BACKEND (optional)
// Lets this frontend talk to the original FastAPI backend (or any server that
// implements the same contract). See ENDPOINTS.md for the full contract.
//
// Enable with:  VITE_BACKEND=rest  and  VITE_REST_API_URL=http://localhost:8000
// ---------------------------------------------------------------------------

const API_BASE_URL =
  import.meta.env.VITE_REST_API_URL || 'http://localhost:8000';

const TOKEN_KEY = 'rtiassist.rest.token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t) => localStorage.setItem(TOKEN_KEY, t);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

async function apiFetch(endpoint, options = {}) {
  const token = getToken();
  const headers = { ...(options.headers || {}) };
  const isFormData = options.body instanceof FormData;
  if (!isFormData) headers['Content-Type'] = 'application/json';
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const response = await fetch(`${API_BASE_URL}${endpoint}`, { ...options, headers });

  if (response.status === 401) {
    clearToken();
    window.dispatchEvent(new Event('auth-expired'));
  }
  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const body = await response.json();
      detail = body.detail || detail;
    } catch {
      /* ignore */
    }
    throw new Error(detail);
  }
  return response;
}

async function json(endpoint, options) {
  const res = await apiFetch(endpoint, options);
  return res.json();
}

const auth = {
  async getCurrentUser() {
    if (!getToken()) return null;
    try {
      return await json('/auth/me');
    } catch {
      return null;
    }
  },

  onAuthChange(callback) {
    const handler = () => auth.getCurrentUser().then(callback);
    window.addEventListener('auth-expired', handler);
    return () => window.removeEventListener('auth-expired', handler);
  },

  async login(email, password) {
    const data = await json('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setToken(data.access_token);
    return auth.getCurrentUser();
  },

  async register(email, password) {
    await json('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    return auth.login(email, password);
  },

  async logout() {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } finally {
      clearToken();
    }
  },
};

const cases = {
  create: (payload) =>
    json('/cases', { method: 'POST', body: JSON.stringify(payload) }),
  list: () => json('/cases'),
  get: (id) => json(`/cases/${id}`),
  update: (id, patch) =>
    json(`/cases/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  recommendAction: (id) => json(`/cases/${id}/recommend-action`, { method: 'POST' }),
  confirmAction: (id, action) =>
    json(`/cases/${id}/confirm-action`, { method: 'POST', body: JSON.stringify({ action }) }),
  resolveAuthority: (id) => json(`/cases/${id}/resolve-authority`, { method: 'POST' }),
  generateDocument: (id, language = 'english') =>
    json(`/cases/${id}/generate-document`, {
      method: 'POST',
      body: JSON.stringify({ language }),
    }),
  file: (id, payload) =>
    json(`/cases/${id}/file`, { method: 'POST', body: JSON.stringify(payload) }),
  uploadResponse: async (id, file) => {
    const formData = new FormData();
    formData.append('file', file);
    return json(`/cases/${id}/responses`, { method: 'POST', body: formData });
  },
  confirmAppeal: (id) => json(`/cases/${id}/confirm-appeal`, { method: 'POST' }),
  timeline: (id) => json(`/cases/${id}/timeline`),
  remove: async () => {
    throw new Error('Delete is not supported by the REST backend.');
  },
};

const legal = {
  generate: (payload) =>
    json('/legal/generate', { method: 'POST', body: JSON.stringify(payload) }),
};

const rest = {
  backend: 'rest',
  isMock: false,
  auth,
  cases,
  legal,
};

export default rest;
