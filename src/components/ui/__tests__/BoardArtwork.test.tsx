import React from 'react';
import { render } from '@testing-library/react-native';
import { BoardArtwork } from '../BoardArtwork';

it.each([
  'navy',
  'library',
  'arcade',
  'terracotta',
  'monochrome',
  'classic',
  'ember',
] as const)('preserves the undecorated %s board', async (appearance) => {
  const view = await render(<BoardArtwork appearance={appearance} />);
  expect(view.toJSON()).toBeNull();
});

it('keeps board artwork out of hit testing and accessibility', async () => {
  const view = await render(<BoardArtwork appearance="forest" />);

  expect(view.toJSON()).toMatchObject({
    props: {
      pointerEvents: 'none',
      accessibilityElementsHidden: true,
      importantForAccessibility: 'no-hide-descendants',
    },
  });
});
