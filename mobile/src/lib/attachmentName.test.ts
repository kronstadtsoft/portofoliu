import { expect, test } from 'bun:test'
import { attachmentName } from './attachmentName'

test('a file keeps the letters of its name', () => {
  const plain = 'attachment; filename="situa_ii.pdf"'
  expect(attachmentName(`${plain}; filename*=UTF-8''situa%C8%9Bii%20%C8%99i.pdf`)).toBe(
    'situații și.pdf',
  )
  expect(attachmentName(`${plain}; filename*=UTF-8''%E0%A4%A`)).toBe('situa_ii.pdf')
  expect(attachmentName(plain)).toBe('situa_ii.pdf')
  expect(attachmentName('attachment')).toBeNull()
})
