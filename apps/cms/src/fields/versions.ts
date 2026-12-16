// Every save of a versioned collection writes a full copy of the document. Without a ceiling one
// busy note would keep hundreds of them, so Payload prunes the oldest past this many.
const MAX_VERSIONS_PER_DOC = 20

export { MAX_VERSIONS_PER_DOC }
