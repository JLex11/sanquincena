import { type StackNavigationOptions, useNavigation } from 'nitro-ui-navigation'
import { View, type ViewRef } from 'nitro-ui-renderer'
import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { hapticNotification } from '../../native/haptics'
import { useTheme } from '../../theme/tokens'
import { Button } from './Button'
import { useDiscardGuard } from './FormActions'
import { ProgressBar } from './ProgressBar'
import { SheetFormLayout } from './SheetFormLayout'

export function StepPage({ active, children }: { active: boolean; children: ReactNode }) {
  const ref = useRef<ViewRef | null>(null)
  const { spacing, motion } = useTheme()
  useLayoutEffect(() => {
    const view = ref.current
    if (!view || !active) return
    view.opacity = 0
    view.setTranslation(0, spacing.sm, 0)
    view
      .animate(motion.surfaceEnter, motion.curve, () => {
        view.opacity = 1
        view.setTranslation(0, 0, 0)
      })
      .startAnimation()
  }, [active, motion.surfaceEnter, motion.curve, spacing.sm])
  return (
    <View
      ref={ref}
      isUserInteractionEnabled={active}
      layout={active ? { gap: spacing.lg } : { height: 0, overflow: 'hidden' }}
    >
      {children}
    </View>
  )
}

interface StepperProps {
  title: string
  fitToContent?: boolean
  pages: readonly { title: string; content: ReactNode }[]
  dirty: boolean
  onClose: () => void
  saveLabel: string
  onSave: () => number | undefined
  validate: (index: number) => boolean
  subview?: { title: string; content: ReactNode; onBack: () => void }
}

export function SheetStepper({
  title,
  fitToContent = false,
  pages,
  dirty,
  onClose,
  saveLabel,
  onSave,
  validate,
  subview,
}: StepperProps) {
  const navigation = useNavigation<{ setOptions: (options: StackNavigationOptions) => void }>()
  const { spacing } = useTheme()
  const [step, setStep] = useState(0)
  const { prompt, close } = useDiscardGuard(dirty, onClose)
  const last = step === pages.length - 1
  const back = useCallback(() => {
    if (subview) return subview.onBack()
    if (prompt || step === 0) return close()
    setStep(step - 1)
  }, [step, subview, close, prompt])
  useLayoutEffect(() => {
    navigation.setOptions({
      onAndroidBackPress: back,
      onSheetDismissAttempt: subview?.onBack ?? (dirty ? close : undefined),
    })
    return () =>
      navigation.setOptions({ onAndroidBackPress: undefined, onSheetDismissAttempt: undefined })
  }, [navigation, back, dirty, close, subview])

  const saving = useRef(false)
  function advance() {
    if (saving.current) return
    if (!last) {
      if (validate(step)) setStep(step + 1)
      else hapticNotification('warning')
      return
    }
    for (let i = 0; i < pages.length; i++) {
      if (!validate(i)) {
        hapticNotification('warning')
        setStep(i)
        return
      }
    }
    saving.current = true
    const invalid = onSave()
    if (typeof invalid === 'number') {
      hapticNotification('warning')
      saving.current = false
      setStep(invalid)
    }
  }
  const active = subview ? pages.length : step
  const mountedPages = [
    ...pages.map(({ content }, i) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: Steps keep their position even when a title changes.
      <StepPage key={i} active={active === i}>
        <ProgressBar height={4} value={(i + 1) / pages.length} />
        {content}
      </StepPage>
    )),
    <StepPage key="subview" active={!!subview}>
      {subview?.content}
    </StepPage>,
  ]
  return (
    <SheetFormLayout
      title={subview?.title ?? title}
      subtitle={subview ? undefined : `Paso ${step + 1} de ${pages.length} · ${pages[step]?.title}`}
      onClose={subview?.onBack ?? close}
      fitToContent={fitToContent}
      footerPlacement="fixed"
      footer={
        subview ? (
          <Button title="Volver" variant="secondary" onPress={back} />
        ) : (
          (prompt ?? (
            <View layout={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button
                title={step === 0 ? 'Cancelar' : 'Atrás'}
                variant="secondary"
                onPress={back}
                layout={{ flex: 1 }}
              />
              <Button
                title={last ? saveLabel : 'Continuar'}
                onPress={advance}
                layout={{ flex: 2 }}
              />
            </View>
          ))
        )
      }
      remeasureKey={String(active)}
      stepPages={fitToContent ? undefined : { active, pages: mountedPages }}
    >
      {fitToContent ? <View>{mountedPages}</View> : null}
    </SheetFormLayout>
  )
}
