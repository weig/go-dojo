import { chromium } from 'playwright'
import { start } from '../server/index.ts'
import { Game } from '../server/games.ts'
import assert from 'node:assert/strict'

let installed = false
let loggedIn = false
let holdReply = false
let releaseReply!: () => void
const pendingReply = new Promise<void>((resolve) => {
  releaseReply = resolve
})
const moves = ['A1', 'A1', 'E5', 'PASS']
const app = await start(
  async () => [{ id: 'codex', name: 'Codex', version: '1', reason: installed ? '' : '未安装' }],
  (config) =>
    new Game(
      config,
      () => ({
        async ask() {
          if (holdReply) await pendingReply
          await new Promise((r) => setTimeout(r, 100))
          return JSON.stringify({ move: moves.shift() ?? 'D4' })
        },
        close() {},
      }),
      async () => [],
    ),
  async () => (loggedIn ? 'present' : 'missing'),
)
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
try {
  const context = await browser.newContext()
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const click = (value: string) => page.getByText(value, { exact: true }).click()
  await page.goto(app.url)
  await page.waitForSelector('text=暂无可用引擎', { state: 'attached' })
  assert(await page.locator('.primary').isDisabled())
  installed = true
  await click('重新检测')
  await page.waitForSelector('.ready.missing')
  assert(await page.locator('.primary').isDisabled())
  await page.getByText('codex login').waitFor()
  loggedIn = true
  await click('重新检测')
  await page.waitForSelector('.ready.present')
  page.once('dialog', (dialog) => dialog.dismiss())
  await click('测试连接')
  assert.equal(await page.locator('.ready.present').count(), 1)
  assert(!(await page.getByRole('switch').isChecked()))
  await click('开始对局')
  await page.locator('[aria-label="B1"]').click()
  await page.locator('[aria-label="A1白棋"]').waitFor()
  await page.locator('[aria-label="B1黑棋"]').click()
  await page.getByText('这里已有棋子').waitFor()
  await page.locator('[aria-label="A2"]').click()
  await page.locator('[aria-label="E5白棋"]').waitFor()
  assert(await page.locator('[aria-label="A1"]').count())
  await page.reload()
  await page.getByText('提 1 子', { exact: true }).waitFor()
  await click('停一手')
  await page.waitForSelector('.return')
  assert((await page.locator('.side').innerText()).includes('白方胜'))
  await click('再来一局')
  await page.waitForSelector('.board')
  await page.locator('[aria-label="J9"]').click()
  await click('认输')
  await click('确认认输')
  await click('返回设置')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.color button').first().click()
  await click('19 路')
  await click('允许 AI 查询互联网棋谱')
  await click('开始对局')
  await page.locator('[aria-label="D4黑棋"]').waitFor()
  assert.equal(await page.locator('.cell').count(), 361)
  assert.equal(await page.locator('text=无匹配棋谱').count(), 1)

  // Reproduce E5, F6, F5, G5 with both keyboard and mouse focus.
  await page.setViewportSize({ width: 1303, height: 828 })
  await page.goto(app.url)
  moves.push('E5', 'F5')
  await page.locator('.color button').first().click()
  await click('开始对局')
  await page.locator('[aria-label="E5黑棋"]').waitFor()
  await page.keyboard.press('Tab')
  await page.locator('[aria-label="F6"]').focus()
  const focused = page.locator('.cell:focus')
  assert.equal(await focused.evaluate((el) => getComputedStyle(el).outlineStyle), 'none')
  assert.equal(
    await focused.locator('.target').evaluate((el) => getComputedStyle(el).vectorEffect),
    'non-scaling-stroke',
  )
  await page.keyboard.press('Enter')
  await page.locator('[aria-label="F5黑棋"]').waitFor()
  holdReply = true
  await page.locator('[aria-label="G5"]').click()
  await page.locator('.locked [aria-label="G5白棋"]').waitFor()
  assert.equal(await focused.evaluate((el) => getComputedStyle(el).outlineStyle), 'none')
  assert.equal(await focused.locator('.target').evaluate((el) => getComputedStyle(el).stroke), 'none')
  const setup = await page.context().newPage()
  await setup.goto(app.url)
  await setup.waitForSelector('.ready')
  await app.close()
  for (const tab of [page, setup]) {
    await tab.getByText('与服务器的连接已断开').waitFor({ timeout: 4000 })
    assert.equal(await tab.getByText('开始对局').count(), 0)
  }
  assert.deepEqual(errors, [])
  console.log('浏览器对局、提子、重连、终局与手机布局通过')
} finally {
  releaseReply()
  await browser.close()
  if (app.server.listening) await app.close()
}
