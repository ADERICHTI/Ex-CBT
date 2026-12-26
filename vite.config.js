import react from '@vitejs/plugin-react'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// HyperCBT lives at qualitytools.fly.dev/hypercbt (quality-tools/SUITE_PLAN.md).
// The suite's address is written here and nowhere else: the app reads it as
// import.meta.env.VITE_SUITE_ORIGIN (app list, Privacy/Terms, sign-in host).
// Set VITE_SUITE_ORIGIN to override it (e.g. when the custom domain arrives).
process.env.VITE_SUITE_ORIGIN ||= 'https://qualitytools.fly.dev'

const here = path.dirname(fileURLToPath(import.meta.url))
// Dawn's panel, shared by every QT app (framework-free, with a React
// wrapper): '@dawn/DawnPanel.jsx'.
// It has no node_modules of its own, so React comes from here (dedupe).
const dawn = path.resolve(here, '../quality-tools/dawn/panel')
// What every app shares: the colour wheel ('@shared/colour-wheel/…').
const shared = path.resolve(here, '../quality-tools/shared')
// AI features and prices: one source, Dawn's functions (the server charges
// with them), plus Dawn's shared engine.
const suiteAi = [path.resolve(here, '../quality-tools/dawn/functions'), path.resolve(here, '../quality-tools/dawn/core')]

// https://vite.dev/config/
export default defineConfig({
  base: '/hypercbt/',
  plugins: [react()],
  resolve: { alias: { '@dawn': dawn, '@shared': shared }, dedupe: ['react', 'react-dom'] },
  server: { fs: { allow: [here, dawn, shared, ...suiteAi] } },
})
