import process from 'node:process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// HyperCBT lives at qualitytools.fly.dev/hypercbt (quality-tools/SUITE_PLAN.md).
// The suite's address is written here and nowhere else: the app reads it as
// import.meta.env.VITE_SUITE_ORIGIN (app list, Privacy/Terms, sign-in host).
// Set VITE_SUITE_ORIGIN to override it (e.g. when the custom domain arrives).
process.env.VITE_SUITE_ORIGIN ||= 'https://qualitytools.fly.dev'

// https://vite.dev/config/
export default defineConfig({
  base: '/hypercbt/',
  plugins: [react()],
})
