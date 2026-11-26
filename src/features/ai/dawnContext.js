import { createContext, useContext } from 'react'

// Whether Dawn's side panel is open in the test editor: the Ask Dawn pill
// (TestActions) toggles it; TestLayout draws it beside the page.
//   { open, setOpen, toggle }
export const DawnContext = createContext({ open: false, setOpen: () => {}, toggle: () => {} })

export function useDawn() {
  return useContext(DawnContext)
}
