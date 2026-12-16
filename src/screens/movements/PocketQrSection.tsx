import { Image, Text, View } from 'nitro-ui-renderer'
import type { Image as NativeImage } from 'nitro-ui-renderer/hybrids'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '../../assets/icons'
import { Button, EnteringView } from '../../components/ui'
import { useAccessibility } from '../../components/ui/useAccessibility'
import { usePressFeedback } from '../../components/ui/usePressFeedback'
import { isPocketQrFileNameTaken, maskedPocketAccountRef } from '../../domain/pockets'
import type { Pocket } from '../../domain/types'
import { hapticNotification, hapticSelection } from '../../native/haptics'
import { useFinancialActions, useFinancialState } from '../../state/financialSelectors'
import {
  copyTextToClipboard,
  deletePocketQrFile,
  pickPocketQrFileName,
} from '../../state/pocketQrFiles'
import { useTheme } from '../../theme/tokens'
import { type PocketQrImageState, usePocketQrImageState } from './usePocketQrImage'

type PocketQrImage = NativeImage

const QR_THUMBNAIL_SIZE = 160
const QR_EXPANDED_SIZE = 260
const QR_MISSING_MESSAGE = 'Este QR no está guardado en este dispositivo. Adjúntalo de nuevo.'

function PocketQrThumbnail({
  pocket,
  image,
  onToggle,
}: {
  pocket: Pocket
  image: PocketQrImage
  onToggle: () => void
}) {
  const { radii, spacing } = useTheme()
  const { viewRef, gestureRecognizers } = usePressFeedback({
    onPress: onToggle,
    pressedScale: 0.985,
  })
  useAccessibility(
    viewRef,
    `QR para recibir transferencias en ${pocket.name}. Toca para ampliar`,
    'button',
    true,
    false,
    onToggle,
  )

  const innerSize = QR_THUMBNAIL_SIZE - spacing.md * 2

  return (
    <View layout={{ alignItems: 'center' }}>
      <View
        ref={viewRef}
        gestureRecognizers={gestureRecognizers}
        isUserInteractionEnabled
        layout={{
          width: QR_THUMBNAIL_SIZE,
          height: QR_THUMBNAIL_SIZE,
          padding: spacing.md,
          alignItems: 'center',
          justifyContent: 'center',
        }}
        style={{ background: '#fff', cornerRadius: radii.lg }}
      >
        {image !== undefined ? (
          <Image
            image={image}
            resizeMode="contain"
            layout={{ width: innerSize, height: innerSize }}
          />
        ) : null}
      </View>
    </View>
  )
}

function PocketQrExpanded({
  pocket,
  imageState,
  onClose,
}: {
  pocket: Pocket
  imageState: PocketQrImageState
  onClose: () => void
}) {
  const { colors, radii, spacing, typography } = useTheme()
  const masked = maskedPocketAccountRef(pocket)
  const innerSize = QR_EXPANDED_SIZE - spacing.lg * 2

  return (
    <EnteringView layout={{ gap: spacing.sm }}>
      {imageState.status === 'ready' ? (
        <View layout={{ alignItems: 'center' }}>
          <View
            layout={{
              width: QR_EXPANDED_SIZE,
              height: QR_EXPANDED_SIZE,
              padding: spacing.lg,
              alignItems: 'center',
              justifyContent: 'center',
            }}
            style={{ background: '#fff', cornerRadius: radii.lg }}
          >
            <Image
              image={imageState.image}
              resizeMode="contain"
              layout={{ width: innerSize, height: innerSize }}
            />
          </View>
        </View>
      ) : imageState.status === 'loading' ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          textAlign="center"
        >
          Cargando QR…
        </Text>
      ) : (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          textAlign="center"
        >
          {QR_MISSING_MESSAGE}
        </Text>
      )}
      <Text
        color={colors.onSurface}
        fontSize={typography.labelLg.fontSize}
        lineHeight={typography.labelLg.lineHeight}
        fontWeight="semibold"
        textAlign="center"
      >
        {pocket.name}
      </Text>
      {masked !== undefined ? (
        <Text
          color={colors.onSurfaceVariant}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
          textAlign="center"
        >
          {masked}
        </Text>
      ) : null}
      <Button title="Cerrar" variant="subtle" fullWidth onPress={onClose} />
    </EnteringView>
  )
}

