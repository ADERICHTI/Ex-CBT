import { createContext } from 'react'

// The shell's place for a side panel (AppShell.jsx). A page can borrow it for
// one of Dawn's jobs (DawnTask.jsx), which then takes the chat's place.
//   host     the element to draw into, while borrowed
//   claim()  borrow it; returns the function that gives it back
export const AsideContext = createContext({ host: null, claim: () => () => {} })
