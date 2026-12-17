import { type CmsReader, readAllPages } from './cms-read.server'

/**
 * Every note and every tag, page by page. The list filters, searches and counts in memory, so a
 * single capped read would silently drop whatever lay past the cap.
 */
export async function readResearchList(cms: CmsReader) {
  const [research, tags] = await Promise.all([
    readAllPages(cms, '/api/research', { depth: '1', sort: 'company' }),
    readAllPages(cms, '/api/tags', { depth: '0', sort: 'name' }),
  ])
  return { researchBody: { docs: research.docs }, tagsBody: { docs: tags.docs } }
}
