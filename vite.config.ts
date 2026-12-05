import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ command, mode }) => {
  if (command === 'build') {
    // The deployable SPA uses relative API URLs and has no public-file inputs.
    return { plugins: [react()], envDir: false, envPrefix: [], publicDir: false }
  }
  const env = loadEnv(mode, process.cwd(), '')
  const proxy = { '/api': `http://127.0.0.1:${Number(env.PORT ?? 3001)}` }
  return { plugins: [react()], server: { proxy }, preview: { proxy } }
})
