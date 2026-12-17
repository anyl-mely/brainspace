import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { AiError } from '../../backend/dist/modules/ai/ai-error.js'
import { startFlashcardFixture } from './flashcard-fixture.mjs'

const { hash } = createRequire(new URL('../../backend/package.json', import.meta.url))('bcryptjs')
const { chromium } = await import(
  process.argv[2] ? pathToFileURL(process.argv[2]).href : 'playwright-core'
)
const mode = process.argv[3] ?? '--manual'
if (!['--smoke', '--matrix', '--manual'].includes(mode)) throw Error('Unknown mode')
if (
  process.env.AI_API_KEY ||
  process.env.GEMINI_API_KEY ||
  process.env.GOOGLE_API_KEY ||
  Object.entries(process.env).some(
    ([key, value]) =>
      /^AI_.*(ENABLED|CONFIRMED)$/.test(key) && value && value !== '0' && value !== 'false',
  )
)
  throw Error('AI must be OFF')
const manual = mode === '--manual'
const dims =
  mode === '--matrix'
    ? [
        [320, 568],
        [390, 844],
        [768, 1024],
        [1280, 720],
        [1440, 900],
      ]
    : [[1280, 720]]

const variant = process.argv[4]
if (!['OFF', 'MOCK'].includes(variant)) throw Error('Choose OFF or MOCK')
const port = manual ? 15511 : 15512
const origin = 'http://127.0.0.1:' + port
const api = '/api/v1/learning-paths'
const stages = [
  ['JSX và component', 'Tạo thẻ hồ sơ bằng JSX, truyền nội dung qua props.', 'React'],
  ['Quản lý trạng thái', 'Tạo bộ đếm và cập nhật giao diện khi nhấn nút.', 'State'],
  ['Làm việc với danh sách', 'Thêm và lọc các việc cần làm bằng useState.', 'State'],
  ['Xây dựng ứng dụng nhỏ', 'Ghép các component thành bảng theo dõi học tập.', 'Dự án'],
]
function fixture() {
  let calls = 0
  return {
    metadata: {
      provider: 'mock',
      generationModel: 'fixture',
      embeddingModel: 'none',
      dimension: 2,
      formatVersion: 'v1',
    },
    get calls() {
      return calls
    },
    generate: (input, _, dispatch) =>
      dispatch(async () => {
        calls++
        const settings = JSON.parse(input.context[0])
        assert.equal(input.context.length, 1)
        assert.deepEqual(Object.keys(settings).sort(), [
          'goal',
          'level',
          'minutesPerDay',
          'targetDays',
        ])
        assert.equal(input.maxOutputTokens, 1024)
        const { goal, targetDays, minutesPerDay } = settings
        const budget = targetDays * minutesPerDay
        const items = stages.map(([title, description, topicLabel], i) => ({
          title,
          description,
          topicLabel,
          estimatedMinutes: Math.floor(budget / 4) + (i < budget % 4 ? 1 : 0),
        }))
        if (goal.startsWith('[JSON]')) return { value: '{' }
        if (goal.startsWith('[SCHEMA]')) items[0].status = 'COMPLETED'
        if (goal.startsWith('[SUM]')) items[0].estimatedMinutes++
        if (goal.startsWith('[TIMEOUT]')) throw new AiError('PROVIDER_TIMEOUT')
        if (goal.startsWith('[OFFLINE]')) throw new AiError('PROVIDER_UNAVAILABLE')
        if (goal.startsWith('[RATE]')) throw new AiError('PROVIDER_RATE_LIMITED')
        return { value: JSON.stringify({ title: 'ReactJS từ nền tảng đến ứng dụng', items }) }
      }),
  }
}

