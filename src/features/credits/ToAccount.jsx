import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import Spinner from '../../lib/Spinner.jsx'
import { suiteUrl } from '../../lib/site.js'

// Credits live on the suite's one shared page now (qualitytools.fly.dev/account,
// quality-tools SUITE_PLAN.md decision 13). /credits, /credits/return,
// /credits/invoice/<ref> and /admin/credits here hand over to the same path
// there, so every old link and button keeps working; ?from= brings people back.
export default function ToAccount() {
  const { pathname, search } = useLocation()
  useEffect(() => {
    const query = new URLSearchParams(search)
    query.set('from', 'hypercbt')
    window.location.replace(suiteUrl(`/account${pathname}?${query}`))
  }, [pathname, search])
  return <Spinner fill="page" />
}
