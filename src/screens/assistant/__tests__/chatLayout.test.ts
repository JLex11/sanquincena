import { describe, expect, test } from 'bun:test'
import type { DraftCandidate, MovementDraft } from '../../../domain/chat/types'
import {
  amountScaleVariantAmounts,
  applyAmountVariantSelections,
  CHAT_INPUT_LINE_HEIGHT,
  CHAT_INPUT_MAX_LINES,
  candidateIdentity,
  carouselEdges,
  composerInputHeight,
  confirmationNeeded,
  conversationAnchor,
  conversationGeometry,
  conversationTail,
  estimateComposerLines,
  findNewSavedRule,
  hasDuplicateWarning,
  introColumns,
  showHistoryPanel,
} from '../components/chatLayout'

describe('conversationAnchor', () => {
  const question = { kind: 'user', id: 'q' } as const
  const answer = { kind: 'answer', id: 'a' } as const

  test('a reply keeps the latest question at the top of the reading area', () => {
    const anchor = conversationAnchor([question])
    expect(anchor).toEqual({ type: 'turn', key: 'q', alignment: 0 })
    expect(conversationAnchor([question, answer])).toEqual(anchor)
    const nextQuestion = { ...question, id: 'q2' }
    const nextAnswer = { ...answer, id: 'a2' }
    expect(conversationAnchor([question, answer, nextQuestion, nextAnswer])).toEqual({
      type: 'turn',
      key: 'q2',
      alignment: 0,
    })
    expect(conversationAnchor([answer])?.key).toBe('a')
    expect(conversationAnchor([])).toBeUndefined()
  })

  test('a draft opens at the start of its form, even without a previous question', () => {
    const form = { type: 'preview', key: 'preview', alignment: 0 }
    expect(conversationAnchor([], undefined, true)).toEqual(form)
    expect(conversationAnchor([question, answer], undefined, true)).toEqual(form)
    expect(conversationAnchor([question, answer], 'history-divider-1', true)?.type).toBe(
      'historyDivider',
    )
  })

  test('pull reveals both sides of the boundary and leaves an empty notice at the top', () => {
    const boundary = conversationAnchor([question, answer], 'history-divider-1')
    expect(boundary?.key).toBe('history-divider-1')
    expect(boundary?.alignment).toBeGreaterThan(0)
    expect(boundary?.alignment).toBeLessThan(1)
    expect(conversationAnchor([], 'history-empty')?.alignment).toBe(0)
  })
})

describe('conversationGeometry', () => {
  test('keeps history optional in a wide chat, defaulting to closed only at compact height', () => {
    expect(showHistoryPanel(true, true)).toBe(false)
    expect(showHistoryPanel(true, false)).toBe(true)
    expect(showHistoryPanel(true, true, true)).toBe(true)
    expect(showHistoryPanel(true, false, false)).toBe(false)
    expect(showHistoryPanel(false, false, true)).toBe(false)
    expect(showHistoryPanel(false, true, true)).toBe(false)
  })
  test('sizes compact questions against the actual chat after toggling history', () => {
    const width = 760
    const { historyWidth } = conversationGeometry(width, true, true)
    expect(introColumns(true, width - 32, 1)).toBe(2)
    expect(introColumns(true, width - historyWidth - 32, 1)).toBe(1)
    expect(introColumns(true, 530, 1.3)).toBe(1)
    expect(introColumns(false, 728, 1)).toBe(0)
  })
  test('keeps the original dimensions on phones in portrait and disabled platforms', () => {
    expect(conversationGeometry(360, false, false)).toEqual({ historyWidth: 0, gutter: 0 })
    expect(conversationGeometry(1280, false, false)).toEqual({ historyWidth: 0, gutter: 0 })
  })
  test('resizes the chat panel after the sidebar changes without shrinking past the list minimum', () => {
    for (const width of [752, 840, 1024, 1208, 1400]) {
      const { historyWidth, gutter } = conversationGeometry(width, true, true)
      expect(historyWidth).toBeGreaterThanOrEqual(300)
      const chat = width - historyWidth - 2 * gutter
      expect(chat).toBeGreaterThanOrEqual(400)
      expect(chat).toBeLessThanOrEqual(760)
    }
  })
})

