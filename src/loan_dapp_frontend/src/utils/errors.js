// utils/errors.js
// Turn replica / agent / backend failures into messages a user can act on.

// The backend returns { ok: text } or { err: text } for actions that can fail
// for a reason the user should see. Throws the reason, returns the success text.
export function unwrapResult(res) {
  if (res && typeof res === 'object') {
    if ('err' in res) throw new Error(res.err);
    if ('ok' in res) return res.ok;
  }
  return res;
}

export function friendlyError(err, fallback = 'Something went wrong. Please try again.') {
  const raw = String(err?.message || err || '');

  if (/Actor not initialized|Principal not available/i.test(raw)) {
    return 'Your session has ended. Please sign in again.';
  }
  if (/delegation|signature verification|expired|ingress_expiry/i.test(raw)) {
    return 'Your session has expired. Please sign in again.';
  }
  if (/Failed to fetch|NetworkError|network request failed|ECONNREFUSED/i.test(raw)) {
    return 'Cannot reach the network. Check your connection and try again.';
  }
  if (/Rate limit|Too many/i.test(raw)) {
    return raw;
  }
  if (/Canister .* trapped|Reject text|IC0\d+|Replica Error/i.test(raw)) {
    return fallback;
  }
  // Backend validation messages are written for users; keep them, but bounded
  return raw && raw.length <= 200 ? raw : fallback;
}
