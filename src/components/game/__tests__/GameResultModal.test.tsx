import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { GameResultModal } from '../GameResultModal';

const players = [
  { ulid: 'me', username: 'freek', score: 356 },
  { ulid: 'opponent', username: 'jessica', score: 342 },
];

afterEach(() => jest.restoreAllMocks());

it.each([
  ['won', 0, 'Beautifully played.'],
  ['won', 1, "You're on a roll."],
  ['won', 2, 'What a finish.'],
  ['won', 3, 'A well-earned win.'],
  ['won', 4, 'Take a bow.'],
  ['lost', 0, 'A game well played.'],
  ['lost', 1, 'Every game grows you.'],
  ['lost', 2, 'Not your night.'],
  ['lost', 3, 'A fresh start awaits.'],
  ['lost', 4, 'Turn the page.'],
] as const)(
  'presents %s variation %i with real scores and a working Continue',
  async (outcome, index, title) => {
    jest.spyOn(Math, 'random').mockReturnValue((index + 0.1) / 5);
    const onDismiss = jest.fn();
    const view = await render(
      <GameResultModal
        visible
        outcome={outcome}
        players={players}
        currentUserUlid="me"
        onDismiss={onDismiss}
      />
    );
    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.getByText('356')).toBeTruthy();
    expect(screen.getByText('342')).toBeTruthy();
    expect(
      screen.getByLabelText(outcome === 'won' ? 'You won' : 'You lost')
    ).toBeTruthy();
    jest.mocked(Math.random).mockReturnValue((((index + 1) % 5) + 0.1) / 5);
    await view.rerender(
      <GameResultModal
        visible
        outcome={outcome}
        players={players}
        currentUserUlid="me"
        onDismiss={onDismiss}
      />
    );
    expect(screen.getByText(title)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  }
);

it('does not describe a tied game as a loss and includes every player', async () => {
  await render(
    <GameResultModal
      visible
      outcome="draw"
      players={[...players, { ulid: 'third', username: 'marvin', score: 356 }]}
      currentUserUlid="me"
      onDismiss={jest.fn()}
    />
  );
  expect(screen.getByLabelText('Draw')).toBeTruthy();
  expect(screen.getByText('Perfectly matched.')).toBeTruthy();
  expect(screen.getByText('marvin')).toBeTruthy();
  expect(screen.queryByLabelText('You lost')).toBeNull();
});
