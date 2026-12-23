import { View, type ViewRef } from 'nitro-ui-renderer'
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTheme } from '../../../theme/tokens'
import { animateChatHeight } from './chatHeight'

interface ExpandableRowsProps<T> {
  rows: readonly T[]
  limit: number
  expanded: boolean
  renderRow: (row: T, index: number) => ReactNode
}

export function splitRows<T>(rows: readonly T[], limit: number, mounted: boolean) {
  return { preview: rows.slice(0, limit), extra: mounted ? rows.slice(limit) : [] }
}

export function ExpandableRows<T>({ rows, limit, expanded, renderRow }: ExpandableRowsProps<T>) {
  const { motion, reducedMotion } = useTheme()
  const clip = useRef<ViewRef>(null)
  const preview = useRef<ViewRef>(null)
  const extra = useRef<ViewRef>(null)
  const [height, setHeight] = useState<number>()
  const [mounted, setMounted] = useState(expanded)
  const visible = useMemo(() => {
    const parts = splitRows(rows, limit, mounted)
    return {
      preview: parts.preview.map(renderRow),
      extra: parts.extra.map((row, index) => renderRow(row, index + limit)),
    }
  }, [rows, limit, mounted, renderRow])

  useLayoutEffect(() => {
    if (!mounted) {
      if (expanded) {
        // Freeze the whole list before mounting extras. A zero-height parent
        // prevents NitroUI from measuring the new rows on Android.
        setHeight(clip.current?.getFrame().height || undefined)
        setMounted(true)
      }
      return
    }
    const view = extra.current
    const start = clip.current?.getFrame().height
    if (!view || !start) {
      setHeight(undefined)
      setMounted(expanded)
      return
    }
    if (reducedMotion) {
      view.opacity = expanded ? 1 : 0
    } else {
      if (expanded) view.opacity = 0
      view
        .animate(expanded ? motion.stateChange : motion.surfaceExit, motion.curve, () => {
          view.opacity = expanded ? 1 : 0
        })
        .startAnimation()
    }

    return animateChatHeight(
      start,
      () => {
        const base = preview.current?.getFrame().height
        const added = expanded ? view.getFrame().height : 0
        return base && (!expanded || added) ? base + added : undefined
      },
      motion.surfaceEnter,
      setHeight,
      () => {
        setHeight(undefined)
        setMounted(expanded)
      },
      reducedMotion,
    )
  }, [expanded, mounted, motion, reducedMotion])

  if (!rows.length) return null
  return (
    <View ref={clip} layout={height === undefined ? {} : { height, overflow: 'hidden' }}>
      <View ref={preview} layout={{ flexShrink: 0 }}>
        {visible.preview}
      </View>
      {mounted ? (
        <View ref={extra} layout={{ flexShrink: 0 }}>
          {visible.extra}
        </View>
      ) : null}
    </View>
  )
}
