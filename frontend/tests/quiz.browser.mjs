// Run from frontend after building backend. Uses the local two-origin configuration.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { AiError } from '../../backend/dist/modules/ai/ai-error.js'
import { processNextDocument } from '../../backend/dist/modules/library/document-worker.js'
import { readFile } from 'node:fs/promises'
import { startFlashcardFixture } from './flashcard-fixture.mjs'

const { hash } = createRequire(new URL('../../backend/package.json', import.meta.url))('bcryptjs')
const { chromium } = await import(
  process.argv[2] ? pathToFileURL(process.argv[2]).href : 'playwright-core'
)

const review = process.argv[3]
const scenario = process.argv[4] ?? '--manual'
const verifyFault = process.argv[5] === '--smoke'
const matrix = scenario === '--matrix'
const manual = scenario === '--manual'
const fault = scenario.slice(2)
if (
  !['OFF', 'MOCK'].includes(review) ||
  !['--matrix', '--manual', '--smoke', '--malformed', '--timeout', '--quota', '--stale'].includes(
    scenario,
  ) ||
  (review === 'OFF' && !manual && scenario !== '--smoke' && !matrix)
)
  throw Error('Use OFF or MOCK')
if (process.env.AI_API_KEY || process.env.AI_GEMINI_FREE_TIER_CONFIRMED === '1')
  throw Error('Fixtures only')
