import { mkdir, writeFile } from 'node:fs/promises'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const outputDirectory = new URL('../fixtures/documents/', import.meta.url)

const pages = [
  {
    title: '01 - React Components and Props',
    paragraphs: [
      'React is a JavaScript library for building user interfaces.',
      'A component is a reusable unit of the user interface. React components can be written as JavaScript functions that return JSX.',
      'Props are inputs passed from a parent component to a child component. A child component should treat its props as read-only.',
      'Breaking an interface into small components improves maintainability and reuse.',
      'For example, a CourseCard component can receive a course title and description through props.',
    ],
  },
  {
    title: '02 - State and useState',
    paragraphs: [
      'State represents information that a component needs to remember between renders.',
      'The useState hook returns the current state value and a function that updates it.',
      'Calling the state setter schedules a new render with the updated state.',
      'State should not be mutated directly. Objects and arrays should be updated by creating new values.',
      'For example, a counter component can use useState to remember the number of button clicks.',
    ],
  },
  {
    title: '03 - Side Effects and useEffect',
    paragraphs: [
      'The useEffect hook synchronizes a React component with an external system.',
      'Examples of external systems include network connections, browser APIs, subscriptions, and timers.',
      'The dependency array determines when an effect needs to run again after rendering.',
      'An effect can return a cleanup function. Cleanup runs before the effect is repeated with changed dependencies and when the component is removed.',
      'Not every calculation or user interaction requires an effect. Derived values can often be calculated during rendering.',
    ],
  },
]

const notes = [
  'BrainSpace - React Learning Notes',
  '',
  'React Hooks',
  'Hooks let function components use React features such as state and effects.',
  '',
  'Controlled Forms',
  'A controlled input receives its value from React state.',
  'An onChange handler updates the state when the user types.',
  '',
  'List Rendering',
  'JavaScript map can transform an array into a list of React elements.',
  'Keys should be stable and unique among sibling elements.',
  '',
  'Vietnamese Learning Note',
  'React giúp xây dựng giao diện người dùng từ các thành phần tái sử dụng.',
  '',
  'Original synthetic learning material created for BrainSpace testing.',
].join('\n')

async function createPdf() {
  const document = await PDFDocument.create()

  document.setTitle('BrainSpace - React Fundamentals')
  document.setAuthor('BrainSpace Project')
  document.setSubject('Synthetic RAG evaluation fixture')

  const fixedDate = new Date('2026-12-07T00:00:00Z')

  document.setCreationDate(fixedDate)
  document.setModificationDate(fixedDate)

  const font = await document.embedFont(StandardFonts.Helvetica)
  const boldFont = await document.embedFont(StandardFonts.HelveticaBold)

  for (const content of pages) {
    const page = document.addPage([595, 842])

    page.drawText(content.title, {
      x: 50,
      y: 780,
      size: 20,
      font: boldFont,
      color: rgb(0.12, 0.24, 0.45),
    })

    page.drawText(content.paragraphs.join('\n\n'), {
      x: 50,
      y: 730,
      size: 12,
      font,
      lineHeight: 19,
      maxWidth: 490,
    })

    page.drawText('BrainSpace - Original synthetic learning material', {
      x: 50,
      y: 40,
      size: 9,
      font,
      color: rgb(0.4, 0.4, 0.4),
    })
  }

  const bytes = await document.save()

  await writeFile(new URL('react-fundamentals.pdf', outputDirectory), bytes)
}

await mkdir(outputDirectory, { recursive: true })

await createPdf()

await writeFile(new URL('react-learning-notes.txt', outputDirectory), notes, 'utf8')

console.log('Created react-fundamentals.pdf (3 pages)')
console.log('Created react-learning-notes.txt (UTF-8)')
console.log('Fixture generation: PASS')
