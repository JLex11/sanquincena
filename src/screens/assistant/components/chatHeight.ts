/** Measure after layout and release the explicit height once the row settles. */
export function animateChatHeight(
  start: number,
  measure: () => number | undefined,
  duration: number,
  update: (height: number) => void,
  finish: () => void,
  reducedMotion = false,
) {
  if (reducedMotion || duration <= 0) {
    finish()
    return () => {}
  }
  let started: number | undefined
  let retries = 0
  let frame: number
  const step = () => {
    const target = measure()
    // Android list cells can still report their previous height on the first frame.
    if (started === undefined && (target === undefined || target === start) && retries++ < 3) {
      frame = requestAnimationFrame(step)
      return
    }
    const now = Date.now()
    started ??= now
    const progress = Math.min(1, (now - started) / (duration * 1000))
    if (target === undefined || progress >= 1 || Math.abs(target - start) < 0.5) {
      finish()
      return
    }
    update(target + (start - target) * (1 - progress) ** 3)
    frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
  return () => cancelAnimationFrame(frame)
}
