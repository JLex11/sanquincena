import type { VehicleKind } from '../../domain/types'

export function vehicleLabels(kind: VehicleKind | undefined) {
  const isCar = kind === 'carro'
  return {
    isCar,
    title: isCar ? 'Mi carro' : 'Mi moto',
    yourVehicle: isCar ? 'Tu carro' : 'Tu moto',
    noun: isCar ? 'carro' : 'moto',
    ofThe: isCar ? 'del carro' : 'de la moto',
    toThe: isCar ? 'al carro' : 'a la moto',
    thisOne: isCar ? 'este carro' : 'esta moto',
    myPossessive: isCar ? 'mi carro' : 'mi moto',
    yourPossessive: isCar ? 'tu carro' : 'tu moto',
    registerTitle: isCar ? 'Registra tu carro' : 'Registra tu moto',
    registerAction: isCar ? 'Registrar mi carro' : 'Registrar mi moto',
    editAction: isCar ? 'Editar carro' : 'Editar moto',
    archiveAction: isCar ? 'Archivar carro' : 'Archivar moto',
    dataTitle: isCar ? 'Datos del carro' : 'Datos de la moto',
    expenseTitle: isCar ? 'Gasto del carro' : 'Gasto de la moto',
    goalsTitle: isCar ? 'Metas del carro' : 'Metas de la moto',
    contributeTitle: isCar ? 'Apartar para mi carro' : 'Apartar para mi moto',
    platePlaceholder: isCar ? 'Ej. ABC123' : 'Ej. ABC12D',
    namePlaceholder: isCar ? 'Ej. El Consentido' : 'Ej. La Poderosa',
    brandPlaceholder: isCar ? 'Ej. Renault' : 'Ej. Honda',
    modelPlaceholder: isCar ? 'Ej. Sandero' : 'Ej. CB 160F',
    ccPlaceholder: isCar ? 'Ej. 1600' : 'Ej. 160',
  }
}