const uiPort = manual ? 15429 : 15439
const pdf = await readFile(
  new URL('../../spikes/rag-provider/fixtures/documents/react-fundamentals.pdf', import.meta.url),
)
const txt = await readFile(
  new URL('../../spikes/rag-provider/fixtures/documents/react-learning-notes.txt', import.meta.url),
)
const examples = [
  [
    'Props có vai trò gì trong React?',
    [
      'Truyền dữ liệu từ cha xuống con',
      'Quản lý cơ sở dữ liệu',
      'Biên dịch CSS',
      'Cấp quyền truy cập',
    ],
    0,
    'Component con nhận dữ liệu từ component cha thông qua props.',
    'Props',
  ],
  [
    'Hook nào dùng để khai báo state?',
    ['useRef', 'useState', 'useEffect', 'useMemo'],
    1,
    'useState cung cấp giá trị state hiện tại và hàm cập nhật.',
    'State',
  ],
  [
    'Khi hiển thị danh sách, key nên có đặc điểm gì?',
    ['Luôn thay đổi', 'Giống nhau', 'Ổn định và duy nhất giữa các phần tử cùng cấp', 'Luôn là số'],
    2,
    'Key ổn định giúp React nhận diện từng phần tử qua các lần cập nhật.',
    'Danh sách',
  ],
  [
    'Khi nào nên dùng useEffect?',
    ['Đặt tên biến', 'Định nghĩa kiểu', 'Nhập thư viện', 'Đồng bộ với hệ thống bên ngoài'],
    3,
    'Effect giúp đồng bộ component với hệ thống bên ngoài.',
    'Hooks',
  ],
  [
    'Giá trị của một controlled input thường đến từ đâu?',
    ['State của React', 'Tên tệp', 'Cấu hình máy chủ', 'Địa chỉ IP'],
    0,
    'Khi người dùng nhập liệu, onChange cập nhật state điều khiển ô nhập.',
    'Biểu mẫu',
  ],
]
function generate(input, mock) {
  mock.calls++
  if (fault === 'timeout') throw new AiError('PROVIDER_TIMEOUT')
  if (fault === 'malformed') return { value: '{"questions":[]}' }
  const chunks = input.context.map((s) => JSON.parse(s)).filter((c) => c.sourceId)
  const start = (Number(input.prompt.match(/cho nhóm (\d+)/)[1]) - 1) * 2
  const alternatives = [
    'Thành phần con nhận dữ liệu do cha cung cấp bằng cách nào?',
    'Hook nào cung cấp giá trị ban đầu và hàm cập nhật?',
    'Khi thứ tự phần tử thay đổi, React nhận diện phần tử bằng loại key nào?',
    'Tình huống nào thích hợp để thiết lập effect sau render?',
    'Trong biểu mẫu được kiểm soát, nguồn dữ liệu của ô nhập là gì?',
    'Muốn đưa tiêu đề vào component con, ta dùng props để làm gì?',
    'Một bộ đếm trong component hàm có thể lưu số hiện tại bằng hook nào?',
    'Nên chọn key như thế nào khi thêm một phần tử vào đầu danh sách?',
    'Đâu là nhiệm vụ phù hợp với effect trong vòng đời component?',
    'Sau sự kiện onChange, giá trị hiển thị của ô được kiểm soát do đâu quyết định?',
    'Khi component cha thay đổi tên hiển thị, props giúp thực hiện bước nào?',
    'Hook nào phù hợp để ghi nhớ trạng thái đóng mở của một hộp thoại?',
    'Các phần tử JSX cùng cấp trong kết quả map cần key như thế nào?',
    'Mục đích nào phù hợp khi dùng useEffect để kết nối một dịch vụ?',
    'Khi render lại, React lấy giá trị của controlled input từ đâu?',
  ]
  const questions = Array.from(
    { length: input.jsonSchema.properties.questions.maxItems },
    (_, i) => {
      const k = start + i
      const [prompt, options, correctIndex, explanation, topicLabel] = examples[k % examples.length]
      const source =
        chunks.find((c) =>
          c.content
            .toLowerCase()
            .includes(['props', 'usestate', 'key', 'useeffect', 'input'][k % 5]),
        ) ?? chunks[0]
      return {
        prompt: k < 5 ? prompt : alternatives[k - 5],
        options,
        correctIndex,
        explanation,
        topicLabel,
        sourceId: source.sourceId,
      }
    },
  )
  return { value: JSON.stringify({ questions }) }
}
test('QUIZ-01/02 #29 · isolated Chrome, API, Auth, PostgreSQL, Shared AI', async (t) => {
  const { db, storage, mock, indexer, apiPort } = await startFlashcardFixture(
    t,
    uiPort,
    review,
    Date.now,
    generate,
  )
  const users = []
  const browser = await chromium.launch({
    channel: 'chrome',
    headless:
      verifyFault || (!manual && !['malformed', 'timeout', 'quota', 'stale'].includes(fault)),
    handleSIGINT: false,
  })
  t.diagnostic('Chrome ' + browser.version())
  let interrupt
  const stop = new Promise((resolve) => {
    interrupt = () => {
      resolve()
      void browser.close()
    }
  })
  process.once('SIGINT', interrupt)
  const origin = 'http://127.0.0.1:' + uiPort
  async function login(page) {
    const email = randomUUID() + '@example.test'
    const password = randomBytes(20).toString('hex') + 'Aa1!'
    const { id } = await db.user.create({
      data: {
        email,
        displayName: 'Học viên',
        emailVerifiedAt: new Date(),
        passwordHash: await hash(password, 10),
      },
      select: { id: true },
    })
    users.push(id)
    await page.goto(origin + '/app/library/upload')
    await page.locator('input[type=email]').fill(email)
    await page.locator('input[type=password]').fill(password)
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
    await page.getByLabel('Chọn tệp', { exact: true }).waitFor()
    return id
  }
  try {
    for (const [width, height] of !matrix
      ? [[1280, 720]]
      : [
          [320, 568],
          [390, 844],
          [768, 1024],
          [1280, 720],
          [1440, 900],
        ]) {
      await t.test(width + '×' + height, async () => {
        const touch = width < 768
        const context = await browser.newContext({
          viewport: { width, height },
          hasTouch: touch,
          reducedMotion: width === 320 ? 'reduce' : 'no-preference',
        })
        const page = await context.newPage()
        page.setDefaultTimeout(15000)
        const errors = []
        page.on('dialog', (d) => void d.accept())
        page.on('pageerror', (e) => errors.push(e.name))
        let posts = 0
        page.on('request', (req) => {
          if (req.url().endsWith('/generate') && req.method() === 'POST') posts++
          if (/requestKey=|proof=|token=/i.test(req.url())) errors.push('private URL')
        })
        const main = page.getByRole('main')
        const button = (name) => main.getByRole('button', { name, exact: true })
        const link = (name) => main.getByRole('link', { name, exact: true })
        const dialog = page.getByRole('dialog')
        const confirm = (name) => dialog.getByRole('button', { name, exact: true }).click()
        async function check(name) {
          assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
            0,
            name,
          )
          if (process.env.QUIZ_SCREENSHOTS) {
            await page.mouse.move(1, 1)
            await page.evaluate(() => window.scrollTo(0, 0))
            await page.screenshot({
              path: join(process.env.QUIZ_SCREENSHOTS, name + '-' + width + '.png'),
              fullPage: true,
              animations: 'disabled',
            })
            if (name === 'detail' || name === 'preview') {
              if (touch) await main.evaluate((el) => el.scrollIntoView({ block: 'start' }))
              await page.screenshot({
                path: join(process.env.QUIZ_SCREENSHOTS, name + '-view-' + width + '.png'),
                animations: 'disabled',
              })
            }
          }
        }
        // F-01: hold the first POST until after a real reload. Only that POST
        // reaches the test API. The manual retry gets a synthetic 429.
        async function saveWithDelayedCommit(save, suffix, count) {
          if (width !== 390) return button(save).click()
          const url = 'http://127.0.0.1:' + apiPort + '/api/v1/quizzes' + suffix
          const before = await count()
          let first
          const keys = []
          await page.route(url, async (route) => {
            const request = route.request()
            if (request.method() !== 'POST') return route.continue()
            keys.push(request.postDataJSON().requestKey)
            if (!first) {
              first = request
              return route.abort()
            }
            return route.fulfill({
              status: 429,
              headers: { 'access-control-allow-origin': origin },
              json: { success: false, error: { code: 'RATE_LIMITED', message: 'Test' } },
            })
          })
          const lookup = button('Kiểm tra kết quả')
          await button(save).click()
          await lookup.click()
          await main.getByText(/Chưa tìm thấy bài/).waitFor()
          await button(save).click()
          await main.getByText(/Quá nhiều yêu cầu/).waitFor()
          await page.reload()
          await lookup.waitFor()
          assert.equal(await count(), before)
          const response = await page.request.fetch(first, { maxRedirects: 0 })
          assert.equal(response.status(), 201)
          await lookup.click()
          await link('Chỉnh sửa').waitFor()
          assert.equal(keys.length, 2)
          assert.ok(keys[0] && keys[0] === keys[1])
          assert.equal(await count(), before + 1)
          await page.unroute(url)
        }

        const ownerId = await login(page)
        async function upload(name, buffer, mimeType, title) {
          await main
            .getByLabel('Chọn tệp', { exact: true })
            .setInputFiles({ name, buffer, mimeType })
          await main.getByLabel('Tiêu đề', { exact: true }).fill(title)
          await button('Tải lên').click()
          await main.getByText(/UPLOADED/).waitFor()

          await processNextDocument(db, storage, ownerId)
          await page.reload()
          await button('Lập chỉ mục AI').click()
          await Promise.all([
            page.waitForResponse((r) => r.url().endsWith('/index') && r.status() === 202),
            confirm('Đồng ý gửi'),
          ])
          await indexer.drain()
        }
        await upload('react.txt', txt, 'text/plain', 'Ghi chú React')
        await page.goto(origin + '/app/library/upload')
        await upload('react.pdf', pdf, 'application/pdf', 'React căn bản')
        const where = { ownerId }
        const count = () => db.quiz.count({ where })
        assert.equal(await db.document.count({ where: { ...where, status: 'READY' } }), 2)
        if (fault === 'quota')
          await db.aiUsageLog.createMany({
            data: Array.from({ length: 20 }, () => ({
              userId: ownerId,
              operation: 'GENERATE_TEXT',
              requestKey: randomUUID(),
              status: 'SUCCESS',
              dispatchedAt: new Date(),
            })),
          })
        const list = origin + '/app/quizzes'
        await page.goto(list)
        await main.getByText('Chưa có bài kiểm tra', { exact: true }).waitFor()
        await link('+ Tạo bài kiểm tra').click()
        const field = (name) => main.getByLabel(name, { exact: true })
        await field('Tên bài kiểm tra').waitFor()
        if (review === 'OFF') {
          await main.getByText(/Tạo bằng AI đang tắt/).waitFor()
          assert.equal(await button('Tạo bằng AI').isDisabled(), true)
        } else
          await page.waitForFunction(() =>
            Array.from(document.querySelectorAll('button')).some(
              (b) => b.textContent === 'Tạo bằng AI' && !b.disabled,
            ),
          )
        assert.equal(posts, 0)
        if (fault === 'stale') {
          await page.route('**/quizzes/generate', async (route) => {
            if (route.request().method() !== 'POST') return route.continue()
            const response = await route.fetch({ maxRedirects: 0 })
            if (response.ok()) {
              const { data } = await response.json()
              await db.document.update({
                where: { id: data.documentId, ownerId },
                data: { updatedAt: new Date(Date.now() + 5000) },
              })
            }
            await route.fulfill({ response })
          })
        }
        if (verifyFault) {
          await button('Tạo bằng AI').click()
          await main.getByRole('button', { name: /TXT.*Ghi chú React/ }).click()
          await button('Tạo bản nháp').click()
          await confirm('Đồng ý gửi')
          const expected = {
            malformed: /AI chưa tạo đủ/,
            timeout: /hết thời gian tạo câu hỏi/,
            quota: /hết lượt AI/,
            stale: /Nguồn không còn khả dụng/,
          }
          await main.getByText(expected[fault]).waitFor()
          if (fault === 'stale') {
            assert.ok(await button('Xác nhận lưu bài').isDisabled())
            assert.equal(await main.getByText('Đoạn nguồn', { exact: true }).count(), 0)
          }
          assert.equal(posts, 1)
          assert.equal(await count(), 0)
          assert.equal(await db.topic.count({ where }), 0)
          await context.close()
          return
        }
        if (!matrix && scenario !== '--smoke') {
          console.info(
            'Quiz #29 · ' +
              review +
              ' ' +
              scenario +
              ' · ' +
              origin +
              ' · Đóng Chrome hoặc nhấn Ctrl+C để dọn fixture.',
          )
          await Promise.race([
            stop,
            new Promise((resolve) => {
              browser.once('disconnected', resolve)
              page.once('close', resolve)
            }),
          ])
          return
        }
        await button('Lưu bài kiểm tra').click()
        await main.getByText('Chọn một đáp án đúng.').waitFor()
        await check('validation')
        await field('Tên bài kiểm tra').fill('Câu hỏi thủ công')
        await field('Nội dung câu hỏi').fill('Hook nào giúp quản lý state?')
        for (const [i, v] of ['useEffect', 'useState', 'useMemo', 'ＵＳＥＭＥＭＯ'].entries())
          await field('Lựa chọn ' + 'ABCD'[i]).fill(v)
        await main.getByText('Lựa chọn bị trùng.').first().waitFor()
        await field('Lựa chọn D').fill('useRef')
        await field('Đáp án đúng A').focus()
        await page.keyboard.press('ArrowDown')
        assert.ok(await field('Đáp án đúng B').isChecked())
        await button('Đưa lựa chọn B lên').click()
        assert.ok(await field('Đáp án đúng A').isChecked())
        await field('Chủ đề').fill('Hooks')
        await field('Lời giải').fill('useState lưu trạng thái của component.')
        await button('Lưu bài kiểm tra').dblclick()
        await link('Chỉnh sửa').waitFor()
        assert.equal(await count(), 1)
        assert.equal(await main.getByText('useState lưu trạng thái của component.').count(), 0)
        await button('Xem đáp án và lời giải').click()
        await main.getByText('Đáp án đúng · A').waitFor()
        await link('Chỉnh sửa').click()
        await field('Tên bài kiểm tra').fill('Bài tập React')
        await button('Lưu thay đổi').click()
        await main.getByRole('heading', { name: 'Bài tập React' }).waitFor()
        await button('Xóa').focus()
        await button('Xóa').press('Enter')
        await confirm('Hủy')
        assert.ok(await button('Xóa').evaluate((el) => el === document.activeElement))
        await button('Xóa').click()
        await confirm('Xóa bài kiểm tra')
        await main.getByText('Chưa có bài kiểm tra', { exact: true }).waitFor()
        assert.equal(await count(), 0)
        if (review === 'MOCK') {
          await link('+ Tạo bài kiểm tra').click()
          await button('Tạo bằng AI').click()
          await main.getByRole('button', { name: /PDF.*React căn bản/ }).click()
          await main.getByRole('combobox', { name: 'Độ khó' }).selectOption('INTERMEDIATE')
          const initial = mock.calls
          await button('Tạo bản nháp').click()
          await dialog.getByText(/Tối đa 3 lượt AI/).waitFor()
          await check('consent')
          await confirm('Hủy')
          assert.equal(posts, 0)
          await button('Tạo bản nháp').click()
          await confirm('Đồng ý gửi')
          await button('Xác nhận lưu bài').waitFor()
          assert.equal(mock.calls, initial + 3)
          assert.equal(await count(), 0)
          await main.getByText(/Đoạn nguồn · Trang/).waitFor()
          await field('Tên bài kiểm tra').fill('Kiến thức nền tảng React')
          await field('Nội dung câu hỏi').fill('Props được dùng để làm gì trong React?')
          await button('Đưa lựa chọn B lên').click()
          await field('Chủ đề').fill('React căn bản')
          assert.ok(
            await field('Lựa chọn B').evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
          )
          await check('preview')
          await saveWithDelayedCommit('Xác nhận lưu bài', '', count)
          await link('Chỉnh sửa').waitFor()
          assert.equal(await count(), 1)
          assert.equal(await db.question.count({ where: { quiz: where } }), 5)
          assert.ok(
            (
              await main.getByRole('link', { name: /Tài liệu nguồn/ }).getAttribute('href')
            ).includes('/app/library/'),
          )
          await check('detail')
          await main.getByRole('button', { name: 'Xem đáp án và lời giải' }).first().click()
          await main.getByText('Đáp án đúng · B').waitFor()
          await check('answer')
          await link('← Bài kiểm tra').click()
          await field('Tên bài kiểm tra').fill('React')
          await Promise.all([
            page.waitForResponse(
              (r) =>
                r.url().includes('/quizzes?') &&
                r.url().includes('search=React') &&
                r.status() === 200,
            ),
            button('Tìm').click(),
          ])
          await link('Kiến thức nền tảng React').waitFor()
          await check('list')
          assert.equal(posts, 1)
          if (width === 390) {
            const saved = await link('Kiến thức nền tảng React').getAttribute('href')
            await page.locator('summary[aria-label^="Tài khoản"]').click()
            await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click()
            await page.locator('input[type=email]').waitFor()
            await login(page)
            await page.goto(origin + saved)
            await main.getByText(/Không tìm thấy dữ liệu/).waitFor()
            assert.equal(await main.getByText('Kiến thức nền tảng React').count(), 0)
          }
        }
        assert.deepEqual(errors, [])
        await context.close()
      })
    }
  } finally {
    process.off('SIGINT', interrupt)
    await browser.close()
    await indexer.stop()
    const where = { ownerId: { in: users } }
    await db.$transaction([
      db.quizAttempt.deleteMany({ where: { userId: { in: users } } }),
      db.quiz.deleteMany({ where }),
      db.flashcardDeck.deleteMany({ where }),
      db.topic.deleteMany({ where }),
      db.document.deleteMany({ where }),
      db.tag.deleteMany({ where }),
      db.aiUsageLog.deleteMany({ where: { userId: { in: users } } }),
      db.user.deleteMany({ where: { id: { in: users } } }),
    ])
  }
})
