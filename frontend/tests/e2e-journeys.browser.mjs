import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { once } from 'node:events'
import { readFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { platform, release } from 'node:os'
import { testPdf } from '../../backend/tests/pdf-fixture.ts'
import { startStack, questions, tasks, title, topic, quote } from './journey-fixture.mjs'
const { chromium } = await import(
  process.argv[2] ? pathToFileURL(process.argv[2]).href : 'playwright-core'
)
const [lane, mode] = process.argv.slice(3)
assert(['OFF', 'MOCK'].includes(lane) && ['--manual', '--matrix', '--smoke'].includes(mode))
const manual = mode === '--manual',
  mock = lane === 'MOCK'
const PDF = await readFile(
  new URL('../../spikes/rag-provider/fixtures/documents/react-fundamentals.pdf', import.meta.url),
)
const sample = { name: 'react-fundamentals.pdf', mimeType: 'application/pdf', buffer: PDF }
const digest = (b) => createHash('sha256').update(b).digest('hex')
const viewport = { width: 1280, height: 720 }
const courseName = 'React TEST ' + randomBytes(4).toString('hex')
const tap = (root, name) => root.getByRole('button', { name, exact: typeof name === 'string' })
const menu = (page) => page.locator('header details summary').first()
const text = (root, name) => root.getByText(name, { exact: typeof name === 'string' }).first()
const main = (p) => p.getByRole('main')
const field = (root, name) => root.getByLabel(name, { exact: typeof name === 'string' })
const dialog = (p) => p.getByRole('dialog')
const confirm = (p, name) => tap(dialog(p), name).click()
const key = () => randomUUID()
const link = (root, name) => root.getByRole('link', { name, exact: typeof name === 'string' })
// Keep only route shapes, statuses and irreversible short references in evidence.
const mask = (url) => new URL(url).pathname.replace(/[0-9a-f-]{36}/gi, '{id}')
const deferred = () => {
  let done
  const promise = new Promise((resolve) => {
    done = resolve
  })
  return { promise, done }
}
const proof = (id) => digest(id).slice(0, 10)
function waitHttp(p, path, method = 'POST') {
  return p.waitForResponse(
    (r) => r.request().method() === method && new URL(r.url()).pathname === '/api/v1' + path,
  )
}
async function step(p, path, action, status, verb) {
  const [r] = await Promise.all([waitHttp(p, path, verb), action()])
  assert.equal(r.status(), status, mask(r.url()) + ' HTTP ' + r.status())
  return r
}
async function data(r) {
  return (await r.json()).data
}
test('INT-01 ' + lane + ' ' + mode, async (t) => {
  const stack = await startStack(t, lane, manual)
  const { db, origin, apiOrigin, endpoint, codes, identity, workers, indexer, stats } = stack
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: !manual,
    handleSIGINT: false,
  })
  const shutdown = () => void browser.close()
  process.once('SIGINT', shutdown)
  const events = [],
    unsafe = [],
    warnings = new Set()
  const log = (msg) => t.diagnostic(msg)
  const run = key()
  const dir = process.env.JOURNEY_SCREENSHOTS
  if (dir && !manual) await mkdir(dir, { recursive: true })
  log(
    [
      run,
      new Date().toISOString(),
      platform(),
      release(),
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      process.version,
      'Chrome ' + browser.version(),
      'Vite production preview',
      lane,
      'OTP memory',
    ].join(' | '),
  )
  async function capture(p, label) {
    const width = p.viewportSize().width
    await p.evaluate(() => document.fonts.ready)
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      0,
      'overflow ' + label + ' ' + width,
    )
    if (dir && !manual)
      await p.screenshot({
        path: join(dir, width + '-' + label + '.png'),
        fullPage: true,
        mask: [
          p.locator('input[type=email],input[type=password],input[autocomplete=one-time-code]'),
          p.getByText(/@example[.]test/i),
        ],
      })
    log('viewport ' + width + ' ' + label + ' overflow=0')
  }
  async function pageFor(person) {
    const p = await browser.newPage({
      viewport,
      acceptDownloads: true,
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    })
    p.setDefaultTimeout(8000)
    await p.context().route('**/*', (route) => {
      const u = new URL(route.request().url())
      if (!['http:', 'https:'].includes(u.protocol) || [origin, apiOrigin].includes(u.origin))
        return route.continue()
      unsafe.push('external')
      return route.abort()
    })
    p.on('pageerror', () => unsafe.push('pageerror'))
    p.on('console', (m) => {
      if (m.type() === 'warning')
        warnings.add(m.text().includes('HydrateFallback') ? 'HydrateFallback' : 'other')
    })
    p.on('response', (r) => {
      if (!r.url().startsWith(endpoint + '/')) return
      events.push([r.request().method(), mask(r.url()), r.status()].join(' '))
      if (/[?&](?:token|password|otp|requestKey|proof)=/i.test(r.url()))
        unsafe.push('sensitive URL')
    })
    if (person) person.page = p
    return p
  }
  async function api(who, path, status = 200, method = 'GET', body) {
    const headers = { Origin: origin }
    if (who) headers.Authorization = 'Bearer ' + who.token
    if (body) headers['Content-Type'] = 'application/json'
    const r = await fetch(endpoint + path, {
      headers,
      method,
      body: body && JSON.stringify(body),
      redirect: 'error',
    })
    events.push(method + ' ' + mask(r.url) + ' ' + r.status)
    const json = r.status === 204 ? null : await r.json()
    assert.ok(
      (Array.isArray(status) ? status : [status]).includes(r.status),
      method + ' ' + mask(r.url) + ' ' + r.status + ' ' + (json?.error?.code ?? ''),
    )
    if (r.status >= 400)
      assert(!/passwordHash|stackTrace|objectKey|Bearer |refreshToken/i.test(JSON.stringify(json)))
    return json?.data
  }
  async function login(who, path = '/login', bad = false, destination) {
    const p = who.page
    if (path) await p.goto(origin + path)
    await p.locator('input[type=email]').fill(who.email)
    const pass = p.locator('input[type=password]')
    const send = () => tap(p, 'Đăng nhập').click()
    if (bad) {
      await pass.fill('WrongPasswordTEST123!')
      await step(p, '/auth/login', send, 401)
      await p.getByRole('alert').first().waitFor()
    }
    await pass.fill(who.password)
    const auth = await data(await step(p, '/auth/login', send, 200))
    who.token = auth.accessToken
    assert.equal(auth.user.id, who.id)
    assert.equal(auth.user.role, who.role)
    await p.waitForURL(
      origin +
        (destination ??
          (who.role === 'ADMIN'
            ? '/admin'
            : who.role === 'INSTRUCTOR'
              ? '/instructor/courses'
              : '/app')),
    )
  }
  async function register(who) {
    const p = who.page
    await p.goto(origin + '/register')
    await p.locator('input[type=email]').fill(who.email)
    await tap(p, 'Gửi mã xác thực').click()
    const otp = p.locator('input[autocomplete=one-time-code]')
    await otp.waitFor()
    assert(codes.has(who.email), 'OTP delivery missing')
    await otp.fill(codes.get(who.email))
    codes.delete(who.email)
    await tap(p, 'Xác thực mã').click()
    await field(p, /Họ và tên/).fill(who.displayName)
    for (const input of await p.locator('input[type=password]').all())
      await input.fill(who.password)
    await tap(p, 'Đăng ký').click()
    await text(p, 'Đăng ký thành công').waitFor()
    const user = await db.user.findUniqueOrThrow({
      where: { email: who.email },
      select: { id: true, role: true, emailVerifiedAt: true, passwordHash: true },
    })
    assert(user.emailVerifiedAt && user.passwordHash && user.role === 'STUDENT')
    assert.equal(await db.user.count({ where: { email: who.email } }), 1)
    who.id = user.id
    who.role = user.role
    workers(who)
  }
  async function logout(p) {
    await menu(p).click()
    await step(p, '/auth/logout', () => tap(p, 'Đăng xuất').click(), 204)
  }
  const goto = (p, path) => p.goto(origin + path)
  async function navigate(p, path) {
    const target = p.locator('nav a[href="' + path + '"]:visible').first()
    await target.press('Enter')
    await p.waitForURL(origin + path)
  }
  const overview = (days = 7) => api(A, '/analytics/overview?days=' + days)
  const rec = () => api(A, '/analytics/recommendations')
  const due = () => api(A, '/flashcards/due')
  const A = await identity('An TEST'),
    B = await identity('Bình TEST'),
    M = await identity('Quản trị TEST', 'ADMIN'),
    C = await identity('Chi TEST', 'STUDENT')
  M.role = 'ADMIN'
  C.role = 'STUDENT'
  const a = await pageFor(A),
    b = await pageFor(B),
    m = await pageFor(M),
    c = await pageFor(C)
  const area = main(a)
  const btn = (name) => tap(area, name)
  const view = (name) => text(area, name).waitFor()
  const fill = (name, value) => field(area, name).fill(value)
  let phase = 'E01'
  try {
    await goto(a, '/courses')
    await main(a).waitFor()
    await goto(a, '/app/paths')
    await a.waitForURL(origin + '/login')
    await register(A)
    await login(A, '/login', true)
    await goto(a, '/app/analytics')
    await a.locator('main').waitFor()
    await Promise.all([waitHttp(a, '/auth/refresh'), a.reload()])
    await logout(a)
    await api(A, '/users/me', 401)
    await step(a, '/auth/refresh', () => a.goto(origin + '/app/paths'), 401)
    await a.waitForURL(origin + '/login')
    await login(A, null, false, '/app/paths')
    await register(B)
    await login(B)
    await login(M)
    await login(C)
    if (manual) {
      const help = await browser.newPage()
      await help.setContent(
        '<meta charset=utf-8><h1>BrainSpace TEST · ' +
          lane +
          '</h1><p>A và B đã đăng ký qua OTP nội bộ. Đóng trang A để dọn phiên thử.</p><p>Chỉ dùng để đăng nhập lại trong phiên này. Không chụp hoặc chia sẻ.</p>' +
          [A, B, M, C]
            .map((x) => '<p>' + x.displayName + ' · ' + x.email + ' · ' + x.password + '</p>')
            .join(''),
      )
      const closed = once(a, 'close')
      await a.bringToFront()
      log('E01 manual ready · four sessions · close A or Ctrl+C')
      await closed
      return
    }
    const ownerId = A.id,
      owned = { ownerId }
    const empty = await overview()
    assert.equal(empty.quizzes.accuracyPercent, null)
    assert.equal(
      empty.learningPaths.totalPaths +
        empty.courses.totalEnrollments +
        empty.quizzes.submittedAttempts +
        empty.flashcards.totalCards +
        empty.activity.items.length,
      0,
    )
    assert.equal(empty.studyTime.status, 'UNAVAILABLE')
    assert.equal((await rec()).dueCards, 0)
    for (const path of ['/learning-paths', '/documents', '/notes', '/quizzes', '/flashcard-decks'])
      assert.equal((await api(A, path)).pagination.total, 0)
    assert.equal(empty.learningPaths.progressPercent + empty.courses.progressPercent, 0)
    for (const [url, label] of [
      ['/app', /Bạn chưa ghi danh khóa học nào/],
      ['/app/notes', 'Bạn chưa có ghi chú nào'],
      ['/app/quizzes', 'Chưa có bài kiểm tra'],
      ['/app/flashcards', 'Chưa có bộ thẻ'],
      ['/app/analytics', /Đề xuất sẽ xuất hiện/],
    ]) {
      await navigate(a, url)
      await view(label)
    }
    await capture(a, 'E01-empty')
    log(
      'E01 PASS A=' +
        proof(A.id) +
        ' B=' +
        proof(B.id) +
        ' OTP verified | wrong password 401 | logout revoked | personal empty',
    )
    phase = 'E02 path'
    const go = (path) =>
      ['paths', 'library', 'analytics', 'tutor'].includes(path)
        ? navigate(a, '/app/' + path)
        : goto(a, '/app/' + path)
    const getId = (p) => new URL(p.url()).pathname.split('/').at(-1)
    const select = (name, value) => area.getByLabel(name).selectOption(value)
    await go('paths')
    await view('Bạn chưa có lộ trình nào')
    await link(area, 'Tạo lộ trình').press('Enter')
    await btn('Tạo bằng AI').press('Enter')
    const names = [...tasks]
    if (!mock) {
      await view('AI hiện không khả dụng')
      await btn('Chuyển sang thủ công').click()
      await fill('Tiêu đề', title)
      await fill('Mục tiêu học tập', 'Tạo ứng dụng với ReactJS')
      await fill(/Số ngày/, '366')
      const before = events.length
      await btn('Tạo lộ trình').click()
      await area.getByRole('alert').first().waitFor()
      assert(!events.slice(before).some((s) => s.startsWith('POST /api/v1/learning-paths ')))
      await fill(/Số ngày/, '30')
      await fill(/Phút\/ngày/, '120')
      await step(a, '/learning-paths', () => btn('Tạo lộ trình').click(), 201)
      await view('0/0 nhiệm vụ đã hoàn thành')
      for (const [i, name] of names.entries()) {
        await btn('Thêm nhiệm vụ').click()
        await fill('Tên nhiệm vụ', name)
        if (i < 2) await fill('Chủ đề', i ? ' react   JS ' : topic)
        else await btn(topic).click()
        await btn('Lưu nhiệm vụ').click()
        await view('0/' + (i + 1) + ' nhiệm vụ đã hoàn thành')
      }
    } else {
      await btn('Dùng ví dụ ReactJS').click()
      await btn('Tạo bản nháp').press('Enter')
      await dialog(a).waitFor()
      assert(await tap(dialog(a), 'Hủy').evaluate((el) => el === document.activeElement))
      await a.keyboard.press('Tab')
      assert(await tap(dialog(a), 'Đồng ý gửi').evaluate((el) => el === document.activeElement))
      const draft = await data(
        await step(a, '/learning-paths/generate', () => a.keyboard.press('Enter'), 200),
      )
      assert.equal(
        draft.items.reduce((n, i) => n + i.estimatedMinutes, 0),
        3600,
      )
      assert.equal(
        (await db.learningPath.count({ where: owned })) + (await db.topic.count({ where: owned })),
        0,
      )
      await btn('Sửa nhiệm vụ 1').click()
      names[0] = 'Khởi tạo dự án React'
      await fill('Tên nhiệm vụ', names[0])
      await fill('Chủ đề', 'React JS')
      await btn('Xong nhiệm vụ 1').click()
      await btn('Lưu lộ trình').click()
      const saved = await step(a, '/learning-paths', () => confirm(a, 'Xác nhận lưu'), 201)
      const same = await api(A, '/learning-paths', 201, 'POST', saved.request().postDataJSON())
      assert.equal(same.id, (await data(saved)).id)
    }
    await view('0/4 nhiệm vụ đã hoàn thành')
    const pathId = getId(a)
    await btn('Sửa nhiệm vụ ' + names[0]).click()
    await fill(/Mô tả/, 'Bắt đầu với React.')
    await btn('Lưu nhiệm vụ').click()
    await view('Bắt đầu với React.')
    for (let i = 0; i < 2; i++) {
      await select('Trạng thái ' + names[i], 'COMPLETED')
      await view((i + 1) * 25 + '%')
    }
    await btn('Chuyển lên: ' + names[1]).press('Enter')
    await view('Đã chuyển nhiệm vụ đến vị trí 1.')
    await a.reload()
    await view('50%')
    assert.equal(await area.getByRole('article').first().getAttribute('aria-label'), names[1])
    const path = await api(A, '/learning-paths/' + pathId)
    assert.equal(path.progress, 50)
    assert.equal(path.targetDays * path.minutesPerDay, 3600)
    assert.equal(await db.topic.count({ where: owned }), 1)
    const tid = path.items[0].topicId
    assert(tid && path.items.every((i) => i.topicId === tid))
    await api(C, '/learning-paths/' + pathId, 404)
    await capture(a, 'E02-path')
    await link(area, 'Danh sách lộ trình').click()
    await fill('Tìm theo tiêu đề', 'NO-SUCH-TEST')
    await btn('Áp dụng').click()
    await view('Không tìm thấy lộ trình')
    await fill('Tìm theo tiêu đề', 'React')
    await select('Trạng thái', 'IN_PROGRESS')
    await select('Trình độ', 'BEGINNER')
    await btn('Áp dụng').click()
    await view('50%')
    phase = 'E02 library'
    await go('library')
    await view('Thư viện của bạn còn trống')
    await link(area, 'Quản lý thẻ').click()
    await fill('Tên thẻ', 'React TEST')
    const tag = await data(await step(a, '/tags', () => btn('Tạo thẻ').click(), 201))
    await go('library/upload')
    const file = field(area, 'Chọn tệp')
    await file.setInputFiles({
      name: 'bad.txt',
      buffer: Buffer.alloc(10485761),
      mimeType: 'text/plain',
    })
    await area.getByRole('alert').first().waitFor()
    assert.equal(await db.document.count({ where: owned }), 0)
    await file.setInputFiles(sample)
    await fill('Tiêu đề', 'React TEST')
    await area.getByRole('checkbox', { name: 'React TEST' }).check()
    const uploaded = await data(await step(a, '/documents', () => btn('Tải lên').click(), 201))
    const docId = uploaded.id
    assert.equal(uploaded.status, 'UPLOADED')
    await tap(area, 'Tải xuống').waitFor()
    const [download] = await Promise.all([a.waitForEvent('download'), btn('Tải xuống').click()])
    assert.equal(digest(await readFile(await download.path())), digest(PDF))
    await download.delete()
    await view('Đã trích xuất, chờ lập chỉ mục')
    const source = await api(A, '/documents/' + docId)
    assert.equal(source.status, 'PROCESSING')
    assert(source.tags.some((t) => t.id === tag.id))
    if (mock) {
      await btn('Lập chỉ mục AI').click()
      await step(a, '/documents/' + docId + '/index', () => confirm(a, 'Đồng ý gửi'), 202)
      await indexer.drain()
      await a.reload()
      await link(area, 'Hỏi Gia sư AI').waitFor()
    } else assert.equal(await btn('Lập chỉ mục AI').count(), 0)
    const doc = await api(A, '/documents/' + docId)
    assert.equal(doc.status, mock ? 'READY' : 'PROCESSING')
    const chunks = await db.documentChunk.count({ where: { documentId: docId } })
    assert(chunks > 0)
    await capture(a, 'E02-library')
    await api(C, '/documents/' + docId, 404)
    await api(C, '/tags/' + tag.id, 404, 'PATCH', { name: 'Denied' })
    await go('library')
    await fill('Tìm theo tiêu đề', 'React')
    await select('Thẻ phân loại', { label: 'React TEST' })
    // The unfiltered list can still show this document while the filter request is pending.
    const matchesFilters = ({ searchParams }) =>
      searchParams.size === 2 &&
      searchParams.get('search') === 'React' &&
      searchParams.get('tagId') === tag.id
    const [filtered] = await Promise.all([
      a.waitForResponse((r) => {
        const url = new URL(r.url())
        return (
          r.request().method() === 'GET' &&
          url.origin === apiOrigin &&
          url.pathname === '/api/v1/documents' &&
          matchesFilters(url)
        )
      }),
      btn('Áp dụng').click(),
    ])
    assert.equal(filtered.status(), 200)
    const { items } = await data(filtered)
    assert.deepEqual(
      items.map((item) => item.id),
      [docId],
    )
    assert.equal(items[0].title, 'React TEST')
    assert(items[0].tags.some((t) => t.id === tag.id))
    const detail = area.locator('a[href^="/app/library/' + docId + '?"]')
    await detail.waitFor()
    const target = new URL(await detail.getAttribute('href'), origin)
    assert.equal(target.pathname, '/app/library/' + docId)
    assert(matchesFilters(target))
    phase = 'E02 notes'
    await go('notes/new')
    await fill('Tiêu đề', 'Ghi chú TEST')
    await field(area, /Tài liệu liên kết/).selectOption(docId)
    const editor = field(area, 'Nội dung Markdown')
    await editor.fill('# React TEST\n<script>window.testMarker=1</script>')
    assert.equal(await area.getByRole('region', { name: 'Xem trước' }).locator('script').count(), 0)
    await editor.fill('# React TEST\n**Props** là dữ liệu đầu vào.')
    const note = await data(await step(a, '/notes', () => btn('Lưu ghi chú').click(), 201))
    await link(area, 'Sửa Ghi chú TEST').click()
    await fill('Tiêu đề', 'Ghi chú React TEST')
    await editor.fill('# React\n**Props** truyền dữ liệu.')
    await step(a, '/notes/' + note.id, () => btn('Lưu ghi chú').click(), 200, 'PATCH')
    await link(area, 'Ghi chú React TEST').waitFor()
    await a.reload()
    await link(area, 'Ghi chú React TEST').waitFor()
    assert.equal((await db.note.findUniqueOrThrow({ where: { id: note.id } })).documentId, docId)
    await api(C, '/notes/' + note.id, 404)
    await capture(a, 'E02-notes')
    await goto(c, '/app/library/' + docId)
    await text(main(c), /Không tìm thấy tài liệu/).waitFor()
    await goto(c, '/app/notes/' + note.id)
    await text(main(c), /Không tìm thấy ghi chú/).waitFor()
    log(
      'E02 PASS path=' +
        proof(pathId) +
        ' 2/4=50% topic=' +
        proof(tid) +
        ' doc=' +
        proof(docId) +
        ' ' +
        doc.status +
        ' chunks=' +
        chunks +
        ' download digest OK note=' +
        proof(note.id) +
        ' owner isolation 404',
    )
    phase = 'E03 tutor'
    const usage = () => db.aiUsageLog.count({ where: { userId: ownerId } })
    if (mock) {
      await go('library/' + docId)
      await link(area, 'Hỏi Gia sư AI').press('Enter')
      await fill('Tiêu đề', 'React TEST · Hội thoại')
      const chat = await data(
        await step(a, '/conversations', () => btn('Tạo hội thoại').click(), 201),
      )
      const send = async (question) => {
        await fill('Câu hỏi', question)
        await btn('Gửi câu hỏi').click()
      }
      await send('useEffect dùng để làm gì?')
      const response = await data(
        await step(
          a,
          '/conversations/' + chat.id + '/messages',
          () => confirm(a, 'Đồng ý gửi'),
          201,
        ),
      )
      assert(JSON.stringify(response).includes(quote) && stats.quotes === 1)
      const citation = btn(/Nguồn 1 · Trang 3/)
      await citation.waitFor()
      await a.reload()
      await citation.press('Enter')
      await area.locator('mark').filter({ hasText: quote }).waitFor()
      await capture(a, 'E03-source')
      await api(C, '/conversations/' + chat.id, 404)
      await a.reload()
      await send('ngoài phạm vi')
      await step(a, '/conversations/' + chat.id + '/messages', () => confirm(a, 'Đồng ý gửi'), 201)
      await view(/chưa tìm thấy đủ/)
      assert.equal(stats.quotes, 1)
      assert((await usage()) > 0)
      stats.failTutor = true
      await send('Cho ví dụ về useEffect')
      await view(/Gia sư tạm thời/)
      stats.failTutor = false
      assert.equal(await field(area, 'Câu hỏi').inputValue(), 'Cho ví dụ về useEffect')
      assert.equal(await db.message.count({ where: { conversationId: chat.id } }), 4)
      assert(stats.failedTutor)
      log(
        'E03 tutor READY doc=' +
          proof(docId) +
          ' pgvector quote exact page 3 | no context no generation',
      )
    } else {
      await go('tutor')
      await btn('+ Hội thoại mới').click()
      await view(/Bạn chưa có tài liệu sẵn sàng/)
      assert.equal(stats.calls, 0)
      await capture(a, 'E03-off')
    }
    phase = 'E03 quiz'
    await go('quizzes/new')
    const draftFromDoc = async (path) => {
      await btn('Tạo bằng AI').click()
      await tap(area, /PDF.*React TEST/).click()
      if (path === '/flashcard-decks') await fill(/Số thẻ/, '3')
      await btn('Tạo bản nháp').click()
      const generated = await data(
        await step(a, path + '/generate', () => confirm(a, 'Đồng ý gửi'), 200),
      )
      assert.equal(generated.documentId, docId)
    }
    if (mock) {
      await draftFromDoc('/quizzes')
      await btn('Xác nhận lưu bài').waitFor()
      assert.equal(await db.quiz.count({ where: owned }), 0)
      assert.equal(stats.batch, 3)
      await fill('Nội dung câu hỏi', 'Props được dùng để làm gì trong React?')
    } else {
      assert(await btn('Tạo bằng AI').isDisabled())
      for (const [i, [prompt, options, correct, explanation]] of questions.entries()) {
        if (i) await btn('+ Thêm câu').click()
        await fill('Nội dung câu hỏi', prompt)
        for (const [j, value] of options.entries()) await fill('Lựa chọn ' + 'ABCD'[j], value)
        await field(area, 'Đáp án đúng ' + 'ABCD'[correct]).check()
        await fill('Chủ đề', topic)
        await fill('Lời giải', explanation)
      }
    }
    await fill('Tên bài kiểm tra', 'React TEST · Năm câu hỏi')
    await capture(a, 'E03-preview')
    const quiz = await data(
      await step(
        a,
        '/quizzes',
        () => btn(mock ? 'Xác nhận lưu bài' : 'Lưu bài kiểm tra').click(),
        201,
      ),
    )
    await link(area, 'Chỉnh sửa').waitFor()
    const stored = await db.question.findMany({
      where: { quizId: quiz.id },
      orderBy: { sortOrder: 'asc' },
      select: { topicId: true, correctIndex: true },
    })
    assert.equal(stored.length, 5)
    assert(stored.every((q, i) => q.topicId === tid && q.correctIndex === questions[i][2]))
    if (mock) assert.equal(quiz.document.id, docId)
    await api(C, '/quizzes/' + quiz.id, 404)
    const noAI = stats.calls
    async function play(retry, prior) {
      const start = retry
        ? '/quiz-attempts/' + prior + '/retry'
        : '/quizzes/' + quiz.id + '/attempts'
      const watch = []
      const record = (r) => {
        if (/\/quiz-attempts\/[a-f0-9-]+$/.test(r.url()) && r.request().method() === 'GET')
          watch.push(r)
      }
      a.on('response', record)
      if (retry) await btn(/Luyện lại 3 câu chưa đúng/).click()
      const r = await step(
        a,
        start,
        () => (retry ? confirm(a, 'Xác nhận luyện lại') : btn('Bắt đầu làm bài').click()),
        201,
      )
      const dto = await data(r)
      const radios = area.getByRole('radio')
      await radios.first().waitFor()
      a.off('response', record)
      const reads = watch.filter((r) => r.url().endsWith('/' + dto.id))
      assert(reads.length)
      for (const response of [r, ...reads]) {
        assert.match(response.headers()['cache-control'], /no-store/)
        const body = await data(response)
        assert.equal(body.status, 'IN_PROGRESS')
        assert(
          !/"(?:correct\w*|explanation|selected\w*|score|snapshot\w*|answer\w*|ownerId|source|document|token|userId)"\s*:/i.test(
            JSON.stringify(body),
          ),
        )
      }
      const n = retry ? 3 : 5
      assert.equal(dto.questions.length, n)
      assert.equal(await db.quizAnswer.count({ where: { attemptId: dto.id } }), 0)
      for (let i = 0; i < n; i++) {
        const index = retry ? i + 2 : i
        const choice = retry || i < 2 ? questions[index][2] : (questions[index][2] + 1) % 4
        const radio = area.getByRole('radio', {
          name: 'ABCD'[choice] + ' ' + questions[index][1][choice],
          exact: true,
        })
        await radio.press('Space')
        assert(await radio.isChecked())
        if (i < n - 1) await btn('Câu sau').click()
      }
      await view('Đã trả lời ' + n + '/' + n)
      await capture(a, retry ? 'E04-retry' : 'E03-player')
      await btn('Nộp bài').click()
      const path = '/quiz-attempts/' + dto.id + '/submit'
      const response = await step(a, path, () => confirm(a, 'Xác nhận nộp'), 200)
      await view('Đã nộp bài')
      const result = await data(response)
      assert.deepEqual(
        [result.score, result.correctCount, result.unansweredCount, result.totalQuestions],
        retry ? [100, 3, 0, 3] : [40, 2, 0, 5],
      )
      assert.deepEqual(await api(A, path, 200, 'POST', response.request().postDataJSON()), result)
      assert.equal(await db.quizAnswer.count({ where: { attemptId: dto.id } }), n)
      await api(C, '/quiz-attempts/' + dto.id, 404)
      return result
    }
    const first = await play(false)
    assert.equal(noAI, stats.calls)
    await go('quiz-attempts/' + first.id + '/result')
    await view('40%')
    await a.reload()
    await view('40%')
    for (const q of questions) await view(q[3])
    await capture(a, 'E03-result')
    await go('quiz-attempts')
    await view('40%')
    log(
      'E03 PASS quiz=' +
        proof(quiz.id) +
        ' attempt=' +
        proof(first.id) +
        ' 2/5=40% | replay 5 rows | private Player POST + GET | AI delta 0',
    )
    phase = 'E04 analytics'
    const analytics = async (correct, answered, accuracy, classification, count) => {
      const weak = classification === 'REINFORCE' ? 1 : 0
      const used = await usage()
      for (const days of [7, 30]) {
        const { learningPaths: p, quizzes: q, flashcards: f, studyTime: s } = await overview(days)
        assert.deepEqual(
          [
            p.totalItems,
            p.completedItems,
            p.progressPercent,
            q.correctAnswers,
            q.answeredQuestions,
            q.accuracyPercent,
            f.dueCards,
            s.status,
          ],
          [4, 2, 50, correct, answered, accuracy, count, 'UNAVAILABLE'],
        )
        const item = (await api(A, '/analytics/topics?days=' + days)).items.find(
          (t) => t.topicId === tid,
        )
        assert.deepEqual(
          [item.correctCount, item.answeredCount, item.accuracy, item.classification],
          [correct, answered, accuracy, classification],
        )
      }
      const summary = await rec()
      assert.deepEqual(
        [
          summary.dueCards,
          summary.weakTopicCount,
          summary.weakTopics.length,
          (await due()).pagination.total,
        ],
        [count, weak, weak, count],
      )
      if (weak) {
        const [item] = summary.weakTopics
        assert.equal(item.topicId, tid)
        assert(item.targets.some((t) => t.type === 'QUIZ_RESULT' && t.attemptId === first.id))
      }
      assert.equal(await usage(), used)
      assert.equal(await db.quizAttempt.count({ where: { userId: ownerId } }), weak ? 1 : 2)
    }
    await analytics(2, 5, 40, 'REINFORCE', 0)
    await go('analytics')
    await view(/40%/)
    await view(/50%/)
    await step(a, '/analytics/overview', () => btn('30 ngày').click(), 200, 'GET')
    await link(area, /Xem kết quả và luyện lại/).waitFor()
    await capture(a, 'E04-weak')
    phase = 'E04 deck'
    await go('flashcards/new')
    if (mock) {
      await draftFromDoc('/flashcard-decks')
      await btn('Xác nhận lưu bộ thẻ').waitFor()
      assert.equal(await db.flashcardDeck.count({ where: owned }), 0)
      await fill('Mặt trước', 'React TEST · Props có tác dụng gì?')
      await fill('Mặt sau', 'Truyền dữ liệu cho component')
    } else {
      await btn('Tạo thủ công').click()
      for (let i = 0; i < 3; i++) {
        await btn('+ Thêm thẻ').click()
        await fill('Mặt trước', questions[i][0])
        await fill('Mặt sau', questions[i][3])
        await fill('Chủ đề', topic)
      }
    }
    await fill('Tên bộ thẻ', 'Ôn React TEST')
    const deck = await data(
      await step(
        a,
        '/flashcard-decks',
        () => btn(mock ? 'Xác nhận lưu bộ thẻ' : 'Lưu bộ thẻ').click(),
        201,
      ),
    )
    await btn('Đổi tên').waitFor()
    const deckId = deck.id
    if (mock) assert.equal(deck.document.id, docId)
    await api(C, '/flashcard-decks/' + deckId, 404)
    const cards = () => db.flashcard.findMany({ where: { deckId }, orderBy: { id: 'asc' } })
    const initial = await cards()
    assert.equal(initial.length, 3)
    assert(initial.every((c) => c.topicId === tid))
    assert.equal(await btn(/Mặt sau/).count(), 0)
    await btn(/Mặt trước/)
      .first()
      .press('Space')
    await btn(/Mặt sau/).waitFor()
    await capture(a, 'E04-deck')
    await btn('Sửa thẻ').first().click()
    await fill('Mặt sau', 'Bài ôn React TEST · ' + (await field(area, 'Mặt sau').inputValue()))
    await btn('Lưu thẻ').click()
    await btn('Lưu thẻ').waitFor({ state: 'hidden' })
    const updated = await cards()
    assert.equal(updated.filter((v, i) => v.back !== initial[i].back).length, 1)
    assert.deepEqual(
      updated.map((v) => v.dueAt),
      initial.map((v) => v.dueAt),
    )
    phase = 'E04 review'
    const dispatch = stats.calls
    const queue = await due()
    assert.equal(updated.filter((v) => v.dueAt <= new Date(queue.asOf)).length, 3)
    await analytics(2, 5, 40, 'REINFORCE', 3)
    await go('analytics')
    await view('3 thẻ đến hạn')
    await link(area, 'Ôn tập ngay').press('Enter')
    await btn(/Mặt trước/).waitFor()
    assert.equal(await btn(/Good/).count(), 0)
    await btn(/Mặt trước/).press('Space')
    const rating = '/flashcards/' + queue.items[0].id + '/reviews'
    const rated = await step(a, rating, () => btn(/Good/).click(), 201)
    await view('Hoàn thành 1/3 thẻ')
    const receipt = await data(rated)
    assert.equal(receipt.review.rating, 'GOOD')
    assert.equal(
      Date.parse(receipt.review.nextDueAt) - Date.parse(receipt.review.reviewedAt),
      72 * 3600000,
    )
    assert.deepEqual(await api(A, rating, 200, 'POST', rated.request().postDataJSON()), receipt)
    assert.equal(await db.flashcardReview.count({ where: { flashcard: { deckId } } }), 1)
    assert(
      (await overview()).activity.items.some(
        (x) => x.type === 'FLASHCARD_REVIEWED' && x.deckId === deckId,
      ),
    )
    await navigate(a, '/app')
    await view('2 thẻ')
    await a.reload()
    await view('2 thẻ')
    await capture(a, 'E04-dashboard')
    phase = 'E04 retry'
    await go('analytics')
    await view('2 thẻ đến hạn')
    await analytics(2, 5, 40, 'REINFORCE', 2)
    await link(area, /Xem kết quả và luyện lại/).click()
    await a.waitForURL(origin + '/app/quiz-attempts/' + first.id + '/result')
    const again = await play(true, first.id)
    assert.notEqual(first.id, again.id)
    await analytics(5, 8, 62.5, 'PRACTICE_MORE', 2)
    assert.equal(dispatch, stats.calls)
    await go('analytics')
    await view(/62[,.]5%/)
    await view('2 thẻ đến hạn')
    assert.equal(await link(area, /Xem kết quả và luyện lại/).count(), 0)
    await capture(a, 'E04-improved')
    const original = await api(A, '/quiz-attempts/' + first.id)
    const current = await api(A, '/quizzes/' + quiz.id)
    await api(A, '/quizzes/' + quiz.id, 200, 'PATCH', {
      title: current.title,
      difficulty: current.difficulty,
      expectedUpdatedAt: current.updatedAt,
      questions: current.questions.map(({ id, prompt, options, correctIndex, explanation }, i) => ({
        id,
        prompt: i ? prompt : prompt + ' (TEST)',
        options,
        correctIndex,
        explanation,
        topicId: tid,
      })),
    })
    assert.deepEqual(await api(A, '/quiz-attempts/' + first.id), original)
    await go('quiz-attempts')
    await view('40%')
    await view('100%')
    log(
      'E04 PASS topic=' +
        proof(tid) +
        ' 2/5 REINFORCE → 5/8 PRACTICE_MORE 62.5% | deck=' +
        proof(deckId) +
        ' due 0→3→2 GOOD +72h replay one row | retry=' +
        proof(again.id) +
        ' 100%, original immutable 40% | AI delta 0',
    )
    phase = 'E05 application'
    const home = '/app/instructor-application',
      admin = '/admin/instructor-applications'
    const certificate = testPdf(['TEST / BrainSpace'])
    const application = (id) =>
      db.instructorApplication.findUniqueOrThrow({
        where: { id },
        select: { status: true, applicantId: true, reviewReason: true },
      })
    const role = async (person) =>
      (await db.user.findUniqueOrThrow({ where: { id: person.id }, select: { role: true } })).role
    const audit = () =>
      db.adminAuditLog.count({ where: { targetId: B.id, action: 'ROLE_CHANGED' } })
    const input = b.locator('input[type=file]')
    const decision = field(m, 'Nhận xét bắt buộc')
    await navigate(b, home)
    await api(M, '/admin/users/' + B.id, 409, 'PATCH', { role: 'INSTRUCTOR' })
    await api(A, admin, 403)
    async function apply(second) {
      if (second) await link(b, 'Tạo hồ sơ mới').click()
      await tap(b, second ? 'Tạo hồ sơ mới' : 'Tạo bản nháp').click()
      await field(b, /Tên ứng viên/).fill(B.displayName)
      await field(b, /Học vấn và chuyên ngành/).fill('Cử nhân Khoa học máy tính')
      await field(b, /Lĩnh vực giảng dạy/).fill('Phát triển web')
      await field(b, /Định hướng giảng dạy/).fill('Giúp người mới xây dựng trang web đầu tiên.')
      await tap(b, 'Lưu bản nháp').click()
      await text(b, 'Hoàn thiện hồ sơ').waitFor()
      const id = getId(b)
      const record = await application(id)
      assert(record.applicantId === B.id && record.status === 'DRAFT')
      await field(b, /Trường hoặc đơn vị/).fill('Học viện TEST')
      await tap(b, 'Lưu thay đổi').click()
      await text(b, 'Đã lưu bản nháp.').waitFor()
      await input.setInputFiles({
        name: 'TEST.pdf',
        mimeType: 'application/pdf',
        buffer: certificate,
      })
      await tap(b, 'Tải minh chứng lên').click()
      await tap(b, 'Tải xuống').waitFor()
      const file = await db.instructorApplicationEvidence.findFirstOrThrow({
        where: { applicationId: id },
        select: { id: true },
      })
      await api(M, admin + '/' + id, 404)
      await api(A, '/instructor-applications/' + id + '/evidence/' + file.id + '/content', 404)
      assert(await tap(b, 'Gửi hồ sơ').isDisabled())
      await b.getByRole('checkbox').check()
      await tap(b, 'Gửi hồ sơ').press('Enter')
      await dialog(b).waitFor()
      await b.keyboard.press('Tab')
      assert(await dialog(b).evaluate((el) => el.contains(document.activeElement)))
      await confirm(b, 'Xác nhận gửi')
      await text(b, 'Đang chờ xét duyệt').waitFor()
      assert.equal(await input.count(), 0)
      assert.equal((await application(id)).status, 'PENDING')
      assert.equal(await role(B), 'STUDENT')
      await api(B, '/courses', 403, 'POST', {})
      await goto(m, admin)
      await m.getByPlaceholder('Tìm hồ sơ').fill(B.displayName)
      await tap(m, 'Áp dụng').click()
      await m.locator('a[href="' + admin + '/' + id + '"]').click()
      const [download, response] = await Promise.all([
        m.waitForEvent('download'),
        waitHttp(m, admin + '/' + id + '/evidence/' + file.id + '/content', 'GET'),
        tap(m, 'Tải xuống').click(),
      ])
      assert.equal(response.status(), 200)
      assert.match(response.headers()['cache-control'], /no-store/)
      assert.equal(response.headers()['x-content-type-options'], 'nosniff')
      assert.equal(digest(await readFile(await download.path())), digest(certificate))
      await download.delete()
      return id
    }
    const rejected = await apply(false)
    const reason = 'Vui lòng bổ sung bằng cấp chuyên ngành.'
    await decision.fill(reason)
    await tap(m, 'Từ chối').click()
    await confirm(m, 'Xác nhận từ chối')
    await text(m, 'Đã từ chối').waitFor()
    await tap(b, 'Cập nhật trạng thái').click()
    await text(b, reason).waitFor()
    await capture(b, 'E05-rejected')
    assert.equal(await audit(), 0)
    const approved = await apply(true)
    assert.notEqual(approved, rejected)
    assert.equal((await application(rejected)).reviewReason, reason)
    const sessions = { userId: B.id, revokedAt: null }
    const active = await db.session.count({ where: sessions })
    assert(active > 0)
    const decisions = []
    await m.route('**/decision', async (route) => {
      const result = await route.fetch()
      decisions.push(result.status())
      await route.abort('failed')
    })
    await decision.fill('Đủ minh chứng chuyên ngành.')
    await tap(m, 'Phê duyệt').click()
    await confirm(m, 'Xác nhận phê duyệt')
    await text(m, 'Đã được phê duyệt').waitFor()
    await text(m, /Đã đối chiếu với máy chủ/).waitFor()
    await m.unroute('**/decision')
    assert.deepEqual(decisions, [200])
    assert.equal(await audit(), 1)
    assert.equal((await application(approved)).status, 'APPROVED')
    assert.equal(await role(B), 'INSTRUCTOR')
    assert.equal(await role(M), 'ADMIN')
    assert.equal(await db.session.count({ where: sessions }), 0)
    await capture(m, 'E05-approved')
    await api(B, '/users/me', 401)
    await step(b, '/auth/refresh', () => b.reload(), 401)
    await text(b, /Đăng nhập lại để xem hồ sơ/).waitFor()
    B.role = 'INSTRUCTOR'
    await login(B, null)
    await goto(b, home + '/' + approved)
    await text(b, 'Đã được phê duyệt').waitFor()
    log(
      'E05 #79 B=' +
        proof(B.id) +
        ' rejected=' +
        proof(rejected) +
        ' approved=' +
        proof(approved) +
        ' lost POST 200 → GET recovered | private PDF digest OK | audit=1 sessions revoked=' +
        active +
        ' old tokens 401 | UI login INSTRUCTOR',
    )
    phase = 'E05 course'
    await navigate(b, '/instructor/courses')
    await link(b, '+ Tạo khóa học').click()
    await field(b, 'Tên khóa học').fill(courseName)
    await field(b, 'Danh mục').fill('Lập trình')
    const { id: courseId } = await data(
      await step(b, '/courses', () => tap(b, 'Lưu khóa học').click(), 201),
    )
    const resource = '/courses/' + courseId,
      editCourse = '/instructor' + resource + '/edit'
    const state = async (status) => {
      const row = await db.course.findUniqueOrThrow({
        where: { id: courseId },
        select: { instructorId: true, status: true },
      })
      assert(row.instructorId === B.id && row.status === status)
      if (status !== 'PUBLISHED') await api(null, resource, 404)
    }
    await b.waitForURL(origin + editCourse)
    await state('DRAFT')
    await api(C, resource, 404)
    await tap(b, '+ Thêm chương').click()
    await field(b, 'Tên chương').fill('Nền tảng React')
    await step(b, resource + '/chapters', () => tap(b, 'Tạo chương').click(), 201)
    const chapter = await db.chapter.findFirstOrThrow({ where: { courseId } })
    for (const name of ['Props', 'State']) {
      await tap(b, 'Thao tác chương: Nền tảng React').click()
      await text(b, 'Thêm bài học').click()
      await field(b, 'Tên bài học').fill(name)
      await field(b, 'Nội dung Markdown').fill('# ' + name + '\n\nVí dụ **React TEST**.')
      await step(
        b,
        '/chapters/' + chapter.id + '/lessons',
        () => tap(b, 'Lưu bài học').click(),
        201,
      )
      await tap(b, 'Mở bài học: ' + name).waitFor()
    }
    const lesson = await db.lesson.findFirstOrThrow({
      where: { chapterId: chapter.id, title: 'Props' },
    })
    const lessonPath = '/lessons/' + lesson.id
    const moderate = async (approve) => {
      await tap(b, 'Gửi kiểm duyệt').click()
      await step(b, resource + '/submit', () => confirm(b, 'Xác nhận'), 200)
      await text(b, /Đang chờ kiểm duyệt. Không thể chỉnh sửa/).waitFor()
      await state('PENDING')
      await api(B, resource, 409, 'PATCH', { title: 'Không được đổi' })
      const statusPath = '/admin' + resource + '/status'
      await api(B, statusPath, 403, 'PATCH', {})
      await goto(m, '/admin/courses?search=' + encodeURIComponent(courseName))
      await m
        .locator('a[href="/admin' + resource + '"]')
        .first()
        .click()
      const comment = approve ? 'Nội dung phù hợp TEST' : 'Bổ sung mô tả TEST'
      await field(m, 'Lý do (bắt buộc)').fill(comment)
      await tap(m, approve ? 'Phê duyệt' : 'Từ chối').click()
      await step(
        m,
        statusPath,
        () => confirm(m, approve ? 'Phê duyệt và xuất bản' : 'Từ chối khóa học'),
        200,
        'PATCH',
      )
      await text(m, /Đã ghi nhận quyết định kiểm duyệt/).waitFor()
      await state(approve ? 'PUBLISHED' : 'REJECTED')
    }
    await capture(b, 'E05-draft')
    await moderate(false)
    await b.reload()
    await text(b, /Bổ sung mô tả TEST/).waitFor()
    await tap(b, 'Chuyển về bản nháp').click()
    await step(b, resource + '/reopen-draft', () => confirm(b, 'Xác nhận'), 200)
    await state('DRAFT')
    await field(b, 'Mô tả').fill('Khóa React TEST dành cho người mới học.')
    await step(b, resource, () => tap(b, 'Lưu khóa học').click(), 200, 'PATCH')
    await text(b, 'Đã lưu thông tin khóa học.').waitFor()
    await moderate(true)
    const logs = await db.courseModerationLog.findMany({
      where: { courseId },
      orderBy: { createdAt: 'asc' },
    })
    assert.equal(logs.length, 2)
    assert(
      logs.every(
        (x, i) =>
          x.actorId === M.id &&
          x.actorRole === 'ADMIN' &&
          x.beforeStatus === 'PENDING' &&
          x.afterStatus === (i ? 'PUBLISHED' : 'REJECTED'),
      ),
    )
    await capture(m, 'E05-published')
    phase = 'E05 enrollment'
    const guest = await pageFor()
    const catalog = '/courses?search=' + encodeURIComponent(courseName)
    await goto(guest, catalog)
    await guest
      .locator('main a[href^="' + resource + '"]')
      .first()
      .click()
    await text(main(guest), courseName).waitFor()
    await guest.reload()
    await text(main(guest), courseName).waitFor()
    await api(null, resource)
    await api(C, lessonPath, 404)
    await api(C, resource + '/students/progress', 403)
    const enrollment = { courseId, userId: ownerId }
    assert.equal(await db.enrollment.count({ where: { courseId } }), 0)
    await goto(a, resource)
    await step(a, resource + '/enroll', () => btn('Ghi danh miễn phí').click(), 200)
    await a.waitForURL(origin + '/app/enrollments/' + courseId)
    await api(A, resource + '/enroll', 200, 'POST')
    assert.equal(await db.enrollment.count({ where: enrollment }), 1)
    const learn = '/app/enrollments/' + courseId + lessonPath
    await goto(a, learn)
    await step(a, lessonPath + '/progress', () => btn('Đánh dấu hoàn thành').click(), 200, 'PATCH')
    await btn('Hoàn tác hoàn thành').waitFor()
    await a.reload()
    await btn('Hoàn tác hoàn thành').waitFor()
    await capture(a, 'E05-lesson')
    const students = '/instructor' + resource + '/students'
    await goto(b, students)
    await text(main(b), A.displayName).waitFor()
    await text(main(b), /50%/).waitFor()
    const [student] = (await api(B, resource + '/students/progress')).items
    assert.deepEqual(
      [student.user.id, student.completed, student.total, student.progress],
      [ownerId, 1, 2, 50],
    )
    assert.equal(await db.lessonProgress.count({ where: { lessonId: lesson.id, enrollment } }), 1)
    await navigate(a, '/app')
    await view(/50%/)
    await view('2 thẻ')
    const { courses: learned, activity } = await overview()
    assert.deepEqual(
      [
        learned.totalEnrollments,
        learned.totalLessons,
        learned.completedLessons,
        learned.progressPercent,
      ],
      [1, 2, 1, 50],
    )
    assert(activity.items.some((x) => x.type === 'LESSON_COMPLETED'))
    await analytics(5, 8, 62.5, 'PRACTICE_MORE', 2)
    assert.equal(await db.document.count({ where: { ownerId: B.id } }), 0)
    assert.equal(await db.aiUsageLog.count({ where: { userId: B.id } }), 0)
    assert.equal(dispatch, stats.calls)
    log(
      'E05 PASS course=' +
        proof(courseId) +
        ' DRAFT→PENDING→REJECTED→DRAFT→PENDING→PUBLISHED moderation=2 | enrollment=1 1/2=50% learner+instructor | candidate docs=0 AI=0',
    )
    phase = 'E06 keyboard + breakpoints'
    await guest.goBack()
    await link(main(guest), 'Xem chi tiết').first().waitFor()
    await guest.goForward()
    await text(main(guest), courseName).waitFor()
    await go('analytics')
    await view('2 thẻ đến hạn')
    await view(/62[,.]5%/)
    if (mode === '--matrix') {
      for (const [width, height] of [
        [320, 568],
        [390, 844],
        [768, 1024],
        [1280, 720],
        [1440, 900],
      ]) {
        for (const [p, label, check] of [
          [guest, 'public', courseName],
          [a, 'analytics', '2 thẻ đến hạn'],
          [b, 'students', A.displayName],
          [m, 'moderation', courseName],
        ]) {
          await p.setViewportSize({ width, height })
          await text(main(p), check).waitFor()
          if (p === a && width < 1024) {
            const toggle = a.locator('button[data-nav-toggle]:visible').first()
            await toggle.press('Space')
            await a.locator('nav a[href="/app/analytics"]:visible').first().waitFor()
            await toggle.press('Space')
          }
          if (p === b) await text(main(b), '50%').scrollIntoViewIfNeeded()
          await capture(p, 'E06-' + label)
        }
      }
    }
    phase = 'E06 offline'
    const release = deferred(),
      paths = '**/api/v1/learning-paths'
    // The app retries a failed GET once. Hold the network offline until the error is visible.
    const failedReads = []
    await a.route(paths, async (route) => {
      failedReads.push(route.request().method())
      await release.promise
      await route.abort('internetdisconnected')
    })
    try {
      await goto(a, '/app/paths')
      await area.getByRole('status').filter({ hasText: 'Đang tải danh sách lộ trình' }).waitFor()
    } finally {
      release.done()
    }
    await view(/Mất kết nối/)
    await a.unroute(paths)
    log('E06 offline intercepted: ' + failedReads.join(','))
    assert(failedReads.length > 0 && failedReads.every((verb) => verb === 'GET'))
    await capture(a, 'E06-offline')
    await step(a, '/learning-paths', () => btn('Thử lại').press('Enter'), 200, 'GET')
    await view(title)
    phase = 'E06 account switch'
    const late = deferred(),
      delivered = deferred(),
      intercepted = deferred()
    const scope = '**/api/v1/instructor-applications/' + approved
    await b.route(
      scope,
      async (route) => {
        try {
          const read = await route.fetch()
          intercepted.done(read.status())
          await late.promise
          await route.fulfill({ response: read })
          delivered.done(read.status())
        } catch {
          intercepted.done(0)
          delivered.done(0)
        }
      },
      { times: 1 },
    )
    try {
      await Promise.all([
        b.waitForRequest((r) => r.url().endsWith('/instructor-applications/' + approved)),
        goto(b, home + '/' + approved),
      ])
      assert.equal(await intercepted.promise, 200)
      await logout(b)
      await login({ ...A, page: b }, null, false, home + '/' + approved)
      await text(main(b), /Không tìm thấy hồ sơ hoặc minh chứng/).waitFor()
    } finally {
      late.done()
    }
    assert.equal(await delivered.promise, 200)
    assert.equal(await text(b, B.displayName).count(), 0)
    assert.equal(await text(b, 'Đã được phê duyệt').count(), 0)
    await navigate(b, '/app')
    await text(main(b), '2 thẻ').waitFor()
    await api(A, '/instructor-applications/' + approved, 404)
    assert(!events.some((e) => e.endsWith(' 429')), 'Unexpected rate limit')
    log(
      'E06 delayed owner GET across logout + new session: isolated | offline GET → explicit retry 200 | back/forward',
    )
    assert.deepEqual(unsafe, [])
    if (!mock) assert.equal(stats.calls, 0)
    log('E06 PASS external=0 pageerror=0 console warnings=' + ([...warnings].join(',') || 'none'))
  } catch (e) {
    log('Failure phase ' + phase + ' · HTTP ' + events.slice(-6).join(' | '))
    const line = e.stack
      ?.split('\n')
      .filter((x) => x.includes('.mjs:'))
      .at(0)
      ?.match(/(journey[^ /\\:]+\.mjs:\d+|e2e-journeys.browser.mjs:\d+)/)?.[0]
    const message = e.message
      ?.split('\n')[0]
      ?.replace(/[\w.+-]+@[\w.-]+|[\da-f-]{30,}/gi, '[private]')
    throw Error(
      phase +
        ' ' +
        (line || '') +
        ' ' +
        (message?.includes('fill(') ? 'input' : message?.slice(0, 175)),
    )
  } finally {
    process.off('SIGINT', shutdown)
    await browser.close()
    if (!manual)
      log(
        'HTTP summary ' +
          JSON.stringify(
            Object.fromEntries(
              [...new Set(events)].map((k) => [k, events.filter((x) => x === k).length]),
            ),
          ),
      )
  }
})
