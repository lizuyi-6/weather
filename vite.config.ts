import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { createTianjiForecastHandler } from './server/tjweatherProxy.mjs'

function normalizeBasePath(configuredBasePath: string): string {
  const trimmedBasePath = configuredBasePath.trim()

  if (!trimmedBasePath || trimmedBasePath === '/') {
    return '/'
  }

  return `/${trimmedBasePath.replace(/^\/+|\/+$/g, '')}/`
}

export default defineConfig(({ mode }) => {
  const environment = loadEnv(mode, process.cwd(), '')
  const configuredBasePath = process.env.VITE_BASE_PATH ?? environment.VITE_BASE_PATH ?? '/'
  const weatherForecastHandler = createTianjiForecastHandler({ environment })

  return {
    base: normalizeBasePath(configuredBasePath),
    build: {
      // The city sandbox is intentionally isolated as a lazy WebGL chunk.
      chunkSizeWarningLimit: 1_000,
      target: ['chrome111', 'edge111'],
    },
    plugins: [
      react(),
      {
        name: 'weatherops-tianji-proxy',
        configureServer(developmentServer) {
          developmentServer.middlewares.use(weatherForecastHandler)
        },
      },
    ],
  }
})
