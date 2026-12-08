import { describe, expect, test } from 'bun:test'
import {
  describePaymentDays,
  parsePaymentDayInput,
  paymentDaysFromInput,
  paymentScheduleForDays,
} from '../frequency'

describe('parsePaymentDayInput', () => {
  test('treats an empty or invalid day as missing', () => {
    expect(parsePaymentDayInput('')).toBeUndefined()
    expect(parsePaymentDayInput('   ')).toBeUndefined()
    expect(parsePaymentDayInput('0')).toBeUndefined()
    expect(parsePaymentDayInput('32')).toBeUndefined()
  })

  test('reads leading zeroes and surrounding text', () => {
    expect(parsePaymentDayInput('05')).toBe(5)
    expect(parsePaymentDayInput(' día 20 ')).toBe(20)
  })
})

describe('paymentDaysFromInput', () => {
  test('keeps a single day when the second field is empty', () => {
    expect(paymentDaysFromInput('5', '')).toEqual([5])
  })

  test('deduplicates and sorts two days', () => {
    expect(paymentDaysFromInput('20', '5')).toEqual([5, 20])
    expect(paymentDaysFromInput('5', '05')).toEqual([5])
  })
})

describe('paymentScheduleForDays', () => {
  test('one day means a monthly salary', () => {
    expect(paymentScheduleForDays([5])).toEqual({ frequency: 'monthly', dayOfMonth: 5 })
  })

  test('two days mean a semimonthly salary', () => {
    expect(paymentScheduleForDays([20, 5, 5])).toEqual({
      frequency: 'semimonthly',
      semimonthlyDays: [5, 20],
    })
  })

  test('no valid day produces no schedule', () => {
    expect(paymentScheduleForDays([])).toBeUndefined()
    expect(paymentScheduleForDays([0, 32])).toBeUndefined()
  })
})

describe('describePaymentDays', () => {
  test('describes monthly and semimonthly schedules', () => {
    expect(describePaymentDays([5])).toBe('Mensual · Día 5')
    expect(describePaymentDays([5, 20])).toBe('Quincenal · Días 5 y 20')
    expect(describePaymentDays([])).toBe('Sin día de pago')
  })
})