describe('conversationTail', () => {
  test('drafts share a single natural-height row before Limpiar', () => {
    const anchor = conversationAnchor([], undefined, true)
    for (const draft of ['transfer', 'bank', 'batch', 'movement', 'clarify', 'settlement']) {
      expect(conversationTail(draft, false, 0)).toEqual([
        { type: anchor?.type, key: anchor?.key, data: draft },
        { type: 'conversationClear', key: 'conversationClear', data: { draft: true } },
      ])
    }
  })

  test('removing a draft leaves only the conversation action or the welcome screen', () => {
    expect(conversationTail(null, false, 2)).toEqual([
      { type: 'conversationClear', key: 'conversationClear', data: { draft: false } },
    ])
    expect(conversationTail(null, true, 0)).toEqual([])
  })
})

function draft(overrides: Partial<MovementDraft> = {}): MovementDraft {
  return {
    kind: 'expense',
    frequency: 'once',
    pocketId: 'operating',
    startDateISO: '2026-12-04',
    provenance: {},
    ambiguousAmount: false,
    ...overrides,
  }
}

function candidate(overrides: Partial<DraftCandidate> = {}): DraftCandidate {
  return {
    id: 'c1',
    intent: 'create_movement',
    draft: draft({ amount: 45000, title: 'Almuerzo' }),
    label: 'Gasto $45.000 · Almuerzo · hoy',
    score: 0.9,
    missing: [],
    ...overrides,
  }
}

describe('composerInputHeight', () => {
  test('counts explicit newlines and wrapped lines', () => {
    expect(estimateComposerLines('')).toBe(1)
    expect(estimateComposerLines('hola\n', 32)).toBe(2)
    expect(estimateComposerLines('a'.repeat(70), 32)).toBe(3)
    expect(composerInputHeight('hola')).toBe(CHAT_INPUT_LINE_HEIGHT)
  })

  test('grows with the font scale and caps at the max lines', () => {
    expect(composerInputHeight('hola', 1.3)).toBeCloseTo(CHAT_INPUT_LINE_HEIGHT * 1.3)
    expect(composerInputHeight('a'.repeat(500), 1)).toBe(
      CHAT_INPUT_MAX_LINES * CHAT_INPUT_LINE_HEIGHT,
    )
    // Larger text fits fewer characters per line.
    expect(estimateComposerLines('a'.repeat(64), 16)).toBe(4)
  })
})

describe('amountScaleVariantAmounts', () => {
  test('offers both scales for an ambiguous bare amount', () => {
    expect(amountScaleVariantAmounts(draft({ amount: 45000, ambiguousAmount: true }))).toEqual([
      45000, 45,
    ])
    expect(amountScaleVariantAmounts(draft({ amount: 45, ambiguousAmount: true }))).toEqual([
      45000, 45,
    ])
  })

  test('is empty when the amount is not ambiguous', () => {
    expect(amountScaleVariantAmounts(draft({ amount: 45000 }))).toEqual([])
    expect(amountScaleVariantAmounts(draft({ amount: undefined, ambiguousAmount: true }))).toEqual(
      [],
    )
  })
})

describe('hasDuplicateWarning', () => {
  test('a second send cannot choose a scale, including when a duplicate is also flagged', () => {
    const ambiguous = candidate({ draft: draft({ amount: 45000, ambiguousAmount: true }) })
    expect(confirmationNeeded(ambiguous, false)).toBe('ambiguous')
    expect(confirmationNeeded(ambiguous, true)).toBe('ambiguous')
    const warning = 'Ya existe un gasto igual'
    expect(confirmationNeeded({ ...ambiguous, warning }, true)).toBe('ambiguous')
    expect(confirmationNeeded(candidate({ warning }), false)).toBe('duplicate')
    expect(confirmationNeeded(candidate({ warning }), true)).toBeUndefined()
    expect(confirmationNeeded(candidate(), false)).toBeUndefined()
  })
  test('detects duplicate warnings on movement candidates', () => {
    expect(
      hasDuplicateWarning(candidate({ warning: 'Ya existe «Almuerzo» con ese monto y fecha.' })),
    ).toBe(true)
    expect(hasDuplicateWarning(candidate({ warning: 'Ponle un nombre para encontrarlo.' }))).toBe(
      false,
    )
    expect(hasDuplicateWarning(candidate())).toBe(false)
  })
})

describe('carouselEdges', () => {
  const container = { x: 0, width: 400 }
  test('reports content beyond each edge from the card frames', () => {
    expect(carouselEdges(container, { x: 0, width: 304 }, { x: 304, width: 304 })).toEqual({
      left: false,
      right: true,
    })
    expect(carouselEdges(container, { x: -200, width: 304 }, { x: 96, width: 304 })).toEqual({
      left: true,
      right: false,
    })
  })

  test('treats missing frames as more content off-screen', () => {
    expect(carouselEdges(container, undefined, undefined)).toEqual({ left: true, right: true })
    expect(carouselEdges(null, { x: 0, width: 10 }, { x: 0, width: 10 })).toEqual({
      left: false,
      right: true,
    })
  })
})

