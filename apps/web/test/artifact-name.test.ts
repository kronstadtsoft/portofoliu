import { describe, expect, it } from 'vitest'
import { artifactName } from '../app/lib/research-detail'

describe('artifactName', () => {
  it('offers the name the member uploaded, not the stored object name', () => {
    expect(
      artifactName({ originalFilename: 'Annual report.pdf', filename: '3f1c0d2e.pdf' }, 4),
    ).toBe('Annual report.pdf')
  })

  it('names a row without one by its id, never by the stored object name', () => {
    expect(artifactName({ filename: '3f1c0d2e.pdf' }, 4)).toBe('artifact-4')
  })
})
