import { Platform } from 'nitro-ui-core'
import {
  Image,
  type ImageProps,
  Text,
  TextInput,
  type TextInputChange,
  type TextInputRef,
  View,
} from 'nitro-ui-renderer'
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import { icons } from '../../../assets/icons'
import { useAccessibility } from '../../../components/ui/useAccessibility'
import { usePressFeedback } from '../../../components/ui/usePressFeedback'
import {
  hairlineBorderLayout,
  hairlineBorderStyle,
  safeBoxShadow,
  useTheme,
} from '../../../theme/tokens'
import { CHAT_BUTTON_SIZE, CHAT_INPUT_LINE_HEIGHT, CHAT_INPUT_MAX_LINES } from './chatLayout'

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
}

interface ComposerMenuRowProps {
  label: string
  icon: ImageProps['image']
  onPress: () => void
  disabled?: boolean
}

function ComposerMenuRow({ label, icon, onPress, disabled = false }: ComposerMenuRowProps) {
  const { colors, radii, spacing, typography } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({
    enabled: !disabled,
    onPress,
    pressedScale: 0.985,
  })
  useAccessibility(viewRef, label, 'button', !disabled, false, onPress)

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
      style={{ cornerRadius: radii.md, opacity: disabled ? 0.45 : 1 }}
    >
      <Image
        image={icon}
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
}: ChatComposerProps) {
  const { colors, isDark, radii, spacing, typography } = useTheme()
  const [menuOpen, setMenuOpen] = useState(false)
  const lastSyncedRef = useRef(value)

  useAccessibility(inputRef, 'Mensaje para el asistente', 'text', true, false, () => {})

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

  const lines = Math.min(
    CHAT_INPUT_MAX_LINES,
    Math.max(1, value.split('\n').length, Math.ceil(value.length / 32)),
  )
  const inputHeight = lines * CHAT_INPUT_LINE_HEIGHT

  const toggleMenu = useCallback(() => {
    setMenuOpen((prev) => {
      const next = !prev
      // Keep the menu inside the visible area: the keyboard can hide the new
      // receipt rows on small screens.
      if (next) inputRef.current?.blur()
      return next
    })
  }, [inputRef])

  const { viewRef: plusRef, gestureRecognizers: plusRecognizers } = usePressFeedback({
    onPress: toggleMenu,
    pressedScale: 0.96,
  })
  useAccessibility(plusRef, 'Más opciones del asistente', 'button', true, false, toggleMenu)

  const { viewRef: sendRef, gestureRecognizers: sendRecognizers } = usePressFeedback({
    enabled: !sendDisabled,
    onPress: onSend,
    pressedScale: 0.96,
  })
  useAccessibility(sendRef, 'Enviar mensaje', 'button', !sendDisabled, false, onSend)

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
      {menuOpen ? (
        <View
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
            icon={icons.camera}
            disabled={attachmentsBusy}
            onPress={() => handleMenuAction(onScanReceipt)}
          />
          <ComposerMenuRow
            label="Pegar imagen"
            icon={icons.clipboard}
            disabled={attachmentsBusy}
            onPress={() => handleMenuAction(onPasteImage)}
          />
          <ComposerMenuRow
            label="Subir imágenes"
            icon={icons.image}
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
            icon={icons.timeline}
            onPress={() => handleMenuAction(onLoadHistory)}
          />
          <ComposerMenuRow
            label="Abrir formulario"
            icon={icons.movements}
            onPress={() => handleMenuAction(onOpenForm)}
          />
          <ComposerMenuRow
            label="Nueva conversación"
            icon={icons.plus}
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
          <Image
            image={icons.plus}
            resizeMode="contain"
            layout={{ width: 20, height: 20 }}
            style={{ tintColor: colors.onSurface }}
          />
        </View>

        <View layout={{ flex: 1, minHeight: CHAT_BUTTON_SIZE, justifyContent: 'center' }}>
          <TextInput
            ref={inputRef}
            multiline
            defaultValue=""
            placeholder="Escribe un movimiento…"
            onTextChanged={handleTextChanged}
            layout={{ height: inputHeight }}
          />
        </View>

        <View
          ref={sendRef}
          gestureRecognizers={sendRecognizers}
          isUserInteractionEnabled={!sendDisabled}
          layout={{
            width: CHAT_BUTTON_SIZE,
            height: CHAT_BUTTON_SIZE,
            alignItems: 'center',
            justifyContent: 'center',
          }}
          style={{
            background: sendDisabled ? colors.surfaceContainer : colors.primary,
            cornerRadius: radii.full,
          }}
        >
          <Image
            image={icons.arrowUp}
            resizeMode="contain"
            layout={{ width: 20, height: 20 }}
            style={{ tintColor: sendDisabled ? colors.onSurfaceVariant : colors.onPrimary }}
          />
        </View>
      </View>
    </View>
  )
}
