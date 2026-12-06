import type { ThemeColors } from '../../config/theme';
import {
  useThemeBlurTint,
  useThemeColors,
  useThemedStyles,
} from '../../hooks/useThemeColors';
import React, {
  useEffect,
  useCallback,
  useState,
  useRef,
  useMemo,
} from 'react';
import {
  View,
  StyleSheet,
  Pressable,
  Platform,
  Alert,
  type StyleProp,
  type ViewStyle,
  useWindowDimensions,
} from 'react-native';
import { BlurView } from 'expo-blur';
import ReAnimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withRepeat,
  withSequence,
  withSpring,
  Easing,
  interpolate,
} from 'react-native-reanimated';
import { Text } from 'react-native-paper';
import { useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { DIMENSIONS } from '../../config/constants';
import { ROUTES } from '../../config/routes';
import { useAuthStore } from '../../stores/authStore';
import { Avatar } from '../ui/Avatar';
import { SmartAvatar } from '../ui/SmartAvatar';
import { TurnTimer } from './TurnTimer';
import { AnimatedScore } from './AnimatedScore';
import { AnimatedTilesCount } from './AnimatedTilesCount';
import { StatusInfoModal } from './StatusInfoModal';
import { useStartGame } from '../../api/queries/useGames';
import { calculateTilesPlayedBonus } from '../../utils/scoring';
import type { Game, Move, Player } from '../../types';

const AVATAR_SIZE = DIMENSIONS.avatarScoreBar;
const AVATAR_CONTAINER_SIZE = DIMENSIONS.avatarScoreBarContainer;

function formatLastMove(
  move: Move | null,
  currentUserUlid: string | undefined,
  players: Player[]
): string | null {
  if (!move) return null;

  const actorPlayer = players.find((p) => p.ulid === move.userUlid);
  const actor =
    move.userUlid === currentUserUlid
      ? 'You'
      : (actorPlayer?.username ?? 'Opponent');

  switch (move.type) {
    case 'play': {
      if (!move.words?.length) {
        return `${actor} played for ${move.score} pts`;
      }
      const word = [...move.words].sort((a, b) => b.length - a.length)[0] ?? '';
      return `${actor} played '${word.toUpperCase()}' for ${move.score} pts`;
    }
    case 'pass':
      return `${actor} passed`;
    case 'swap':
      return `${actor} swapped tiles`;
    case 'resign':
      return `${actor} resigned`;
    default:
      return null;
  }
}

interface ScoreBarProps {
  compact?: boolean;
  narrow?: boolean;
  game: Game;
  currentUserUlid: string | undefined;
  onInvite?: () => void;
  onRevokeInvitation?: (invitationUlid: string) => void;
  tilesPlayed?: number;
}

function TilesBadge({
  count,
  floating = false,
}: {
  count: number;
  floating?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const rotation = useSharedValue(0);
  const scale = useSharedValue(1);

  const handlePress = useCallback(() => {
    rotation.set(
      withSequence(
        withTiming(-12, { duration: 50 }),
        withTiming(10, { duration: 60 }),
        withTiming(-8, { duration: 60 }),
        withTiming(6, { duration: 60 }),
        withTiming(-3, { duration: 50 }),
        withTiming(0, { duration: 50 })
      )
    );
    scale.set(
      withSequence(
        withSpring(1.15, { damping: 8, stiffness: 400 }),
        withSpring(1, { damping: 10, stiffness: 300 })
      )
    );
  }, [rotation, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }, { scale: scale.value }],
  }));

  return (
    <Pressable onPress={handlePress}>
      <ReAnimated.View
        style={[
          styles.tilesBadge,
          floating && styles.tilesBadgeFloating,
          animatedStyle,
        ]}
      >
        <AnimatedTilesCount count={count} />
        <Text maxFontSizeMultiplier={2} style={styles.tilesLabel}>
          in bag
        </Text>
      </ReAnimated.View>
    </Pressable>
  );
}

