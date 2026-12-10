import {
  createListDataSource,
  List,
  type ListItem,
  type ListRenderers,
  Text,
  View,
} from 'nitro-ui-renderer'
import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { Button } from '../../../components/ui'
import type { MovementDraft } from '../../../domain/chat/types'
import type { MovementFrequency, MovementKind, PocketId } from '../../../domain/types'
import { hairlineBorderLayout, hairlineBorderStyle, useTheme } from '../../../theme/tokens'
import { INLINE_FREQUENCY_OPTIONS, quickDateOptions, type InlineDraftOverride } from './chatLayout'
import type { PocketLike } from './movementCard'

export interface InlineDraftEditorProps {
  draft: MovementDraft
  todayISO: string
  /** Active pockets offered as destination chips. */
  pockets?: readonly PocketLike[]
  /** Most used categories for the current kind, when known. */
  categories?: readonly string[]
  /** Emits only the touched delta on every tap so the session can re-apply it without stomping reparse-updated fields. */
  onChange: (override: InlineDraftOverride) => void
}

export type InlineEditorStepId = 'pocket' | 'category' | 'date' | 'frequency' | 'kind'

interface EditorFields {
  kind: MovementKind
  startDateISO: string
  frequency: MovementFrequency
  pocketId: PocketId
  category?: string
}

interface SectionOption {
  id: string
  label: string
  accessibilityLabel: string
  selected: boolean
  patch: Partial<EditorFields>
}

interface SectionGroupItem {
  id: InlineEditorStepId
  title: string
  options: readonly SectionOption[]
  isLast: boolean
}

type SectionListTypes = { section: SectionGroupItem }

const CHIP_HEIGHT_DP = 44
const SECTION_TITLE_HEIGHT_DP = 20

/** Pure helper: returns the next unconfirmed section after confirming `current`. */
export function nextInlineStep(
  steps: readonly InlineEditorStepId[],
  current: InlineEditorStepId,
  confirmed: ReadonlySet<InlineEditorStepId>,
): InlineEditorStepId | null {
  if (steps.length <= 1) return null
  const currentIndex = steps.indexOf(current)
  for (let offset = 1; offset < steps.length; offset += 1) {
    const candidate = steps[(currentIndex + offset) % steps.length]!
    if (!confirmed.has(candidate)) return candidate
  }
  return null
}

/**
 * Horizontal rail of side-by-side sections inside a translucent card:
 *   Bolsillo                         Categoría                              Fecha
 *   [ Cuenta operativa ] [ Remun. ]  [ Comida ] [ Servicios ] [ Transp. ]   [ Hoy ] [ Ayer ] ...
 *
 * The card spans the full width of its container (the same width as the
 * movement card above it and the composer below) and its inner padding puts
 * the chips under the movement card's text column, keeping the stack aligned.
 * The semi-transparent `surface` background keeps titles and dividers
 * readable over the floating conversation instead of showing through.
 * Sections are measured from their rendered chips and separated by a subtle
 * vertical divider, so options always follow one another at a fixed distance
 * instead of leaving estimate-sized voids. Selecting any chip applies the
 * override live, marks that section confirmed, and auto-scrolls horizontally
 * to the next unconfirmed section via `anchorItem`.
 */
