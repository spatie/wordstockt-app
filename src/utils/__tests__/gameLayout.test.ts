import { getGameLayout } from '../gameLayout';

describe('expanded game layout', () => {
  it('preserves the phone column when there is not room for accessible side controls', () => {
    expect(getGameLayout(382, 562, 114, 168)).toBeNull();
    expect(getGameLayout(540, 835, 236, 168)).toBeNull();
  });

  it('bottom-aligns the right group without shrinking the full-height landscape board', () => {
    const layout = getGameLayout(867, 553, 114, 168)!;
    expect(layout.board).toEqual({
      left: 8,
      top: 0,
      width: 553,
      height: 553,
    });
    expect(layout.score).toEqual({ left: 569, top: 199, width: 290 });
    expect(layout.controls).toEqual({
      left: 569,
      top: 385,
      width: 290,
    });
    expect(layout.rack).toEqual({ left: 569, top: 313, width: 290 });
  });

  it('preserves a usable horizontal side panel on width-limited landscape displays', () => {
    const layout = getGameLayout(594, 350, 130, 168)!;
    expect(layout.board).toEqual({ left: 8, top: 0, width: 322, height: 322 });
    expect(layout.score).toEqual({ left: 338, top: 0, width: 248 });
    expect(layout.controls).toEqual({ left: 338, top: 202, width: 248 });
    expect(layout.rack).toEqual({ left: 338, top: 130, width: 248 });
    expect(getGameLayout(740, 290, 110, 168)!.board.height).toBe(290);
    expect(getGameLayout(800, 290, 110, 168)!.board.height).toBe(290);
  });

  it('aligns to the usable region bottom, not the width-limited board bottom', () => {
    const layout = getGameLayout(720, 650, 114, 168)!;
    expect(layout.board).toEqual({ left: 8, top: 0, width: 448, height: 448 });
    expect(layout.score).toEqual({ left: 464, top: 296, width: 248 });
    expect(layout.rack).toEqual({ left: 464, top: 410, width: 248 });
    expect(layout.controls.top).toBe(482);
  });

  it('uses measured rack and action heights and keeps oversized groups reachable at the top', () => {
    const layout = getGameLayout(867, 553, 127, 91, false, 56)!;
    expect(layout.score.top).toBe(279);
    expect(layout.rack!.top).toBe(406);
    expect(layout.controls.top).toBe(462);
    expect(layout.controls.top + 91).toBe(553);
    const oversized = getGameLayout(594, 350, 211, 109, false, 61)!;
    expect(oversized.score.top).toBe(0);
    expect(oversized.rack!.top).toBe(211);
    expect(oversized.controls.top).toBe(272);
  });

  it('aligns portrait scores above the board and the rack below at one shared width', () => {
    const layout = getGameLayout(669, 835, 130, 168)!;
    expect(layout.board).toEqual({
      left: 66,
      top: 130,
      width: 537,
      height: 537,
    });
    expect(layout.score).toEqual({ left: 66, top: 0, width: 537 });
    expect(layout.controls).toEqual({ left: 66, top: 667, width: 537 });
  });

  it('falls back to the column if large text leaves insufficient room', () => {
    expect(getGameLayout(585, 690, 460, 240)).toBeNull();
  });

  it('honors the iPad stacked preference in landscape without changing the Duo layout', () => {
    const layout = getGameLayout(1376, 926, 114, 168, true)!;
    expect(layout.board).toEqual({
      left: 366,
      top: 114,
      width: 644,
      height: 644,
    });
    expect(layout.score).toEqual({ left: 366, top: 0, width: 644 });
    expect(layout.controls).toEqual({ left: 366, top: 758, width: 644 });
    expect(getGameLayout(1376, 926, 114, 168)!.rack).toBeDefined();
    expect(getGameLayout(540, 835, 114, 168, true)).toBeNull();
  });
});
