import { useRef, useState } from 'react'
import { Group, Notice, tintedButton } from './components'
import { backUpAllData, exportMyData, readBackup, restoreBackup } from './dataExport'
import { useAction } from './usePolling'

const longDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })

/**
 * Settings → Backup: Back Up All Data saves everything as one file (to Files or iCloud Drive), Restore from Backup puts
 * it back, and Export My Data gives your workouts, food log, and weigh-ins as spreadsheet (CSV) files.
 */
export function ExportSettings() {
  const { busy, error, run } = useAction()
  const [restored, setRestored] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  const act = (action: () => Promise<void>) => {
    setRestored(false)
    return run(action)
  }

  // The file is read and checked first: a bad one shows why and changes nothing.
  const restoreFrom = (file: File) =>
    act(async () => {
      const backup = readBackup(await file.text())
      if (!confirm(`Replace everything on this phone with the backup from ${longDate(backup.date)}? This can't be undone.`)) return
      await restoreBackup(backup)
      setRestored(true)
    })

  return (
    <Group title="Backup" footer="Save a backup to Files or iCloud Drive now and then: deleting Forge deletes what you've logged.">
      <div className="space-y-2 p-4">
        <button onClick={() => act(backUpAllData)} disabled={busy} className={`w-full ${tintedButton}`}>
          Back Up All Data
        </button>
        <button onClick={() => picker.current?.click()} disabled={busy} className={`w-full ${tintedButton}`}>
          Restore from Backup
        </button>
        <input
          ref={picker}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = '' // so picking the same file again still counts
            if (file) restoreFrom(file)
          }}
        />
        <button onClick={() => act(exportMyData)} disabled={busy} className={`w-full ${tintedButton}`}>
          Export My Data (CSV)
        </button>
        {error && <Notice tone="error">{error}</Notice>}
        {restored && <Notice>Your backup was restored.</Notice>}
      </div>
    </Group>
  )
}
