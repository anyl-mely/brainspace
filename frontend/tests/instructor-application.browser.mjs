import { once } from 'node:events'
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { mkdir, writeFile } from 'node:fs/promises'
import { testPdf } from '../../backend/tests/pdf-fixture.ts'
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

const port = manual ? 15521 : 15522
const origin = 'http://127.0.0.1:' + port
const home = '/app/instructor-application',
  queue = '/admin/instructor-applications'
const sharp = createRequire(new URL('../../backend/package.json', import.meta.url))('sharp')
const testImage = Buffer.from(
  '<svg width="640" height="360" xmlns="http://www.w3.org/2000/svg"><rect width="640" height="360" fill="#eef2ff"/><text x="65" y="190" fill="#4338ca" font-family="sans-serif" font-size="48">TEST / BrainSpace</text></svg>',
)
const samples = {
  'TEST.png': await sharp(testImage).png().toBuffer(),
  'TEST.jpg': await sharp(testImage).jpeg().toBuffer(),
  'TEST.pdf': testPdf(['TEST / BrainSpace']),
  'TEST.txt': Buffer.from('TEST'),
}
if (process.env.IA_FIXTURES) {
  await mkdir(process.env.IA_FIXTURES, { recursive: true })
  for (const [name, bytes] of Object.entries(samples))
    await writeFile(join(process.env.IA_FIXTURES, name), bytes)
}

