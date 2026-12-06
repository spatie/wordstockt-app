import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { ThemePicker } from '../ThemePicker';
import { palettes } from '../../../config/theme';
import { useAppearanceStore } from '../../../stores/appearanceStore';

jest.unmock('zustand/middleware');

beforeEach(async () => {
  await AsyncStorage.clear();
  useAppearanceStore.setState({ appearance: 'navy', followSystem: false });
});

afterEach(() => {
  jest.restoreAllMocks();
});

it.each(['Paper', 'Basketball', 'Classic', 'Arcade'])(
  'selects and restores the %s theme',
  async (label) => {
    const view = await render(<ThemePicker />);
    const name = label.toLowerCase() as keyof typeof palettes;

    await fireEvent.press(view.getByRole('radio', { name: `${label} theme` }));

    expect(
      view.getByRole('radio', { name: `${label} theme` }).props
        .accessibilityState
    ).toMatchObject({
      checked: true,
    });
    expect(view.getByText('Appearance').props.style.color).toBe(
      palettes[name].textPrimary
    );

    let savedAppearance = '';
    await waitFor(async () => {
      savedAppearance =
        (await AsyncStorage.getItem('appearance-storage')) ?? '';
      expect(savedAppearance).toContain(name);
    });

    await act(async () => {
      useAppearanceStore.setState({ appearance: 'navy' });
      await AsyncStorage.setItem('appearance-storage', savedAppearance);
      await useAppearanceStore.persist.rehydrate();
    });
    expect(useAppearanceStore.getState().appearance).toBe(name);
  }
);

it('follows the system appearance until a theme is picked', async () => {
  jest
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    .spyOn(require('react-native'), 'useColorScheme')
    .mockReturnValue('light');
  const view = await render(<ThemePicker />);

  await fireEvent(view.getByRole('switch'), 'valueChange', true);

  expect(useAppearanceStore.getState().followSystem).toBe(true);
  // Light system appearance resolves to the Paper palette
  expect(view.getByText('Appearance').props.style.color).toBe(
    palettes.paper.textPrimary
  );

  await fireEvent.press(view.getByRole('radio', { name: 'Forest theme' }));

  expect(useAppearanceStore.getState().followSystem).toBe(false);
  expect(useAppearanceStore.getState().appearance).toBe('forest');
});
