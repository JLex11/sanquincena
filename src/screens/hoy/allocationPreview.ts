/** The store caps an abono at the actual balance. Reflect that cap before confirming. */
export function allocationPreview(income: number, debt: number, balance: number, goal: number) {
  const appliedDebt = Math.min(debt, Math.round(balance))
  const remaining = income - appliedDebt - goal
  const overdrawnField = debt + goal > income ? (debt > income ? 'debt' : 'goal') : undefined
  return { appliedDebt, remaining, overdrawnField }
}
