export function normalizeUsername(input = '') {
  return input.trim().toLowerCase();
}

export function validateUsername(input = '') {
  const normalized = normalizeUsername(input);
  const valid = /^[a-z0-9_]{3,16}$/.test(normalized);
  return {
    normalized,
    valid,
    message: valid
      ? 'ok'
      : 'Username must be 3 to 16 characters, use only lowercase letters, numbers, or underscore, and contain no spaces.'
  };
}
