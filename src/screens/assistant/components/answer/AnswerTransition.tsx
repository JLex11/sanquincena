import { View, type ViewRef } from 'nitro-ui-renderer'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import type { QuerySpec } from '../../../../domain/chat/query/types'
import { useTheme } from '../../../../theme/tokens'
import { animateChatHeight } from '../chatHeight'

/** The row key isolates recycled cells. Only a filter replaces a live turn's query. */
export function AnswerTransition({ query, children }: { query: QuerySpec; children: ReactNode }) {
  const { motion, reducedMotion } = useTheme()
  const content = useRef<ViewRef>(null)
  const previous = useRef(children)
  const [shown, setShown] = useState(query)
  const [height, setHeight] = useState<number>()
  const from = useRef<number | undefined>(undefined)
  const changing = shown !== query
  const fade = motion.stateChange / 2

  useLayoutEffect(() => {
    if (!changing) previous.current = children
  }, [changing, children])

  useLayoutEffect(() => {
    const view = content.current
    if (!view) return
    if (changing) {
      if (reducedMotion) {
        from.current = undefined
        setHeight(undefined)
        setShown(query)
        return
      }
      view
        .animate(fade, motion.curve, () => {
          view.opacity = 0
        })
        .startAnimation()
      const timer = setTimeout(() => {
        const start = from.current ?? view.getFrame().height
        from.current = start > 0 ? start : undefined
        setHeight(from.current)
        setShown(query)
      }, fade * 1000)
      return () => clearTimeout(timer)
    }

    const start = from.current
    if (start === undefined) {
      view.opacity = 1
      return
    }
    if (reducedMotion) {
      view.opacity = 1
      from.current = undefined
      setHeight(undefined)
      return
    }
    view
      .animate(motion.stateChange, motion.curve, () => {
        view.opacity = 1
      })
      .startAnimation()

    return animateChatHeight(
      start,
      () => view.getFrame().height || start,
      motion.surfaceEnter - fade,
      (next) => {
        from.current = next
        setHeight(next)
      },
      () => {
        from.current = undefined
        setHeight(undefined)
      },
      reducedMotion,
    )
  }, [changing, query, fade, motion.curve, motion.stateChange, motion.surfaceEnter, reducedMotion])

  return (
    <View layout={height === undefined ? {} : { height, overflow: 'hidden' }}>
      <View ref={content} layout={{ flexShrink: 0 }}>
        {changing ? previous.current : children}
      </View>
    </View>
  )
}
