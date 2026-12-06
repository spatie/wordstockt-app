import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { Tile, ScaledTile } from '../Tile';

it('keeps letters and points proportional to the tile, including double-digit values', async () => {
  const view = await render(<Tile letter="Q" points={10} />);

  expect(screen.getByText('Q').props.allowFontScaling).toBe(false);
  expect(screen.getByText('10').props.allowFontScaling).toBe(false);
  expect(screen.getByLabelText('Q, 10 points')).toBeTruthy();

  await view.rerender(<ScaledTile letter="W" points={4} displaySize={24} />);
  expect(screen.getByText('W').props.allowFontScaling).toBe(false);
  expect(screen.getByText('4').props.allowFontScaling).toBe(false);
  expect(screen.getByLabelText('W, 4 points')).toBeTruthy();
});

it('identifies an unassigned or assigned blank tile for VoiceOver', async () => {
  const view = await render(<Tile letter="*" points={0} isBlank />);
  expect(screen.getByLabelText('Blank tile')).toBeTruthy();

  await view.rerender(<Tile letter="Z" points={0} isBlank />);
  expect(screen.getByLabelText('Blank tile, Z, 0 points')).toBeTruthy();
});