test('PATH-02 · LP01–LP06 · ' + variant, async (t) => {
  const provider = fixture()
  const { db, apiPort, mock } = await startFlashcardFixture(
    t,
    port,
    'ANALYTICS',
    Date.now,
    undefined,
    variant === 'MOCK' ? provider : undefined,
  )
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: !manual,
    handleSIGINT: false,
  })
  const users = []
  const stop = () => void browser.close()
  process.once('SIGINT', stop)
  t.diagnostic('Chrome ' + browser.version() + ' | FE ' + port + ' | API ' + apiPort)
  async function account(displayName, role) {
    const password = randomBytes(16).toString('hex') + 'Aa1!'
    const user = await db.user.create({
      data: {
        email: randomUUID() + '@example.test',
        passwordHash: await hash(password, 10),
        displayName,
        role,
        emailVerifiedAt: new Date(),
      },
      select: { id: true, email: true, role: true },
    })
    users.push(user.id)
    return { ...user, password }
  }
  async function login(page, who, path) {
    await page.goto(origin + path)
    await page.locator('input[type=email]').fill(who.email)
    await page.locator('input[type=password]').fill(who.password)
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  }
  try {
    for (const [width, height] of dims)
      await t.test(width + '×' + height, async (t) => {
        const viewport = { width, height }
        const a = await account('An Nguyễn', width === 768 ? 'INSTRUCTOR' : 'STUDENT')
        const b = await account('Bình Trần', 'INSTRUCTOR')
        const ownerId = a.id
        const counts = () =>
          Promise.all([
            db.learningPath.count({ where: { ownerId } }),
            db.learningPathItem.count({ where: { path: { ownerId } } }),
            db.topic.count({ where: { ownerId } }),
          ])
        const page = await browser.newPage({ viewport })
        const main = page.getByRole('main')
        const button = (name, root = page) => root.getByRole('button', { name, exact: true })
        const dialog = page.getByRole('dialog')
        const goal = main.getByLabel('Mục tiêu học tập')
        const requests = []
        const unsafe = []
        page.on('request', (req) => {
          const url = new URL(req.url())
          if (
            url.protocol.startsWith('http') &&
            ![origin, 'http://127.0.0.1:' + apiPort, 'http://localhost:' + apiPort].includes(
              url.origin,
            )
          )
            unsafe.push('external')
          if (
            url.pathname.startsWith(api) &&
            Array.from(url.searchParams.keys()).some((k) =>
              ['goal', 'requestKey', 'title'].includes(k),
            )
          )
            unsafe.push('query')
          if (req.method() === 'POST' && [api, api + '/generate'].includes(url.pathname))
            requests.push(req)
        })
        page.on('pageerror', () => unsafe.push('pageerror'))
        const capture = async (label) => {
          assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
            0,
            label + ' overflow',
          )
          if (process.env.PATH_SCREENSHOTS)
            await page.screenshot({
              path: join(process.env.PATH_SCREENSHOTS, 'lp-' + label + '-' + width + '.png'),
              animations: 'disabled',
              fullPage: !(await dialog.isVisible()),
            })
        }
        const response = (path, method = 'POST') =>
          page.waitForResponse(
            (r) => new URL(r.url()).pathname === path && r.request().method() === method,
          )
        await login(page, a, '/app/paths')
        await main.getByText('Bạn chưa có lộ trình nào').waitFor()
        if (manual) {
          const other = await browser.newPage({ viewport })
          await login(other, b, '/app/paths')
          await other.getByText('Bạn chưa có lộ trình nào').waitFor()
          await page.bringToFront()
          console.log('A STUDENT · B INSTRUCTOR | Đóng cửa sổ A hoặc Ctrl+C để dọn fixture.')
          if (!page.isClosed()) await new Promise((resolve) => page.once('close', resolve))
          return
        }
        const initial = provider.calls
        await main.getByRole('link', { name: 'Tạo lộ trình' }).click()
        await button('Tạo bằng AI').press('Enter')
        if (variant === 'OFF') {
          await main.getByText('AI hiện không khả dụng').waitFor()
          await capture('01-off')
          await button('Chuyển sang thủ công').click()
          await main.getByLabel('Tiêu đề', { exact: true }).fill('ReactJS trong 30 ngày')
          await goal.fill('Tự xây dựng ứng dụng bằng React')
          await button('Tạo lộ trình').click()
          await main.getByText('0/0 nhiệm vụ đã hoàn thành').waitFor()
          await button('Thêm nhiệm vụ').click()
          await main.getByLabel('Tên nhiệm vụ').fill('Viết component')
          await main.getByLabel('Chủ đề', { exact: true }).fill('React')
          await button('Lưu nhiệm vụ').click()
          await main.getByText('0/1 nhiệm vụ đã hoàn thành').waitFor()
          await main.getByLabel('Trạng thái Viết component').selectOption('COMPLETED')
          await main.getByText('100%', { exact: true }).waitFor()
          await capture('01-manual')
          assert.deepEqual(await counts(), [1, 1, 1])
          assert.equal(requests.length, 1)
          assert.equal(provider.calls, 0)
          t.diagnostic('LP01 OFF → manual 1/1/1 | 100% | dispatch=0')
        } else {
          await button('Dùng ví dụ ReactJS').click()
          await main.getByText(/3\.600 phút \(60 giờ\)/).waitFor()
          await capture('02-input')
          await button('Tạo bản nháp').press('Enter')
          await dialog.getByText(/Google có thể/).waitFor()
          await capture('02-consent')
          const focused = (locator) => locator.evaluate((node) => node === document.activeElement)
          assert.ok(await focused(button('Hủy', dialog)))
          await page.keyboard.press('Tab')
          assert.ok(await focused(button('Đồng ý gửi', dialog)))
          await page.keyboard.press('Shift+Tab')
          await page.keyboard.press('Space')
          await dialog.waitFor({ state: 'hidden' })
          assert.equal(requests.length, 0)
          assert.equal(provider.calls, initial)
          async function generate(status, again = false) {
            await button(again ? 'Tạo lại bản nháp' : 'Tạo bản nháp').click()
            const [result] = await Promise.all([
              response(api + '/generate'),
              button('Đồng ý gửi', dialog).press('Enter'),
            ])
            assert.equal(result.status(), status)
            assert.match(result.headers()['cache-control'], /no-store/)
            const body = result.request().postDataJSON()
            assert.deepEqual(Object.keys(body).sort(), [
              'confirmProviderTransfer',
              'goal',
              'level',
              'minutesPerDay',
              'requestKey',
              'targetDays',
            ])
            assert.equal(body.confirmProviderTransfer, true)
            if (status === 200) await main.getByText(/Bản nháp do AI tạo/).waitFor()
            return result
          }
          const draft = await (await generate(200)).json()
          assert.equal(
            draft.data.items.reduce((n, i) => n + i.estimatedMinutes, 0),
            3600,
          )
          assert.equal(draft.data.level, 'BEGINNER')
          assert.deepEqual(await counts(), [0, 0, 0])
          assert.equal(provider.calls, initial + 1)
          await capture('02-preview')
          t.diagnostic(
            'LP02 cancel=0 | POST 200 | dispatch=1 | 4 tasks · 3600 min | DB path/item/topic=0/0/0',
          )
          async function remove(i) {
            await button('Xóa nhiệm vụ ' + i).click()
            await button('Xóa nhiệm vụ', dialog).click()
          }
          if (width === 1280) {
            for (let i = 4; i; i--) await remove(i)
            await main.getByText(/Thêm ít nhất một nhiệm vụ/).waitFor()
            assert.ok(await button('Lưu lộ trình').isDisabled())
            await generate(200, true)
            await button('Sửa nhiệm vụ 1').waitFor()
            for (const [fault, status, message] of [
              ['JSON', 502, /Bản nháp trả về không hợp lệ/],
              ['SCHEMA', 502, /Bản nháp trả về không hợp lệ/],
              ['SUM', 502, /Bản nháp trả về không hợp lệ/],
              ['TIMEOUT', 504, /AI phản hồi quá lâu/],
              ['OFFLINE', 503, /AI hiện không khả dụng/],
              ['RATE', 429, /Quá nhiều yêu cầu/],
            ]) {
              await goal.fill('[' + fault + ']')
              await generate(status, true)
              await main.getByRole('alert').filter({ hasText: message }).waitFor()
              assert.equal(await goal.inputValue(), '[' + fault + ']')
              await button('Sửa nhiệm vụ 1').waitFor()
              if (fault === 'JSON') await capture('05-error')
            }
            const [clock] = await db.$queryRaw`SELECT clock_timestamp() as now`
            await db.aiUsageLog.createMany({
              data: Array.from({ length: 20 }, () => ({
                userId: ownerId,
                operation: 'GENERATE_TEXT',
                requestKey: randomUUID(),
                status: 'SUCCESS',
                dispatchedAt: clock.now,
              })),
            })
            const used = provider.calls
            await goal.fill('Thực hành ReactJS')
            await generate(429, true)
            await main.getByText(/Đã hết hạn mức AI/).waitFor()
            assert.equal(provider.calls, used)
            await capture('05-quota')
            t.diagnostic(
              'LP05 502 JSON/schema/sum · 504 · 503 · 429 provider/quota | quota dispatch=0 | draft retained',
            )
          }
          const beforeSave = provider.calls
          const title = 'Ứng dụng ReactJS đầu tiên'
          const objective = 'Hoàn thành ứng dụng theo dõi việc học'
          await main.getByLabel('Tiêu đề lộ trình').fill(title)
          await goal.fill(objective)
          await button('Sửa nhiệm vụ 1').click()
          const first = 'Tạo thẻ học viên'
          await main.getByLabel('Tên nhiệm vụ').fill(first)
          await main.getByLabel('Chủ đề', { exact: true }).fill('React JS')
          await main.getByLabel('Mô tả').fill('Tạo thẻ có tên và ảnh đại diện.')
          const minutes = main.getByLabel('Thời lượng (phút)')
          await minutes.fill('901')
          await main.getByText(/Tổng thời lượng vượt/).waitFor()
          assert.ok(await button('Lưu lộ trình').isDisabled())
          await capture('03-budget')
          await minutes.fill('600')
          await button('Xong nhiệm vụ 1').click()
          await button('Đưa nhiệm vụ 1 xuống').press('Enter')
          await main.getByText('Đã chuyển nhiệm vụ đến vị trí 2.').waitFor()
          assert.ok(
            await button('Đưa nhiệm vụ 2 xuống').evaluate(
              (node) => node === document.activeElement,
            ),
          )
          await remove(3)
          await button('+ Thêm nhiệm vụ').click()
          const last = 'Kiểm thử component'
          await main.getByLabel('Tên nhiệm vụ').fill(last)
          await main.getByLabel('Chủ đề', { exact: true }).fill(' react   JS ')
          await minutes.fill('1200')
          await button('Xong nhiệm vụ 4').click()
          await capture('03-edited')
          await button('Lưu lộ trình').click()
          await dialog.getByText(/theo thứ tự/).waitFor()
          await capture('04-confirm')
          assert.deepEqual(await counts(), [0, 0, 0])
          t.diagnostic(
            'LP03 validation · edit/add/delete · keyboard reorder | DB path/item/topic=0/0/0',
          )
          const receipt = JSON.stringify(['learning-path', ownerId, a.role, 'create'])
          const stored = () => page.evaluate((key) => sessionStorage.getItem(key), receipt)
          const lost = width === 1280 || width === 390
          if (lost) {
            let firstRequest
            await page.route('**' + api, (route) => {
              if (route.request().method() !== 'POST') return route.continue()
              if (!firstRequest) {
                firstRequest = route.request()
                return route.abort('failed')
              }
              return route.fulfill({
                status: 429,
                json: { success: false, error: { code: 'RATE_LIMITED', message: 'Fixture' } },
              })
            })
            await button('Xác nhận lưu', dialog).click()
            await main.getByText(/Chưa nhận được xác nhận lưu/).waitFor()
            const key = firstRequest.postDataJSON().requestKey
            assert.ok((await stored()) === key)
            const lookup = () =>
              page.waitForResponse(
                (r) =>
                  r.request().method() === 'GET' && new URL(r.url()).pathname.startsWith(api + '/'),
              )
            const [early] = await Promise.all([lookup(), button('Kiểm tra kết quả').click()])
            assert.equal(early.status(), 404)
            await main.getByText(/Chưa tìm thấy lộ trình/).waitFor()
            await button('Gửi lại yêu cầu lưu').click()
            const [later] = await Promise.all([
              response(api),
              button('Xác nhận lưu', dialog).click(),
            ])
            assert.equal(later.status(), 429)
            await main.getByText(/Quá nhiều yêu cầu/).waitFor()
            await button('Kiểm tra kết quả').waitFor()
            assert.ok(later.request().postDataJSON().requestKey === key && (await stored()) === key)
            assert.ok(await focused(main.getByRole('alert').locator('..')))
            await page.keyboard.press('Tab')
            assert.ok(await focused(button('Kiểm tra kết quả')))
            await capture('05-recovery')
            page.once('dialog', (d) => d.accept())
            await page.reload()
            await main.getByText(/Chưa xác nhận được lần lưu trước/).waitFor()
            assert.ok((await stored()) === key)
            assert.deepEqual(await counts(), [0, 0, 0])
            // Release the held request to Express once, without delivering its response to React.
            const late = await page.request.fetch(firstRequest)
            assert.equal(late.status(), 201)
            const [found] = await Promise.all([lookup(), button('Kiểm tra kết quả').click()])
            assert.equal(found.status(), 200)
            t.diagnostic('LP05 lost → GET 404 → POST 429 same key → reload → delayed 201 → GET 200')
          } else {
            const [created] = await Promise.all([
              response(api),
              button('Xác nhận lưu', dialog).click(),
            ])
            assert.equal(created.status(), 201)
          }
          await main.getByText('0/4 nhiệm vụ đã hoàn thành').waitFor()
          await main.getByText('0%', { exact: true }).waitFor()
          assert.equal(await stored(), null)
          assert.deepEqual(await counts(), [1, 4, 3])
          const path = await db.learningPath.findFirstOrThrow({
            where: { ownerId },
            include: { items: { orderBy: { sortOrder: 'asc' } } },
          })
          const names = [stages[1][0], first, stages[3][0], last]
          assert.equal(path.title, title)
          assert.equal(path.goal, objective)
          assert.deepEqual(
            path.items.map((i) => i.title),
            names,
          )
          assert.deepEqual(
            path.items.map((i) => i.estimatedMinutes),
            [900, 600, 900, 1200],
          )
          assert.ok(
            path.items.every((row, i) => row.status === 'NOT_STARTED' && row.sortOrder === i),
          )
          assert.ok(path.items[1].topicId && path.items[1].topicId === path.items[3].topicId)
          assert.equal(
            requests.filter((r) => new URL(r.url()).pathname === api).length,
            lost ? 2 : 1,
          )
          assert.equal(provider.calls, beforeSave)
          await capture('04-detail')
          for (let i = 0; i < 2; i++) {
            await main.getByLabel('Trạng thái ' + names[i]).selectOption('COMPLETED')
            await main.getByText((i + 1) * 25 + '%', { exact: true }).waitFor()
          }
          await page.reload()
          await main.getByText('50%', { exact: true }).waitFor()
          await main.getByRole('link', { name: 'Danh sách lộ trình' }).click()
          await main.getByRole('link', { name: title, exact: true }).waitFor()
          await main.getByText('50%', { exact: true }).waitFor()
          if (width < 1024) await page.locator('button[data-nav-toggle]').click()
          await page.getByRole('link', { name: 'Phân tích học tập', exact: true }).click()
          const bar = main.getByRole('progressbar', { name: 'Tiến độ lộ trình' })
          await bar.waitFor()
          assert.equal(await bar.getAttribute('value'), '50')
          await capture('04-analytics')
          t.diagnostic('LP04 201 | DB 1/4/3 | 0 → 50% list/detail/analytics | confirm dispatch=0')
          if (width === 1280) {
            const other = await browser.newPage({ viewport })
            const url = '/app/paths/' + path.id
            const [deny] = await Promise.all([
              other.waitForResponse((r) => new URL(r.url()).pathname === api + '/' + path.id),
              login(other, b, url),
            ])
            assert.equal(deny.status(), 404)
            await other.getByText(/Không tìm thấy dữ liệu/).waitFor()
            assert.equal(await other.getByText(title).count(), 0)
            await other.close()
            await page.goto(origin + '/app/paths/new')
            await button('Tạo bằng AI').click()
            await button('Dùng ví dụ ReactJS').click()
            await db.session.updateMany({
              where: { userId: ownerId },
              data: { revokedAt: new Date() },
            })
            await generate(401)
            await button('Xác thực lại').waitFor()
            assert.equal(await goal.count(), 0)
            assert.equal(provider.calls, beforeSave)
            await capture('06-revoke')
            t.diagnostic('LP06 B → 404 | revoked A → 401 | no disclosure')
          }
        }
        assert.deepEqual(unsafe, [])
        t.diagnostic('LP06 ' + a.role + ' · keyboard | overflow=0 | external HTTP=0')
        await page.close()
      })
  } finally {
    process.off('SIGINT', stop)
    await browser.close()
    const ids = { in: users }
    await db.$transaction([
      db.aiUsageLog.deleteMany({ where: { userId: ids } }),
      db.learningPath.deleteMany({ where: { ownerId: ids } }),
      db.topic.deleteMany({ where: { ownerId: ids } }),
      db.user.deleteMany({ where: { id: ids } }),
    ])
    assert.equal(await db.user.count({ where: { id: ids } }), 0)
    assert.equal(mock.calls, 0)
    t.diagnostic('Cleanup PASS | users left=0 | mock calls=' + provider.calls)
  }
})
