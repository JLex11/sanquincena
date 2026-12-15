import { describe, expect, test } from 'bun:test'
import { readProjectFile } from './helpers'

// A duplicate compact/adaptive input would lose its native selection on rotation.
const fields = {
  'movements/MovimientoFormSheet': ['ref={amountInput}', 'inputRef={titleInput}'],
  'movements/ConfigurarBolsilloSheet': ['inputRef={nameInput}', 'inputRef={accountInput}'],
  'movements/TransferirBolsillosSheet': [
    'name={sourceName}',
    'accessibilityIdentifier="transfer-amount"',
  ],
  'debts/PorCobrarFormSheet': ['inputRef={debtorRef}', 'ref={amountRef}'],
  'debts/DeudaFormSheet': [
    'inputRef={refs.name}',
    'ref={refs.balance}',
    'ref={refs.monthlyPayment}',
    'inputRef={refs.annualRate}',
  ],
}

describe('Tier 1 — paired sheet fields', () => {
  for (const [route, inputs] of Object.entries(fields)) {
    test(`${route} keeps a single set of fields in reading order`, () => {
      const source = readProjectFile(`src/screens/${route}.tsx`)
      expect(source).toMatch(/<SheetFormLayout\b[^>]*\swide\b/)
      let previous = source.indexOf('<FormRow')
      expect(previous).toBeGreaterThan(0)
      for (const input of inputs) {
        const offset = source.indexOf(input)
        expect(offset).toBeGreaterThan(previous)
        expect(source.lastIndexOf(input)).toBe(offset)
        previous = offset
      }
    })
  }
})
