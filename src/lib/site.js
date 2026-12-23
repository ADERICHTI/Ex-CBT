// Where HyperCBT and the rest of Quality Tools live. Every link is built
// from the page's own address (or the one suite address in vite.config.js),
// never a fixed host, so a move is a config change, not a code hunt.

// HyperCBT's path on the site, without the trailing slash: "/hypercbt".
export const BASE = import.meta.env.BASE_URL.replace(/\/+$/, '')

// A full address inside HyperCBT on this host, e.g. appUrl(`/test/${id}`).
export const appUrl = (path = '/') => `${window.location.origin}${BASE}${path}`

// The suite site (home, Privacy, Terms, apps.json).
// It has two addresses; links stay on the one the person is using.
const MAIN_ORIGIN = import.meta.env.VITE_SUITE_ORIGIN.replace(/\/+$/, '')
const SUITE_ORIGINS = [MAIN_ORIGIN, 'https://tools.cxpr.space']
export const SUITE_ORIGIN = SUITE_ORIGINS.includes(globalThis.location?.origin) ? globalThis.location.origin : MAIN_ORIGIN
export const suiteUrl = (path = '/') => `${SUITE_ORIGIN}${path}`

// True on the suite's own host (qualitytools.fly.dev), where Firebase's
// /__/auth pages are passed through, so sign-in can use this host.
export const onSuiteHost = () => SUITE_ORIGINS.includes(window.location.origin)
