import { Group, Notice, tintedButton } from './components'
import { exportMyData } from './dataExport'
import { useAction } from './usePolling'

/** Settings → Export My Data: your workouts, food log, and weigh-ins as spreadsheet (CSV) files. */
export function ExportSettings() {
  const { busy, error, run } = useAction()

  return (
    <Group title="Export" footer="Your workouts (a row for each set), food log, and weigh-ins as CSV files for Numbers, Excel, or Google Sheets. Weights are in pounds.">
      <div className="space-y-2 p-4">
        <button onClick={() => run(exportMyData)} disabled={busy} className={`w-full ${tintedButton}`}>
          {busy ? 'Exporting…' : 'Export My Data'}
        </button>
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Group>
  )
}
