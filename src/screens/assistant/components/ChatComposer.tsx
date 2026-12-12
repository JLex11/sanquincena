import { Platform } from 'nitro-ui-core'
import {
  Text,
  TextInput,
  type TextInputChange,
  type TextInputRef,
  View,
  type ViewRef,
} from 'nitro-ui-renderer'
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon, type IconName } from '../../../assets/icons'
import { useMenuRowEntrance } from '../../../components/ui'
import { useAccessibility } from '../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../components/ui/usePressFeedback'
import { hapticImpact } from '../../../native/haptics'
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  safeBoxShadow,
  useTheme,
} from '../../../theme/tokens'
import { CHAT_BUTTON_SIZE, composerInputHeight } from './chatLayout'

export interface ChatComposerProps {
  value: string
  onChangeText: (text: string) => void
  onSend: () => void
  onOpenForm: () => void
  onLoadHistory: () => void
  onClear: () => void
  onScanReceipt: () => void
  onPasteImage: () => void
  onPickImages: () => void
  attachmentsBusy: boolean
  attachmentHint: string
  sendDisabled: boolean
  inputRef: RefObject<TextInputRef | null>
  /** Placeholder shown in the input; defaults to the movement hint. */
  placeholder?: string
  /** Local-model inference in progress; disables send and drives the busy indicator. */
  inferring?: boolean
}

interface ComposerMenuRowProps {
  label: string
  icon: IconName
  /** Stable position in the menu; it drives the entrance stagger. */
  index: number
  onPress: () => void
  disabled?: boolean
}

function ComposerMenuRow({ label, icon, index, onPress, disabled = false }: ComposerMenuRowProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({
    enabled: !disabled,
    onPress,
    pressedScale: 0.985,
  })
  useAccessibility(viewRef, label, 'button', !disabled, false, onPress)
  useMenuRowEntrance(viewRef, index)

  return (
    <View
      ref={viewRef}
      gestureRecognizers={gestureRecognizers}
      isUserInteractionEnabled
      layout={{
        height: CHAT_BUTTON_SIZE,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingHorizontal: spacing.sm,
      }}
      style={{ cornerRadius: radii.md }}
    >
      {/* The row entrance animates this view's opacity, so the disabled dim
          lives on its content instead of fighting the animation. */}
      <View
        layout={{
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
        }}
        style={{ opacity: disabled ? 0.45 : 1 }}
      >
        <Icon
          name={icon}
          resizeMode="contain"
          layout={{ width: 18, height: 18 }}
          style={{ tintColor: colors.onSurfaceVariant }}
        />
        <Text
          color={colors.onSurface}
          fontSize={typography.bodyMd.fontSize}
          lineHeight={typography.bodyMd.lineHeight}
          fontWeight={typography.bodyMd.fontWeight}
          numberOfLines={1}
          layout={{ flexShrink: 1 }}
        >
          {label}
        </Text>
      </View>
    </View>
  )
}

