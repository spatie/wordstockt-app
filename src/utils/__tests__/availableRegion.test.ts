import { getAvailableRegion } from '../availableRegion';

describe('dialog space around reserved regions', () => {
  it('keeps the full safe rectangle when there are no reserved regions', () => {
    expect(
      getAvailableRegion({ x: 84, y: 12, width: 550, height: 708 }, [])
    ).toEqual({
      x: 84,
      y: 12,
      width: 550,
      height: 708,
    });
  });

  it('chooses the larger side of a vertical fold in provider coordinates', () => {
    expect(
      getAvailableRegion({ x: 84, y: 12, width: 850, height: 708 }, [
        { frame: { x: 400, y: 0, width: 20, height: 760 } },
      ])
    ).toEqual({ x: 420, y: 12, width: 514, height: 708 });
  });

  it('avoids a horizontal fold and a camera occlusion together', () => {
    expect(
      getAvailableRegion({ x: 0, y: 24, width: 600, height: 900 }, [
        { frame: { x: 0, y: 550, width: 600, height: 16 } },
        { frame: { x: 260, y: 24, width: 80, height: 40 } },
      ])
    ).toEqual({ x: 0, y: 64, width: 600, height: 486 });
  });

  it('ignores regions outside the safe rectangle, including touching edges', () => {
    expect(
      getAvailableRegion({ x: 0, y: 0, width: 385, height: 700 }, [
        { frame: { x: 385, y: 0, width: 84, height: 700 } },
      ])
    ).toEqual({ x: 0, y: 0, width: 385, height: 700 });
  });
});
