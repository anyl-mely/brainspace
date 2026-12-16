import assert from 'node:assert/strict'

// Called after T16 has inspected the Player and selected A, A, C, blank.
export async function checkResults({
  t,
  page,
  main,
  dialog,
  radio,
  button,
  capture,
  db,
  id,
  quiz,
  width,
  inspect,
  browser,
  login,
  url,
}) {
  const link = (name) => main.getByRole('link', { name, exact: true })
  const text = (value) => main.getByText(value, { exact: true })
  const history = () =>
    page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === '/api/v1/quiz-attempts' && r.request().method() === 'GET',
    )
  const read = (attempt) =>
    page.waitForResponse(
      (r) => r.url().endsWith('/api/v1/quiz-attempts/' + attempt) && r.request().method() === 'GET',
    )
  const data = async (response, status = 200) => {
    assert.equal(response.status(), status)
    assert.equal(response.headers()['cache-control'], 'private, no-store')
    return (await response.json()).data
  }
  const record = (attemptId) =>
    db.quizAttempt.findUniqueOrThrow({
      where: { id: attemptId, userId: quiz.ownerId },
      include: { answers: { orderBy: { snapshotQuestionKey: 'asc' } } },
    })
  const requests = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/retry')) requests.push(r.postDataJSON())
  })
  async function submit() {
    await button('Nộp bài').click()
    await dialog.getByRole('button', { name: 'Xác nhận nộp' }).dblclick()
    await text('Đã nộp bài').waitFor()
  }
  async function list(total) {
    const response = history()
    await link('Lịch sử làm bài').click()
    const result = await data(await response)
    assert.equal(result.pagination.total, total)
    assert.equal(result.items.length, total)
    for (const item of result.items) {
      assert.deepEqual(
        Object.keys(item).sort(),
        [
          'id',
          'quizId',
          'title',
          'difficulty',
          'createdAt',
          'status',
          'submittedAt',
          'correctCount',
          'unansweredCount',
          'score',
          'totalQuestions',
        ].sort(),
      )
      assert.equal(item.status, 'SUBMITTED')
    }
    await main.getByText(new RegExp(total + ' lượt đã nộp')).waitFor()
    return result.items
  }
  await submit()
  await text('50%').waitFor()
  const original = await record(id)
  assert.equal(original.answers.length, 4)
  assert.equal(original.score, 50)
  const result = read(id)
  const detail = link('Xem chi tiết kết quả')
  await detail.focus()
  await page.keyboard.press('Enter')
  const frozen = await data(await result)
  assert.equal(frozen.submittedAt, original.submittedAt.toISOString())
  assert.deepEqual(
    frozen.questions.map((q) => q.selectedIndex),
    [0, 0, 2, null],
  )
  assert.deepEqual(
    frozen.questions.map((q) => q.isCorrect),
    [true, false, true, false],
  )
  assert.equal(frozen.unansweredCount, 1)
  const retry = button('Luyện lại 2 câu chưa đúng')
  await retry.waitFor()
  assert.equal(await main.getByRole('article').count(), 4)
  assert.equal(await text('Lời giải').count(), 4)
  assert.ok(
    await main
      .getByRole('heading', { name: quiz.title, exact: true })
      .evaluate((el) => el === document.activeElement),
  )
  await capture('result')
  await button('Chưa đúng').focus()
  await page.keyboard.press('Space')
  assert.equal(await main.getByRole('article').count(), 2)
  await capture('incorrect')
  await button('Tất cả').click()
  assert.equal((await list(1))[0].id, id)
  await main.getByRole('link', { name: /Xem kết quả/ }).click()
  await retry.waitFor()
  await page.goBack()
  await main.getByRole('link', { name: /Xem kết quả/ }).waitFor()
  await page.goForward()
  await retry.waitFor()
  await db.quiz.update({
    where: { id: quiz.id, ownerId: quiz.ownerId },
    data: {
      title: 'Đã chỉnh sửa',
      difficulty: 'ADVANCED',
      questions: {
        updateMany: {
          where: { sortOrder: 1 },
          data: {
            prompt: 'Đề mới',
            explanation: 'Lời giải mới',
            correctIndex: 3,
            optionsJson: ['M', 'N', 'O', 'P'],
          },
        },
      },
    },
  })
  const edited = read(id)
  await page.reload()
  assert.deepEqual(await data(await edited), frozen)
  await retry.waitFor()
  await db.quiz.delete({ where: { id: quiz.id, ownerId: quiz.ownerId } })
  const detached = read(id)
  await page.reload()
  assert.deepEqual(await data(await detached), { ...frozen, quizId: null })
  await text('Bài kiểm tra gốc đã bị xóa').waitFor()
  await retry.click()
  await dialog.getByText('Bắt đầu lượt luyện mới?').waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(requests.length, 0)
  const loss = width === 390 || width === 1280
  const replay = width === 1280
  const retryResponse = () =>
    page.waitForResponse(
      (r) => r.url().endsWith('/' + id + '/retry') && r.request().method() === 'POST',
    )
  let receipt
  if (loss)
    await page.route(
      '**/quiz-attempts/*/retry',
      async (route) => {
        const response = await route.fetch()
        receipt = await data(response, 201)
        await route.abort('failed')
      },
      { times: 1 },
    )
  const response = loss ? null : retryResponse()
  const opened = page.waitForResponse(
    (r) =>
      /\/api\/v1\/quiz-attempts\/[\da-f-]+$/.test(r.url()) &&
      !r.url().endsWith(id) &&
      r.request().method() === 'GET',
  )
  await retry.click()
  const confirm = dialog.getByRole('button', { name: 'Xác nhận luyện lại' })
  await confirm.waitFor()
  await capture('retry-confirm')
  if (width < 768) {
    const box = await confirm.boundingBox()
    const tap = () => page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await tap()
    await tap()
  } else await confirm.dblclick()
  if (loss) {
    await text('Chưa xác nhận lượt luyện lại').waitFor()
    assert.equal(requests.length, 1)
    await capture('recovery')
    await page.reload()
    await text('Chưa xác nhận lượt luyện lại').waitFor()
    assert.equal(requests.length, 1)
    if (replay) {
      const retried = retryResponse()
      await button('Gửi lại yêu cầu').click()
      assert.deepEqual(await data(await retried, 201), receipt)
    } else await button('Kiểm tra lượt làm bài').click()
  } else receipt = await data(await response, 201)
  inspect(receipt)
  assert.equal(receipt.status, 'IN_PROGRESS')
  assert.equal(receipt.quizId, null)
  assert.equal(receipt.questionCount, 2)
  assert.deepEqual(
    receipt.questions.map((q) => q.questionKey),
    [frozen.questions[1].questionKey, frozen.questions[3].questionKey],
  )
  assert.deepEqual(await data(await opened), receipt)
  await radio('B key').waitFor()
  assert.equal(await main.locator('input:checked').count(), 0)
  assert.equal(await text('Lời giải').count(), 0)
  assert.equal(requests.length, replay ? 2 : 1)
  assert.deepEqual(Object.keys(requests[0]), ['requestKey'])
  if (replay) assert.deepEqual(requests[0], requests[1])
  assert.equal(await db.quizAttempt.count({ where: { userId: quiz.ownerId } }), 2)
  const child = await record(receipt.id)
  assert.equal(child.score, null)
  assert.equal(child.submittedAt, null)
  assert.deepEqual(child.answers, [])
  const snapshot = original.snapshotJson
  assert.deepEqual(child.snapshotJson, {
    ...snapshot,
    questions: [snapshot.questions[1], snapshot.questions[3]],
  })
  await capture('retry-player')
  await radio('B key').click()
  await button('Câu sau').click()
  await radio('D Từ cha xuống con').click()
  await submit()
  await text('100%').waitFor()
  await link('Xem chi tiết kết quả').click()
  await text('Bạn đã trả lời đúng tất cả các câu.').waitFor()
  assert.equal(await main.getByRole('button', { name: /Luyện lại/ }).count(), 0)
  const saved = await record(receipt.id)
  assert.equal(saved.score, 100)
  assert.equal(saved.answers.length, 2)
  await capture('perfect')
  const items = await list(2)
  assert.deepEqual(
    items.map((a) => [a.id, a.score, a.quizId]),
    [
      [receipt.id, 100, null],
      [id, 50, null],
    ],
  )
  await capture('history')
  await main
    .getByRole('link', { name: /Xem kết quả/ })
    .last()
    .click()
  await retry.waitFor()
  await text('50%').waitFor()
  await capture('detached')
  assert.deepEqual(await record(id), { ...original, quizId: null })
  assert.equal(await db.quiz.count({ where: { ownerId: quiz.ownerId } }), 0)
  if (width === 1280) {
    const other = await browser.newContext()
    const foreign = await other.newPage()
    await login(foreign)
    await foreign.getByRole('link', { name: 'Lịch sử làm bài' }).click()
    await foreign.getByText('Bạn chưa nộp bài nào').waitFor()
    const denied = foreign.waitForResponse((r) => r.url().endsWith('/api/v1/quiz-attempts/' + id))
    await foreign.goto(url + '/result')
    assert.equal((await denied).status(), 404)
    await foreign.getByText(/Không tìm thấy lượt/).waitFor()
    assert.equal(await foreign.getByText('50%').count(), 0)
    await other.close()
    await db.session.updateMany({
      where: { userId: quiz.ownerId },
      data: { revokedAt: new Date() },
    })
    await page.reload()
    await page.locator('input[type=email]').waitFor()
    assert.equal(await text('50%').count(), 0)
    t.diagnostic('Owner B empty + foreign result 404 + revoked session login PASS')
  }
  t.diagnostic(
    width +
      ' | result 50% 2/4 + 1 wrong + 1 blank | history 1 → 2 metadata only | edit/delete unchanged | retry POST ' +
      requests.length +
      ' child=1 private 2/2 score=100% | loss=' +
      loss +
      ' | overflow=0',
  )
}
