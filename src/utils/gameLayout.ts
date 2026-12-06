export function getGameLayout(
  width: number,
  height: number,
  scoreHeight: number,
  controlsHeight: number,
  preferStacked = false,
  rackHeight = 72
) {
  // Narrow windows keep the phone column.
  if (width < 580 || !scoreHeight || !controlsHeight) return null;

  const inset = 8;
  const landscape = width > height && !preferStacked;
  if (landscape) {
    // Use the full board height; the right panel stacks horizontal scores,
    // one horizontal rack row and actions (including More), aligned to the
    // usable region's bottom using their measured heights.
    const panelTop = Math.max(
      0,
      height - scoreHeight - rackHeight - controlsHeight
    );
    const side = Math.min(height, width - 248 - inset * 3);
    const panelWidth = Math.min(368, width - side - inset * 3);
    const left = (width - side - panelWidth - inset) / 2;
    const panelLeft = left + side + inset;
    return {
      board: { left, top: 0, width: side, height: side },
      score: { left: panelLeft, top: panelTop, width: panelWidth },
      controls: {
        left: panelLeft,
        top: panelTop + scoreHeight + rackHeight,
        width: panelWidth,
      },
      rack: {
        left: panelLeft,
        top: panelTop + scoreHeight,
        width: panelWidth,
      },
    };
  }

  const boardSize = Math.min(
    width - inset * 2,
    height - scoreHeight - controlsHeight
  );
  if (boardSize < 300) return null;

  const board = {
    left: (width - boardSize) / 2,
    top: scoreHeight,
    width: boardSize,
    height: boardSize,
  };

  return {
    board,
    score: {
      left: board.left,
      top: 0,
      width: boardSize,
    },
    controls: {
      left: board.left,
      top: board.top + boardSize,
      width: boardSize,
    },
  };
}
