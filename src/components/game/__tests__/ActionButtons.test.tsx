import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { AppState, Dimensions } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from 'expo-router';
import { ActionButtons } from '../ActionButtons';
import { holdHaptics } from '../../../../modules/hold-haptics';
import {
  APPEARANCE_NAMES,
  useAppearanceStore,
} from '../../../stores/appearanceStore';

jest.mock('../../../../modules/hold-haptics', () => ({
  ...jest.requireActual('../../../../modules/hold-haptics'),
  holdHaptics: {
    start: jest.fn(async () => true),
    complete: jest.fn(async () => {}),
    stop: jest.fn(async () => {}),
  },
}));

jest.mock('expo-haptics', () => ({
  ...jest.requireActual('expo-haptics'),
  selectionAsync: jest.fn().mockResolvedValue(undefined),
  impactAsync: jest.fn().mockResolvedValue(undefined),
  notificationAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('expo-router', () => ({
  useFocusEffect: jest.fn((callback: () => void) => {
    const React = jest.requireActual<typeof import('react')>('react');
    React.useEffect(callback, [callback]);
  }),
}));

describe('ActionButtons', () => {
  const window = Dimensions.get('window');

  afterEach(async () => {
    await act(() => Dimensions.set({ window }));
  });

  const defaultProps = {
    onRecall: jest.fn(),
    onPass: jest.fn(),
    onPlay: jest.fn(),
    onPlayImmediately: jest.fn().mockResolvedValue(undefined),
    onMix: jest.fn(),
    onSwap: jest.fn(),
    onResign: jest.fn(),
    onDictionary: jest.fn(),
    canPlay: true,
    isLoading: false,
    disabled: false,
    isMyTurn: true,
    pendingScore: 0,
    hasPendingTiles: false,
  };

  const chooseFromMore = async (event: string) => {
    await fireEvent(screen.getByTestId('more-actions'), 'pressAction', {
      nativeEvent: { event },
    });
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    await act(() => Dimensions.set({ window: { ...window, fontScale: 1 } }));
    useAppearanceStore.setState({ appearance: 'navy', followSystem: false });
  });

  it.each(APPEARANCE_NAMES)(
    'keeps Play accessible and prevents invalid or duplicate submissions in %s',
    async (appearance) => {
      useAppearanceStore.setState({ appearance });
      const view = await render(
        <ActionButtons {...defaultProps} pendingScore={17} />
      );
      await fireEvent.press(screen.getByRole('button', { name: 'Play' }));
      expect(defaultProps.onPlay).toHaveBeenCalledTimes(1);
      expect(screen.getByText('17')).toBeTruthy();

      for (const state of [
        { canPlay: false },
        { disabled: true },
        { isLoading: true },
      ]) {
        await view.rerender(<ActionButtons {...defaultProps} {...state} />);
        const play = screen.getByRole('button', { name: 'Play' });
        expect(play.props.accessibilityState.disabled).toBe(true);
        await fireEvent.press(play);
        expect(defaultProps.onPlay).toHaveBeenCalledTimes(1);
      }
      expect(
        screen.getByRole('button', { name: 'Play' }).props.accessibilityState
          .busy
      ).toBe(true);
      expect(screen.queryByText('PLAY')).toBeNull();
    }
  );

  it('shows Shuffle, Swap, More and Play', async () => {
    await render(<ActionButtons {...defaultProps} />);

    expect(screen.getByText('Shuffle')).toBeTruthy();
    expect(screen.getByText('Swap')).toBeTruthy();
    expect(screen.getByText('More')).toBeTruthy();
    expect(screen.getByText('PLAY')).toBeTruthy();
  });

  it('keeps secondary actions available in a roomy menu at accessibility text sizes', async () => {
    Dimensions.set({ window: { ...window, fontScale: 3.571 } });
    const view = await render(<ActionButtons {...defaultProps} />);

    expect(screen.getByText('Actions')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
    expect(screen.getByText('Actions').props.maxFontSizeMultiplier).toBe(2);
    expect(screen.getByText('PLAY').props.maxFontSizeMultiplier).toBe(2);
    await chooseFromMore('shuffle');
    await chooseFromMore('swap');
    expect(defaultProps.onMix).toHaveBeenCalledTimes(1);
    expect(defaultProps.onSwap).toHaveBeenCalledTimes(1);

    await view.rerender(<ActionButtons {...defaultProps} hasPendingTiles />);
    await chooseFromMore('recall');
    expect(defaultProps.onRecall).toHaveBeenCalledTimes(1);
  });

  it('shows Recall instead of Shuffle once tiles are placed', async () => {
    await render(<ActionButtons {...defaultProps} hasPendingTiles={true} />);

    expect(screen.queryByText('Shuffle')).toBeNull();
    await fireEvent.press(screen.getByText('Recall'));

    expect(defaultProps.onRecall).toHaveBeenCalled();
  });

  it('calls onMix when Shuffle is pressed', async () => {
    await render(<ActionButtons {...defaultProps} />);

    await fireEvent.press(screen.getByText('Shuffle'));

    expect(defaultProps.onMix).toHaveBeenCalled();
  });

  it('calls onSwap when Swap is pressed', async () => {
    await render(<ActionButtons {...defaultProps} />);

    await fireEvent.press(screen.getByText('Swap'));

    expect(defaultProps.onSwap).toHaveBeenCalled();
  });

  it('passes, opens the dictionary and resigns from the More menu', async () => {
    await render(<ActionButtons {...defaultProps} />);

    await chooseFromMore('pass');
    await chooseFromMore('dictionary');
    await chooseFromMore('resign');

    expect(defaultProps.onPass).toHaveBeenCalled();
    expect(defaultProps.onDictionary).toHaveBeenCalled();
    expect(defaultProps.onResign).toHaveBeenCalled();
  });

  it('disables Pass in the More menu when it is not my turn', async () => {
    await render(<ActionButtons {...defaultProps} isMyTurn={false} />);

    const passAction = screen
      .getByTestId('more-actions')
      .props.actions.find((action: { id: string }) => action.id === 'pass');

    expect(passAction.attributes.disabled).toBe(true);
  });

  it('calls onPlay when Play button is pressed', async () => {
    await render(<ActionButtons {...defaultProps} />);

    await fireEvent.press(screen.getByText('PLAY'));

    expect(defaultProps.onPlay).toHaveBeenCalled();
  });

  it('disables buttons when disabled prop is true', async () => {
    await render(<ActionButtons {...defaultProps} disabled={true} />);

    await fireEvent.press(screen.getByText('Shuffle'));
    await fireEvent.press(screen.getByText('PLAY'));

    expect(defaultProps.onMix).not.toHaveBeenCalled();
    expect(defaultProps.onPlay).not.toHaveBeenCalled();
  });

  it('disables Play button when canPlay is false', async () => {
    await render(<ActionButtons {...defaultProps} canPlay={false} />);

    await fireEvent.press(screen.getByText('PLAY'));

    expect(defaultProps.onPlay).not.toHaveBeenCalled();
  });

  it('disables Swap when not my turn', async () => {
    await render(<ActionButtons {...defaultProps} isMyTurn={false} />);

    await fireEvent.press(screen.getByText('Swap'));

    expect(defaultProps.onSwap).not.toHaveBeenCalled();
  });

  it('disables Swap when no handler is available', async () => {
    const { onSwap: _onSwap, ...props } = defaultProps;
    await render(<ActionButtons {...props} />);

    expect(
      screen.getByRole('button', { name: 'Swap' }).props.accessibilityState
        ?.disabled
    ).toBe(true);
  });

  it('shows loading indicator when isLoading is true', async () => {
    await render(<ActionButtons {...defaultProps} isLoading={true} />);

    // Play text should not be visible when loading
    expect(screen.queryByText('PLAY')).toBeNull();
  });

  it('shows pending score badge when pendingScore > 0', async () => {
    await render(<ActionButtons {...defaultProps} pendingScore={25} />);

    expect(screen.getByText('25')).toBeTruthy();
  });

  it('does not show score badge when pendingScore is 0', async () => {
    await render(<ActionButtons {...defaultProps} pendingScore={0} />);

    expect(screen.queryByText('0')).toBeNull();
  });

  it('Shuffle remains enabled when not my turn', async () => {
    await render(<ActionButtons {...defaultProps} isMyTurn={false} />);

    await fireEvent.press(screen.getByText('Shuffle'));

    expect(defaultProps.onMix).toHaveBeenCalled();
  });

  describe('hold to play', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const holdFor = async (duration: number) => {
      const play = screen.getByRole('button', { name: 'Play' });
      await fireEvent(play, 'touchStart');
      await fireEvent(play, 'pressIn');
      await act(() => jest.advanceTimersByTime(500));
      await fireEvent(play, 'longPress');
      await act(() => jest.advanceTimersByTime(duration));
    };
    const release = async () => {
      const play = screen.getByRole('button', { name: 'Play' });
      await fireEvent(play, 'pressOut');
      await fireEvent.press(play);
    };

    it.each([100, 450, 499])(
      'confirms a %ims tap without charging before long-press recognition',
      async (duration) => {
        await render(<ActionButtons {...defaultProps} />);
        const play = screen.getByRole('button', { name: 'Play' });
        await fireEvent(play, 'touchStart');
        await fireEvent(play, 'pressIn');
        await act(() => jest.advanceTimersByTime(duration));
        expect(holdHaptics?.start).not.toHaveBeenCalled();
        await release();
        await act(() => jest.advanceTimersByTime(2500));
        expect(defaultProps.onPlay).toHaveBeenCalledTimes(1);
        expect(defaultProps.onPlayImmediately).not.toHaveBeenCalled();
        expect(Haptics.selectionAsync).not.toHaveBeenCalled();
        expect(Haptics.impactAsync).not.toHaveBeenCalled();
      }
    );

    it('uses the selected native rhythm only after recognition, completing at 2000ms without announcing server success', async () => {
      const onPlayImmediately = jest.fn(() => new Promise<void>(() => {}));
      await render(
        <ActionButtons
          {...defaultProps}
          onPlayImmediately={onPlayImmediately}
        />
      );
      await holdFor(1999);
      expect(holdHaptics?.start).toHaveBeenCalledWith({
        durationMs: 2000,
        rampStart: 0.65,
        firstIntervalMs: 200,
        lastIntervalMs: 20,
        pulseStart: 0.45,
        pulseEnd: 1,
        rampFrom: 0.5,
        rampTo: 1,
        sharpnessFrom: 0.25,
        sharpnessTo: 1,
        snap: 1,
      });
      expect(holdHaptics?.complete).not.toHaveBeenCalled();
      expect(onPlayImmediately).not.toHaveBeenCalled();
      await act(() => jest.advanceTimersByTime(1));
      expect(holdHaptics?.complete).toHaveBeenCalledTimes(1);
      expect(onPlayImmediately).toHaveBeenCalledTimes(1);
      await release();
      await holdFor(3000);
      expect(holdHaptics?.start).toHaveBeenCalledTimes(1);
      expect(Haptics.selectionAsync).not.toHaveBeenCalled();
      expect(Haptics.impactAsync).not.toHaveBeenCalled();
      expect(Haptics.notificationAsync).not.toHaveBeenCalled();
    });

    it.each([0, 300, 1999])(
      'cancels a deliberate hold released at %ims without opening confirmation',
      async (duration) => {
        await render(<ActionButtons {...defaultProps} />);
        await holdFor(duration);
        await release();
        await act(() => jest.advanceTimersByTime(2500));
        expect(defaultProps.onPlay).not.toHaveBeenCalled();
        expect(defaultProps.onPlayImmediately).not.toHaveBeenCalled();
        expect(holdHaptics?.complete).not.toHaveBeenCalled();
      }
    );

    it('submits once at the threshold and never confirms on release or while busy', async () => {
      const onPlayImmediately = jest.fn(() => new Promise<void>(() => {}));
      await render(
        <ActionButtons
          {...defaultProps}
          onPlayImmediately={onPlayImmediately}
        />
      );
      await holdFor(2000);
      expect(onPlayImmediately).toHaveBeenCalledTimes(1);
      await release();
      await holdFor(2200);
      await release();
      expect(onPlayImmediately).toHaveBeenCalledTimes(1);
      expect(defaultProps.onPlay).not.toHaveBeenCalled();
    });

    it.each([
      { disabled: true },
      { isLoading: true },
      { canPlay: false },
      { isMyTurn: false },
    ])('cancels when eligibility changes to %j', async (state) => {
      const view = await render(<ActionButtons {...defaultProps} />);
      await holdFor(600);
      await view.rerender(<ActionButtons {...defaultProps} {...state} />);
      await act(() => jest.advanceTimersByTime(2500));
      expect(defaultProps.onPlayImmediately).not.toHaveBeenCalled();
      await holdFor(2500);
      expect(holdHaptics?.start).toHaveBeenCalledTimes(1);
      expect(holdHaptics?.complete).not.toHaveBeenCalled();
    });

    it('cancels on gesture termination and unmount', async () => {
      const view = await render(<ActionButtons {...defaultProps} />);
      await holdFor(600);
      await fireEvent(
        screen.getByRole('button', { name: 'Play' }),
        'touchCancel'
      );
      await release();
      await act(() => jest.advanceTimersByTime(2500));
      expect(defaultProps.onPlay).not.toHaveBeenCalled();
      expect(defaultProps.onPlayImmediately).not.toHaveBeenCalled();
      expect(holdHaptics?.complete).not.toHaveBeenCalled();
      await holdFor(600);
      await view.unmount();
      await act(() => jest.advanceTimersByTime(2500));
      expect(defaultProps.onPlayImmediately).not.toHaveBeenCalled();
      expect(holdHaptics?.complete).not.toHaveBeenCalled();
    });

    it('cancels if the pending move changes and keeps VoiceOver activation on the confirmation path', async () => {
      const view = await render(
        <ActionButtons {...defaultProps} draftKey="first" />
      );
      await holdFor(600);
      await view.rerender(
        <ActionButtons {...defaultProps} draftKey="second" />
      );
      await act(() => jest.advanceTimersByTime(2500));
      expect(defaultProps.onPlayImmediately).not.toHaveBeenCalled();
      await fireEvent(
        screen.getByRole('button', { name: 'Play' }),
        'accessibilityTap'
      );
      expect(defaultProps.onPlay).toHaveBeenCalledTimes(1);
      expect(holdHaptics?.complete).not.toHaveBeenCalled();
    });

    it('stops hold feedback when navigation blurs the game', async () => {
      await render(<ActionButtons {...defaultProps} />);
      await holdFor(600);
      await act(() => {
        const onBlur = jest.mocked(useFocusEffect).mock.calls[0]![0]();
        if (typeof onBlur === 'function') onBlur();
      });
      await act(() => jest.advanceTimersByTime(2500));
      expect(holdHaptics?.complete).not.toHaveBeenCalled();
      expect(defaultProps.onPlayImmediately).not.toHaveBeenCalled();
    });

    it('cancels a hold when the app leaves the foreground', async () => {
      const subscribe = jest.mocked(AppState.addEventListener).mockClear();
      await render(<ActionButtons {...defaultProps} />);
      await holdFor(600);
      const onChange = subscribe.mock.calls.find(
        ([event]) => event === 'change'
      )![1];
      await act(() => onChange('background'));
      await act(() => jest.advanceTimersByTime(2500));
      expect(defaultProps.onPlayImmediately).not.toHaveBeenCalled();
      expect(holdHaptics?.complete).not.toHaveBeenCalled();
    });

    it('ignores stale native start results after cancellation and a new gesture', async () => {
      let finishStart!: (supported: boolean) => void;
      jest.mocked(holdHaptics!.start).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishStart = resolve;
          })
      );
      await render(<ActionButtons {...defaultProps} />);
      await holdFor(1999);
      await release();
      await holdFor(500);
      await act(() => finishStart(true));
      await act(() => jest.advanceTimersByTime(1499));
      expect(defaultProps.onPlayImmediately).not.toHaveBeenCalled();
      await act(() => jest.advanceTimersByTime(1));
      expect(defaultProps.onPlayImmediately).toHaveBeenCalledTimes(1);
      expect(holdHaptics?.complete).toHaveBeenCalledTimes(1);
    });

    it.each([false, new Error('Haptics unavailable')])(
      'still plays visually when native feedback is unavailable: %s',
      async (result) => {
        const start = jest.mocked(holdHaptics!.start);
        if (result instanceof Error) start.mockRejectedValueOnce(result);
        else start.mockResolvedValueOnce(result);
        await render(<ActionButtons {...defaultProps} />);
        await holdFor(2000);
        await release();
        expect(defaultProps.onPlayImmediately).toHaveBeenCalledTimes(1);
        expect(defaultProps.onPlay).not.toHaveBeenCalled();
      }
    );

    it('does not turn a cancelled charge into a tap when the finger re-enters', async () => {
      await render(<ActionButtons {...defaultProps} />);
      await holdFor(800);
      const play = screen.getByRole('button', { name: 'Play' });
      await fireEvent(play, 'pressOut');
      await fireEvent(play, 'pressIn');
      await release();
      await act(() => jest.advanceTimersByTime(2500));
      expect(defaultProps.onPlay).not.toHaveBeenCalled();
      expect(defaultProps.onPlayImmediately).not.toHaveBeenCalled();
      await fireEvent(play, 'touchStart');
      await fireEvent(play, 'pressIn');
      await release();
      expect(defaultProps.onPlay).toHaveBeenCalledTimes(1);
    });
  });
});
