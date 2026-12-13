import { isValidISODateInput, TextField } from '../../components/ui'
import { addDaysISO, formatSpanishDate } from '../../domain/format'

export function validLeadDays(value: string) {
  return /^\d{1,3}$/.test(value) && Number(value) >= 1 && Number(value) <= 365
}

export function SavingsLeadField({
  value,
  dueDate,
  onChange,
}: {
  value: string
  dueDate: string
  onChange: (text: string) => void
}) {
  const valid = validLeadDays(value)
  return (
    <TextField
      label="Días de anticipación"
      keyboardType="numeric"
      value={value}
      onChangeText={(text) => onChange(text.replace(/\D/g, ''))}
      error={valid ? undefined : 'Elige entre 1 y 365 días.'}
      hint={
        valid && isValidISODateInput(dueDate)
          ? `Ten el dinero listo el ${formatSpanishDate(addDaysISO(dueDate, -Number(value)))}.`
          : 'Cuántos días antes del pago quieres tener el dinero.'
      }
    />
  )
}
