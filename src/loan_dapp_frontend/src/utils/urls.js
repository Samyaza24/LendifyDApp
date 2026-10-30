// utils/urls.js

// Evidence links are supplied by the other party, so they are untrusted. The
// canister already requires http(s), but records can predate that rule and the
// UI should not depend on it. Returns the normalised URL, or null if it is not a
// plain https link.
export function safeHttpsUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}
