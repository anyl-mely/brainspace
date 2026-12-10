// Keep this policy in sync with backend account.schemas.ts (bcrypt UTF-8 bytes).
export const passwordMessages = {
  empty: 'Vui lòng nhập mật khẩu.',
  short: 'Mật khẩu quá ngắn. Vui lòng nhập ít nhất 8 byte UTF-8 (8 ký tự ASCII).',
  long: 'Mật khẩu quá dài. Vui lòng không vượt quá 72 byte UTF-8 (72 ký tự ASCII).',
} as const

export const passwordPolicyHint =
  'Độ dài cho phép: 8–72 byte UTF-8. Ký tự có dấu hoặc emoji có thể chiếm nhiều byte. Khuyến nghị dùng mật khẩu dài từ 15 ký tự, khó đoán và không dùng lại mật khẩu cũ.'

export function passwordValidationMessage(value: string): string | undefined {
  const bytes = new TextEncoder().encode(value).length
  if (bytes === 0) return passwordMessages.empty
  if (bytes < 8) return passwordMessages.short
  if (bytes > 72) return passwordMessages.long
  return undefined
}
