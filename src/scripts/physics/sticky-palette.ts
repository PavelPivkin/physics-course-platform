export function stickyPaletteTranslation(naturalTop: number, naturalBottom: number, viewportBottom: number, upperBoundary: number) {
  const translationToViewport = Math.min(0, viewportBottom - naturalBottom);
  const translationToUpperBoundary = Math.min(0, upperBoundary - naturalTop);
  return Math.max(translationToViewport, translationToUpperBoundary);
}
