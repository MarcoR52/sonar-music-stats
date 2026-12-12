// Every request to other services: it gives up after a while, so a service that never answers cannot hold the rest.
const TIMEOUT = 20000;
const request = (url, options = {}) => fetch(url, { signal: AbortSignal.timeout(TIMEOUT), ...options });

module.exports = { request };