describe('findNewSavedRule', () => {
  const saved = {
    id: 'r-new',
    active: true,
    kind: 'expense',
    amount: 45000,
    pocketId: 'operating',
    title: 'Almuerzo',
    startDateISO: '2026-12-04',
  }

  test('finds a matching rule created after the form opened', () => {
    const rule = findNewSavedRule(
      draft({ amount: 45000, title: 'Almuerzo' }),
      [saved],
      new Set(['r-old']),
    )
    expect(rule?.id).toBe('r-new')
  })

  test('ignores rules that already existed and inactive matches', () => {
    const found = findNewSavedRule(
      draft({ amount: 45000, title: 'Almuerzo' }),
      [saved],
      new Set(['r-new']),
    )
    expect(found).toBeUndefined()
    expect(findNewSavedRule(draft({}), [{ ...saved, active: false }], new Set())).toBeUndefined()
  })

  test('requires the same kind and pocket', () => {
    // draft() defaults to 2026-12-04 / operating / expense; change pocket.
    expect(
      findNewSavedRule(
        draft({ amount: 45000, title: 'Almuerzo', pocketId: 'other' }),
        [saved],
        new Set(),
      ),
    ).toBeUndefined()
  })

  test('rejects a different amount even with the same title', () => {
    expect(
      findNewSavedRule(draft({ amount: 50000, title: 'Almuerzo' }), [saved], new Set()),
    ).toBeUndefined()
  })

  test('does not match on date alone when title and category differ', () => {
    expect(
      findNewSavedRule(
        draft({ amount: 45000, title: 'Cena', category: 'Restaurantes' }),
        [{ ...saved, category: 'Comida' }],
        new Set(),
      ),
    ).toBeUndefined()
  })

  test('matches on category when the title differs but the amount agrees', () => {
    const rule = findNewSavedRule(
      draft({ amount: 45000, title: 'Cena', category: 'comida' }),
      [{ ...saved, category: 'Comida' }],
      new Set(),
    )
    expect(rule?.id).toBe('r-new')
  })

  test('matches a contained similar title with the same amount', () => {
    const rule = findNewSavedRule(
      draft({ amount: 45000, title: 'Almuerzo con amigos' }),
      [saved],
      new Set(),
    )
    expect(rule?.id).toBe('r-new')
  })

  test('matches by title when the draft had no amount', () => {
    const rule = findNewSavedRule(draft({ title: 'Almuerzo' }), [saved], new Set())
    expect(rule?.id).toBe('r-new')
  })
})

describe('candidateIdentity', () => {
  test('is stable for the same semantic suggestion', () => {
    expect(candidateIdentity(candidate())).toBe(candidateIdentity(candidate({ id: 'other' })))
  })

  test('changes when the amount, kind, frequency or title changes', () => {
    const base = candidateIdentity(candidate())
    expect(
      candidateIdentity(candidate({ draft: draft({ amount: 50000, title: 'Almuerzo' }) })),
    ).not.toBe(base)
    expect(
      candidateIdentity(
        candidate({ draft: draft({ amount: 45000, title: 'Almuerzo', kind: 'income' }) }),
      ),
    ).not.toBe(base)
    expect(
      candidateIdentity(
        candidate({ draft: draft({ amount: 45000, title: 'Almuerzo', frequency: 'monthly' }) }),
      ),
    ).not.toBe(base)
    expect(
      candidateIdentity(candidate({ draft: draft({ amount: 45000, title: 'Cena' }) })),
    ).not.toBe(base)
  })
})

describe('applyAmountVariantSelections', () => {
  test('applies the picked scale per candidate id and leaves the rest untouched', () => {
    const taxis = candidate({ draft: draft({ amount: 30000, ambiguousAmount: true }) })
    const bus = candidate({
      id: 'c2',
      draft: draft({ amount: 9000, title: 'Bus', ambiguousAmount: false }),
    })
    const effective = applyAmountVariantSelections([taxis, bus], { c1: 30 })
    expect(effective[0]?.draft.amount).toBe(30)
    expect(effective[1]).toBe(bus)
  })

  test('is a no-op when the pick already matches the draft amount', () => {
    const item = candidate({ draft: draft({ amount: 30000, ambiguousAmount: true }) })
    expect(applyAmountVariantSelections([item], { c1: 30000 })[0]).toBe(item)
    expect(applyAmountVariantSelections([item], {})[0]).toBe(item)
  })
})
