import { describe, expect, it, vi } from 'vitest'
import type { Database } from '../src/database/client.js'
import { serialWrite } from '../src/modules/course/course.service.js'

const retryable: [string, unknown][] = [
  ['Prisma write conflict', { code: 'P2034' }],
  ['direct serialization failure', { code: '40001' }],
  ['direct deadlock', { code: '40P01' }],
  ['legacy raw serialization failure', { code: 'P2010', meta: { code: '40001' } }],
  ['legacy raw deadlock', { code: 'P2010', meta: { code: '40P01' } }],
  [
    'adapter raw serialization failure',
    { code: 'P2010', meta: { driverAdapterError: { cause: { originalCode: '40001' } } } },
  ],
  [
    'adapter raw deadlock',
    { code: 'P2010', meta: { driverAdapterError: { cause: { code: '40P01' } } } },
  ],
  [
    'adapter mapped write conflict without SQLSTATE',
    {
      code: 'P2010',
      meta: { driverAdapterError: { cause: { kind: 'TransactionWriteConflict' } } },
    },
  ],
  [
    'adapter ORM wrapper',
    { code: 'P2039', meta: { driverAdapterError: { cause: { originalCode: '40001' } } } },
  ],
  [
    'bare adapter conflict',
    { name: 'DriverAdapterError', cause: { kind: 'TransactionWriteConflict' } },
  ],
  [
    'raw Prisma message fallback',
    {
      code: 'P2010',
      message:
        'Invalid invocation:\nRaw query failed. Code: `40001`. Message: serialization failure',
    },
  ],
]

const nonRetryable: [string, unknown][] = [
  ['unique violation', { code: 'P2002' }],
  ['foreign key violation', { code: 'P2003' }],
  [
    'permission denied',
    { code: 'P2010', meta: { driverAdapterError: { cause: { originalCode: '42501' } } } },
  ],
  ['SQL syntax error', { code: 'P2010', meta: { code: '42601' } }],
  ['unknown transaction outcome', { code: '40003' }],
  ['connection failure', { code: 'P2024' }],
  ['unclassified raw error', { code: 'P2010', message: 'could not serialize something' }],
  ['business error', { status: 409, code: 'CONFLICT' }],
]

function fakeDatabase() {
  const transaction = vi.fn()
  return { transaction, db: { $transaction: transaction } as unknown as Database }
}

describe('Course transaction retry policy', () => {
  it.each(retryable)('retries a fresh Serializable transaction for %s', async (_label, error) => {
    const { transaction, db } = fakeDatabase()
    const operation = vi.fn().mockResolvedValue('enrollment-id')
    transaction.mockRejectedValueOnce(error).mockResolvedValueOnce('enrollment-id')
    await expect(serialWrite(db, operation)).resolves.toBe('enrollment-id')
    expect(transaction).toHaveBeenCalledTimes(2)
    expect(transaction).toHaveBeenNthCalledWith(1, operation, { isolationLevel: 'Serializable' })
    expect(transaction).toHaveBeenNthCalledWith(2, operation, { isolationLevel: 'Serializable' })
  })

  it.each(nonRetryable)('does not retry %s', async (_label, error) => {
    const { transaction, db } = fakeDatabase()
    transaction.mockRejectedValue(error)
    await expect(serialWrite(db, async () => 'unused')).rejects.toBe(error)
    expect(transaction).toHaveBeenCalledTimes(1)
  })

  it('returns a safe conflict after three failed attempts', async () => {
    const { transaction, db } = fakeDatabase()
    transaction.mockRejectedValue({ code: 'P2034' })
    await expect(serialWrite(db, async () => 'unused')).rejects.toMatchObject({
      status: 409,
      code: 'CONFLICT',
    })
    expect(transaction).toHaveBeenCalledTimes(3)
  })

  it('re-executes the whole callback in a new transaction after a rolled-back attempt', async () => {
    const { transaction, db } = fakeDatabase()
    const first = { snapshot: 1 }
    const second = { snapshot: 2 }
    const operation = vi.fn().mockResolvedValue('enrollment-id')
    transaction.mockImplementationOnce(async () => {
      await operation(first)
      throw Object.assign(new Error('Write conflict'), { code: 'P2034' })
    })
    transaction.mockImplementationOnce(() => operation(second))
    await expect(serialWrite(db, operation)).resolves.toBe('enrollment-id')
    expect(operation).toHaveBeenNthCalledWith(1, first)
    expect(operation).toHaveBeenNthCalledWith(2, second)
    expect(transaction).toHaveBeenCalledTimes(2)
  })

  it('does not retry after success', async () => {
    const { transaction, db } = fakeDatabase()
    transaction.mockResolvedValue('existing-enrollment-id')
    await expect(serialWrite(db, async () => 'unused')).resolves.toBe('existing-enrollment-id')
    expect(transaction).toHaveBeenCalledTimes(1)
  })
})
