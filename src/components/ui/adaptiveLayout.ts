export interface WindowSize {
  width: number
  height: number
}
export interface Insets {
  top: number
  bottom: number
  left: number
  right: number
}
export type NavigationMode = 'bottom' | 'rail' | 'sidebar'
export type HeaderMode = 'floating' | 'compact' | 'expanded'
export type FormMode = 'sheet' | 'centered' | 'fullscreen'
export type ContentMode = 'single' | 'columns' | 'listDetail'
export function validSize({ width, height }: WindowSize) {
  return width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height)
}
export function classifyLayout(
  { width, height }: WindowSize,
  safeArea: Insets,
  enabled: boolean,
  collapsed = false,
  fontScale = 1,
  inTabs = true,
) {
  const usableWidth = Math.max(0, width - safeArea.left - safeArea.right)
  const usableHeight = Math.max(0, height - safeArea.top - safeArea.bottom)
  const widthClass =
    width < 600 ? 'compact' : width < 840 ? 'medium' : width < 1200 ? 'expanded' : 'large'
  const heightClass = usableHeight < 480 ? 'compact' : usableHeight < 900 ? 'medium' : 'expanded'
  const isLandscape = width > height
  const isCompactPortrait = !isLandscape && width < 600
  const adaptive = enabled && validSize({ width, height }) && !isCompactPortrait
  const navigationMode: NavigationMode = !adaptive
    ? 'bottom'
    : widthClass === 'large' && !collapsed
      ? 'sidebar'
      : 'rail'
  const navigationWidth =
    !inTabs || navigationMode === 'bottom' ? 0 : navigationMode === 'rail' ? 72 : 256
  const contentWidth = Math.max(0, usableWidth - navigationWidth)
  const headerMode: HeaderMode = !adaptive
    ? 'floating'
    : heightClass === 'compact'
      ? 'compact'
      : 'expanded'
  const formMode: FormMode = !adaptive
    ? 'sheet'
    : heightClass === 'compact'
      ? 'fullscreen'
      : 'centered'
  const available = (contentWidth - 32) / Math.max(1, fontScale)
  return {
    width,
    height,
    usableWidth,
    usableHeight,
    widthClass,
    heightClass,
    isLandscape,
    isCompactPortrait,
    adaptive,
    navigationMode,
    navigationWidth,
    headerMode,
    formMode,
    contentWidth,
    supportsTwoPanes: adaptive && available >= 720,
    supportsColumns: adaptive && available >= 640,
    safeArea,
  }
}
export type AdaptiveLayout = ReturnType<typeof classifyLayout>
