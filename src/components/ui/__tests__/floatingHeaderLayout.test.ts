import { describe, expect, test } from 'bun:test'
import { createElement, Fragment } from 'react'
import {
  countFloatingHeaderActions,
  getFloatingHeaderTitleInsets,
  resolveFloatingHeaderActionsMode,
} from '../floatingHeaderLayout'

// Mirror FloatingHeader's bar height and the theme's pageMargin/sm spacing.
const OPTIONS = { pageMargin: 16, gap: 8, barHeight: 44 }

function insets(leftActions: number, rightActions: number) {
  return getFloatingHeaderTitleInsets({ leftActions, rightActions, ...OPTIONS })
}

function action() {
  return createElement('span')
}

describe('getFloatingHeaderTitleInsets', () => {
  test('reserves page margin only when a side has no actions', () => {
    expect(insets(0, 0)).toEqual({ leftInset: 16, rightInset: 16, sideInset: 16 })
  })

  test('adds one bar height plus the outer gap per button', () => {
    expect(insets(1, 0).leftInset).toBe(16 + 44 + 8)
    expect(insets(0, 2).rightInset).toBe(16 + 44 * 2 + 8 + 8)
    expect(insets(3, 0).leftInset).toBe(16 + 44 * 3 + 8 * 2 + 8)
  })

  test('applies the larger side to both ends so the title stays screen-centered', () => {
    // Tab screens: sidebar left, single action or overflow button right.
    expect(insets(1, 1).sideInset).toBe(68)
    // Assistant without history: new+close used to shift the title left.
    expect(insets(0, 2)).toEqual({ leftInset: 16, rightInset: 120, sideInset: 120 })
    // Assistant with the opt-in history pill on the same side.
    expect(insets(0, 3).sideInset).toBe(172)
    // Assistant after splitting actions across both extremes.
    expect(insets(1, 1).sideInset).toBe(68)
    expect(insets(2, 1).sideInset).toBe(120)
  })

  test('sideInset never under-reserves either side, for any action count', () => {
    for (let left = 0; left <= 4; left++) {
      for (let right = 0; right <= 4; right++) {
        const { leftInset, rightInset, sideInset } = insets(left, right)
        expect(sideInset).toBeGreaterThanOrEqual(leftInset)
        expect(sideInset).toBeGreaterThanOrEqual(rightInset)
        // Equal insets on both ends put the title container's center exactly
        // at the screen center, whatever the buttons do.
        const screenWidth = 360
        const titleCenter = (sideInset + (screenWidth - sideInset)) / 2
        expect(titleCenter).toBe(screenWidth / 2)
      }
    }
  })

  test('clamps negative and fractional counts', () => {
    expect(insets(-2, 1.9)).toEqual(insets(0, 1))
  })
})

describe('countFloatingHeaderActions', () => {
  test('counts nothing for empty or conditional placeholders', () => {
    expect(countFloatingHeaderActions(null)).toBe(0)
    expect(countFloatingHeaderActions(undefined)).toBe(0)
    expect(countFloatingHeaderActions(false)).toBe(0)
  })

  test('counts a single action and direct children', () => {
    expect(countFloatingHeaderActions(action())).toBe(1)
    expect(countFloatingHeaderActions([action(), action()])).toBe(2)
  })

  test('flattens fragments and skips actions that are not rendered', () => {
    const withoutHistory = createElement(Fragment, null, action(), null, action())
    const withHistory = createElement(Fragment, null, action(), action(), action())
    expect(countFloatingHeaderActions(withoutHistory)).toBe(2)
    expect(countFloatingHeaderActions(withHistory)).toBe(3)
  })

  test('flattens nested fragments and arrays', () => {
    const nested = createElement(
      Fragment,
      null,
      createElement(Fragment, null, [action(), action()]),
      action(),
    )
    expect(countFloatingHeaderActions(nested)).toBe(3)
  })

  test('counts a wrapper element as one slot', () => {
    const wrapped = createElement('div', null, action(), action())
    expect(countFloatingHeaderActions(wrapped)).toBe(1)
  })
})

describe('resolveFloatingHeaderActionsMode', () => {
  test('renders nothing when there are no actions', () => {
    expect(resolveFloatingHeaderActionsMode(0)).toEqual({ mode: 'none', slots: 0 })
  })

  test('renders a direct button for a single action', () => {
    expect(resolveFloatingHeaderActionsMode(1)).toEqual({ mode: 'direct', slots: 1 })
  })

  test('collapses multiple actions into the vertical overflow menu', () => {
    expect(resolveFloatingHeaderActionsMode(2)).toEqual({ mode: 'menu', slots: 1 })
    expect(resolveFloatingHeaderActionsMode(5)).toEqual({ mode: 'menu', slots: 1 })
  })

  test('clamps negative and fractional counts', () => {
    expect(resolveFloatingHeaderActionsMode(-3)).toEqual({ mode: 'none', slots: 0 })
    expect(resolveFloatingHeaderActionsMode(1.9)).toEqual({ mode: 'direct', slots: 1 })
    expect(resolveFloatingHeaderActionsMode(2.4)).toEqual({ mode: 'menu', slots: 1 })
  })
})
