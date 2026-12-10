import 'dotenv/config'
import { hash } from 'bcryptjs'
import { createDatabase } from '../src/database/client.js'

async function main() {
  const url = process.env.DATABASE_URL
  const password = process.env.DEMO_PASSWORD
  if (
    !url ||
    !password ||
    process.env.ALLOW_DEMO_SEED !== '1' ||
    process.env.NODE_ENV === 'production'
  ) {
    throw new Error('Explicit local seed configuration required.')
  }
  const target = new URL(url)
  if (
    target.hostname !== '127.0.0.1' ||
    !['/brainspace_dev', '/brainspace_test'].includes(target.pathname)
  ) {
    throw new Error('Seed refused: not an isolated local DB.')
  }
  if (Buffer.byteLength(password, 'utf8') > 72 || password.length < 12)
    throw new Error('Invalid demo password.')
  const db = createDatabase(url)
  try {
    const passwordHash = await hash(password, 12)
    await db.$transaction(async (tx) => {
      const student = await tx.user.upsert({
        where: { email: 'student@example.test' },
        update: { emailVerifiedAt: new Date() },
        create: {
          email: 'student@example.test',
          emailVerifiedAt: new Date(),
          displayName: 'Demo Student',
          passwordHash,
          role: 'STUDENT',
        },
      })
      const instructor = await tx.user.upsert({
        where: { email: 'instructor@example.test' },
        update: { emailVerifiedAt: new Date() },
        create: {
          email: 'instructor@example.test',
          emailVerifiedAt: new Date(),
          displayName: 'Demo Instructor',
          passwordHash,
          role: 'INSTRUCTOR',
        },
      })
      await tx.user.upsert({
        where: { email: 'admin@example.test' },
        update: { emailVerifiedAt: new Date() },
        create: {
          email: 'admin@example.test',
          emailVerifiedAt: new Date(),
          displayName: 'Demo Admin',
          passwordHash,
          role: 'ADMIN',
        },
      })
      const topic = await tx.topic.upsert({
        where: { ownerId_normalizedName: { ownerId: student.id, normalizedName: 'react' } },
        update: {},
        create: { ownerId: student.id, normalizedName: 'react', label: 'React' },
      })
      const path = await tx.learningPath.upsert({
        where: { id: '10000000-0000-4000-8000-000000000001' },
        update: {},
        create: {
          id: '10000000-0000-4000-8000-000000000001',
          ownerId: student.id,
          title: 'Learn React',
          goal: 'Build a React application',
          level: 'BEGINNER',
          targetDays: 30,
          minutesPerDay: 120,
        },
      })
      const course = await tx.course.upsert({
        where: { id: '10000000-0000-4000-8000-000000000002' },
        update: {},
        create: {
          id: '10000000-0000-4000-8000-000000000002',
          instructorId: instructor.id,
          title: 'React Fundamentals',
          description: 'Original demo course',
          level: 'BEGINNER',
          category: 'Programming',
          status: 'PUBLISHED',
        },
      })
      if (path.ownerId !== student.id || course.instructorId !== instructor.id)
        throw new Error('Demo seed ID collision.')
      await tx.learningPathItem.upsert({
        where: { pathId_sortOrder: { pathId: path.id, sortOrder: 0 } },
        update: {},
        create: {
          pathId: path.id,
          topicId: topic.id,
          title: 'Learn components',
          estimatedMinutes: 60,
          sortOrder: 0,
        },
      })
      const chapter = await tx.chapter.upsert({
        where: { courseId_sortOrder: { courseId: course.id, sortOrder: 0 } },
        update: {},
        create: { courseId: course.id, title: 'Getting started', sortOrder: 0 },
      })
      await tx.lesson.upsert({
        where: { chapterId_sortOrder: { chapterId: chapter.id, sortOrder: 0 } },
        update: {},
        create: {
          chapterId: chapter.id,
          title: 'React Components',
          markdown: '# Components\nA component is a reusable UI unit.',
          sortOrder: 0,
        },
      })
      await tx.enrollment.upsert({
        where: { userId_courseId: { userId: student.id, courseId: course.id } },
        update: {},
        create: { userId: student.id, courseId: course.id },
      })
      const quiz = await tx.quiz.upsert({
        where: { id: '10000000-0000-4000-8000-000000000003' },
        update: {},
        create: {
          id: '10000000-0000-4000-8000-000000000003',
          ownerId: student.id,
          title: 'React Basics',
          difficulty: 'BEGINNER',
        },
      })
      if (quiz.ownerId !== student.id) throw new Error('Demo quiz ID collision.')
      await tx.question.upsert({
        where: { quizId_sortOrder: { quizId: quiz.id, sortOrder: 0 } },
        update: {},
        create: {
          quizId: quiz.id,
          topicId: topic.id,
          prompt: 'What is a React component?',
          optionsJson: ['Reusable UI unit', 'SQL table', 'HTTP status', 'Database server'],
          correctIndex: 0,
          explanation: 'Components represent reusable UI units.',
          sortOrder: 0,
        },
      })
    })
    console.log('Local demo seed: PASS')
  } finally {
    await db.$disconnect()
  }
}
main().catch(() => {
  console.error('Demo seed failed. Check local configuration.')
  process.exitCode = 1
})
