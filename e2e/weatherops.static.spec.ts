import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

test.use({ reducedMotion: 'reduce' })

async function openStaticWorkspace(page: Page) {
  await page.goto('/?sandbox=static&weather=demo', { waitUntil: 'domcontentloaded' })

  const staticSandbox = page.getByRole('region', {
    name: '低空城市静态等轴测沙盘',
  })

  await expect(staticSandbox).toBeVisible({ timeout: 15_000 })
  await expect(staticSandbox).toHaveAttribute('data-quality', 'static')
  return staticSandbox
}

async function analyzeCurrentMission(page: Page): Promise<void> {
  await page.getByRole('button', { name: '确认参数并分析' }).click()
  await expect(page.locator('.decision-hero')).not.toHaveClass(
    /awaiting-confirmation|evaluating/,
    { timeout: 10_000 },
  )
}

test.describe('WeatherOps functional workspace', () => {
  test('runs the recommended solar inspection and links time to space', async ({ page }) => {
    const pageErrors: Error[] = []
    page.on('pageerror', (pageError) => pageErrors.push(pageError))
    const staticSandbox = await openStaticWorkspace(page)

    await expect(page.locator('.mission-context')).toContainText('雄安新区光伏园区')
    await expect(staticSandbox.locator('.sandbox-fallback-title h2')).toHaveText('冀中低空运营示范城')
    await expect(staticSandbox.locator('.sandbox-fallback-title')).toContainText('能源智造西区')
    await expect(page.getByText('SNAPSHOT / 非实时')).toBeVisible()

    const spatialLevelGroup = staticSandbox.getByRole('group', { name: '空间层级' })
    const siteViewButton = spatialLevelGroup.getByRole('button', { name: '场地', exact: true })
    await siteViewButton.click()
    await expect(staticSandbox).toHaveAttribute('data-view-level', 'site')
    await expect(siteViewButton).toHaveAttribute('aria-pressed', 'true')

    await analyzeCurrentMission(page)

    await expect(page.getByRole('heading', { name: '推荐执行' })).toBeVisible()
    await expect(page.locator('.primary-window-time')).toContainText('09:10 - 09:50')
    await expect(page.getByRole('region', { name: '24 小时时间导演台' })).toBeVisible()
    await expect(page.locator('.time-director-frame')).toHaveCount(24)

    const pauseButton = page.getByRole('button', { name: '暂停时间轴' })
    if (await pauseButton.isVisible()) await pauseButton.click()

    const inspectedFrame = page.locator('.time-director-frame').nth(16)
    await inspectedFrame.click()
    await expect(inspectedFrame).toHaveAttribute('aria-current', 'time')
    await expect(
      staticSandbox.locator('.sandbox-fallback-metrics > div').first().locator('strong'),
    ).toHaveText('6.8')
    await expect(staticSandbox.locator('.sandbox-fallback-snapshot')).toContainText('16:00')
    await expect(staticSandbox.locator('.sandbox-fallback-route-card')).toContainText('不在已校核任务窗口内')
    await expect(staticSandbox).toHaveAttribute('data-risk-state', 'unknown')

    await page.getByRole('button', { name: '沉浸推演' }).click()
    await expect(page.locator('.app-shell')).toHaveClass(/cinema-mode/)
    await page.getByRole('button', { name: '退出沉浸' }).click()
    await expect(page.locator('.app-shell')).not.toHaveClass(/cinema-mode/)
    expect(pageErrors).toEqual([])
  })

  test('reschedules the wind inspection away from the unsafe morning', async ({ page }) => {
    const staticSandbox = await openStaticWorkspace(page)
    await page.getByRole('button', { name: /自动改期/ }).click()

    await expect(page.locator('.mission-context')).toContainText('张家口山地风场')
    await expect(staticSandbox).toHaveAttribute('data-scenario-id', 'reschedule')
    await expect(staticSandbox).toHaveAttribute('data-view-level', 'site')
    await expect(staticSandbox.locator('.sandbox-fallback-title')).toContainText('山地能源北区')
    await analyzeCurrentMission(page)

    await expect(page.getByRole('heading', { name: '建议改期执行' })).toBeVisible()
    await expect(page.locator('.primary-window-time')).toContainText('10:10 - 11:10')
    await expect(staticSandbox.locator('.sandbox-fallback-title')).toContainText('合成无缝城市示意')
  })

  test('blocks the wetland mission without presenting an approved route', async ({ page }) => {
    const staticSandbox = await openStaticWorkspace(page)
    await page.getByRole('button', { name: /禁止执行/ }).click()

    await expect(page.locator('.mission-context')).toContainText('白洋淀河道巡查段')
    await expect(staticSandbox).toHaveAttribute('data-scenario-id', 'no-window')
    await expect(staticSandbox.locator('.sandbox-fallback-title')).toContainText('水域生态东区')
    await analyzeCurrentMission(page)

    await expect(page.getByRole('heading', { name: '不建议执行' })).toBeVisible()
    await expect(page.locator('.primary-window-time')).toContainText('未来 24h')
    await expect(staticSandbox.locator('.sandbox-fallback-route-card')).toContainText('航路封闭')
    await expect(staticSandbox.locator('.sandbox-fallback-route-card')).toContainText('禁止生成执行航路')
    await expect(staticSandbox).toHaveAttribute('data-risk-state', 'blocked')
  })

  test('keeps detailed configuration in a secondary accessible drawer', async ({ page }) => {
    await openStaticWorkspace(page)
    await page.getByRole('button', { name: '编辑完整任务参数' }).click()

    const missionDialog = page.getByRole('dialog', { name: '完整任务参数' })
    await expect(missionDialog).toBeVisible()
    await expect(missionDialog.getByRole('button', { name: '关闭' })).toBeFocused()
    await expect(missionDialog.getByLabel('自然语言任务')).toBeVisible()
    await expect(missionDialog.getByLabel('任务地点')).toHaveValue('雄安新区光伏园区')

    await page.keyboard.press('Shift+Tab')
    await expect(missionDialog.getByRole('button', { name: '确认参数并分析' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(missionDialog.getByRole('button', { name: '关闭' })).toBeFocused()

    const desiredStartInput = missionDialog.getByLabel('期望开始')
    await desiredStartInput.fill('')
    await expect(page.getByText('未填写', { exact: true })).toBeVisible()
    await expect(page.locator('.fatal-error')).toHaveCount(0)
    await desiredStartInput.fill('2026-07-26T09:00')

    await missionDialog.getByRole('button', { name: '关闭' }).click()
    await expect(missionDialog).toBeHidden()
    await expect(page.getByRole('button', { name: '编辑完整任务参数' })).toBeFocused()
  })

  test('renders the static isometric fallback when reduced motion is requested', async ({ page }) => {
    const staticSandbox = await openStaticWorkspace(page)
    await expect(staticSandbox).toContainText('NON-LIVE SNAPSHOT')
    await expect(staticSandbox).toContainText('SVG / CSS · STATIC PROFILE')
  })

  test('has no serious accessibility violations in the decision workspace', async ({ page }) => {
    await openStaticWorkspace(page)
    await analyzeCurrentMission(page)

    const accessibilityResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    const seriousViolations = accessibilityResults.violations.filter((violation) => (
      violation.impact === 'serious' || violation.impact === 'critical'
    ))

    expect(seriousViolations).toEqual([])
  })
})
