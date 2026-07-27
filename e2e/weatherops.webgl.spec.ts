import { expect, test } from '@playwright/test'

test.use({ reducedMotion: 'no-preference' })

test.describe('WeatherOps WebGL sandbox', () => {
  test.describe.configure({ mode: 'serial' })

  test('renders, changes spatial level, and recovers from context loss', async ({ page }) => {
    test.setTimeout(60_000)
    await page.goto('/?weather=demo', { waitUntil: 'domcontentloaded' })

    const webGLSandbox = page.getByRole('region', { name: '行业三维示意沙盘' })
    await expect(webGLSandbox).toBeVisible({ timeout: 30_000 })
    await expect(webGLSandbox).toHaveAttribute('data-quality', /^(high|medium|low)$/)

    const webGLCanvas = webGLSandbox.locator('canvas')
    await expect(webGLCanvas).toBeVisible({ timeout: 30_000 })

    const renderingContextState = await webGLCanvas.evaluate((canvasElement) => {
      const canvas = canvasElement as HTMLCanvasElement
      const renderingContext = canvas.getContext('webgl2') ?? canvas.getContext('webgl')

      if (!renderingContext) {
        return {
          version: 'unavailable',
          isContextLost: true,
          drawingBufferWidth: 0,
          drawingBufferHeight: 0,
        }
      }

      const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined'
        && renderingContext instanceof WebGL2RenderingContext

      return {
        version: isWebGL2 ? 'webgl2' : 'webgl',
        isContextLost: renderingContext.isContextLost(),
        drawingBufferWidth: renderingContext.drawingBufferWidth,
        drawingBufferHeight: renderingContext.drawingBufferHeight,
      }
    })

    expect(renderingContextState.version).not.toBe('unavailable')
    expect(renderingContextState.isContextLost).toBe(false)
    expect(renderingContextState.drawingBufferWidth).toBeGreaterThan(0)
    expect(renderingContextState.drawingBufferHeight).toBeGreaterThan(0)

    const siteViewButton = webGLSandbox.getByRole('button', { name: /场地精查/ })
    await siteViewButton.click()
    await expect(webGLSandbox).toHaveAttribute('data-view-level', 'site')
    await expect(siteViewButton).toHaveAttribute('aria-pressed', 'true')

    await webGLCanvas.evaluate((canvasElement) => {
      const canvas = canvasElement as HTMLCanvasElement
      const renderingContext = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
      const loseContextExtension = renderingContext?.getExtension('WEBGL_lose_context')

      if (!loseContextExtension) {
        throw new Error('WEBGL_lose_context is unavailable in the test browser.')
      }

      loseContextExtension.loseContext()
    })

    await expect(page.getByText('WebGL 运行中断，已切换到静态等轴测沙盘')).toBeVisible({
      timeout: 10_000,
    })
    await expect(page.getByRole('region', { name: '低空城市静态等轴测沙盘' })).toBeVisible({
      timeout: 10_000,
    })
    await expect(webGLSandbox).toHaveCount(0)
  })
})
