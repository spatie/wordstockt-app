import type { ThemeColors } from '../../../../src/config/theme';
import { useThemedStyles } from '../../../../src/hooks/useThemeColors';
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  View,
  StyleSheet,
  Text,
  Pressable,
  Animated,
  Platform,
  useWindowDimensions,
} from 'react-native';
import * as Notifications from 'expo-notifications';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useGame } from '../../../../src/api/queries/useGame';
import { gameKeys } from '../../../../src/api/queries/queryKeys';
import { useValidation } from '../../../../src/api/queries/useValidation';
import { useWordInfo } from '../../../../src/api/queries/useWordInfo';
import {
  useRevokeInvitation,
  useAcceptInvitation,
  useDeclineInvitation,
} from '../../../../src/api/queries/useInvitations';
import { useJoinGame } from '../../../../src/api/queries/useGames';
import { useAuthStore } from '../../../../src/stores/authStore';
import { useGameStore } from '../../../../src/stores/gameStore';
import { useNavigationStore } from '../../../../src/stores/navigationStore';
import { useNotificationStore } from '../../../../src/stores/notificationStore';
import {
  useAchievementStore,
  useCurrentAchievement,
} from '../../../../src/stores/achievementStore';
import { useGameInteractions } from '../../../../src/hooks/useGameInteractions';
import { useConflictingTilesRecall } from '../../../../src/hooks/useConflictingTilesRecall';
import { useRematch } from '../../../../src/hooks/useRematch';
import { DragDropProvider } from '../../../../src/context/DragDropContext';
import { GameBoard } from '../../../../src/components/game/GameBoard';
import { TileRack } from '../../../../src/components/game/TileRack';
import { ActionButtons } from '../../../../src/components/game/ActionButtons';
import { ScoreBar } from '../../../../src/components/game/ScoreBar';
import {
  SwapModeDarkOverlay,
  SwapModeButtons,
} from '../../../../src/components/game/SwapModeOverlay';
import { InvitePlayerModal } from '../../../../src/components/game/InvitePlayerModal';
import { BlankTileModal } from '../../../../src/components/game/BlankTileModal';
import { WordInfoModal } from '../../../../src/components/game/WordInfoModal';
import { DictionaryLookupModal } from '../../../../src/components/game/DictionaryLookupModal';
import { LoadingView } from '../../../../src/components/ui/LoadingView';
import {
  MoveCelebration,
  celebrationFor,
  type Celebration,
} from '../../../../src/components/game/MoveCelebration';
import { FeedbackModal } from '../../../../src/components/ui/FeedbackModal';
import { GameResultModal } from '../../../../src/components/game/GameResultModal';
import { AchievementModal } from '../../../../src/components/ui/AchievementModal';
import { RematchModal } from '../../../../src/components/ui/RematchModal';
import { Button } from '../../../../src/components/ui/Button';
import { showAlert, showConfirm } from '../../../../src/utils/alerts';
import { SPACING, RADIUS, LAYOUT } from '../../../../src/config/constants';
import { ROUTES } from '../../../../src/config/routes';
import { mockGame } from '../../../../src/config/mockData';
import {
  getValidationBoardKey,
  getValidationDraftKey,
} from '../../../../src/utils/validationKey';
import { getGameLayout } from '../../../../src/utils/gameLayout';

// Set to true to use mock data for UI testing
const USE_MOCK_DATA = false;

const BUTTON_FADE_DURATION = 200;