function StatusDots({
  hasFreeSwap,
  hasReceivedBlank,
  onPress,
}: {
  hasFreeSwap?: boolean;
  hasReceivedBlank?: boolean;
  onPress?: () => void;
}) {
  const styles = useThemedStyles(createStyles);
  const showBlankPending = hasReceivedBlank === false;
  const showFreeSwap = hasFreeSwap === true;

  if (!showBlankPending && !showFreeSwap) return null;

  return (
    <Pressable
      style={({ pressed }) => [
        styles.statusDots,
        { opacity: pressed ? 0.7 : 1 },
      ]}
      onPress={onPress}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
    >
      {showBlankPending && <View style={[styles.dot, styles.blankDot]} />}
      {showFreeSwap && <View style={[styles.dot, styles.swapDot]} />}
    </Pressable>
  );
}

function ResultBadge({ won }: { won: boolean }) {
  const styles = useThemedStyles(createStyles);
  return (
    <View
      style={[styles.resultBadge, won ? styles.wonBadge : styles.lostBadge]}
    >
      <Text style={[styles.resultBadgeText, !won && styles.lostBadgeText]}>
        {won ? 'Won' : 'Lost'}
      </Text>
    </View>
  );
}

function AnimatedPlayerSection({
  isActive,
  isWinner,
  isGameFinished,
  avatarColor,
  children,
  style,
}: {
  isActive: boolean;
  isWinner: boolean;
  isGameFinished: boolean;
  avatarColor: string | null | undefined;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useThemedStyles(createStyles);
  const pulse = useSharedValue(1);
  const boxOpacity = useSharedValue(isActive ? 1 : 0);
  const color = avatarColor || '#4A90D9';

  // Precompute rgb components once per color (regex parsing must not run in the
  // per-frame animation worklet).
  const [rgbR, rgbG, rgbB] = useMemo(() => hexToRgbComponents(color), [color]);

  useEffect(() => {
    if (isActive && !isGameFinished) {
      boxOpacity.set(withTiming(1, { duration: 300 }));
      pulse.set(
        withRepeat(
          withTiming(0.6, {
            duration: 1000,
            easing: Easing.inOut(Easing.sin),
          }),
          -1,
          true
        )
      );
    } else {
      boxOpacity.set(withTiming(0, { duration: 300 }));
      pulse.set(withTiming(1, { duration: 300 }));
    }
  }, [isActive, isGameFinished, pulse, boxOpacity]);

  const animatedStyle = useAnimatedStyle(() => {
    if (isGameFinished && isWinner) {
      return {
        backgroundColor: 'rgba(76, 175, 80, 0.12)',
        borderColor: 'rgba(76, 175, 80, 0.4)',
        opacity: 1,
      };
    }
    if (isGameFinished) {
      return {
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        opacity: 1,
      };
    }
    // Active player gets colored box with pulse, inactive gets nothing.
    const bgAlpha =
      interpolate(pulse.value, [0.6, 1], [0.1, 0.2]) * boxOpacity.value;
    const borderAlpha =
      interpolate(pulse.value, [0.6, 1], [0.3, 0.6]) * boxOpacity.value;
    return {
      backgroundColor: rgbaWithAlpha(rgbR, rgbG, rgbB, bgAlpha),
      borderColor: rgbaWithAlpha(rgbR, rgbG, rgbB, borderAlpha),
      opacity: 1,
    };
  });

  return (
    <ReAnimated.View style={[styles.playerSection, style, animatedStyle]}>
      {children}
    </ReAnimated.View>
  );
}

// Plain JS (NOT a worklet): parse hex once, memoized per color in the component.
// The regex is expensive and must not run inside the per-frame animation worklet.
/**
 * Build an `rgba()` string with the alpha formatted to a fixed number of
 * decimals. An animated alpha fading toward 0 can otherwise be serialized in
 * scientific notation (e.g. `3.4e-7`), which Reanimated's color parser rejects
 * and throws an uncaught error on. Safe to call from a Reanimated worklet.
 */
export function rgbaWithAlpha(
  r: number,
  g: number,
  b: number,
  alpha: number
): string {
  'worklet';

  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

function hexToRgbComponents(hex: string): [number, number, number] {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (result && result[1] && result[2] && result[3]) {
    return [
      parseInt(result[1], 16),
      parseInt(result[2], 16),
      parseInt(result[3], 16),
    ];
  }
  return [74, 144, 217];
}

function PlayerAvatar({
  player,
  dimmed,
}: {
  player: Player | undefined;
  dimmed?: boolean;
}) {
  const colors = useThemeColors();
  const styles = useThemedStyles(createStyles);
  const router = useRouter();
  const currentUser = useAuthStore((s) => s.user);
  const currentUserUlid = currentUser?.ulid;

  // For the current user, prefer the avatar from the auth store so a just
  // uploaded avatar shows immediately, without waiting for the game data to
  // refetch with the new url.
  const isCurrentUser = !!player?.ulid && player.ulid === currentUserUlid;
  const resolvedUri = isCurrentUser
    ? (currentUser?.avatar ?? player?.avatar)
    : player?.avatar;

  const handlePress = useCallback(() => {
    if (!player?.ulid) return;

    if (player.ulid === currentUserUlid) {
      router.push(ROUTES.PROFILE);
    } else {
      router.push(ROUTES.USER_PROFILE(player.ulid));
    }
  }, [player?.ulid, currentUserUlid, router]);

  return (
    <Pressable
      style={({ pressed }) => [
        styles.avatarWrapper,
        { opacity: pressed && player?.ulid ? 0.7 : 1 },
      ]}
      onPress={handlePress}
      disabled={!player?.ulid}
    >
      <View style={dimmed ? styles.dimmedAvatar : undefined}>
        <Avatar
          uri={resolvedUri}
          name={player?.username || '?'}
          size={AVATAR_SIZE}
          backgroundColor={
            dimmed ? colors.textMuted : (player?.avatarColor ?? undefined)
          }
        />
      </View>
    </Pressable>
  );
}

/**
 * A single player chip in the score-bar row: avatar, name, score, status dots
 * (or a "LEFT" tag for departed players) and a turn highlight on the active
 * player. Used for every joined seat regardless of the player count.
 */
function PlayerChip({
  player,
  isSelf,
  isGameFinished,
  isWinner,
  onStatusPress,
  showRackCount,
  gridItem = false,
}: {
  player: Player;
  isSelf: boolean;
  isGameFinished: boolean;
  isWinner: boolean;
  onStatusPress: () => void;
  showRackCount: boolean;
  gridItem?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  const hasLeft = player.hasLeft === true;
  const { fontScale } = useWindowDimensions();
  const largeText = fontScale > 1.5;
  const isActive = !hasLeft && player.isCurrentTurn;
  const gotEmptyRackBonus = player.receivedEmptyRackBonus === true;

  return (
    <AnimatedPlayerSection
      isActive={isActive}
      isWinner={!hasLeft && isWinner}
      isGameFinished={isGameFinished}
      avatarColor={player.avatarColor}
      style={gridItem ? styles.gridSection : undefined}
    >
      <View
        style={[
          styles.chip,
          largeText && styles.chipLargeText,
          hasLeft && styles.chipLeft,
        ]}
      >
        <PlayerAvatar player={player} dimmed={hasLeft} />
        <View
          style={[styles.playerInfo, largeText && styles.playerInfoLargeText]}
        >
          <View style={styles.nameRow}>
            <Text
              maxFontSizeMultiplier={2}
              style={styles.playerName}
              numberOfLines={1}
            >
              {isSelf ? 'You' : player.username}
            </Text>
            {isGameFinished && !hasLeft && <ResultBadge won={isWinner} />}
          </View>
          <AnimatedScore
            score={player.score ?? 0}
            style={hasLeft ? styles.leftScore : undefined}
          />
          <View style={styles.metaRow}>
            {hasLeft && <Text style={styles.leftTag}>LEFT</Text>}
            {!hasLeft && showRackCount && (
              <Text style={styles.rackCount}>
                {player.rackCount ?? 0} tiles
              </Text>
            )}
            {!hasLeft && gotEmptyRackBonus && (
              <Text style={styles.finishBonus}>+25 finish</Text>
            )}
            {!hasLeft && !gotEmptyRackBonus && (
              <StatusDots
                hasFreeSwap={player.hasFreeSwap}
                hasReceivedBlank={player.hasReceivedBlank}
                onPress={onStatusPress}
              />
            )}
          </View>
        </View>
      </View>
    </AnimatedPlayerSection>
  );
}

/** Greyed-out chip for a seat with an outstanding invitation. */
function PendingSeatChip({
  invitation,
  onRevoke,
  gridItem = false,
}: {
  invitation: NonNullable<Game['pendingInvitation']>;
  onRevoke?: (invitationUlid: string) => void;
  gridItem?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  return (
    <View
      style={[
        styles.playerSection,
        styles.placeholderSection,
        gridItem && styles.gridSection,
      ]}
    >
      <View style={styles.chip}>
        <Pressable
          disabled={!onRevoke}
          style={({ pressed }) => [
            styles.pendingAvatarContainer,
            pressed && onRevoke && { opacity: 0.7 },
          ]}
          onPressOut={() => onRevoke?.(invitation.ulid)}
        >
          <SmartAvatar
            userUlid={invitation.invitee.ulid}
            uri={invitation.invitee.avatar}
            name={invitation.invitee.username}
            size={AVATAR_SIZE}
            disabled
            backgroundColor={invitation.invitee.avatarColor ?? undefined}
          />
          {onRevoke && (
            <View style={styles.revokeOverlay}>
              <Text style={styles.revokeIcon}>×</Text>
            </View>
          )}
        </Pressable>
        <View style={styles.playerInfo}>
          <Text style={styles.playerName} numberOfLines={1}>
            {invitation.invitee.username}
          </Text>
          <Text style={styles.pendingTag} numberOfLines={1}>
            PENDING
          </Text>
        </View>
      </View>
    </View>
  );
}

/** Dashed "Invite +" placeholder for an open seat. */
function InviteSeatChip({
  onInvite,
  gridItem = false,
}: {
  onInvite?: () => void;
  gridItem?: boolean;
}) {
  const styles = useThemedStyles(createStyles);
  return (
    <Pressable
      disabled={!onInvite}
      style={({ pressed }) => [
        styles.playerSection,
        styles.inviteSeat,
        gridItem && styles.gridSection,
        pressed && onInvite && { opacity: 0.6 },
      ]}
      onPressOut={onInvite}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
    >
      <View style={styles.inviteButton}>
        <Text style={styles.inviteText}>{onInvite ? '+' : '·'}</Text>
      </View>
      <Text style={styles.invitePrompt} numberOfLines={1}>
        {onInvite ? 'Invite' : 'Open seat'}
      </Text>
    </Pressable>
  );
}

const ANIMATION_DURATION = 150;

interface FooterHistoryProps {
  gameUlid: string;
  narrow: boolean;
  lastMoveText: string | null;
  showBonus: boolean;
  bonus: number;
}

function FooterHistory({
  gameUlid,
  narrow,
  lastMoveText,
  showBonus,
  bonus,
}: FooterHistoryProps) {
  const colors = useThemeColors();
  const styles = useThemedStyles(createStyles);
  const { fontScale } = useWindowDimensions();
  const largeText = fontScale > 1.5;
  const router = useRouter();
  const isFirstRender = useRef(true);
  const opacity = useSharedValue(1);
  const bonusOpacity = useSharedValue(showBonus ? 1 : 0);
  const [displayedText, setDisplayedText] = useState(lastMoveText);
  const [displayedBonus, setDisplayedBonus] = useState({ showBonus, bonus });
  const stacked = largeText || (narrow && displayedBonus.showBonus);

  useEffect(() => {
    // Skip animation on first render - show immediately
    if (isFirstRender.current) {
      isFirstRender.current = false;
      setDisplayedText(lastMoveText);
      setDisplayedBonus({ showBonus, bonus });
      return;
    }

    if (lastMoveText) {
      // Fade out, update text, fade in
      opacity.set(withTiming(0, { duration: ANIMATION_DURATION }));
      const timeout = setTimeout(() => {
        setDisplayedText(lastMoveText);
        setDisplayedBonus({ showBonus, bonus });
        opacity.set(withTiming(1, { duration: ANIMATION_DURATION }));
      }, ANIMATION_DURATION);
      return () => clearTimeout(timeout);
    }
    opacity.set(withTiming(0, { duration: ANIMATION_DURATION }));
  }, [lastMoveText, showBonus, bonus, opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  useEffect(() => {
    if (isFirstRender.current) return;
    bonusOpacity.set(
      withTiming(displayedBonus.showBonus ? 1 : 0, {
        duration: ANIMATION_DURATION,
      })
    );
  }, [displayedBonus.showBonus, bonusOpacity]);

  const bonusAnimatedStyle = useAnimatedStyle(() => ({
    opacity: bonusOpacity.value,
  }));

  const handlePress = useCallback(() => {
    router.push(ROUTES.GAME_HISTORY(gameUlid));
  }, [router, gameUlid]);

  if (!lastMoveText) {
    return null;
  }

  return (
    <Pressable
      style={({ pressed }) => [
        styles.footer,
        stacked && styles.footerLargeText,
        pressed && styles.footerPressed,
      ]}
      onPress={handlePress}
    >
      <ReAnimated.View
        style={[
          styles.footerContent,
          stacked && styles.footerContentLargeText,
          animatedStyle,
        ]}
      >
        <Text
          maxFontSizeMultiplier={2}
          style={styles.lastMoveText}
          numberOfLines={narrow ? undefined : 1}
        >
          {displayedText}
        </Text>
      </ReAnimated.View>
      <View style={styles.footerRight}>
        {displayedBonus.showBonus && (
          <ReAnimated.Text
            maxFontSizeMultiplier={2}
            numberOfLines={1}
            style={[
              styles.bonusText,
              largeText && styles.bonusTextLargeText,
              bonusAnimatedStyle,
            ]}
          >
            {`inc. +${displayedBonus.bonus} length bonus`}
          </ReAnimated.Text>
        )}
        <MaterialCommunityIcons
          name="chevron-right"
          size={14}
          color={colors.textMuted}
        />
      </View>
    </Pressable>
  );
}

export function ScoreBar({
  compact = false,
  narrow = false,
  game,
  currentUserUlid,
  onInvite,
  onRevokeInvitation,
  tilesPlayed = 0,
}: ScoreBarProps) {
  const blurTint = useThemeBlurTint();
  const colors = useThemeColors();
  const styles = useThemedStyles(createStyles);
  const [statusModalPlayerUlid, setStatusModalPlayerUlid] = useState<
    string | null
  >(null);
  const startGame = useStartGame();

  const isGameFinished = game.status === 'finished';
  const isPending = game.status === 'pending';
  const showRackCount = game.tilesRemaining === 0;

  // 3-4 player games stack each chip vertically (avatar on top, name below) so
  // the name can use the full chip width instead of sharing it with the avatar.
  const isMultiplayer = game.maxPlayers >= 3;

  // Original roster, ordered by turn order so the layout stays stable even when
  // a player leaves (a left player keeps their cell, never collapsing the row).
  const orderedPlayers = useMemo(
    () =>
      [...game.players].sort((a, b) => (a.turnOrder ?? 0) - (b.turnOrder ?? 0)),
    [game.players]
  );

  // Display order: the current user is always first ("You" on the left, like a
  // two-player game), then the remaining players in turn order.
  const displayPlayers = useMemo(() => {
    const mine = orderedPlayers.filter((p) => p.ulid === currentUserUlid);
    const others = orderedPlayers.filter((p) => p.ulid !== currentUserUlid);
    return [...mine, ...others];
  }, [orderedPlayers, currentUserUlid]);

  const myPlayer = game.players.find((p) => p.ulid === currentUserUlid);
  const isMyTurn = myPlayer?.isCurrentTurn ?? false;

  const isCreator = game.creatorUlid === currentUserUlid;
  const canStartNow = isPending && isCreator && game.players.length >= 2;

  // Open seats are the slots not yet filled and not awaiting a pending invite.
  const pendingInvitationCount = game.pendingInvitations.length;
  const openSeatCount = Math.max(
    0,
    game.maxPlayers - game.players.length - pendingInvitationCount
  );
  const openSeats = isPending ? openSeatCount : 0;

  const acceptedCount = game.players.length;
  const startLabel = `Start with ${acceptedCount} player${acceptedCount === 1 ? '' : 's'}`;

  const handleStartGame = () => {
    if (startGame.isPending) {
      return;
    }

    const pendingNote =
      pendingInvitationCount > 0
        ? ` ${pendingInvitationCount} pending invitation${pendingInvitationCount === 1 ? '' : 's'} will be cancelled.`
        : '';

    Alert.alert(
      'Start game?',
      `The game will start now with the ${acceptedCount} player${acceptedCount === 1 ? '' : 's'} who joined.${pendingNote}`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Start', onPress: () => startGame.mutate(game.ulid) },
      ]
    );
  };

  const statusModalPlayer = game.players.find(
    (p) => p.ulid === statusModalPlayerUlid
  );

  const lastMoveText = isGameFinished
    ? 'Game finished'
    : formatLastMove(game.lastMove, currentUserUlid, game.players);

  // Calculate bonus: either from tiles being placed now, or from the last move
  const currentBonus = calculateTilesPlayedBonus(tilesPlayed);
  const lastMoveBonus =
    game.lastMove?.type === 'play' && game.lastMove.tiles
      ? calculateTilesPlayedBonus(game.lastMove.tiles.length)
      : 0;

  // Show current bonus while placing tiles, otherwise show last move bonus
  const bonus = currentBonus > 0 ? currentBonus : lastMoveBonus;
  const showBonus = bonus > 0 && !isGameFinished;

  return (
    <View style={[styles.containerWrapper, compact && styles.compactWrapper]}>
      <BlurView intensity={40} tint={blurTint} style={styles.container}>
        {/* Equal-chip row keyed to the original roster size */}
        <View
          style={[
            styles.mainContent,
            isMultiplayer && styles.mainContentGrid,
            compact && styles.compactContent,
          ]}
          key={`roster-${game.maxPlayers}`}
        >
          {displayPlayers.map((player, index) => (
            <React.Fragment key={player.ulid}>
              <PlayerChip
                player={player}
                isSelf={player.ulid === currentUserUlid}
                isGameFinished={isGameFinished}
                isWinner={game.winnerUlid === player.ulid}
                showRackCount={showRackCount}
                gridItem={isMultiplayer}
                onStatusPress={() => setStatusModalPlayerUlid(player.ulid)}
              />
              {/* 2-player: tiles in bag sit between the two players. */}
              {!isMultiplayer && !isPending && index === 0 && (
                <View style={styles.inlineBag}>
                  <TilesBadge count={game.tilesRemaining} />
                </View>
              )}
            </React.Fragment>
          ))}

          {isPending &&
            game.pendingInvitations.map((invitation) => (
              <PendingSeatChip
                key={invitation.ulid}
                invitation={invitation}
                onRevoke={isCreator ? onRevokeInvitation : undefined}
                gridItem={isMultiplayer}
              />
            ))}

          {Array.from({ length: openSeats }).map((_, index) => (
            <InviteSeatChip
              key={`invite-seat-${index}`}
              onInvite={game.canInvite ? onInvite : undefined}
              gridItem={isMultiplayer}
            />
          ))}

          {isMultiplayer && game.status === 'active' && (
            <View style={styles.bagOverlay} pointerEvents="box-none">
              <TilesBadge count={game.tilesRemaining} floating />
            </View>
          )}
        </View>

        {/* The tiles-in-bag badge sits between the players (inline for two
            players, floating in the grid centre for 3-4), so the only row we
            ever add below is a compact turn timer, and only on your turn. */}
        {!isPending &&
          game.status === 'active' &&
          isMyTurn &&
          game.turnExpiresAt && (
            <View style={[styles.infoRow, styles.infoRowCompact]}>
              <View style={styles.infoSide}>
                <TurnTimer expiresAt={game.turnExpiresAt} isMyTurn={isMyTurn} />
              </View>
            </View>
          )}

        {/* Pending game: centered, confirmable start button */}
        {canStartNow && (
          <View style={styles.startRow}>
            <Pressable
              style={({ pressed }) => [
                styles.startButton,
                startGame.isPending && styles.startButtonDisabled,
                pressed && { opacity: 0.7 },
              ]}
              onPress={handleStartGame}
              disabled={startGame.isPending}
            >
              <MaterialCommunityIcons
                name="play"
                size={14}
                color={colors.onPrimary}
              />
              <Text style={styles.startButtonText}>{startLabel}</Text>
            </Pressable>
          </View>
        )}

        {/* Footer - tappable to navigate to move history */}
        <FooterHistory
          gameUlid={game.ulid}
          narrow={narrow}
          lastMoveText={lastMoveText}
          showBonus={showBonus}
          bonus={bonus}
        />
      </BlurView>

      <StatusInfoModal
        visible={statusModalPlayer !== undefined}
        onClose={() => setStatusModalPlayerUlid(null)}
        showBlankPending={statusModalPlayer?.hasReceivedBlank === false}
        showFreeSwap={statusModalPlayer?.hasFreeSwap === true}
      />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    containerWrapper: {
      marginHorizontal: 12,
      marginTop: 8,
      marginBottom: 8,
      borderRadius: 16,
      overflow: 'hidden',
      width: '100%',
      alignSelf: 'center',
    },
    container: {
      backgroundColor: colors.backgroundLight,
    },
    compactWrapper: {
      marginTop: 4,
      marginBottom: 4,
    },
    compactContent: {
      padding: 4,
    },
    mainContent: {
      flexDirection: 'row',
      alignItems: 'stretch',
      padding: 10,
      gap: 6,
    },
    // 3-4 players: wrap chips into two rows so each keeps the roomy 2-player
    // (avatar beside name) layout instead of being squeezed into four columns.
    // space-between spreads a full row of two to the edges and leaves a lone
    // bottom chip (3 players) aligned left with the right side empty.
    mainContentGrid: {
      flexWrap: 'wrap',
      alignItems: 'stretch',
      justifyContent: 'space-between',
      rowGap: 8,
    },
    gridSection: {
      flexGrow: 0,
      flexBasis: '41%',
      maxWidth: '41%',
    },
    // Floats the tiles-in-bag badge in the centre of the 2x2 grid (the gutter
    // between the chips), so it never needs a separate row of its own.
    bagOverlay: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: 'center',
      justifyContent: 'center',
    },
    playerSection: {
      flex: 1,
      minWidth: 0,
      padding: 8,
      borderRadius: 12,
      borderWidth: 2,
      borderColor: 'transparent',
      justifyContent: 'center',
    },
    placeholderSection: {
      justifyContent: 'center',
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      minWidth: 0,
    },
    chipLargeText: {
      flexDirection: 'column',
      alignItems: 'flex-start',
    },
    chipLeft: {
      opacity: 0.55,
    },
    playerInfo: {
      flex: 1,
      minWidth: 0,
    },
    playerInfoLargeText: {
      flex: 0,
      width: '100%',
    },
    avatarWrapper: {
      width: AVATAR_CONTAINER_SIZE,
      height: AVATAR_CONTAINER_SIZE,
      justifyContent: 'center',
      alignItems: 'center',
    },
    dimmedAvatar: {
      opacity: 0.6,
    },
    nameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 2,
    },
    playerName: {
      color: colors.textSecondary,
      fontSize: 11,
      flexShrink: 1,
    },
    leftScore: {
      opacity: 0.6,
    },
    resultBadge: {
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
    },
    wonBadge: {
      backgroundColor: colors.gameWon,
    },
    lostBadge: {
      backgroundColor: colors.gameLost,
    },
    resultBadgeText: {
      color: colors.onResult,
      fontSize: 8,
      fontWeight: '700',
      textTransform: 'uppercase',
    },
    lostBadgeText: {
      color: colors.onResult,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginTop: 3,
    },
    rackCount: {
      color: colors.textSecondary,
      fontSize: 10,
    },
    finishBonus: {
      color: colors.gameWon,
      fontSize: 9,
      fontWeight: '500',
    },
    leftTag: {
      color: colors.textMuted,
      fontSize: 8,
      fontWeight: '700',
      letterSpacing: 0.5,
      textTransform: 'uppercase',
    },
    pendingTag: {
      color: colors.textSecondary,
      fontSize: 8,
      fontWeight: '700',
      letterSpacing: 0.3,
      textTransform: 'uppercase',
      marginTop: 3,
      fontStyle: 'italic',
    },
    statusDots: {
      flexDirection: 'row',
      gap: 3,
    },
    dot: {
      width: 5,
      height: 5,
      borderRadius: 2.5,
    },
    blankDot: {
      backgroundColor: '#FF6B6B',
    },
    swapDot: {
      backgroundColor: '#4A90D9',
    },
    infoRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 10,
      paddingBottom: 8,
      minHeight: 4,
      gap: 8,
    },
    infoRowCompact: {
      paddingTop: 0,
      paddingBottom: 6,
      marginTop: -2,
    },
    infoSide: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flex: 1,
      minWidth: 0,
    },
    infoSideRight: {
      justifyContent: 'flex-end',
    },
    inlineBag: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 2,
    },
    tilesBadge: {
      backgroundColor: colors.primary,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 10,
      alignItems: 'center',
    },
    // Floating variant for the grid centre: a ring in the bar's base colour plus
    // a shadow so it reads as a token sitting above the chips, not a glitch.
    tilesBadgeFloating: {
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 12,
      borderWidth: 3,
      borderColor: colors.background,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.35,
      shadowRadius: 5,
      elevation: 6,
    },
    tilesLabel: {
      color: colors.onPrimary,
      fontSize: 7,
    },
    startRow: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 10,
      paddingBottom: 8,
    },
    startButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.primary,
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 10,
    },
    startButtonDisabled: {
      opacity: 0.5,
    },
    startButtonText: {
      color: colors.onPrimary,
      fontSize: 11,
      fontWeight: '600',
    },
    footer: {
      backgroundColor: colors.scoreFooterBackground,
      paddingVertical: 7,
      paddingHorizontal: 12,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    footerPressed: {
      backgroundColor: colors.scoreFooterPressed,
    },
    footerLargeText: {
      flexDirection: 'column',
      alignItems: 'stretch',
      gap: 4,
    },
    footerContent: {
      flexDirection: 'row',
      alignItems: 'center',
      flex: 1,
    },
    footerRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    footerContentLargeText: {
      flex: 0,
    },
    bonusTextLargeText: {
      flex: 1,
    },
    lastMoveText: {
      color: colors.textSecondary,
      fontSize: 11,
      fontStyle: 'italic',
      flex: 1,
    },
    bonusText: {
      color: colors.gameWon,
      fontSize: 10,
      fontWeight: '500',
    },
    inviteSeat: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      borderWidth: 1.5,
      borderColor: colors.border,
      borderStyle: 'dashed',
    },
    invitePrompt: {
      color: colors.textSecondary,
      fontSize: 11,
    },
    inviteButton: {
      width: AVATAR_SIZE,
      height: AVATAR_SIZE,
      borderRadius: AVATAR_SIZE / 2,
      backgroundColor: colors.primary,
      justifyContent: 'center',
      alignItems: 'center',
    },
    inviteText: {
      color: colors.onPrimary,
      fontSize: 18,
      fontWeight: '600',
      textAlign: 'center',
      lineHeight: 18,
    },
    pendingAvatarContainer: {
      position: 'relative',
    },
    revokeOverlay: {
      position: 'absolute',
      // Android clips children to the rounded `playerSection` (borderRadius),
      // so the badge must stay within the avatar's bounds. iOS doesn't clip,
      // so it can keep floating slightly outside the avatar.
      top: Platform.OS === 'android' ? 0 : -2,
      right: Platform.OS === 'android' ? 0 : -2,
      width: 14,
      height: 14,
      borderRadius: 7,
      backgroundColor: '#E91E63',
      justifyContent: 'center',
      alignItems: 'center',
    },
    revokeIcon: {
      color: colors.textPrimary,
      fontSize: 12,
      fontWeight: 'bold',
      lineHeight: 14,
    },
  });
