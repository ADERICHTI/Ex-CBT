import { addDoc, collection, deleteDoc, doc, onSnapshot, orderBy, query, serverTimestamp, updateDoc, where } from 'firebase/firestore'
import { suiteDb } from '../../lib/firebase.js'

// Keep items live in the suite-wide "suite" database, so every Quality
// Tools app sees the same ones (lib/keep.js describes them).
const items = (uid) => collection(suiteDb, 'keeps', uid, 'items')

export function saveKeep(uid, item) {
  return addDoc(items(uid), { ...item, createdAt: serverTimestamp() })
}

export function renameKeep(uid, id, label) {
  return updateDoc(doc(items(uid), id), { label: String(label).slice(0, 200) })
}

export function deleteKeep(uid, id) {
  return deleteDoc(doc(items(uid), id))
}

// Newest first. onChange(list), onError(error); returns the unsubscribe.
export function watchKeeps(uid, onChange, onError) {
  return onSnapshot(
    query(items(uid), orderBy('createdAt', 'desc')),
    (snap) => onChange(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    onError,
  )
}

// Kept colours from every app, newest first, as '#rrggbb' (for colour pickers). Only colour items
// are read, so kept pictures from other apps aren't downloaded. Returns the unsubscribe.
export function watchKeptColours(uid, onChange) {
  return onSnapshot(
    query(items(uid), where('kind', '==', 'color')),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data())
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? Infinity) - (a.createdAt?.toMillis?.() ?? Infinity))
        .map((x) => {
          try {
            return String(JSON.parse(x.payload).hex).toLowerCase()
          } catch {
            return null
          }
        })
        .filter((h) => /^#[0-9a-f]{6}$/.test(h ?? ''))
      onChange([...new Set(list)])
    },
    () => onChange([]),
  )
}
