import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { createTianjiForecastHandler } from './tjweatherProxy.mjs'

const DEFAULT_PORT = 4_173
const DIST_DIRECTORY = resolve(process.cwd(), 'dist')
const CONTENT_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.webp': 'image/webp',
}

function loadLocalEnvironmentFile() {
  const environmentFilePath = resolve(process.cwd(), '.env.local')
  if (!existsSync(environmentFilePath)) return

  const environmentLines = readFileSync(environmentFilePath, 'utf8').split(/\r?\n/)

  for (const environmentLine of environmentLines) {
    const trimmedLine = environmentLine.trim()
    if (!trimmedLine || trimmedLine.startsWith('#')) continue

    const separatorIndex = trimmedLine.indexOf('=')
    if (separatorIndex <= 0) continue

    const variableName = trimmedLine.slice(0, separatorIndex).trim()
    const variableValue = trimmedLine
      .slice(separatorIndex + 1)
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2')

    if (!process.env[variableName]) {
      process.env[variableName] = variableValue
    }
  }
}

function resolveStaticFilePath(requestPathname) {
  let decodedPathname

  try {
    decodedPathname = decodeURIComponent(requestPathname)
  } catch {
    return null
  }

  const relativePath = decodedPathname.replace(/^\/+/, '')
  const candidatePath = resolve(DIST_DIRECTORY, relativePath || 'index.html')
  const pathIsInsideDistribution = candidatePath === DIST_DIRECTORY
    || candidatePath.startsWith(`${DIST_DIRECTORY}${sep}`)

  if (!pathIsInsideDistribution) return null

  if (existsSync(candidatePath) && statSync(candidatePath).isFile()) {
    return candidatePath
  }

  return resolve(DIST_DIRECTORY, 'index.html')
}

function serveStaticApplication(request, response) {
  const requestUrl = new URL(request.url ?? '/', 'http://weatherops.local')
  const staticFilePath = resolveStaticFilePath(requestUrl.pathname)

  if (!staticFilePath || !existsSync(staticFilePath)) {
    response.statusCode = 404
    response.end('Not found')
    return
  }

  response.statusCode = 200
  response.setHeader(
    'Content-Type',
    CONTENT_TYPES[extname(staticFilePath).toLowerCase()] ?? 'application/octet-stream',
  )
  createReadStream(staticFilePath).pipe(response)
}

loadLocalEnvironmentFile()

const weatherForecastHandler = createTianjiForecastHandler()
const applicationServer = createServer((request, response) => {
  void weatherForecastHandler(request, response, () => {
    serveStaticApplication(request, response)
  })
})
const configuredPort = Number(process.env.PORT)
const serverPort = Number.isInteger(configuredPort) && configuredPort > 0
  ? configuredPort
  : DEFAULT_PORT

applicationServer.listen(serverPort, '0.0.0.0', () => {
  console.log(`WeatherOps server listening on http://0.0.0.0:${serverPort}`)
})
