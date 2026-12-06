import React, { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ScreenBackground } from '../ScreenBackground';

let mockInsets = { top: 24, bottom: 20, left: 0, right: 0 };
let mockRailEdge: 'leading' | 'trailing' | null = null;

jest.mock('expo-router', () => ({ useIsFocused: () => true }));
jest.mock('expo-status-bar', () => ({
  useVerticalBarEdgeIOS: () => mockRailEdge,
}));
jest.mock('expo-router/react-navigation', () => ({
  useHeaderHeight: () => 68,
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => mockInsets,
}));
jest.mock('../GlowingBackground', () => ({ GlowingBackground: () => null }));

function Draft() {
  const [tiles, setTiles] = useState(0);
  return (
    <Pressable onPress={() => setTiles(tiles + 1)}>
      <Text>{tiles} tiles</Text>
    </Pressable>
  );
}

it('keeps content clear of either rail without resetting a draft on resize', async () => {
  const view = await render(
    <ScreenBackground>
      <Draft />
    </ScreenBackground>
  );
  const content = () => screen.getByText(/tiles/).parent!.parent!;
  expect(content()).toHaveStyle({ paddingTop: 68 });
  await fireEvent.press(screen.getByText('0 tiles'));

  for (const edge of ['leading', 'trailing'] as const) {
    mockInsets = {
      top: 12,
      bottom: 16,
      left: edge === 'leading' ? 84 : 0,
      right: edge === 'trailing' ? 84 : 0,
    };
    await view.rerender(
      <ScreenBackground>
        <Draft />
      </ScreenBackground>
    );
    expect(content()).toHaveStyle({
      paddingTop: 68,
      paddingBottom: 16,
      paddingLeft: mockInsets.left,
      paddingRight: mockInsets.right,
    });
    expect(screen.getByText('1 tiles')).toBeOnTheScreen();
  }

  // The root provider can still report zero on a newly selected rail edge
  // during a fold. Native navigation must not cover the existing draft.
  mockInsets = { top: 12, bottom: 16, left: 0, right: 0 };
  for (const edge of ['leading', 'trailing'] as const) {
    mockRailEdge = edge;
    await view.rerender(
      <ScreenBackground>
        <Draft />
      </ScreenBackground>
    );
    expect(content()).toHaveStyle({
      paddingLeft: edge === 'leading' ? 84 : 0,
      paddingRight: edge === 'trailing' ? 84 : 0,
    });
    expect(screen.getByText('1 tiles')).toBeOnTheScreen();
  }

  mockRailEdge = null;
  mockInsets = { top: 24, bottom: 20, left: 0, right: 0 };
  await view.rerender(
    <ScreenBackground>
      <Draft />
    </ScreenBackground>
  );
  expect(content()).toHaveStyle({
    paddingTop: 68,
    paddingLeft: 0,
    paddingRight: 0,
  });
  expect(screen.getByText('1 tiles')).toBeOnTheScreen();
});
