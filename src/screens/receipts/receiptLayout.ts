import type { AdaptiveLayout } from '../../components/ui/adaptiveLayout'

// A preview can be narrower than an editable form. Use this extra room to
// keep the editor scrollable in landscape even when two full panels won't fit.
export function receiptLayout(layout: AdaptiveLayout) {
  const short = layout.headerMode === 'compact'
  const split = layout.adaptive && (layout.supportsColumns || short)
  const width = Math.min(880, layout.contentWidth)
  const previewWidth = layout.supportsColumns
    ? Math.floor(width / 2)
    : Math.max(56, Math.min(Math.floor(width / 3), width - 320))
  return {
    split,
    previewWidth: split ? previewWidth : undefined,
    compactPreview: split && previewWidth < 180,
    splitFeed: layout.supportsColumns || (short && layout.contentWidth >= 544),
  }
}
