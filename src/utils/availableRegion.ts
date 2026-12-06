import type { ReservedRegionFrame } from 'react-native-reserved-regions';

// Custom dialogs must occupy one uninterrupted part of their provider.
export function getAvailableRegion(
  bounds: ReservedRegionFrame,
  regions: readonly { frame: ReservedRegionFrame }[]
): ReservedRegionFrame {
  let candidates = [bounds];

  for (const { frame } of regions) {
    candidates = candidates.flatMap((rect) => {
      const left = Math.max(rect.x, frame.x);
      const top = Math.max(rect.y, frame.y);
      const right = Math.min(rect.x + rect.width, frame.x + frame.width);
      const bottom = Math.min(rect.y + rect.height, frame.y + frame.height);

      if (left >= right || top >= bottom) return [rect];

      return [
        { ...rect, width: left - rect.x },
        { ...rect, x: right, width: rect.x + rect.width - right },
        { ...rect, height: top - rect.y },
        { ...rect, y: bottom, height: rect.y + rect.height - bottom },
      ].filter((part) => part.width > 0 && part.height > 0);
    });
  }

  return candidates.reduce(
    (largest, rect) =>
      rect.width * rect.height > largest.width * largest.height
        ? rect
        : largest,
    { ...bounds, width: 0, height: 0 }
  );
}
