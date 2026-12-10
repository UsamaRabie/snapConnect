// The deployed API origin.
//
// It is the default target of the /api/v1 rewrite in next.config.ts and the
// default origin for the socket connection, so a deployment works without extra
// configuration. Override with API_PROXY_TARGET (server) or
// NEXT_PUBLIC_SOCKET_URL (browser) if the API moves.
export const DEFAULT_API_ORIGIN = "https://snapconnect-api.onrender.com";
