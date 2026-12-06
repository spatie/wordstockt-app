/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { Alert, Dimensions } from 'react-native';
import { ScoreBar } from '../ScoreBar';
import type { Game, Player } from '../../../types';

// Mock react-native-paper
jest.mock('react-native-paper', () => ({
  Text: (props: React.ComponentProps<typeof import('react-native').Text>) => {
    const { Text } = require('react-native');
    return <Text {...props} />;
  },
  MD3DarkTheme: {
    colors: {
      primary: '#4A90D9',
      secondary: '#3D5A80',
      error: '#E91E63',
      background: '#0D1B2A',
      surface: '#1B2838',
      onPrimary: '#FFFFFF',
      onSecondary: '#FFFFFF',
      onBackground: '#FFFFFF',
      onSurface: '#FFFFFF',
    },
  },
}));

// Mock vector icons (no native font loading in the test environment).
jest.mock('@expo/vector-icons', () => ({
  MaterialCommunityIcons: ({ name }: { name: string }) => {
    const { Text } = require('react-native');
    return <Text>{`icon:${name}`}</Text>;
  },
}));

// Mock the start-game mutation so ScoreBar can render without a query client.
const mockStartGame = jest.fn();
jest.mock('../../../api/queries/useGames', () => ({
  useStartGame: () => ({ mutate: mockStartGame, isPending: false }),
}));

const makePlayer = (overrides: Partial<Player> = {}): Player => ({
  ulid: 'player-ulid',
  username: 'Player',
  avatar: null,
  avatarColor: null,
  score: 0,
  rackCount: 7,
  isCurrentTurn: false,
  turnOrder: 1,
  hasLeft: false,
  ...overrides,
});

const createMockGame = (overrides: Partial<Game> = {}): Game => ({
  ulid: '01hxyz000000000game0001',
  creatorUlid: '01hxyz000000000player01',
  canInvite: true,
  language: 'en',
  status: 'active',
  maxPlayers: 2,
  board: [],
  boardTemplate: [],
  players: [
    makePlayer({
      ulid: '01hxyz000000000player01',
      username: 'player1',
      score: 10,
      isCurrentTurn: true,
      turnOrder: 1,
    }),
    makePlayer({
      ulid: '01hxyz00000000opponent',
      username: 'opponent',
      score: 20,
      isCurrentTurn: false,
      turnOrder: 2,
    }),
  ],
  myRack: [],
  tilesRemaining: 80,
  currentTurnUserUlid: '01hxyz000000000player01',
  winnerUlid: null,
  isLastMove: false,
  lastMove: null,
  turnExpiresAt: null,
  pendingInvitation: null,
  pendingInvitations: [],
  isPublic: false,
  canJoin: false,
  ...overrides,
});

beforeEach(() => {
  mockStartGame.mockClear();
});