export function InlineDraftEditor({
  draft,
  todayISO,
  pockets,
  categories,
  onChange,
}: InlineDraftEditorProps) {
  const { colors, fontScale, radii, spacing, typography } = useTheme()
  const [fields, setFields] = useState<EditorFields>(() => ({
    kind: draft.kind,
    startDateISO: draft.startDateISO ?? todayISO,
    frequency: draft.frequency,
    pocketId: draft.pocketId,
    category: draft.category,
  }))

  // A reparse (80ms debounce) may update draft fields under the open editor;
  // mirror them so the chips never keep showing stale local state.
  useEffect(() => {
    setFields({
      kind: draft.kind,
      startDateISO: draft.startDateISO ?? todayISO,
      frequency: draft.frequency,
      pocketId: draft.pocketId,
      category: draft.category,
    })
  }, [draft.kind, draft.startDateISO, draft.frequency, draft.pocketId, draft.category, todayISO])

  const availableSteps = useMemo<InlineEditorStepId[]>(() => {
    const steps: InlineEditorStepId[] = []
    if (pockets && pockets.length > 1) steps.push('pocket')
    if (categories && categories.length > 0) steps.push('category')
    steps.push('date', 'frequency', 'kind')
    return steps
  }, [pockets, categories])

  const [confirmedSteps, setConfirmedSteps] = useState<ReadonlySet<InlineEditorStepId>>(
    () => new Set(),
  )
  const [anchorSection, setAnchorSection] = useState<InlineEditorStepId | null>(null)

  const selectOption = (sectionId: InlineEditorStepId, patch: Partial<EditorFields>) => {
    const kindChanged = patch.kind !== undefined && patch.kind !== fields.kind
    // Category lists differ per kind (Gasto vs Ingreso): clear the category
    // on a kind switch. Locally it becomes undefined; downstream '' is
    // emitted because applyInlineOverride treats undefined as "no change".
    const delta: Partial<EditorFields> = kindChanged ? { ...patch, category: '' } : patch
    setFields((prev) => ({
      ...prev,
      ...delta,
      ...(kindChanged ? { category: undefined } : {}),
    }))
    onChange(delta)

    const nextConfirmed = new Set(confirmedSteps)
    nextConfirmed.add(sectionId)
    setConfirmedSteps(nextConfirmed)

    const next = nextInlineStep(availableSteps, sectionId, nextConfirmed)
    if (next !== null) setAnchorSection(next)
  }

  const scale = fontScale > 0 ? fontScale : 1
  const railHeight = Math.ceil((SECTION_TITLE_HEIGHT_DP + CHIP_HEIGHT_DP) * scale) + spacing.xs + 4

  const sectionItems = useMemo<ListItem<SectionListTypes, 'section'>[]>(() => {
    const buildSection = (id: InlineEditorStepId): { title: string; options: SectionOption[] } => {
      switch (id) {
        case 'pocket':
          return {
            title: 'Bolsillo',
            options: (pockets ?? []).map((pocket) => ({
              id: `pocket-${pocket.id}`,
              label: pocket.name,
              accessibilityLabel: `Bolsillo: ${pocket.name}`,
              selected: fields.pocketId === pocket.id,
              patch: { pocketId: pocket.id },
            })),
          }
        case 'category':
          return {
            title: 'Categoría',
            options: (categories ?? []).map((category) => ({
              id: `cat-${category}`,
              label: category,
              accessibilityLabel: `Categoría: ${category}`,
              selected: fields.category?.toLowerCase() === category.toLowerCase(),
              patch: { category },
            })),
          }
        case 'date':
          return {
            title: 'Fecha',
            options: quickDateOptions(todayISO).map((option) => ({
              id: `date-${option.id}`,
              label: option.label,
              accessibilityLabel: `Fecha: ${option.label}`,
              selected: fields.startDateISO === option.dateISO,
              patch: { startDateISO: option.dateISO },
            })),
          }
        case 'frequency':
          return {
            title: 'Frecuencia',
            options: INLINE_FREQUENCY_OPTIONS.map((option) => ({
              id: `freq-${option.value}`,
              label: option.label,
              accessibilityLabel: `Frecuencia: ${option.label}`,
              selected: fields.frequency === option.value,
              patch: { frequency: option.value },
            })),
          }
        case 'kind':
          return {
            title: 'Tipo',
            options: [
              {
                id: 'kind-expense',
                label: 'Gasto',
                accessibilityLabel: 'Tipo: Gasto',
                selected: fields.kind === 'expense',
                patch: { kind: 'expense' },
              },
              {
                id: 'kind-income',
                label: 'Ingreso',
                accessibilityLabel: 'Tipo: Ingreso',
                selected: fields.kind === 'income',
                patch: { kind: 'income' },
              },
            ],
          }
      }
    }

    return availableSteps.map((id, index) => {
      const { title, options } = buildSection(id)
      const isLast = index === availableSteps.length - 1
      const displayTitle = confirmedSteps.has(id) ? `${title} · ✓` : title
      // No explicit width: like ContextBar/NextStepBar, the horizontal List
      // measures each cell from its rendered content. Estimating the width
      // from label lengths left a different void after every section.
      return {
        key: id,
        type: 'section',
        height: railHeight,
        data: { id, title: displayTitle, options, isLast },
      }
    })
  }, [
    availableSteps,
    categories,
    confirmedSteps,
    fields.category,
    fields.frequency,
    fields.kind,
    fields.pocketId,
    fields.startDateISO,
    pockets,
    railHeight,
    todayISO,
  ])

  const [dataSource] = useState(() => createListDataSource<SectionListTypes>())

  useLayoutEffect(() => {
    dataSource.replaceData(sectionItems, false)
  }, [dataSource, sectionItems])

  const renderers = useMemo<ListRenderers<SectionListTypes>>(
    () => ({
      section: ({ item }) => (
        <View layout={{ flexDirection: 'row' }}>
          <View layout={{ flexDirection: 'column', gap: spacing.xs }}>
            <Text
              color={colors.onSurfaceVariant}
              fontSize={typography.labelMd.fontSize}
              lineHeight={typography.labelMd.lineHeight}
              fontWeight={typography.labelMd.fontWeight}
              numberOfLines={1}
            >
              {item.data.title}
            </Text>
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              {item.data.options.map((option) => (
                <Button
                  key={option.id}
                  variant={option.selected ? 'tonal' : 'subtle'}
                  size="sm"
                  title={option.label}
                  accessibilityLabel={option.accessibilityLabel}
                  onPress={() => selectOption(item.data.id, option.patch)}
                />
              ))}
            </View>
          </View>
          {item.data.isLast ? null : (
            <View
              layout={{
                width: 1,
                alignSelf: 'stretch',
                marginHorizontal: spacing.md,
                marginVertical: spacing.xs,
              }}
              style={{ background: colors.outlineVariant }}
            />
          )}
        </View>
      ),
    }),
    [
      colors.onSurfaceVariant,
      colors.outlineVariant,
      typography.labelMd.fontSize,
      typography.labelMd.lineHeight,
      typography.labelMd.fontWeight,
      spacing.md,
      spacing.xs,
      spacing.sm,
      fields,
      confirmedSteps,
      availableSteps,
    ],
  )

  const anchorItem = useMemo(
    () =>
      anchorSection !== null
        ? { type: 'section' as const, key: anchorSection, alignment: 0 }
        : undefined,
    [anchorSection],
  )

  return (
    <View
      layout={{
        width: '100%',
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        ...hairlineBorderLayout(1),
      }}
      style={{
        background: `${colors.surface}E6`,
        cornerRadius: radii.lg,
        ...hairlineBorderStyle(colors, colors.outlineVariant),
      }}
    >
      <List
        horizontal
        estimatedItemSize={220}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        dataSource={dataSource}
        renderers={renderers}
        anchorItem={anchorItem}
        layout={{ flex: 0, flexShrink: 0, width: '100%', height: railHeight }}
      />
    </View>
  )
}
