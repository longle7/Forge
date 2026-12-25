/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Shown in Settings.
  define: { __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8')).version) },
  // The oldest iOS the app installs on. Vite's own default leaves in anything iOS 16.4 can read.
  build: { target: 'ios15.4' },
  server: { port: 5174 }, // differs from NextTrain's so both can run at once
  test: {
    environment: 'node',
  },
})
