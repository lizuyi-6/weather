import type { IncomingMessage, ServerResponse } from 'node:http'

export interface TianjiForecastHandlerOptions {
  environment?: Record<string, string | undefined>
  fetchImplementation?: typeof fetch
}

export type TianjiForecastHandler = (
  request: IncomingMessage,
  response: ServerResponse,
  next?: () => void,
) => Promise<void>

export function createTianjiForecastHandler(
  options?: TianjiForecastHandlerOptions,
): TianjiForecastHandler
