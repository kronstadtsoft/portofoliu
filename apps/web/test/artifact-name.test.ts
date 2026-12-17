import { describe, expect, it } from 'vitest'
import { artifactName } from '../app/lib/research-detail'

describe('artifactName', () => {
  it('offers the name the member uploaded, not the stored object name', () => {
    expect(
      artifactName({ originalFilename: 'Annual report.pdf', filename: '3f1c0d2e.pdf' }, 4),
    ).toBe('Annual report.pdf')
  })

  it('falls back to the stored name for a row written without one', () => {
    expect(artifactName({ originalFilename: null, filename: 'report.pdf' }, 4)).toBe('report.pdf')
  })

  it('names a row with neither by its id', () => {
    expect(artifactName({}, 4)).toBe('artifact-4')
  })
})
