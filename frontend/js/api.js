function resolveApiBase() {
  if (window.RETINA_API_BASE) {
    return window.RETINA_API_BASE.replace(/\/+$/, '');
  }
  const { protocol, port } = window.location;
  if (protocol === 'file:' || (port && !['80', '443', '8080'].includes(port))) {
    return 'http://localhost:4000/api';
  }
  return '/api';
}

const API_BASE = resolveApiBase();

async function requestJson(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    ...options
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || `Request failed (${response.status})`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

export function fetchPublicInfo() {
  return requestJson('/public/info');
}

export function fetchProducts({ category = 'all', search = '' } = {}) {
  const params = new URLSearchParams();
  if (category) params.set('category', category);
  if (search) params.set('search', search);
  return requestJson(`/public/products?${params.toString()}`);
}

export function submitBulkEnquiry(payload) {
  return requestJson('/public/enquiries', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export function sendChatMessage(payload) {
  return requestJson('/chat', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}