export function ChatComposer({
  value,
  onChangeText,
  onSend,
  onOpenForm,
  onLoadHistory,
  onClear,
  onScanReceipt,
  onPasteImage,
  onPickImages,
  attachmentsBusy,
  attachmentHint,
  sendDisabled,
  inputRef,
  placeholder = 'Escribe un movimiento…',
  inferring = false,
}: ChatComposerProps) {
  const { colors, fontScale, isDark, motion, radii, spacing, typography } = useTheme()
  const [menuOpen, setMenuOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const menuRef = useRef<ViewRef | null>(null)
  const plusIconRef = useRef<ViewRef | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSyncedRef = useRef(value)
  const [showBusy, setShowBusy] = useState(false)
  const busyShowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const busyHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const busyShownAtRef = useRef<number | null>(null)
  const busyIconRef = useRef<ViewRef | null>(null)
  // Busy covers the anti-flicker tail too: while the sparkle is still
  // visible after inference ended, send stays disabled and labelled busy.
  const busy = inferring || showBusy

  useAccessibility(
    inputRef,
    'Mensaje para el asistente',
    'text',
    true,
    false,
    () => {},
    'assistant-composer',
  )

  useEffect(() => {
    if (value === lastSyncedRef.current) return
    lastSyncedRef.current = value
    inputRef.current?.setText(value)
  }, [inputRef, value])

  // The native modal focuses the first field on open; keep the intro visible
  // until the person taps the composer or a prompt.
  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.blur(), 60)
    return () => clearTimeout(timer)
  }, [inputRef])

  // Anti-flicker for the inference indicator: appear only after 150 ms of
  // continuous inferring, then stay visible at least 350 ms from appearing.
  useEffect(() => {
    if (inferring) {
      if (busyHideTimerRef.current) {
        clearTimeout(busyHideTimerRef.current)
        busyHideTimerRef.current = null
      }
      // Already visible (re-triggered before the pending hide fired): keep
      // the original shown-at timestamp so the 350 ms minimum is unchanged.
      if (busyShownAtRef.current !== null) return
      busyShowTimerRef.current = setTimeout(() => {
        busyShowTimerRef.current = null
        busyShownAtRef.current = Date.now()
        setShowBusy(true)
      }, 150)
      return () => {
        if (busyShowTimerRef.current) {
          clearTimeout(busyShowTimerRef.current)
          busyShowTimerRef.current = null
        }
      }
    }
    if (busyShowTimerRef.current) {
      clearTimeout(busyShowTimerRef.current)
      busyShowTimerRef.current = null
    }
    if (busyShownAtRef.current === null) return
    const remaining = Math.max(0, 350 - (Date.now() - busyShownAtRef.current))
    if (remaining === 0) {
      busyShownAtRef.current = null
      setShowBusy(false)
      return
    }
    busyHideTimerRef.current = setTimeout(() => {
      busyHideTimerRef.current = null
      busyShownAtRef.current = null
      setShowBusy(false)
    }, remaining)
    return () => {
      if (busyHideTimerRef.current) {
        clearTimeout(busyHideTimerRef.current)
        busyHideTimerRef.current = null
      }
    }
  }, [inferring])

  useEffect(() => {
    return () => {
      if (busyShowTimerRef.current) clearTimeout(busyShowTimerRef.current)
      if (busyHideTimerRef.current) clearTimeout(busyHideTimerRef.current)
    }
  }, [])

  // Slow continuous rotation of the busy sparkle while visible: imperative
  // rAF writes (motion.md §1), one turn every 1.2 s, reset on hide.
  useEffect(() => {
    if (!showBusy) return
    let frame = 0
    let start: number | null = null
    const tick = (now: number) => {
      if (start === null) start = now
      busyIconRef.current?.setRotation((((now - start) / 1200) * 360) % 360)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      busyIconRef.current?.setRotation(0)
    }
  }, [showBusy])

  const handleTextChanged = useCallback(
    (change: TextInputChange) => {
      // iOS composition needs to stay native until the IME commits. Android
      // (Gboard and adb input) reports a marked range continuously, so ignoring
      // it drops most of the typed characters.
      if (Platform.OS === 'ios' && change.markedTextRange !== undefined) return
      lastSyncedRef.current = change.text
      onChangeText(change.text)
    },
    [onChangeText],
  )

  // The box grows with wrapped lines and with the system font scale (bigger
  // text also fits fewer characters per line), capped at the max line count.
  const inputHeight = composerInputHeight(value, fontScale)

  // The menu survives its exit: it stays mounted while it animates out and is
  // removed by the close timer below. Reopening cancels that timer.
  useLayoutEffect(() => {
    if (!mounted || !menuOpen) return
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    const view = menuRef.current
    if (!view) return
    view.opacity = 0
    view.setTranslation(0, 8, 0)
    view
      .animateSpring(motion.surfaceEnter, 0.85, () => {
        view.opacity = 1
        view.setTranslation(0, 0, 0)
      })
      .startAnimation()
  }, [mounted, menuOpen, motion.surfaceEnter])

  useLayoutEffect(() => {
    if (!mounted || menuOpen) return
    const view = menuRef.current
    if (view) {
      view
        .animate(motion.surfaceExit, motion.curve, () => {
          view.opacity = 0
          view.setTranslation(0, 6, 0)
        })
        .startAnimation()
    }
    closeTimerRef.current = setTimeout(
      () => {
        closeTimerRef.current = null
        setMounted(false)
      },
      motion.surfaceExit * 1000 + 30,
    )
  }, [mounted, menuOpen, motion.curve, motion.surfaceExit])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
    }
  }, [])

  useLayoutEffect(() => {
    const view = plusIconRef.current
    if (!view) return
    const target = menuOpen ? 45 : 0
    if (view.rotation === target) return
    view
      .animate(menuOpen ? motion.surfaceEnter : motion.surfaceExit, motion.curve, () => {
        view.setRotation(target)
      })
      .startAnimation()
  }, [menuOpen, motion.curve, motion.surfaceEnter, motion.surfaceExit])

  const toggleMenu = useCallback(() => {
    if (menuOpen) {
      setMenuOpen(false)
      return
    }
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    // Keep the menu inside the visible area: the keyboard can hide the new
    // receipt rows on small screens.
    inputRef.current?.blur()
    setMounted(true)
    setMenuOpen(true)
    hapticImpact('light')
  }, [inputRef, menuOpen])

  const closeMenu = useCallback(() => {
    setMenuOpen(false)
  }, [])

  // Tapping outside the menu (back on the text field) closes it instead of
  // leaving it floating over the conversation.
  const handleInputSelection = useCallback(() => {
    closeMenu()
  }, [closeMenu])

  const handleSend = useCallback(() => {
    closeMenu()
    hapticImpact('light')
    onSend()
  }, [closeMenu, onSend])

  const { viewRef: plusRef, gestureRecognizers: plusRecognizers } = usePressFeedback({
    onPress: toggleMenu,
    pressedScale: 0.96,
  })
  useAccessibility(plusRef, 'Más opciones del asistente', 'button', true, false, toggleMenu)

  const { viewRef: sendRef, gestureRecognizers: sendRecognizers } = usePressFeedback({
    enabled: !sendDisabled && !busy,
    onPress: handleSend,
    pressedScale: 0.96,
  })
  useAccessibility(
    sendRef,
    busy ? 'Leyendo mensaje' : 'Enviar mensaje',
    'button',
    !sendDisabled && !busy,
    false,
    handleSend,
    'assistant-send',
  )

  const shadow = safeBoxShadow([
    {
      offsetX: 0,
      offsetY: 4,
      blurRadius: 16,
      color: isDark ? '#00000050' : '#00000014',
    },
  ])

  const handleMenuAction = (action: () => void) => {
    setMenuOpen(false)
    action()
  }

  return (
    <View layout={{ gap: spacing.sm }}>
      {mounted ? (
        <View
          ref={menuRef}
          layout={{
            padding: spacing.sm,
            gap: spacing.xs,
            ...hairlineBorderLayout(1),
          }}
          style={{
            background: colors.surface,
            cornerRadius: radii.lg,
            ...hairlineBorderStyle(colors, colors.outlineVariant),
          }}
        >
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
            layout={{ paddingHorizontal: spacing.sm, paddingTop: spacing.xs }}
          >
            Comprobante
          </Text>
          <ComposerMenuRow
            label="Escanear con cámara"
            index={0}
            icon="camera"
            disabled={attachmentsBusy}
            onPress={() => handleMenuAction(onScanReceipt)}
          />
          <ComposerMenuRow
            label="Pegar imagen"
            index={1}
            icon="clipboard"
            disabled={attachmentsBusy}
            onPress={() => handleMenuAction(onPasteImage)}
          />
          <ComposerMenuRow
            label="Subir imágenes"
            index={2}
            icon="image"
            disabled={attachmentsBusy}
            onPress={() => handleMenuAction(onPickImages)}
          />

          <View
            layout={{ height: 1, marginVertical: spacing.xs }}
            style={{ background: colors.outlineVariant }}
          />

          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.labelSm.fontSize}
            lineHeight={typography.labelSm.lineHeight}
            fontWeight={typography.labelSm.fontWeight}
            layout={{ paddingHorizontal: spacing.sm, paddingTop: spacing.xs }}
          >
            Conversación
          </Text>
          <ComposerMenuRow
            label="Cargar mensajes anteriores"
            index={3}
            icon="timeline"
            onPress={() => handleMenuAction(onLoadHistory)}
          />
          <ComposerMenuRow
            label="Abrir formulario"
            index={4}
            icon="movements"
            onPress={() => handleMenuAction(onOpenForm)}
          />
          <ComposerMenuRow
            label="Nueva conversación"
            index={5}
            icon="plus"
            onPress={() => handleMenuAction(onClear)}
          />
        </View>
      ) : null}

      {attachmentHint !== '' ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          fontWeight={typography.bodySm.fontWeight}
          lineHeight={typography.bodySm.lineHeight}
          layout={{ paddingHorizontal: spacing.sm }}
        >
          {attachmentHint}
        </Text>
      ) : null}

      {showBusy ? (
        <Text
          color={colors.onSurfaceVariant}
          {...typography.bodySm}
          layout={{ paddingHorizontal: spacing.sm }}
        >
          Interpretando…
        </Text>
      ) : null}
      <View
        layout={{
          minHeight: 56,
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.xs,
          padding: 6,
          ...hairlineBorderLayout(1),
        }}
        style={{
          background: colors.surface,
          cornerRadius: radii['2xl'],
          ...hairlineBorderStyle(colors, colors.outlineVariant),
          ...(shadow ? { boxShadow: shadow } : {}),
        }}
      >
        <View
          ref={plusRef}
          gestureRecognizers={plusRecognizers}
          isUserInteractionEnabled
          layout={{
            width: CHAT_BUTTON_SIZE,
            height: CHAT_BUTTON_SIZE,
            alignItems: 'center',
            justifyContent: 'center',
          }}
          style={{ background: colors.surfaceContainer, cornerRadius: radii.full }}
        >
          <View
            ref={plusIconRef}
            layout={{
              width: 20,
              height: 20,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon
              name="plus"
              resizeMode="contain"
              layout={{ width: 20, height: 20 }}
              style={{ tintColor: colors.onSurface }}
            />
          </View>
        </View>

        <View layout={{ flex: 1, minHeight: CHAT_BUTTON_SIZE, justifyContent: 'center' }}>
          <TextInput
            ref={inputRef}
            multiline
            defaultValue=""
            placeholder={placeholder}
            onTextChanged={handleTextChanged}
            onSelectionChanged={handleInputSelection}
            layout={{ height: inputHeight }}
          />
        </View>

        <View
          ref={sendRef}
          gestureRecognizers={sendRecognizers}
          isUserInteractionEnabled={!sendDisabled && !busy}
          layout={{
            width: CHAT_BUTTON_SIZE,
            height: CHAT_BUTTON_SIZE,
            alignItems: 'center',
            justifyContent: 'center',
          }}
          style={{
            background: showBusy
              ? colors.primary
              : sendDisabled
                ? colors.surfaceContainer
                : colors.primary,
            cornerRadius: radii.full,
          }}
        >
          {showBusy ? (
            <View
              ref={busyIconRef}
              layout={{ width: 20, height: 20, alignItems: 'center', justifyContent: 'center' }}
            >
              <Icon
                name="sparkle"
                resizeMode="contain"
                layout={{ width: 20, height: 20 }}
                style={{ tintColor: colors.onPrimary }}
              />
            </View>
          ) : (
            <Icon
              name="arrowUp"
              resizeMode="contain"
              layout={{ width: 20, height: 20 }}
              style={{
                tintColor: sendDisabled ? colors.onSurfaceVariant : colors.onPrimary,
              }}
            />
          )}
        </View>
      </View>
    </View>
  )
}