function GameScreenContent() {
  const styles = useThemedStyles(createStyles);
  const compactControls = useWindowDimensions().height < 700;
  const [availableSize, setAvailableSize] = useState({ width: 0, height: 0 });
  const [scoreHeight, setScoreHeight] = useState(0);
  const [controlsHeight, setControlsHeight] = useState(0);
  const [rackHeight, setRackHeight] = useState(72);
  const expandedLayout = getGameLayout(
    availableSize.width,
    availableSize.height,
    scoreHeight,
    controlsHeight,
    Platform.OS === 'ios' && Platform.isPad,
    rackHeight
  );
  const { id, invitation } = useLocalSearchParams<{
    id: string | string[];
    invitation?: string | string[];
  }>();
  const router = useRouter();
  const gameUlid = (Array.isArray(id) ? id[0] : id) ?? '';
  const invitationUlid = Array.isArray(invitation) ? invitation[0] : invitation;
  const userUlid = useAuthStore((s) => s.user?.ulid) ?? '';
  const setLastGameUlid = useNavigationStore((s) => s.setLastGameUlid);
  const clearLastGameUlid = useNavigationStore((s) => s.clearLastGameUlid);
  const setCurrentlyViewedGameUlid = useNavigationStore(
    (s) => s.setCurrentlyViewedGameUlid
  );
  const setCurrentGame = useGameStore((s) => s.setCurrentGame);

  // Set current game context for per-game state (pending tiles, etc.)
  useLayoutEffect(() => {
    if (gameUlid) {
      setCurrentGame(gameUlid);
    }
  }, [gameUlid, setCurrentGame]);

  // Track this game as the last visited screen for app resume. Leaving the
  // game clears it; a killed app never runs the cleanup, so resume still works.
  useEffect(() => {
    if (!gameUlid) {
      return;
    }

    setLastGameUlid(gameUlid);

    return () => clearLastGameUlid();
  }, [gameUlid, setLastGameUlid, clearLastGameUlid]);

  // Track currently viewed game for notification suppression
  useEffect(() => {
    if (gameUlid) {
      setCurrentlyViewedGameUlid(gameUlid);
    }
    return () => {
      setCurrentlyViewedGameUlid(null);
    };
  }, [gameUlid, setCurrentlyViewedGameUlid]);

  // Dismiss notifications for this game when viewing it
  useEffect(() => {
    if (!gameUlid || Platform.OS === 'web') {
      return;
    }

    const store = useNotificationStore.getState();
    const identifiers = store.getIdentifiersForGame(gameUlid);

    identifiers.forEach((id) => {
      Notifications.dismissNotificationAsync(id);
    });
    store.clearForGame(gameUlid);
  }, [gameUlid]);
  const [inviteModalVisible, setInviteModalVisible] = useState(false);
  const [dictionaryModalVisible, setDictionaryModalVisible] = useState(false);
  const [lastMoveWarningShown, setLastMoveWarningShown] = useState(false);
  const [gameEndModalDismissed, setGameEndModalDismissed] = useState(false);
  const [gameEndModalClosing, setGameEndModalClosing] = useState(false);
  const [achievementModalOpen, setAchievementModalOpen] = useState(false);
  const [rematchDismissed, setRematchDismissed] = useState(false);
  const [isSwapExiting, setIsSwapExiting] = useState(false);

  // Achievement state
  const currentAchievement = useCurrentAchievement();
  const dismissAchievement = useAchievementStore((s) => s.dismissNext);
  const [wordInfoPosition, setWordInfoPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  // null = not yet determined (game data hasn't loaded). Resolved once in an
  // effect when game data first becomes available.
  const [wasFinishedOnLoad, setWasFinishedOnLoad] = useState<boolean | null>(
    null
  );

  // Animation values for button crossfade
  const actionButtonsOpacity = useRef(new Animated.Value(1)).current;
  const swapButtonsOpacity = useRef(new Animated.Value(0)).current;

  // A game that's already cached (prefetched or visited before) renders
  // straight away with the push animation, without a spinner and fade-in.
  const queryClient = useQueryClient();
  const [hasCachedGame] = useState(
    () => queryClient.getQueryData(gameKeys.detail(gameUlid)) !== undefined
  );

  const hasAnimatedEntry = useRef(hasCachedGame);

  const [celebration, setCelebration] = useState<Celebration | null>(null);
  const clearCelebration = useCallback(() => setCelebration(null), []);

  // Loading transition state - keep spinner visible until we're ready to show content
  const [isTransitioning, setIsTransitioning] = useState(!hasCachedGame);

  const { data: apiGame, isLoading, error, refetch } = useGame(gameUlid);
  const setValidationResult = useGameStore((s) => s.setValidationResult);
  const setBoardKey = useGameStore((s) => s.setBoardKey);
  const revokeInvitation = useRevokeInvitation();
  const joinGame = useJoinGame();
  const acceptInvitation = useAcceptInvitation();
  const declineInvitation = useDeclineInvitation();

  // Redirect to game list if game can't be loaded
  useEffect(() => {
    if (!USE_MOCK_DATA && !isLoading && error) {
      clearLastGameUlid();
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/');
      }
    }
  }, [isLoading, error, clearLastGameUlid, router]);

  // Use mock data for UI testing
  const game = useMemo(
    () => (USE_MOCK_DATA ? { ...mockGame, ulid: gameUlid } : apiGame),
    [apiGame, gameUlid]
  );
  const boardKey = getValidationBoardKey(game?.board);

  useLayoutEffect(() => {
    if (gameUlid && boardKey) {
      setBoardKey(gameUlid, boardKey);
    }
  }, [gameUlid, boardKey, setBoardKey]);

  // Detect and recall tiles that conflict with opponent's played tiles
  useConflictingTilesRecall(game);

  // Record whether the game was already finished the first time it loads.
  // Used to distinguish "game just ended while viewing" from "opened an
  // already-finished game" (the latter must not show the game-end modal).
  useEffect(() => {
    if (game) {
      setWasFinishedOnLoad((prev) =>
        prev === null ? game.status === 'finished' : prev
      );
    }
  }, [game]);

  // When game loads, fade out the spinner over the ready content.
  useEffect(() => {
    if (game && !hasAnimatedEntry.current) {
      hasAnimatedEntry.current = true;
      setIsTransitioning(false);
    }
  }, [game]);

  // Get all game interaction handlers from the hook
  const {
    pendingTiles,
    validationResult,
    isMyTurn,
    canPlay,
    isGameActive,
    errorMessage,
    isSubmitting,
    isSwapping,
    isSwapMode,
    selectedSwapIndices,
    swapCompleted,
    canSwap,
    handleRackTileDrop,
    handlePendingTileDrag,
    handleCellPress,
    handleRecall,
    handleMix,
    handlePlay,
    handlePass,
    handleSwap,
    handleResign,
    clearError,
    enterSwapMode,
    exitSwapMode,
    clearSwapSelection,
    dismissSwapResult,
    // Blank tile
    blankTileSelection,
    handleBlankTileDismiss,
    handleBlankTileLetterSelect,
    handleBlankTileTap,
  } = useGameInteractions({ game, gameUlid, userUlid });

  const confirmPass = () => {
    // In a 3-4 player game, passing on two of your own turns in a row removes
    // you from the game, so warn when this pass would be the second.
    const myPlayer = game?.players.find((p) => p.ulid === userUlid);
    const willBeRemoved =
      (game?.players.length ?? 0) > 2 &&
      (myPlayer?.consecutivePasses ?? 0) >= 1;

    showConfirm(
      willBeRemoved ? 'Pass and leave the game?' : 'Pass Turn',
      willBeRemoved
        ? 'You passed last turn. Passing again will remove you from the game.'
        : 'Are you sure you want to pass your turn?',
      handlePass,
      willBeRemoved ? 'Pass & leave' : 'Pass',
      'destructive'
    );
  };

  const confirmResign = () => {
    showConfirm(
      'Resign Game',
      'Are you sure you want to resign? Your opponent will win the game.',
      handleResign,
      'Resign',
      'destructive'
    );
  };

  const handleRevokeInvitation = (invitationUlid: string) => {
    showConfirm(
      'Remove Invitation?',
      'You can invite someone else afterward.',
      () => {
        revokeInvitation.mutate(invitationUlid);
      },
      'Remove',
      'destructive'
    );
  };

  const [isJoining, setIsJoining] = useState(false);
  const [isDeclining, setIsDeclining] = useState(false);

  const handleJoinGame = async () => {
    setIsJoining(true);
    try {
      if (invitationUlid) {
        await acceptInvitation.mutateAsync(invitationUlid);
      } else {
        await joinGame.mutateAsync(gameUlid);
      }
      await refetch();
    } catch {
      // Error handled by mutation
      setIsJoining(false);
    }
  };

  const handleDeclineInvitation = async () => {
    if (!invitationUlid) return;
    setIsDeclining(true);
    try {
      await declineInvitation.mutateAsync(invitationUlid);
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/');
      }
    } catch {
      // Error handled by mutation
      setIsDeclining(false);
    }
  };

  const confirmJoin = () => {
    showConfirm(
      'Join Game',
      'Are you sure you want to join this game?',
      handleJoinGame,
      'Join'
    );
  };

  const confirmDecline = () => {
    showConfirm(
      'Decline Invitation',
      'Are you sure you want to decline this invitation?',
      handleDeclineInvitation,
      'Decline',
      'destructive'
    );
  };

  // Count the tiles before playing: a successful play clears them
  const playAndCelebrate = async () => {
    const tilesPlayed = pendingTiles.length;
    const result = await handlePlay();

    if (result.success) {
      setCelebration(celebrationFor(tilesPlayed, result.score, Date.now()));
    }
  };

  const confirmPlay = () => {
    const words = validationResult?.words;
    const score = validationResult?.potential_score;
    if (!words?.length || !score) return;

    const wordList = words.map((w) => w.word.toUpperCase()).join(', ');
    showConfirm(
      'Play Word',
      `Are you sure you want to play ${wordList} for ${score} points?`,
      playAndCelebrate,
      'Play'
    );
  };

  // Tile animation duration (spring animation takes roughly 250ms)
  const TILE_ANIMATION_DELAY = 250;

  // Start the exit animation for swap mode
  // First clears selected tiles (so they animate down), then fades out overlay
  const startSwapExit = () => {
    // If there are selected tiles (and not already completed), animate them down first
    if (selectedSwapIndices.length > 0 && !swapCompleted) {
      // Clear selections - this triggers the lift-down animation
      clearSwapSelection();
      // Wait for tile animation to complete, then fade out overlay
      setTimeout(() => {
        setIsSwapExiting(true);
      }, TILE_ANIMATION_DELAY);
    } else {
      // No tiles to animate or swap already completed, just fade out overlay
      setIsSwapExiting(true);
    }
  };

  // Called when exit animation completes
  const onSwapExitComplete = () => {
    setIsSwapExiting(false);
    if (swapCompleted) {
      dismissSwapResult();
    } else {
      exitSwapMode();
    }
  };

  // Animate button crossfade when entering/exiting swap mode
  useEffect(() => {
    if (isSwapMode && !isSwapExiting) {
      // Entering swap mode: fade out action buttons, fade in swap buttons
      Animated.parallel([
        Animated.timing(actionButtonsOpacity, {
          toValue: 0,
          duration: BUTTON_FADE_DURATION,
          useNativeDriver: true,
        }),
        Animated.timing(swapButtonsOpacity, {
          toValue: 1,
          duration: BUTTON_FADE_DURATION,
          useNativeDriver: true,
        }),
      ]).start();
    } else if (isSwapExiting) {
      // Exiting swap mode: fade out swap buttons, fade in action buttons
      Animated.parallel([
        Animated.timing(swapButtonsOpacity, {
          toValue: 0,
          duration: BUTTON_FADE_DURATION,
          useNativeDriver: true,
        }),
        Animated.timing(actionButtonsOpacity, {
          toValue: 1,
          duration: BUTTON_FADE_DURATION,
          useNativeDriver: true,
        }),
      ]).start();
    } else if (!isSwapMode) {
      // Reset to default state when not in swap mode
      actionButtonsOpacity.setValue(1);
      swapButtonsOpacity.setValue(0);
    }
  }, [isSwapMode, isSwapExiting, actionButtonsOpacity, swapButtonsOpacity]);

  // Validate pending tiles on every change
  const draftKey = getValidationDraftKey(pendingTiles);
  const { data: queryValidationResult } = useValidation({
    gameUlid,
    tiles: pendingTiles,
    boardKey,
  });

  // Fetch word info when a placed tile is tapped
  const { data: wordInfo, isLoading: isWordInfoLoading } = useWordInfo(
    {
      gameUlid,
      x: wordInfoPosition?.x ?? 0,
      y: wordInfoPosition?.y ?? 0,
    },
    wordInfoPosition !== null
  );

  // Handler for placed tile taps - don't show for pending tiles
  const handlePlacedTileTap = useCallback(
    (x: number, y: number) => {
      // Don't show for pending tiles (tiles being placed this turn)
      const isPendingTile = pendingTiles.some((t) => t.x === x && t.y === y);
      if (!isPendingTile) {
        setWordInfoPosition({ x, y });
      }
    },
    [pendingTiles]
  );

  // Publish only a result for the exact game, draft, and board being shown.
  useEffect(() => {
    const scope = { gameUlid, draftKey, boardKey };
    if (pendingTiles.length === 0) {
      setValidationResult(null, scope);
    } else if (queryValidationResult !== undefined) {
      setValidationResult(queryValidationResult, scope);
    }
  }, [
    queryValidationResult,
    pendingTiles.length,
    gameUlid,
    draftKey,
    boardKey,
    setValidationResult,
  ]);

  // Get opponent info for rematch (needs to be before early returns)
  const opponent = apiGame?.players.find((p) => p.ulid !== userUlid);

  // Rematch functionality (must be called before conditional returns)
  const {
    createRematch,
    isCreating: isCreatingRematch,
    error: rematchError,
    clearError: clearRematchError,
  } = useRematch({
    game: apiGame,
    opponentUsername: opponent?.username,
    currentUserUlid: userUlid,
  });

  // Show loading spinner while loading or transitioning
  const showSpinner = !USE_MOCK_DATA && (isLoading || isTransitioning);

  // Show error state
  if (!USE_MOCK_DATA && error) {
    return (
      <View style={styles.container}>
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>Failed to load game</Text>
          <Pressable
            onPress={() => refetch()}
            style={({ pressed }) => [
              styles.retryButton,
              { opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // At this point game might still be loading - we'll render content conditionally
  const gameData = game;

  // Get current player's free swap status (only if game is loaded)
  const currentPlayer = gameData?.players.find((p) => p.ulid === userUlid);
  const hasFreeSwap = currentPlayer?.hasFreeSwap ?? false;
  const canJoin = gameData?.canJoin ?? false;

  // Game end detection - only show modal if game just ended (not already finished on load)
  const isGameFinished = gameData?.status === 'finished';

  // Show warning when it's the last move (determined by backend)
  // Don't show for already completed games
  const showLastMoveWarning =
    gameData?.isLastMove && !lastMoveWarningShown && !isGameFinished;
  const didWin = isGameFinished && gameData?.winnerUlid === userUlid;
  // Only "just ended" once we've recorded that it was NOT finished on load.
  // While undetermined (null), this stays false so the modal never flashes.
  const gameJustEnded = isGameFinished && wasFinishedOnLoad === false;
  const showGameEndModal =
    gameJustEnded &&
    !gameEndModalDismissed &&
    !gameEndModalClosing &&
    !achievementModalOpen;

  // Show rematch modal after game end modal and achievements are dismissed
  const showRematchModal =
    gameJustEnded &&
    gameEndModalDismissed &&
    currentAchievement === null &&
    !achievementModalOpen &&
    !rematchDismissed &&
    opponent !== undefined;

  const handleRematch = async () => {
    const outcome = await createRematch();
    if (outcome) {
      router.replace(ROUTES.GAME(outcome.gameUlid));
      if (outcome.failedInvitations.length > 0) {
        showAlert(
          'Rematch created',
          `Could not invite ${outcome.failedInvitations.join(', ')}. You can invite them from the new game.`
        );
      }
    }
  };

  const handleRematchDismiss = () => {
    clearRematchError();
    setRematchDismissed(true);
  };

  return (
    <View
      style={styles.container}
      onLayout={({ nativeEvent }) => setAvailableSize(nativeEvent.layout)}
    >
      {/* Game content - only render when game data is loaded */}
      {gameData && (
        <>
          {/* Board area - wrapped so overlay can cover just this section */}
          <View
            style={[
              styles.boardSection,
              expandedLayout && StyleSheet.absoluteFill,
            ]}
          >
            <View
              onLayout={({ nativeEvent }) => {
                setScoreHeight(nativeEvent.layout.height);
              }}
              style={[
                expandedLayout && {
                  position: 'absolute',
                  ...expandedLayout.score,
                },
              ]}
            >
              <ScoreBar
                compact={compactControls}
                narrow={!!expandedLayout?.rack}
                game={gameData}
                currentUserUlid={userUlid}
                onInvite={() => setInviteModalVisible(true)}
                onRevokeInvitation={handleRevokeInvitation}
                tilesPlayed={pendingTiles.length}
              />
            </View>
            <View
              style={[
                styles.boardWrapper,
                expandedLayout && {
                  position: 'absolute',
                  ...expandedLayout.board,
                },
              ]}
            >
              <GameBoard
                game={gameData}
                onCellPress={handleCellPress}
                onPendingTileDrag={handlePendingTileDrag}
                onBlankTileTap={handleBlankTileTap}
                onPlacedTileTap={handlePlacedTileTap}
                isMyTurn={isMyTurn}
                potentialScore={validationResult?.potential_score}
              />
            </View>
            {/* Dark overlay for swap mode - only covers board section */}
            <View
              pointerEvents="box-none"
              style={
                expandedLayout
                  ? { position: 'absolute', ...expandedLayout.board }
                  : StyleSheet.absoluteFill
              }
            >
              <SwapModeDarkOverlay
                visible={isSwapMode}
                isExiting={isSwapExiting}
                swapCompleted={swapCompleted}
                onExitComplete={onSwapExitComplete}
                hasFreeSwap={hasFreeSwap}
              />
            </View>
          </View>
          <View
            onLayout={({ nativeEvent }) => {
              if (!expandedLayout?.rack)
                setControlsHeight(nativeEvent.layout.height);
            }}
            pointerEvents="box-none"
            style={[
              expandedLayout && {
                position: 'absolute',
                ...expandedLayout.controls,
              },
              expandedLayout?.rack &&
                !canJoin && {
                  left: 0,
                  top: 0,
                  width: '100%',
                  height: '100%',
                },
            ]}
          >
            {canJoin ? (
              <View style={styles.joinContainer}>
                <Text style={styles.joinText}>
                  {invitationUlid
                    ? 'You have been invited to this game!'
                    : 'Join this game to start playing!'}
                </Text>
                <View style={styles.joinButtons}>
                  {invitationUlid && (
                    <Button
                      label="Decline"
                      onPress={confirmDecline}
                      variant="outline"
                      loading={isDeclining}
                      disabled={isJoining}
                      rounded
                      style={styles.declineButton}
                    />
                  )}
                  <Button
                    label="Join Game"
                    onPress={confirmJoin}
                    loading={isJoining}
                    disabled={isDeclining}
                    rounded
                    style={styles.joinButton}
                  />
                </View>
              </View>
            ) : (
              <>
                <View
                  onLayout={({ nativeEvent }) => {
                    if (expandedLayout?.rack)
                      setRackHeight(nativeEvent.layout.height);
                  }}
                  style={[
                    expandedLayout?.rack && {
                      position: 'absolute',
                      ...expandedLayout.rack,
                    },
                  ]}
                >
                  <TileRack
                    tiles={gameData.myRack}
                    disabled={!isGameActive}
                    compact={compactControls || !!expandedLayout}
                    onTileDrop={handleRackTileDrop}
                  />
                </View>
                {/* Button area with crossfade animation */}
                <View
                  onLayout={({ nativeEvent }) => {
                    if (expandedLayout?.rack)
                      setControlsHeight(nativeEvent.layout.height);
                  }}
                  style={[
                    styles.buttonArea,
                    expandedLayout?.rack && {
                      position: 'absolute',
                      ...expandedLayout.controls,
                    },
                  ]}
                >
                  {/* Action buttons - always rendered, animated opacity */}
                  <Animated.View
                    style={[
                      styles.buttonContainer,
                      { opacity: actionButtonsOpacity },
                    ]}
                    pointerEvents={isSwapMode ? 'none' : 'auto'}
                  >
                    <ActionButtons
                      narrow={!!expandedLayout?.rack}
                      compact={compactControls || !!expandedLayout}
                      onRecall={handleRecall}
                      onMix={handleMix}
                      onPass={confirmPass}
                      onPlay={confirmPlay}
                      onPlayImmediately={playAndCelebrate}
                      draftKey={draftKey}
                      onSwap={canSwap ? enterSwapMode : undefined}
                      onResign={confirmResign}
                      onDictionary={() => setDictionaryModalVisible(true)}
                      canPlay={canPlay}
                      isLoading={isSubmitting}
                      disabled={!isGameActive}
                      isMyTurn={isMyTurn}
                      hasPendingTiles={pendingTiles.length > 0}
                    />
                  </Animated.View>
                  {/* Swap buttons - only rendered during swap mode, animated opacity */}
                  {(isSwapMode || isSwapExiting) && (
                    <Animated.View
                      style={[
                        styles.buttonContainer,
                        styles.swapButtonContainer,
                        { opacity: swapButtonsOpacity },
                      ]}
                      pointerEvents={
                        isSwapMode && !isSwapExiting ? 'auto' : 'none'
                      }
                    >
                      <SwapModeButtons
                        selectedCount={selectedSwapIndices.length}
                        swapCompleted={swapCompleted}
                        onSwap={handleSwap}
                        onCancel={startSwapExit}
                        onDismiss={startSwapExit}
                        isLoading={isSwapping}
                      />
                    </Animated.View>
                  )}
                </View>
              </>
            )}
          </View>
          <FeedbackModal
            visible={errorMessage !== null}
            type="error"
            message={errorMessage ?? ''}
            onDismiss={clearError}
          />
          <FeedbackModal
            visible={showLastMoveWarning ?? false}
            type="warning"
            title="Last Move"
            message="This is your final move. The game will end after you play or pass."
            onDismiss={() => setLastMoveWarningShown(true)}
          />
          <GameResultModal
            key={gameUlid}
            visible={showGameEndModal}
            outcome={!gameData.winnerUlid ? 'draw' : didWin ? 'won' : 'lost'}
            players={gameData.players}
            currentUserUlid={userUlid}
            onDismiss={() => setGameEndModalClosing(true)}
            onClosed={() => setGameEndModalDismissed(true)}
          />
          <InvitePlayerModal
            visible={inviteModalVisible}
            onClose={() => setInviteModalVisible(false)}
            gameUlid={gameUlid}
            onSuccess={() => {}}
          />
          <BlankTileModal
            visible={blankTileSelection !== null}
            onSelectLetter={handleBlankTileLetterSelect}
            onDismiss={handleBlankTileDismiss}
          />
          <WordInfoModal
            visible={wordInfoPosition !== null}
            onClose={() => setWordInfoPosition(null)}
            words={wordInfo}
            isLoading={isWordInfoLoading}
            language={gameData.language}
          />
          <DictionaryLookupModal
            visible={dictionaryModalVisible}
            onClose={() => setDictionaryModalVisible(false)}
            language={gameData.language}
          />
          <AchievementModal
            visible={
              currentAchievement !== null &&
              (!gameJustEnded || gameEndModalDismissed) &&
              !showLastMoveWarning
            }
            achievement={currentAchievement}
            onDismiss={dismissAchievement}
            onShow={() => setAchievementModalOpen(true)}
            onClosed={() => setAchievementModalOpen(false)}
          />
          <RematchModal
            visible={showRematchModal}
            opponent={
              opponent
                ? {
                    username: opponent.username,
                    avatar: opponent.avatar,
                    avatarColor: opponent.avatarColor,
                  }
                : null
            }
            onRematch={handleRematch}
            onDismiss={handleRematchDismiss}
            isLoading={isCreatingRematch}
            error={rematchError}
          />
        </>
      )}
      <MoveCelebration celebration={celebration} onDone={clearCelebration} />
      {/* Loading spinner overlay - fades out when content is ready */}
      <LoadingView visible={showSpinner} />
    </View>
  );
}

export default function GameScreen() {
  const { id } = useLocalSearchParams<{ id: string | string[] }>();
  const gameUlid = (Array.isArray(id) ? id[0] : id) ?? '';
  return (
    <DragDropProvider>
      <GameScreenContent key={gameUlid} />
    </DragDropProvider>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      maxWidth: '100%',
      overflow: 'hidden',
    },
    boardSection: {
      flex: 1,
      position: 'relative',
    },
    boardWrapper: {
      flex: 1,
      justifyContent: 'center',
    },
    errorContainer: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      padding: SPACING.xl,
    },
    errorText: {
      color: colors.textSecondary,
      fontSize: 16,
      marginBottom: SPACING.lg,
    },
    retryButton: {
      backgroundColor: colors.primary,
      paddingHorizontal: SPACING.xxl,
      paddingVertical: SPACING.md,
      borderRadius: RADIUS.md,
    },
    retryText: {
      color: colors.textPrimary,
      fontWeight: '600',
    },
    buttonArea: {
      position: 'relative',
    },
    buttonContainer: {
      width: '100%',
    },
    swapButtonContainer: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
    },
    joinContainer: {
      padding: SPACING.xl,
      alignItems: 'center',
      gap: SPACING.lg,
      maxWidth: LAYOUT.gameControlsMaxWidth,
      width: '100%',
      alignSelf: 'center' as const,
    },
    joinText: {
      fontSize: 16,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    joinButtons: {
      flexDirection: 'row',
      gap: SPACING.md,
      width: '100%',
    },
    declineButton: {
      flex: 1,
    },
    joinButton: {
      flex: 1,
    },
  });
