import { Router, type RequestHandler, type Response } from 'express'
import { z } from 'zod'
import type { Database } from '../../database/client.js'
import {
  authenticate,
  authorize,
  type AuthIdentity,
  type VerifySession,
} from '../auth/auth.middleware.js'
import {
  catalogQuerySchema,
  createCourseSchema,
  instructorQuerySchema,
  updateCourseSchema,
  chapterSchema,
  lessonSchema,
  lessonPatchSchema,
  moveLessonSchema,
  reorderSchema,
  moderationSchema,
  progressSchema,
  pageSchema,
  auditQuerySchema,
  lifecycleReasonSchema,
  adminLifecycleSchema,
} from './course.schemas.js'
import { createCourseContentService } from './course-content.service.js'
import { createCourseEnrollmentService } from './course-enrollment.service.js'
import { createCourseService } from './course.service.js'

export function createCourseRouter(db: Database, verify: VerifySession) {
  const router = Router()
  const service = createCourseService(db)
  const content = createCourseContentService(db)
  const enrollment = createCourseEnrollmentService(db)
  const admin = authorize('ADMIN')
  const learner = authorize('STUDENT', 'INSTRUCTOR')
  const auth = authenticate(verify)
  const instructor = authorize('INSTRUCTOR')
  const noStore: RequestHandler = (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  }
  const optionalAuth: RequestHandler = (req, res, next) => {
    if (req.get('Authorization') !== undefined) return auth(req, res, next)
    next()
  }
  const identity = (res: Response) => res.locals.auth as AuthIdentity
  const send = (res: Response, data: unknown, status = 200) =>
    res.status(status).json({ success: true, data })
  router.get('/courses', noStore, async (req, res) => {
    send(res, await service.catalog(catalogQuerySchema.parse(req.query)))
  })
  router.get('/courses/:id', noStore, optionalAuth, async (req, res) => {
    send(
      res,
      await service.detail(
        z.uuid().parse(req.params.id),
        res.locals.auth as AuthIdentity | undefined,
      ),
    )
  })
  router.get('/instructor/courses', noStore, auth, instructor, async (req, res) => {
    send(res, await service.listOwned(identity(res), instructorQuerySchema.parse(req.query)))
  })
  router.post('/courses', noStore, auth, instructor, async (req, res) => {
    send(res, await service.create(identity(res), createCourseSchema.parse(req.body)), 201)
  })
  router.patch('/courses/:id', noStore, auth, instructor, async (req, res) => {
    send(
      res,
      await service.update(
        identity(res),
        z.uuid().parse(req.params.id),
        updateCourseSchema.parse(req.body),
      ),
    )
  })
  router.delete('/courses/:id', noStore, auth, instructor, async (req, res) => {
    await service.remove(identity(res), z.uuid().parse(req.params.id))
    res.status(204).end()
  })
  router.get('/courses/:id/content', noStore, auth, async (req, res) => {
    send(res, await content.outline(identity(res), z.uuid().parse(req.params.id)))
  })
  router.get('/lessons/:id', noStore, auth, async (req, res) => {
    send(res, await content.lesson(identity(res), z.uuid().parse(req.params.id)))
  })
  router.post('/courses/:id/chapters', noStore, auth, instructor, async (req, res) => {
    send(
      res,
      await content.createChapter(
        identity(res),
        z.uuid().parse(req.params.id),
        chapterSchema.parse(req.body).title,
      ),
      201,
    )
  })
  router.patch('/courses/:id/chapters/reorder', noStore, auth, instructor, async (req, res) => {
    await content.reorderChapters(
      identity(res),
      z.uuid().parse(req.params.id),
      reorderSchema.parse(req.body).orderedIds,
    )
    res.status(204).end()
  })
  router.patch('/chapters/:id', noStore, auth, instructor, async (req, res) => {
    send(
      res,
      await content.updateChapter(
        identity(res),
        z.uuid().parse(req.params.id),
        chapterSchema.parse(req.body).title,
      ),
    )
  })
  router.delete('/chapters/:id', noStore, auth, instructor, async (req, res) => {
    await content.deleteChapter(identity(res), z.uuid().parse(req.params.id))
    res.status(204).end()
  })
  router.post('/chapters/:id/lessons', noStore, auth, instructor, async (req, res) => {
    send(
      res,
      await content.createLesson(
        identity(res),
        z.uuid().parse(req.params.id),
        lessonSchema.parse(req.body),
      ),
      201,
    )
  })
  router.patch('/chapters/:id/lessons/reorder', noStore, auth, instructor, async (req, res) => {
    await content.reorderLessons(
      identity(res),
      z.uuid().parse(req.params.id),
      reorderSchema.parse(req.body).orderedIds,
    )
    res.status(204).end()
  })
  router.patch(
    '/courses/:courseId/lessons/:lessonId/move',
    noStore,
    auth,
    instructor,
    async (req, res) => {
      const lessonId = z.uuid().parse(req.params.lessonId).toLowerCase()
      await content.moveLesson(
        identity(res),
        z.uuid().parse(req.params.courseId).toLowerCase(),
        lessonId,
        moveLessonSchema(lessonId).parse(req.body),
        res.get('X-Request-Id'),
      )
      res.status(204).end()
    },
  )
  router.patch('/lessons/:id', noStore, auth, instructor, async (req, res) => {
    send(
      res,
      await content.updateLesson(
        identity(res),
        z.uuid().parse(req.params.id),
        lessonPatchSchema.parse(req.body),
      ),
    )
  })
  router.delete('/lessons/:id', noStore, auth, instructor, async (req, res) => {
    await content.deleteLesson(identity(res), z.uuid().parse(req.params.id))
    res.status(204).end()
  })
  router.post('/courses/:id/submit', noStore, auth, instructor, async (req, res) => {
    const input = lifecycleReasonSchema.parse(req.body ?? {})
    send(
      res,
      await content.transition(
        identity(res),
        z.uuid().parse(req.params.id),
        'PENDING',
        input.reason,
      ),
    )
  })
  router.post('/courses/:id/reopen-draft', noStore, auth, instructor, async (req, res) => {
    const input = lifecycleReasonSchema.parse(req.body ?? {})
    send(
      res,
      await content.transition(identity(res), z.uuid().parse(req.params.id), 'DRAFT', input.reason),
    )
  })
  router.post('/courses/:id/archive', noStore, auth, instructor, async (req, res) => {
    const input = lifecycleReasonSchema.parse(req.body ?? {})
    send(
      res,
      await content.transition(
        identity(res),
        z.uuid().parse(req.params.id),
        'ARCHIVED',
        input.reason,
      ),
    )
  })
  router.post('/courses/:id/restore', noStore, auth, instructor, async (req, res) => {
    const input = lifecycleReasonSchema.parse(req.body ?? {})
    send(
      res,
      await content.restoreInstructor(identity(res), z.uuid().parse(req.params.id), input.reason),
    )
  })
  router.get('/admin/courses', noStore, auth, admin, async (req, res) => {
    send(res, await content.moderationList(instructorQuerySchema.parse(req.query)))
  })
  router.patch('/admin/courses/:id/status', noStore, auth, admin, async (req, res) => {
    const input = moderationSchema.parse(req.body)
    send(
      res,
      await content.moderate(
        identity(res),
        z.uuid().parse(req.params.id),
        input.status,
        input.reason,
        input.expectedUpdatedAt,
      ),
    )
  })
  router.post('/admin/courses/:id/archive', noStore, auth, admin, async (req, res) => {
    const input = adminLifecycleSchema.parse(req.body)
    send(
      res,
      await content.archiveAdmin(identity(res), z.uuid().parse(req.params.id), input.reason),
    )
  })
  router.post('/admin/courses/:id/restore', noStore, auth, admin, async (req, res) => {
    const input = adminLifecycleSchema.parse(req.body)
    send(
      res,
      await content.restoreAdmin(identity(res), z.uuid().parse(req.params.id), input.reason),
    )
  })
  router.get('/admin/course-analytics', noStore, auth, admin, async (_req, res) => {
    send(res, await content.analytics())
  })
  router.get('/admin/course-audit-logs', noStore, auth, admin, async (req, res) => {
    send(res, await content.audit(auditQuerySchema.parse(req.query)))
  })
  router.get('/courses/:id/enrollment', noStore, auth, learner, async (req, res) => {
    send(res, await enrollment.membership(identity(res), z.uuid().parse(req.params.id)))
  })
  router.post('/courses/:id/enroll', noStore, auth, learner, async (req, res) => {
    send(res, await enrollment.enroll(identity(res), z.uuid().parse(req.params.id)))
  })
  router.get('/enrollments/me', noStore, auth, learner, async (req, res) => {
    send(res, await enrollment.list(identity(res), pageSchema.parse(req.query)))
  })
  router.get('/enrollments/me/overview', noStore, auth, learner, async (req, res) => {
    z.strictObject({}).parse(req.query)
    send(res, await enrollment.overview(identity(res)))
  })
  router.patch('/lessons/:id/progress', noStore, auth, learner, async (req, res) => {
    send(
      res,
      await enrollment.progress(
        identity(res),
        z.uuid().parse(req.params.id),
        progressSchema.parse(req.body).completed,
      ),
    )
  })
  router.get('/courses/:id/students/progress', noStore, auth, instructor, async (req, res) => {
    send(
      res,
      await enrollment.students(
        identity(res),
        z.uuid().parse(req.params.id),
        pageSchema.parse(req.query),
      ),
    )
  })
  return router
}
