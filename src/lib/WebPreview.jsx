import { webDoc } from '../../runner/webDoc.js'
import './code.css'

// The page a candidate's HTML and CSS make. sandbox="" = no scripts, no
// links out, no access to the app.
export default function WebPreview({ source }) {
  return <iframe className="web-preview" title="Your page" sandbox="" srcDoc={webDoc(source ?? {})} />
}