export function PocketQrReceiveSection({ pocket }: { pocket: Pocket }) {
  const { colors, radii, spacing, typography } = useTheme()
  const { updatePocket } = useFinancialActions()
  const { pockets, vehicles } = useFinancialState()
  const qrState = usePocketQrImageState(pocket.qrFileName)
  const qrStillUsedElsewhere = (fileName: string | undefined) =>
    fileName !== undefined &&
    (isPocketQrFileNameTaken(pockets, fileName, pocket.id) ||
      vehicles?.some((vehicle) => vehicle.photoFileName === fileName))
  const [expanded, setExpanded] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [busy, setBusy] = useState(false)
  const working = useRef(false)
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState('')
  const [qrError, setQrError] = useState('')
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // biome-ignore lint/correctness/useExhaustiveDependencies: pocket.id/qrFileName are deliberate reset triggers, not values read by the effect.
  useEffect(() => {
    setExpanded(false)
    setConfirmRemove(false)
    setQrError('')
  }, [pocket.id, pocket.qrFileName])

  // biome-ignore lint/correctness/useExhaustiveDependencies: pocket.id is a deliberate reset trigger, not a value read by the effect.
  useEffect(() => {
    setCopied(false)
    setCopyError('')
  }, [pocket.id])

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const copyAccountRef = async () => {
    const accountRef = pocket.accountRef
    if (accountRef === undefined || accountRef === '') return
    setCopyError('')
    const ok = await copyTextToClipboard(accountRef)
    if (!ok) {
      hapticNotification('warning')
      setCopied(false)
      setCopyError('No se pudo copiar. Inténtalo de nuevo.')
      return
    }
    hapticSelection()
    setCopied(true)
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => {
      setCopied(false)
    }, 2000)
  }

  const attachQr = async () => {
    if (working.current) return
    working.current = true
    setQrError('')
    setBusy(true)
    let newFileName: string | null = null
    let adopted = false
    try {
      newFileName = await pickPocketQrFileName()
      if (newFileName === null) return
      const oldFileName = pocket.qrFileName
      const result = updatePocket(pocket.id, { qrFileName: newFileName })
      if (!result.ok) {
        await deletePocketQrFile(newFileName)
        hapticNotification('error')
        setQrError(result.error)
        return
      }
      adopted = true
      if (
        oldFileName !== undefined &&
        oldFileName !== '' &&
        oldFileName !== newFileName &&
        !qrStillUsedElsewhere(oldFileName)
      ) {
        await deletePocketQrFile(oldFileName)
      }
      hapticNotification('success')
      setConfirmRemove(false)
      setExpanded(false)
    } catch {
      if (newFileName !== null && !adopted) await deletePocketQrFile(newFileName)
      hapticNotification('error')
      setQrError('No se pudo adjuntar el QR. Inténtalo de nuevo.')
    } finally {
      working.current = false
      setBusy(false)
    }
  }

  const removeQr = async () => {
    const oldFileName = pocket.qrFileName
    if (oldFileName === undefined || oldFileName === '' || working.current) return
    working.current = true
    setQrError('')
    setBusy(true)
    try {
      const result = updatePocket(pocket.id, { qrFileName: '' })
      if (!result.ok) {
        hapticNotification('error')
        setQrError(result.error)
        return
      }
      if (!qrStillUsedElsewhere(oldFileName)) await deletePocketQrFile(oldFileName)
      hapticNotification('success')
      setConfirmRemove(false)
      setExpanded(false)
    } catch {
      hapticNotification('error')
      setQrError('No se pudo quitar el QR. Inténtalo de nuevo.')
    } finally {
      working.current = false
      setBusy(false)
    }
  }

  const hasQr = pocket.qrFileName !== undefined && pocket.qrFileName !== ''

  return (
    <View
      layout={{ gap: spacing.md, padding: spacing.md }}
      style={{ background: colors.surfaceContainerLow, cornerRadius: radii.md }}
    >
      <Text
        color={colors.onSurfaceVariant}
        fontSize={typography.bodySm.fontSize}
        lineHeight={typography.bodySm.lineHeight}
        fontWeight={typography.bodySm.fontWeight}
      >
        Los cambios del QR se guardan al instante.
      </Text>

      {pocket.accountRef ? (
        <View layout={{ gap: spacing.sm }}>
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.bodyMd.fontSize}
              lineHeight={typography.bodyMd.lineHeight}
              fontWeight={typography.bodyMd.fontWeight}
              layout={{ flex: 1 }}
            >
              {maskedPocketAccountRef(pocket)}
            </Text>
            <Button
              title={copied ? 'Copiado' : 'Copiar'}
              size="sm"
              variant="tonal"
              leftIcon={
                <Icon
                  name={copied ? 'check' : 'clipboard'}
                  resizeMode="contain"
                  layout={{ width: 16, height: 16 }}
                  style={{ tintColor: colors.onPrimaryContainer }}
                />
              }
              onPress={() => void copyAccountRef()}
            />
          </View>
          {copyError ? (
            <Text
              color={colors.error}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
            >
              {copyError}
            </Text>
          ) : null}
        </View>
      ) : null}

      {hasQr ? (
        expanded ? (
          <PocketQrExpanded
            pocket={pocket}
            imageState={qrState}
            onClose={() => setExpanded(false)}
          />
        ) : qrState.status === 'ready' ? (
          <View layout={{ gap: spacing.xs }}>
            <PocketQrThumbnail
              pocket={pocket}
              image={qrState.image}
              onToggle={() => setExpanded((value) => !value)}
            />
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.bodySm.fontSize}
              lineHeight={typography.bodySm.lineHeight}
              fontWeight={typography.bodySm.fontWeight}
              textAlign="center"
            >
              Toca el QR para ampliarlo
            </Text>
          </View>
        ) : qrState.status === 'loading' ? (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
          >
            Cargando QR…
          </Text>
        ) : (
          <Text
            color={colors.onSurfaceVariant}
            fontSize={typography.bodySm.fontSize}
            lineHeight={typography.bodySm.lineHeight}
            fontWeight={typography.bodySm.fontWeight}
          >
            {QR_MISSING_MESSAGE}
          </Text>
        )
      ) : null}

      {qrError ? (
        <Text
          color={colors.error}
          fontSize={typography.bodySm.fontSize}
          lineHeight={typography.bodySm.lineHeight}
          fontWeight={typography.bodySm.fontWeight}
        >
          {qrError}
        </Text>
      ) : null}

      {hasQr ? (
        confirmRemove ? (
          <EnteringView layout={{ gap: spacing.sm }}>
            <Text
              color={colors.onSurface}
              fontSize={typography.bodyMd.fontSize}
              lineHeight={typography.bodyMd.lineHeight}
              fontWeight={typography.bodyMd.fontWeight}
            >
              {`¿Quitar el QR de ${pocket.name}?`}
            </Text>
            <Button
              title="Sí, quitar QR"
              variant="destructive"
              fullWidth
              disabled={busy}
              onPress={() => void removeQr()}
            />
            <Button
              title="Cancelar"
              variant="subtle"
              fullWidth
              disabled={busy}
              onPress={() => {
                setConfirmRemove(false)
                setQrError('')
              }}
            />
          </EnteringView>
        ) : (
          <View layout={{ gap: spacing.sm }}>
            <Button
              title="Reemplazar QR"
              variant="secondary"
              fullWidth
              disabled={busy}
              leftIcon={
                <Icon
                  name="image"
                  resizeMode="contain"
                  layout={{ width: 18, height: 18 }}
                  style={{ tintColor: colors.onSurface }}
                />
              }
              onPress={() => void attachQr()}
            />
            <Button
              title="Quitar QR"
              variant="destructiveGhost"
              fullWidth
              disabled={busy}
              onPress={() => {
                hapticNotification('warning')
                setQrError('')
                setConfirmRemove(true)
              }}
            />
          </View>
        )
      ) : (
        <Button
          title="Adjuntar QR"
          variant="secondary"
          fullWidth
          disabled={busy}
          leftIcon={
            <Icon
              name="image"
              resizeMode="contain"
              layout={{ width: 18, height: 18 }}
              style={{ tintColor: colors.onSurface }}
            />
          }
          onPress={() => void attachQr()}
        />
      )}
    </View>
  )
}

export function PocketQrViewerButton({ pocket }: { pocket: Pocket }) {
  const { colors } = useTheme()
  const imageState = usePocketQrImageState(pocket.qrFileName)
  const [open, setOpen] = useState(false)

  // biome-ignore lint/correctness/useExhaustiveDependencies: pocket.id/qrFileName are deliberate reset triggers, not values read by the effect.
  useEffect(() => {
    setOpen(false)
  }, [pocket.id, pocket.qrFileName])

  if (pocket.qrFileName === undefined || pocket.qrFileName === '') return null

  if (open) {
    return (
      <PocketQrExpanded pocket={pocket} imageState={imageState} onClose={() => setOpen(false)} />
    )
  }

  return (
    <Button
      title={`Ver QR para recibir en ${pocket.name}`}
      variant="secondary"
      fullWidth
      leftIcon={
        <Icon
          name="image"
          resizeMode="contain"
          layout={{ width: 18, height: 18 }}
          style={{ tintColor: colors.onSurface }}
        />
      }
      onPress={() => setOpen(true)}
    />
  )
}
