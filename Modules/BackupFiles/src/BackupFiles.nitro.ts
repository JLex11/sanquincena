import { Android, type HybridObject, iOS } from 'nitro-core'

export * from '#nitro/BackupFiles'

@iOS({ language: 'swift', implementation: { className: 'HybridBackupFiles' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridBackupFiles' } })
export declare class BackupFiles extends HybridObject {
  public constructor()
  importJson(): Promise<string>
  exportJson(json: string): Promise<boolean>
  exportCsv(csv: string, fileName: string): Promise<boolean>
}
