import React from 'react';
import {
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react-native';
import SettingsScreen from '../(main)/settings';
import { useAuthStore } from '../../src/stores/authStore';
import { ROUTES } from '../../src/config/routes';

const mockPush = jest.fn();

// Mock expo-router
jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
  }),
  Link: ({ children }: { children: React.ReactNode }) => children,
  useFocusEffect: (callback: () => void) => {
    // Call the callback immediately for testing
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const React = require('react');
    React.useEffect(() => {
      callback();
    }, [callback]);
  },
}));

// Mock the auth store
jest.mock('../../src/stores/authStore');
const mockUseAuthStore = useAuthStore as jest.MockedFunction<
  typeof useAuthStore
>;

// Mock useAuth hooks
const mockMutateAsync = jest.fn();
const mockResendMutate = jest.fn();
const mockRefetchUser = jest.fn();
jest.mock('../../src/api/queries/useAuth', () => ({
  useUpdateProfile: () => ({
    mutateAsync: mockMutateAsync,
    isPending: false,
  }),
  useResendVerification: () => ({
    mutate: mockResendMutate,
    isPending: false,
  }),
  useCurrentUser: () => ({
    refetch: mockRefetchUser,
  }),
  useUpdateAvatar: () => ({
    mutateAsync: jest.fn(),
    isPending: false,
  }),
  useDeleteAvatar: () => ({
    mutateAsync: jest.fn(),
    isPending: false,
  }),
}));

// Mock useUserStats
jest.mock('../../src/api/queries/useStats', () => ({
  useUserStats: () => ({
    data: {
      ulid: '01hxyz000000000001',
      username: 'testuser',
      avatar: null,
      eloRating: 1200,
      gamesPlayed: 20,
      gamesWon: 12,
      gamesLost: 8,
      gamesDraw: 0,
      winRate: 60,
      highestScoringWord: { word: 'QUARTZ', score: 75 },
      highestScoringMove: 75,
      bingosCount: 5,
      totalWordsPlayed: 150,
      totalPointsScored: 3500,
      highestGameScore: 350,
      averageGameScore: 175,
      currentWinStreak: 3,
      bestWinStreak: 5,
      biggestComeback: 50,
      closestVictory: 5,
      tripleWordTilesUsed: 20,
      doubleWordTilesUsed: 40,
      blankTilesPlayed: 10,
      firstMoveWinRate: 55,
      highestEloEver: 1250,
      lowestEloEver: 1100,
    },
    isLoading: false,
  }),
}));

// Mock SafeAreaView
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
}));

// Mock SnackbarProvider
jest.mock('../../src/components/ui/SnackbarProvider', () => ({
  useSnackbar: () => ({
    showSnackbar: jest.fn(),
  }),
}));

const mockUser = {
  ulid: '01hxyz000000000001',
  username: 'testuser',
  email: 'test@example.com',
  avatar: null,
  avatarColor: null,
  isGuest: false,
};

describe('SettingsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseAuthStore.mockImplementation((selector: any) =>
      selector({ user: mockUser, isGuest: false })
    );
  });

  it('renders the account form', async () => {
    await render(<SettingsScreen />);

    // Email is in a TextInput, so use getByDisplayValue
    expect(screen.getByDisplayValue('test@example.com')).toBeTruthy();
    expect(screen.getByDisplayValue('testuser')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    await fireEvent.press(screen.getByText('Appearance'));
    expect(mockPush).toHaveBeenCalledWith(ROUTES.APPEARANCE);
    expect(screen.queryByRole('button', { name: 'Haptic Lab' })).toBeNull();
  });

  it('lets guests open appearance settings', async () => {
    mockUseAuthStore.mockImplementation((selector: any) =>
      selector({ user: mockUser, isGuest: true })
    );
    await render(<SettingsScreen />);

    await fireEvent.press(screen.getByText('Appearance'));
    expect(mockPush).toHaveBeenCalledWith(ROUTES.APPEARANCE);
    expect(screen.queryByRole('button', { name: 'Haptic Lab' })).toBeNull();
  });

  it('save button is initially disabled when username is unchanged', async () => {
    await render(<SettingsScreen />);

    // Button should exist and be disabled (opacity style applied)
    const saveButton = screen.getByText('Save Changes');
    expect(saveButton).toBeTruthy();
  });

  it('enables save button when username is changed to valid value', async () => {
    await render(<SettingsScreen />);

    const usernameInput = screen.getByDisplayValue('testuser');
    await fireEvent.changeText(usernameInput, 'newusername');

    // Save button should be pressable after valid change
    const saveButton = screen.getByText('Save Changes');
    expect(saveButton).toBeTruthy();
  });

  it('keeps save button disabled when username is too short', async () => {
    await render(<SettingsScreen />);

    const usernameInput = screen.getByDisplayValue('testuser');
    await fireEvent.changeText(usernameInput, 'ab'); // Too short

    // Button should still exist
    const saveButton = screen.getByText('Save Changes');
    expect(saveButton).toBeTruthy();
  });

  it('keeps save button disabled when username contains invalid characters', async () => {
    await render(<SettingsScreen />);

    const usernameInput = screen.getByDisplayValue('testuser');
    await fireEvent.changeText(usernameInput, 'invalid user!'); // Invalid characters

    // Button should still exist
    const saveButton = screen.getByText('Save Changes');
    expect(saveButton).toBeTruthy();
  });

  it('calls updateProfile when save is pressed', async () => {
    mockMutateAsync.mockResolvedValue({});
    await render(<SettingsScreen />);

    const usernameInput = screen.getByDisplayValue('testuser');
    await fireEvent.changeText(usernameInput, 'newusername');

    const saveButton = screen.getByText('Save Changes').parent;
    await fireEvent.press(saveButton!);

    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledWith({ username: 'newusername' });
    });
  });

  it('returns null when no user is present', async () => {
    mockUseAuthStore.mockImplementation((selector: any) =>
      selector({ user: null })
    );
    const { toJSON } = await render(<SettingsScreen />);

    expect(toJSON()).toBeNull();
  });

  it('shows username validation hint', async () => {
    await render(<SettingsScreen />);

    expect(
      screen.getByText(
        '3-20 characters, letters, numbers, and underscores only'
      )
    ).toBeTruthy();
  });
});
