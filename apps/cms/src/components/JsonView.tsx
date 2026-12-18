import type { JSONFieldServerComponent } from 'payload'
import type { CSSProperties } from 'react'

const PRE: CSSProperties = {
  maxHeight: '32rem',
  overflow: 'auto',
  padding: '12px 14px',
  border: '1px solid var(--theme-border-color)',
  borderRadius: 'var(--style-radius-m)',
  background: 'var(--theme-input-bg)',
  fontFamily: 'var(--font-mono)',
  fontSize: '12px',
  lineHeight: 1.5,
}

// The prices worker writes this field and nobody edits it. Payload's own JSON input is a Monaco
// editor that loads its code from a public CDN at runtime, which the admin's script policy forbids.
export const JsonView: JSONFieldServerComponent = ({ field, value }) => (
  <div className="field-type">
    <span className="field-label">
      {typeof field.label === 'string' ? field.label : field.name}
    </span>
    <pre style={PRE}>
      {value === null || value === undefined ? '—' : JSON.stringify(value, null, 2)}
    </pre>
    {typeof field.admin?.description === 'string' && (
      <div className="field-description">{field.admin.description}</div>
    )}
  </div>
)
