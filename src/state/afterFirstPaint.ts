/**
 * Runs `task` after the next frame has been drawn.
 *
 * Startup work that does not feed the first paint (native model syncs, file
 * pruning, best-effort persistence) waits here so it never competes with the
 * frame that leaves the splash screen. The returned function cancels a task
 * that has not run yet.
 */
export function afterFirstPaint(task: () => void): () => void {
  let cancelled = false
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (!cancelled) task()
    })
  })
  return () => {
    cancelled = true
  }
}