describe('ScoreBar', () => {
  it('shows complete scalable scores instead of clipped digit strips at accessibility sizes', async () => {
    const window = Dimensions.get('window');
    Dimensions.set({ window: { ...window, fontScale: 3.571 } });
    try {
      const game = createMockGame({
        players: [
          makePlayer({ score: 156 }),
          makePlayer({ ulid: 'opponent', score: 142 }),
        ],
        tilesRemaining: 12,
      });
      await render(<ScoreBar game={game} currentUserUlid="player-ulid" />);
      expect(screen.getByText('156')).toBeTruthy();
      expect(screen.getByText('142')).toBeTruthy();
      expect(screen.getByText('12')).toBeTruthy();
      for (const text of ['156', '142', '12', 'You', 'in bag']) {
        expect(screen.getByText(text).props.maxFontSizeMultiplier).toBe(2);
      }
    } finally {
      await act(() => Dimensions.set({ window }));
    }
  });

  it('renders a chip for each player with "You" for self', async () => {
    const game = createMockGame();
    await render(
      <ScoreBar game={game} currentUserUlid="01hxyz000000000player01" />
    );

    expect(screen.getByText('opponent')).toBeTruthy();
    expect(screen.getByText('You')).toBeTruthy();
  });

  it('renders three chips for a 3-player game', async () => {
    const game = createMockGame({
      maxPlayers: 3,
      players: [
        makePlayer({
          ulid: '01hxyz000000000player01',
          username: 'player1',
          score: 10,
          isCurrentTurn: true,
          turnOrder: 1,
        }),
        makePlayer({
          ulid: 'p2',
          username: 'Jess',
          score: 20,
          turnOrder: 2,
        }),
        makePlayer({
          ulid: 'p3',
          username: 'Tom',
          score: 5,
          turnOrder: 3,
        }),
      ],
    });
    await render(
      <ScoreBar game={game} currentUserUlid="01hxyz000000000player01" />
    );

    expect(screen.getByText('You')).toBeTruthy();
    expect(screen.getByText('Jess')).toBeTruthy();
    expect(screen.getByText('Tom')).toBeTruthy();
  });

  it('shows a LEFT tag for a player who has left', async () => {
    const game = createMockGame({
      maxPlayers: 3,
      players: [
        makePlayer({
          ulid: '01hxyz000000000player01',
          username: 'player1',
          score: 10,
          isCurrentTurn: true,
          turnOrder: 1,
        }),
        makePlayer({
          ulid: 'p2',
          username: 'Jess',
          score: 20,
          turnOrder: 2,
        }),
        makePlayer({
          ulid: 'p3',
          username: 'Tom',
          score: 5,
          // A left player must never be highlighted even if flagged current.
          isCurrentTurn: true,
          hasLeft: true,
          leftReason: 'removed',
          turnOrder: 3,
        }),
      ],
    });
    await render(
      <ScoreBar game={game} currentUserUlid="01hxyz000000000player01" />
    );

    expect(screen.getByText('LEFT')).toBeTruthy();
    expect(screen.getByText('Tom')).toBeTruthy();
  });

  it('renders tiles in bag for an active game', async () => {
    const game = createMockGame({ tilesRemaining: 50 });
    await render(
      <ScoreBar game={game} currentUserUlid="01hxyz000000000player01" />
    );

    expect(screen.getByText('in bag')).toBeTruthy();
  });

  it('shows an invite seat when a pending game has an open seat', async () => {
    const game = createMockGame({
      status: 'pending',
      players: [
        makePlayer({
          ulid: '01hxyz000000000player01',
          username: 'player1',
          score: 0,
          isCurrentTurn: true,
          turnOrder: 1,
        }),
      ],
    });
    const onInvite = jest.fn();

    await render(
      <ScoreBar
        game={game}
        currentUserUlid="01hxyz000000000player01"
        onInvite={onInvite}
      />
    );

    expect(screen.getByText('Invite')).toBeTruthy();
    await fireEvent(screen.getByText('+'), 'pressOut');
    expect(onInvite).toHaveBeenCalledTimes(1);
  });

  it('shows a noninteractive open seat to a public game spectator', async () => {
    const onInvite = jest.fn();
    const game = createMockGame({
      status: 'pending',
      isPublic: true,
      canJoin: true,
      creatorUlid: 'creator-ulid',
      canInvite: false,
      players: [
        makePlayer({
          ulid: 'creator-ulid',
          username: 'Creator',
          turnOrder: 1,
        }),
      ],
    });

    await render(
      <ScoreBar
        game={game}
        currentUserUlid="spectator-ulid"
        onInvite={onInvite}
      />
    );

    expect(screen.getByText('Open seat')).toBeTruthy();
    expect(screen.queryByText('Invite')).toBeNull();
    await fireEvent(screen.getByText('·'), 'pressOut');
    expect(onInvite).not.toHaveBeenCalled();
  });

  it('shows a PENDING tag for an invited but unjoined seat', async () => {
    const game = createMockGame({
      status: 'pending',
      maxPlayers: 2,
      players: [
        makePlayer({
          ulid: '01hxyz000000000player01',
          username: 'player1',
          score: 0,
          isCurrentTurn: true,
          turnOrder: 1,
        }),
      ],
      pendingInvitations: [
        {
          ulid: 'inv-1',
          invitee: {
            ulid: 'invitee-1',
            username: 'Invitee',
            avatar: null,
            avatarColor: null,
          },
        },
      ],
    });

    await render(
      <ScoreBar game={game} currentUserUlid="01hxyz000000000player01" />
    );

    expect(screen.getByText('PENDING')).toBeTruthy();
    expect(screen.getByText('Invitee')).toBeTruthy();
  });

  it('shows a pending seat for every outstanding invitation', async () => {
    const game = createMockGame({
      status: 'pending',
      maxPlayers: 4,
      players: [
        makePlayer({
          ulid: '01hxyz000000000player01',
          username: 'creator',
          score: 0,
          isCurrentTurn: true,
          turnOrder: 1,
        }),
      ],
      pendingInvitations: [
        {
          ulid: 'inv-marvin',
          invitee: {
            ulid: 'invitee-marvin',
            username: 'marvin',
            avatar: null,
            avatarColor: null,
          },
        },
        {
          ulid: 'inv-jessica',
          invitee: {
            ulid: 'invitee-jessica',
            username: 'jessica',
            avatar: null,
            avatarColor: null,
          },
        },
      ],
    });

    await render(
      <ScoreBar
        game={game}
        currentUserUlid="01hxyz000000000player01"
        onInvite={jest.fn()}
      />
    );

    // Both invitees appear as pending seats, plus one remaining open invite seat.
    expect(screen.getByText('marvin')).toBeTruthy();
    expect(screen.getByText('jessica')).toBeTruthy();
    expect(screen.getAllByText('PENDING')).toHaveLength(2);
    expect(screen.getByText('Invite')).toBeTruthy();
  });

  it('does not show invite seats when the game is active', async () => {
    const game = createMockGame({
      status: 'active',
      maxPlayers: 2,
      players: [
        makePlayer({
          ulid: '01hxyz000000000player01',
          username: 'player1',
          score: 0,
          isCurrentTurn: true,
          turnOrder: 1,
        }),
      ],
    });

    await render(
      <ScoreBar game={game} currentUserUlid="01hxyz000000000player01" />
    );

    expect(screen.queryByText('Invite')).toBeNull();
  });

  it('shows a confirmable start button labelled with the accepted player count', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

    const game = createMockGame({
      status: 'pending',
      maxPlayers: 3,
      players: [
        makePlayer({
          ulid: '01hxyz000000000player01',
          username: 'player1',
          score: 0,
          isCurrentTurn: true,
          turnOrder: 1,
        }),
        makePlayer({
          ulid: 'p2',
          username: 'Jess',
          score: 0,
          turnOrder: 2,
        }),
      ],
    });

    await render(
      <ScoreBar game={game} currentUserUlid="01hxyz000000000player01" />
    );

    const startButton = screen.getByText('Start with 2 players');
    expect(startButton).toBeTruthy();

    await fireEvent.press(startButton);

    // The press opens a confirmation; nothing happens until the user confirms.
    expect(mockStartGame).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledTimes(1);

    const confirmButton = alertSpy.mock.calls[0]?.[2]?.find(
      (button) => button.text === 'Start'
    );
    confirmButton?.onPress?.();

    expect(mockStartGame).toHaveBeenCalledWith(game.ulid);

    alertSpy.mockRestore();
  });

  it('does not show the start button for a non-creator', async () => {
    const game = createMockGame({
      status: 'pending',
      maxPlayers: 3,
      creatorUlid: 'creator-ulid',
      canInvite: false,
      players: [
        makePlayer({
          ulid: 'creator-ulid',
          username: 'Creator',
          score: 0,
          isCurrentTurn: true,
          turnOrder: 1,
        }),
        makePlayer({
          ulid: '01hxyz000000000player01',
          username: 'player1',
          score: 0,
          turnOrder: 2,
        }),
      ],
    });

    const onInvite = jest.fn();
    await render(
      <ScoreBar
        game={game}
        currentUserUlid="01hxyz000000000player01"
        onInvite={onInvite}
      />
    );

    expect(screen.queryByText(/^Start with/)).toBeNull();
    expect(screen.getByText('Open seat')).toBeTruthy();
    expect(screen.queryByText('Invite')).toBeNull();
  });

  it('shows Won chip when game is finished and current user won', async () => {
    const game = createMockGame({
      status: 'finished',
      winnerUlid: '01hxyz000000000player01',
    });

    await render(
      <ScoreBar game={game} currentUserUlid="01hxyz000000000player01" />
    );

    expect(screen.getByText('Won')).toBeTruthy();
  });

  it('shows Lost chip when game is finished and current user lost', async () => {
    const game = createMockGame({
      status: 'finished',
      winnerUlid: '01hxyz00000000opponent',
    });

    await render(
      <ScoreBar game={game} currentUserUlid="01hxyz000000000player01" />
    );

    expect(screen.getByText('Lost')).toBeTruthy();
  });
});
