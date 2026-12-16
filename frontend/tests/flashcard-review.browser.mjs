// From frontend after building backend. See TESTING_GUIDE.md for isolated Test setup.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { startFlashcardFixture } from './flashcard-fixture.mjs'

const { hash } = createRequire(new URL('../../backend/package.json', import.meta.url))('bcryptjs')
const { chromium } = await import(
  process.argv[2] ? pathToFileURL(process.argv[2]).href : 'playwright-core'
)
const manual = process.argv[3] === '--manual'
const smoke = process.argv[3] === '--smoke'
if (!manual && !smoke && process.argv[3] !== '--matrix')
  throw Error('Specify --matrix, --smoke or --manual')
if (process.env.AI_API_KEY || process.env.AI_GEMINI_FREE_TIER_CONFIRMED === '1')
  throw Error('Fixtures only')
const port = manual ? 15443 : 15432
const origin = 'http://127.0.0.1:' + port
const cases = [
  [
    'Khi nào React cần một key trong danh sách?',
    'Khi hiển thị nhiều phần tử cùng cấp, key ổn định giúp React nhận ra từng phần tử qua các lần cập nhật.',
  ],
  ['Props dùng để làm gì?', 'Truyền dữ liệu từ component cha xuống component con.'],
  ['State là gì?', 'Dữ liệu mà component ghi nhớ giữa các lần render.'],
  ['Thẻ của ngày mai', 'Chưa đến hạn.'],
]
const matrix = [
  [320, 568],
  [390, 844],
  [768, 1024],
  [1280, 720],
  [1440, 900],
]
const minutes = { AGAIN: 10, HARD: 1440, GOOD: 4320, EASY: 10080 }