for (const [width, height] of dims)
  test('AUTH-07 · IA01–IA06 · ' + width + '×' + height, async (t) => {
    let clock = 0
    const { db, apiPort, mock } = await startFlashcardFixture(
      t,
      port,
      'APPLICATION',
      () => Date.now() + clock,
    )
    const [guard] =
      await db.$queryRaw`SELECT to_regclass('public.ia_one_open') IS NOT NULL AS migrated,(SELECT bool_and(has_table_privilege(current_user,rel,perm)) FROM unnest(ARRAY['instructor_applications','instructor_application_evidence']) AS rel CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) AS perm) AS grants`
    assert.deepEqual(
      guard,
      { migrated: true, grants: true },
      'Apply Test migration #79 and grant first',
    )
    const browser = await chromium.launch({
      channel: 'chrome',
      headless: !manual,
      handleSIGINT: false,
    })
    const users = []
    const stop = () => void browser.close()
    process.once('SIGINT', stop)
    t.diagnostic('Chrome ' + browser.version() + ' · Test / ' + port + ' · API ' + apiPort)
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
      if (path) await page.goto(origin + path)
      await page.locator('input[type=email]').fill(who.email)
      await page.locator('input[type=password]').fill(who.password)
      await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
    }

    const unsafe = []
    const btn = (page, name) => page.getByRole('button', { name, exact: true })
    const click = (page, name) => btn(page, name).click()
    async function session(person, path) {
      const page = await browser.newPage({
        viewport: { width, height },
        reducedMotion: 'reduce',
        acceptDownloads: true,
      })
      page.on('request', (req) => {
        const url = new URL(req.url())
        if (
          url.protocol.startsWith('http') &&
          (![origin, 'http://127.0.0.1:' + apiPort, 'http://localhost:' + apiPort].includes(
            url.origin,
          ) ||
            /\/ai\/|instructor-evidence|token=|key=/i.test(url.href))
        )
          unsafe.push('unexpected request')
      })
      page.on('response', (res) => {
        if (res.status() >= 400 && !manual)
          t.diagnostic(
            res.request().method() +
              ' ' +
              res.status() +
              ' ' +
              new URL(res.url()).pathname.replace(/[a-f0-9-]{36}/g, 'id'),
          )
      })
      page.on('pageerror', () => unsafe.push('page error'))
      await login(page, person, path)
      await page.waitForURL(origin + path)
      return page
    }
    async function capture(page, step) {
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
        'overflow ' + step,
      )
      if (process.env.IA_SCREENSHOTS)
        await page.screenshot({
          path: join(process.env.IA_SCREENSHOTS, 'IA-' + width + '-' + step + '.png'),
          fullPage: true,
        })
    }
    try {
      const a = await account('An TEST', 'STUDENT'),
        b = await account('Bình TEST', 'STUDENT'),
        admin = await account('Quản trị TEST', 'ADMIN'),
        legacy = await account('Giảng viên TEST', 'INSTRUCTOR')
      const A = await session(a, home),
        B = await session(b, home),
        M = await session(admin, queue),
        L = await session(legacy, '/instructor/courses')
      const create = 'Tạo bản nháp'
      await btn(A, create).waitFor()
      await btn(B, create).waitFor()
      await btn(M, 'Áp dụng').waitFor()
      await L.getByRole('link', { name: '+ Tạo khóa học', exact: true }).waitFor()
      if (manual) {
        const help = await browser.newPage()
        await help.setContent(
          '<meta charset="utf-8"><h1>BrainSpace · TEST</h1><p>A, B, Quản trị, Giảng viên ở các cửa sổ riêng. Đóng trang A khi hoàn tất.</p><p>Chỉ dùng để đăng nhập lại A sau phê duyệt. Không chụp hoặc chia sẻ trang này.</p><p>' +
            a.email +
            '</p><p>' +
            a.password +
            '</p>',
        )
        const closed = once(A, 'close')
        await A.bringToFront()
        t.diagnostic('IA01–IA06 ready · close A or Ctrl+C to clean up')
        await closed
        return
      }
      const owner = { applicantId: a.id }
      const role = async () => (await db.user.findUniqueOrThrow({ where: { id: a.id } })).role
      const audit = () =>
        db.adminAuditLog.count({ where: { targetId: a.id, action: 'ROLE_CHANGED' } })
      const record = (key) => db.instructorApplication.findUniqueOrThrow({ where: { id: key } })
      async function submit(second) {
        await click(A, second ? 'Tạo hồ sơ mới' : create)
        await A.getByLabel(/Tên ứng viên/).fill('An TEST')
        await A.getByLabel(/Học vấn và chuyên ngành/).fill('Cử nhân Khoa học máy tính')
        await A.getByLabel(/Lĩnh vực giảng dạy/).fill('Phát triển web')
        await A.getByLabel(/Định hướng giảng dạy/).fill(
          'Giúp người mới xây dựng trang web đầu tiên.',
        )
        await click(A, 'Lưu bản nháp')
        await A.getByText('Hoàn thiện hồ sơ', { exact: true }).waitFor()
        const key = A.url().split('/').at(-1)
        assert.equal((await record(key)).status, 'DRAFT')
        const input = A.locator('input[type=file]')
        if (!second) {
          await A.getByLabel(/Trường hoặc đơn vị/).fill('Học viện TEST')
          await click(A, 'Lưu thay đổi')
          await A.getByText('Đã lưu bản nháp.').waitFor()
          for (const [name, mimeType, buffer, msg] of [
            ['TEST.txt', 'text/plain', samples['TEST.txt'], /Chỉ hỗ trợ PDF/],
            ['TEST.png', 'image/png', Buffer.alloc(5242881), /Chọn tệp có nội dung/],
          ]) {
            await input.setInputFiles({ name, mimeType, buffer })
            await A.getByText(msg).waitFor()
            assert(await btn(A, 'Tải minh chứng lên').isDisabled())
          }
        }
        const name = second ? 'TEST.pdf' : width === 390 ? 'TEST.jpg' : 'TEST.png'
        await input.setInputFiles({
          name,
          mimeType: second ? 'application/pdf' : width === 390 ? 'image/jpeg' : 'image/png',
          buffer: samples[name],
        })
        await click(A, 'Tải minh chứng lên')
        await btn(A, 'Tải xuống').waitFor()
        await A.reload()
        await btn(A, 'Tải xuống').waitFor()
        assert(await btn(A, 'Gửi hồ sơ').isDisabled())
        if (!second) {
          assert.equal(await db.instructorApplication.count({ where: owner }), 1)
          await capture(A, '01-draft')
          for (const [page, path] of [
            [B, home],
            [M, queue],
          ]) {
            await page.goto(origin + path + '/' + key)
            await page.getByText(/Không tìm thấy hồ sơ hoặc minh chứng/).waitFor()
          }
          t.diagnostic('IA01 draft | invalid and oversized | owner-only | Admin draft 404')
        }
        await A.getByRole('checkbox').check()
        await btn(A, 'Gửi hồ sơ').focus()
        await A.keyboard.press('Enter')
        const dialog = A.getByRole('dialog')
        await dialog.waitFor()
        await A.keyboard.press('Tab')
        assert(await dialog.evaluate((el) => el.contains(document.activeElement)))
        await click(A, 'Xác nhận gửi')
        await A.getByText('Đang chờ xét duyệt', { exact: true }).waitFor()
        assert.equal(await input.count(), 0)
        assert.equal((await record(key)).status, 'PENDING')
        assert.equal(await role(), 'STUDENT')
        await M.goto(origin + queue)
        await M.getByPlaceholder('Tìm hồ sơ').fill('An TEST')
        await click(M, 'Áp dụng')
        const link = M.locator('a[href="' + queue + '/' + key + '"]')
        await link.waitFor()
        await capture(M, '02-queue')
        await link.click()
        await btn(M, 'Tải xuống').waitFor()
        assert(await btn(M, 'Từ chối').isDisabled())
        const download = M.waitForEvent('download')
        const response = M.waitForResponse((r) => r.url().endsWith('/content'))
        await click(M, 'Tải xuống')
        const res = await response
        assert.equal(res.status(), 200)
        assert.match(res.headers()['cache-control'], /no-store/)
        assert.equal(res.headers()['x-content-type-options'], 'nosniff')
        assert.match((await download).suggestedFilename(), /^evidence-/)
        await capture(M, second ? '04-review' : '03-review')
        t.diagnostic('IA02 consent | PENDING | STUDENT | private attachment ' + name)
        return key
      }
      const first = await submit(false)
      const reason = 'Vui lòng bổ sung bằng cấp chuyên ngành.'
      const comment = M.getByLabel('Nhận xét bắt buộc')
      await comment.fill(reason)
      await click(M, 'Từ chối')
      await click(M, 'Xác nhận từ chối')
      await M.getByText('Đã từ chối', { exact: true }).waitFor()
      await click(A, 'Cập nhật trạng thái')
      await A.getByText(reason, { exact: true }).waitFor()
      await capture(A, '03-rejected')
      assert.equal(await audit(), 0)
      await A.getByRole('link', { name: 'Tạo hồ sơ mới' }).click()
      const second = await submit(true)
      assert.notEqual(first, second)
      assert.equal((await record(first)).reviewReason, reason)
      t.diagnostic('IA03 rejection | distinct resubmission | history retained')
      await comment.fill('Đủ minh chứng chuyên ngành.')
      let commits = 0
      await M.route('**/decision', async (route) => {
        const result = await route.fetch()
        assert.equal(result.status(), 200)
        commits++
        await route.abort('failed')
      })
      await click(M, 'Phê duyệt')
      await click(M, 'Xác nhận phê duyệt')
      await M.getByText('Đã được phê duyệt', { exact: true }).waitFor()
      await M.getByText(/Đã đối chiếu với máy chủ/).waitFor()
      assert.equal(commits, 1)
      assert.equal(await audit(), 1)
      assert.equal(await role(), 'INSTRUCTOR')
      assert.equal(await db.session.count({ where: { userId: a.id, revokedAt: null } }), 0)
      await capture(M, '05-recovery')
      t.diagnostic('IA05 lost approval response | one decision | GET recovered')
      await M.goto(origin + '/admin/users')
      await M.getByRole('heading', { name: 'Quản lý người dùng', exact: true }).waitFor()
      await M.locator('main a[href="' + queue + '"]')
        .first()
        .waitFor()
      await M.goto(origin + '/admin/audit-logs')
      await M.getByRole('heading', { name: 'Nhật ký quản trị', exact: true }).waitFor()
      await A.reload()
      await A.locator('input[type=email]').waitFor()
      await A.getByText(/Đăng nhập lại để xem hồ sơ/).waitFor()
      await login(A, a)
      await A.waitForURL(origin + '/instructor/courses')
      await A.getByRole('link', { name: '+ Tạo khóa học', exact: true }).click()
      await A.getByLabel('Tên khóa học', { exact: true }).fill('Web TEST')
      await A.getByLabel('Danh mục', { exact: true }).fill('Lập trình')
      await click(A, 'Lưu khóa học')
      await A.waitForURL('**/edit')
      assert.equal(await db.course.count({ where: { instructorId: a.id, status: 'DRAFT' } }), 1)
      await A.goto(origin + home + '/' + second)
      await A.getByText('Đã được phê duyệt', { exact: true }).waitFor()
      await capture(A, '04-history')
      t.diagnostic('IA04 sessions revoked | audit=1 | real login | course DRAFT | learner history')
      clock += 31 * 86400000
      await click(A, 'Cập nhật trạng thái')
      await A.getByText('Minh chứng đã hết hạn lưu giữ.').waitFor()
      assert.equal(await btn(A, 'Tải xuống').count(), 0)
      assert.equal(await db.aiUsageLog.count({ where: { userId: { in: users } } }), 0)
      assert.deepEqual(unsafe, [])
      t.diagnostic('IA06 legacy Instructor | keyboard | overflow=0 | retention | external=0')
    } finally {
      process.off('SIGINT', stop)
      await browser.close()
      const ids = { in: users }
      await db.$transaction([
        db.instructorApplicationEvidence.deleteMany({
          where: { application: { applicantId: ids } },
        }),
        db.instructorApplication.deleteMany({ where: { applicantId: ids } }),
        db.adminAuditLog.deleteMany({ where: { targetId: ids } }),
        db.course.deleteMany({ where: { instructorId: ids } }),
        db.user.deleteMany({ where: { id: ids } }),
      ])
      assert.equal(await db.user.count({ where: { id: ids } }), 0)
      assert.equal(mock.calls, 0)
      t.diagnostic('Cleanup PASS | fixture users remaining=0 | AI calls=0')
    }
  })
