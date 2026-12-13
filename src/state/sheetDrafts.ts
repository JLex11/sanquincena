// Drafts belong to this runtime only. Replacing the map also detaches open
// editors so a late unmount after a reset cannot repopulate the new session.
let drafts = new Map<string, object>()

export function clearSheetDrafts() {
  drafts = new Map()
}

export function openSheetDraft<T extends object>(key: string, initial: T) {
  const session = drafts
  let baseline = initial
  const changed = (values: T) => JSON.stringify(values) !== JSON.stringify(baseline)

  return {
    read() {
      return session === drafts ? (session.get(key) as T | undefined) : undefined
    },
    changed,
    leave(values: T, edited = true) {
      if (session === drafts && edited && changed(values)) session.set(key, values)
    },
    clear(values: T) {
      session.delete(key)
      baseline = values
    },
  }
}