test('FLASH-02/03 #33 · Chrome, Auth, PostgreSQL Test · AI OFF', async (t) => {
  const epoch = Date.now()
  const { db, mock } = await startFlashcardFixture(
    t,
    port,
    'REVIEW',
    manual ? Date.now : () => epoch,
  )
  const users = []
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: !manual,
    handleSIGINT: false,
  })
  t.diagnostic('Chrome ' + browser.version())
  async function signIn(page, seed) {
    const email = randomUUID() + '@example.test'
    const password = randomBytes(20).toString('hex') + 'Aa1!'
    const { id: ownerId } = await db.user.create({
      data: {
        email,
        passwordHash: await hash(password, 10),
        displayName: 'Minh Anh',
        emailVerifiedAt: new Date(),
      },
      select: { id: true },
    })
    users.push(ownerId)
    const cards = []
    if (seed) {
      const { id: topicId } = await db.topic.create({
        data: { ownerId, normalizedName: 'component', label: 'Component' },
      })
      const { id: documentId } = await db.document.create({
        data: {
          ownerId,
          title: 'Tài liệu mẫu',
          originalName: 'test.txt',
          objectKey: randomUUID(),
          mimeType: 'text/plain',
          sizeBytes: 1,
          status: 'READY',
        },
      })
      const { id: deckId } = await db.flashcardDeck.create({
        data: { ownerId, documentId, title: 'React căn bản' },
      })
      for (const [i, [front, back]] of cases.entries()) {
        cards.push(
          await db.flashcard.create({
            data: {
              deckId,
              topicId,
              front,
              back,
              dueAt: new Date(epoch + (i === 3 ? 86400000 : (i - 2) * 60000)),
            },
          }),
        )
      }
      await db.document.delete({ where: { id: documentId } })
    }
    await page.goto(origin + '/app')
    await page.locator('input[type=email]').fill(email)
    await page.locator('input[type=password]').fill(password)
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
    await page.getByText('Bạn chưa ghi danh khóa học nào.').waitFor()
    await page
      .locator('main strong')
      .filter({ hasText: seed ? '3 thẻ' : '0 thẻ' })
      .waitFor()
    return { cards, ownerId }
  }
  try {
    for (const [width, height] of manual || smoke ? [[1280, 720]] : matrix)
      await t.test(width + '×' + height, async () => {
        const touch = width < 768
        const context = await browser.newContext({
          viewport: { width, height },
          hasTouch: touch,
          reducedMotion: width === 320 ? 'reduce' : 'no-preference',
        })
        const page = await context.newPage()
        page.setDefaultTimeout(12000)
        const errors = []
        const posts = []
        page.on('pageerror', (e) => errors.push(e.name))
        page.on('request', (req) => {
          if (/requestKey=|proof=|token=/i.test(req.url())) errors.push('private URL')
          if (req.method() === 'POST' && req.url().endsWith('/reviews'))
            posts.push(req.postDataJSON())
        })
        const main = page.getByRole('main')
        const button = (name) => main.getByRole('button', { name })
        const text = (value) => main.getByText(value, { exact: true })
        const link = (name) => main.getByRole('link', { name })
        const { cards, ownerId } = await signIn(page, true)
        const where = { flashcard: { deck: { ownerId } } }
        const count = () => db.flashcardReview.count({ where })
        if (manual || smoke) {
          // Only report the fixture's UTC schedule, never request IDs, text or credentials.
          const report = async () => {
            const rows = await db.flashcardReview.findMany({
              where,
              select: { rating: true, reviewedAt: true, nextDueAt: true },
              orderBy: { updatedAt: 'asc' },
            })
            console.info('Số lượt đã lưu:', rows.length)
            for (const r of rows)
              console.info(
                r.rating,
                r.reviewedAt.toISOString(),
                '→',
                r.nextDueAt.toISOString(),
                (r.nextDueAt - r.reviewedAt) / 60000,
                'phút',
              )
          }
          await report()
          if (manual) {
            console.info(
              'Ôn tập #33 · 3 thẻ đến hạn, 1 thẻ ngày mai · Đóng cửa sổ Chrome hoặc nhấn Ctrl+C để kết thúc.',
            )
            page.on('response', (r) => {
              if (r.ok() && r.url().endsWith('/reviews'))
                void report().catch(() => console.warn('Không đọc được lịch.'))
            })
            await new Promise((resolve) => {
              process.once('SIGINT', resolve)
              browser.once('disconnected', resolve)
              page.once('close', resolve)
            })
          }
          await context.close()
          return
        }
        async function capture(label) {
          await page.mouse.move(0, 0)
          await page.evaluate(() => window.scrollTo(0, 0))
          assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
            0,
            label,
          )
          if (process.env.FLASHCARD_REVIEW_SCREENSHOTS)
            await page.screenshot({
              path: join(process.env.FLASHCARD_REVIEW_SCREENSHOTS, label + '-' + width + '.png'),
              fullPage: true,
              animations: 'disabled',
            })
        }
        async function flip(i) {
          await text(cases[i][0]).waitFor()
          assert.equal(await text(cases[i][1]).count(), 0)
          assert.equal((await main.ariaSnapshot()).includes(cases[i][1]), false)
          assert.equal(await button(/Good|Again|Hard|Easy/).count(), 0)
          const face = button(/Mặt trước/)
          if (touch) await face.tap()
          else await face.press(i === 1 ? 'Space' : 'Enter')
          await text(cases[i][1]).waitFor()
          if (width === 320)
            assert.equal(
              await button(/Mặt sau/).evaluate((el) => el.getAnimations({ subtree: true }).length),
              0,
            )
          assert.equal(await button(/Good|Again|Hard|Easy/).count(), 4)
          assert.ok(
            await button(/Good|Again|Hard|Easy/).evaluateAll((nodes) =>
              nodes.every(
                (n) =>
                  n.clientHeight >= 44 && n.clientWidth >= 44 && n.scrollWidth <= n.clientWidth,
              ),
            ),
          )
          assert.equal(await main.getByText(/10 phút/).count(), 1)
        }
        await link('Ôn tập').click()
        await text(cases[0][0]).waitFor()
        await capture('question')
        await flip(0)
        await capture('answer')
        await button(/Again/).dblclick()
        await flip(1)
        assert.equal(posts.length, 1)
        assert.equal(await count(), 1)
        await text('Hoàn thành 0/3 thẻ').waitFor()
        // A second tab sees the durable count without replacing the live queue.
        const list = await context.newPage()
        await list.goto(origin + '/app/flashcards')
        await list.locator('main strong').filter({ hasText: '2 thẻ' }).waitFor()
        await list.close()
        await button(/Hard/).click()
        await flip(2)
        await button(/Easy/).click()
        await flip(0)
        await text('Hoàn thành 2/3 thẻ').waitFor()
        if (width === 390) {
          // The first Good is held outside the API until after reload. A rejected retry
          // must not erase the original operation, even when the due query is empty.
          const url = '**/flashcards/*/reviews'
          let delayed
          await page.route(url, (route) => {
            if (route.request().method() !== 'POST') return route.continue()
            if (!delayed) {
              delayed = route.request()
              return route.abort()
            }
            return route.fulfill({
              status: 429,
              headers: { 'access-control-allow-origin': origin },
              json: { success: false, error: { code: 'RATE_LIMITED', message: 'Test' } },
            })
          })
          await button(/Good/).click()
          await main.getByText(/Chưa xác nhận được kết quả/).waitFor()
          await button('Gửi lại đánh giá').click()
          await main.getByText(/Có quá nhiều yêu cầu/).waitFor()
          await link(/Về bộ thẻ/).click()
          await main.locator('strong').filter({ hasText: '0 thẻ' }).waitFor()
          await link('Ôn tập').click()
          await page.reload()
          await button('Gửi lại đánh giá').waitFor()
          assert.equal(await count(), 3)
          assert.equal(posts.length, 5)
          assert.equal(await button(/Lật thẻ/).count(), 0)
          const committed = await page.request.fetch(delayed, { maxRedirects: 0 })
          assert.equal(committed.status(), 201)
          await page.unroute(url)
          const replay = page.waitForResponse(
            (r) => r.url().endsWith('/reviews') && r.status() === 200,
          )
          await button('Gửi lại đánh giá').click()
          await replay
          await main.getByText(/Đã xác nhận đánh giá Tốt/).waitFor()
          await text('Chưa có thẻ đến hạn').waitFor()
          assert.equal(posts.length, 6)
          assert.equal(new Set(posts.slice(3).map((p) => JSON.stringify(p))).size, 1)
        } else {
          await button(/Good/).click()
          await text('Bạn đã hoàn thành 3/3 thẻ.').waitFor()
          await text('Không còn thẻ đến hạn.').waitFor()
          await capture('complete')
        }
        const rows = await db.flashcardReview.findMany({ where })
        assert.equal(rows.length, 4)
        for (const [index, rating] of ['AGAIN', 'HARD', 'EASY', 'GOOD'].entries()) {
          const row = rows.find((r) => r.rating === rating)
          assert.ok(row && row.flashcardId === cards[index % 3].id)
          assert.equal(+row.reviewedAt, epoch)
          assert.equal(+row.nextDueAt, epoch + minutes[rating] * 60000)
          if (index === 0) assert.ok(posts[3].repeatOfReviewId === row.id)
          else
            assert.equal(
              +(await db.flashcard.findUniqueOrThrow({ where: { id: row.flashcardId } })).dueAt,
              +row.nextDueAt,
            )
        }
        await link(/Về bộ thẻ/).click()
        await main.locator('strong').filter({ hasText: '0 thẻ' }).waitFor()
        await link('Ôn tập').click()
        await text('Chưa có thẻ đến hạn').waitFor()
        if (width === 1280) {
          const { deckId, topicId } = cards[0]
          const extra = async () =>
            db.flashcard.create({
              data: {
                deckId,
                topicId,
                front: 'Thẻ bổ sung',
                back: 'Nội dung',
                dueAt: new Date(epoch - 1),
              },
            })
          const c = await extra()
          await page.reload()
          await button(/Mặt trước/).click()
          await db.flashcard.update({
            where: { id: c.id },
            data: { front: 'Câu đã sửa', updatedAt: new Date(+c.updatedAt + 1) },
          })
          await button(/Good/).click()
          await main.getByText(/Thẻ đã được sửa/).waitFor()
          await button('Tải lại danh sách').click()
          await text('Câu đã sửa').waitFor()
          await button(/Mặt trước/).click()
          const url = '**/flashcards/*/reviews'
          await page.route(url, (r) => r.abort())
          await button(/Hard/).click()
          await main.getByText(/Chưa xác nhận được kết quả/).waitFor()
          await page.unroute(url)
          await db.flashcard.delete({ where: { id: c.id } })
          await button('Gửi lại đánh giá').click()
          await button('Kiểm tra trạng thái thẻ').click()
          await main.getByText(/Không thể xác minh lịch sử/).waitFor()
          await button('Tải lại danh sách').click()
          await text('Chưa có thẻ đến hạn').waitFor()
          await extra()
          await page.reload()
          await button(/Mặt trước/).click()
          await db.session.updateMany({
            where: { userId: ownerId },
            data: { revokedAt: new Date() },
          })
          await button(/Easy/).click()
          await main.getByText(/Phiên đã hết hạn/).waitFor()
          assert.equal(await text('Nội dung').count(), 0)
          await button('Xác thực lại').click()
          await page.locator('input[type=email]').waitFor()
          assert.equal(await text('Nội dung').count(), 0)
          assert.equal(await count(), 4)
        }
        if (width === 390) {
          await page.locator('summary[aria-label^="Tài khoản"]').click()
          await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click()
          await page.locator('input[type=email]').waitFor()
          await signIn(page, false)
          await link('Ôn tập').click()
          await text('Chưa có thẻ đến hạn').waitFor()
          assert.equal(await button(/Lật thẻ|Gửi lại đánh giá/).count(), 0)
        }
        assert.deepEqual(errors, [])
        assert.equal(mock.calls, 0)
        await context.close()
      })
  } finally {
    await browser.close()
    const where = { ownerId: { in: users } }
    await db.$transaction([
      db.flashcardDeck.deleteMany({ where }),
      db.topic.deleteMany({ where }),
      db.document.deleteMany({ where }),
      db.user.deleteMany({ where: { id: { in: users } } }),
    ])
  }
})
