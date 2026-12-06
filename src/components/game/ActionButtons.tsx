import { isLightAppearance, type ThemeColors } from '../../config/theme';
import {
  useAppearance,
  useThemeColors,
  useThemedStyles,
} from '../../hooks/useThemeColors';
import React, { useCallback, useEffect, useRef } from 'react';
import {
  View,
  StyleSheet,
  Pressable,
  Text,
  ActivityIndicator,
  AppState,
  useWindowDimensions,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  RadialGradient,
  Stop,
} from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { MenuView } from '@react-native-menu/menu';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedProps,
  useReducedMotion,
  cancelAnimation,
  ReduceMotion,
  withRepeat,
  withTiming,
  withSpring,
  interpolateColor,
  Easing,
} from 'react-native-reanimated';
import { LAYOUT } from '../../config/constants';
import { holdHaptics, PLAY_HOLD } from '../../../modules/hold-haptics';

interface ActionButtonsProps {
  compact?: boolean;
  narrow?: boolean;
  onRecall: () => void;
  onPass: () => void;
  onPlay: () => void;
  onPlayImmediately: () => Promise<void>;
  draftKey?: string;
  onMix?: () => void;
  onSwap?: () => void;
  onResign?: () => void;
  onDictionary?: () => void;
  canPlay: boolean;
  isLoading: boolean;
  disabled: boolean;
  isMyTurn?: boolean;
  pendingScore?: number;
  hasPendingTiles?: boolean;
}

function SmallActionButton({
  iconName,
  label,
  onPress,
  disabled,
}: {
  iconName: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress?: () => void;
  disabled: boolean;
}) {
  const colors = useThemeColors();
  const styles = useThemedStyles(createStyles);
  const isDisabled = disabled || !onPress;
  const opacity = useSharedValue(isDisabled ? 0.72 : 1);

  useEffect(() => {
    opacity.value = withTiming(isDisabled ? 0.72 : 1, { duration: 200 });
  }, [isDisabled, opacity]);

  const wrapperStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return (
    <Animated.View style={[styles.smallActionButtonWrapper, wrapperStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        style={({ pressed }) => [
          styles.smallActionButton,
          pressed &&
            !isDisabled && {
              opacity: 0.85,
              transform: [{ translateY: 2 }, { scale: 0.96 }],
            },
        ]}
        onPress={onPress}
        disabled={isDisabled}
      >
        <Ionicons
          name={iconName}
          size={20}
          color={isDisabled ? colors.textMuted : colors.textPrimary}
        />
        <Text
          maxFontSizeMultiplier={2}
          style={[
            styles.smallActionLabel,
            isDisabled && styles.actionTextDisabled,
          ]}
        >
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const HOLD_DURATION = PLAY_HOLD.durationMs;
const HALO_RADIUS = 48;

export function ActionButtons({
  compact = false,
  narrow = false,
  onRecall,
  onPass,
  onPlay,
  onPlayImmediately,
  draftKey,
  onMix,
  onSwap,
  onResign,
  onDictionary,
  canPlay,
  isLoading,
  disabled,
  isMyTurn = true,
  pendingScore = 0,
  hasPendingTiles = false,
}: ActionButtonsProps) {
  const appearance = useAppearance();
  const colors = useThemeColors();
  const styles = useThemedStyles(createStyles);
  const { fontScale } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const largeText = fontScale > 1.5;
  const playSize = Math.max(PLAY_SIZE, Math.ceil(44 * Math.min(fontScale, 2)));
  const turnDisabled = disabled || !isMyTurn;
  const recallDisabled = disabled || !hasPendingTiles;
  const playDisabled = !canPlay || disabled || isLoading || !isMyTurn;
  const playActive = canPlay && !disabled && isMyTurn;
  const lightTheme = isLightAppearance(appearance);
  const aurora = appearance !== 'monochrome' && !reducedMotion;
  const labelColor = playDisabled
    ? colors.textMuted
    : lightTheme
      ? colors.onPrimary
      : colors.background;

  // PLAY button animations
  // progress: 0 = disabled, 1 = active
  const playProgress = useSharedValue(playActive ? 1 : 0);
  const pulseScale = useSharedValue(1);
  const pressScale = useSharedValue(1);
  const holdProgress = useSharedValue(0);
  const holdVisible = useSharedValue(0);
  const haloOpacity = useSharedValue(0);
  const completionGlow = useSharedValue(0);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const charging = useRef(false);
  const suppressTap = useRef(false);
  const submitting = useRef(false);

  const resetHold = useCallback(() => {
    if (holdTimer.current !== null) clearTimeout(holdTimer.current);
    holdTimer.current = null;
    charging.current = false;
    cancelAnimation(holdProgress);
    holdVisible.value = 0;
    // Freeze the arc while its light dissipates; native cancellation and the
    // interior elapsed-time fill still stop immediately.
    haloOpacity.value = reducedMotion ? 0 : withTiming(0, { duration: 120 });
    pressScale.value = 1;
  }, [holdProgress, holdVisible, haloOpacity, pressScale, reducedMotion]);

  const cancelCharge = useCallback(() => {
    suppressTap.current = true;
    resetHold();
    void holdHaptics?.stop().catch(() => {});
  }, [resetHold]);

  const cancelHold = useCallback(() => {
    cancelCharge();
    cancelAnimation(haloOpacity);
    haloOpacity.value = 0;
    cancelAnimation(completionGlow);
    completionGlow.value = 0;
  }, [cancelCharge, completionGlow, haloOpacity]);

  useEffect(() => {
    // A completed charge may leave a brief visual bloom while the request is
    // busy. Eligibility changes still stop any in-progress charge immediately.
    if (playDisabled) cancelCharge();
    return cancelCharge;
  }, [playDisabled, draftKey, cancelCharge]);
  useFocusEffect(useCallback(() => cancelHold, [cancelHold]));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') cancelHold();
    });
    return () => subscription.remove();
  }, [cancelHold]);

  const beginHold = () => {
    if (playDisabled || submitting.current || charging.current) return;
    cancelAnimation(completionGlow);
    completionGlow.value = 0;
    resetHold();
    suppressTap.current = true;
    charging.current = true;
    // Native calls run serially on the main queue. Never restart or complete a
    // gesture from its async start result: it may resolve after cancellation.
    void holdHaptics?.start(PLAY_HOLD).catch(() => {});
    holdVisible.value = 1;
    holdProgress.value = 0;
    haloOpacity.value = 0;
    haloOpacity.value = withTiming(1, { duration: 220 });
    // This is elapsed-time feedback, not decorative motion: keep it gradual
    // even when Reduce Motion disables the spring and idle pulse.
    holdProgress.value = withTiming(1, {
      duration: HOLD_DURATION,
      easing: Easing.linear,
      reduceMotion: ReduceMotion.Never,
    });
    holdTimer.current = setTimeout(() => {
      if (!charging.current || submitting.current) return;
      submitting.current = true;
      resetHold();
      if (aurora) {
        completionGlow.value = 1;
        completionGlow.value = withTiming(0, { duration: 300 });
      }
      // Completion acknowledges the hold, not acceptance by the server.
      void holdHaptics?.complete().catch(() => {});
      void onPlayImmediately().finally(() => {
        submitting.current = false;
      });
    }, HOLD_DURATION);
  };

  const endHold = () => {
    resetHold();
    void holdHaptics?.stop().catch(() => {});
    if (!reducedMotion) {
      pressScale.value = withSpring(1, { damping: 12, stiffness: 260 });
    }
  };

  const fillProps = useAnimatedProps(() => {
    const progress = Math.max(0, Math.min(holdProgress.value, 1));
    const angle = progress * Math.PI * 2 - Math.PI / 2;
    const x = 36 + Math.cos(angle) * 36;
    const y = 36 + Math.sin(angle) * 36;
    return {
      d:
        progress === 1
          ? 'M36 0 A36 36 0 1 1 36 72 A36 36 0 1 1 36 0 Z'
          : `M36 36 L36 0 A36 36 0 ${progress > 0.5 ? 1 : 0} 1 ${x} ${y} Z`,
    };
  });
  const fillStyle = useAnimatedStyle(() => ({ opacity: holdVisible.value }));
  const haloStyle = useAnimatedStyle(() => ({
    opacity: Math.max(
      aurora
        ? haloOpacity.value * (0.55 + holdProgress.value * 0.45)
        : holdVisible.value,
      completionGlow.value
    ),
  }));
  const bloomProps = useAnimatedProps(() => ({
    r: HALO_RADIUS + (1 - completionGlow.value) * 3,
    opacity: completionGlow.value,
  }));
  const auroraStyle = useAnimatedStyle(() => ({
    opacity: 0.35 + holdProgress.value * 0.65,
    transform: [
      { rotate: `${holdProgress.value * 65 - 25}deg` },
      { scale: 0.94 + holdProgress.value * 0.06 },
    ],
  }));
  const haloProps = useAnimatedProps(() => {
    const progress = Math.max(0, Math.min(holdProgress.value, 0.9999));
    const angle = progress * Math.PI * 2 - Math.PI / 2;
    return {
      d: `M36 ${36 - HALO_RADIUS} A${HALO_RADIUS} ${HALO_RADIUS} 0 ${progress > 0.5 ? 1 : 0} 1 ${36 + Math.cos(angle) * HALO_RADIUS} ${36 + Math.sin(angle) * HALO_RADIUS}`,
    };
  });
  const pointProps = useAnimatedProps(() => {
    const angle = holdProgress.value * Math.PI * 2 - Math.PI / 2;
    return {
      cx: 36 + Math.cos(angle) * HALO_RADIUS,
      cy: 36 + Math.sin(angle) * HALO_RADIUS,
    };
  });

  useEffect(() => {
    if (playActive) {
      playProgress.value = withTiming(1, { duration: 250 });
      pulseScale.value = reducedMotion
        ? 1
        : withRepeat(
            withTiming(1.05, {
              duration: 1000,
              easing: Easing.inOut(Easing.ease),
            }),
            -1,
            true
          );
    } else {
      playProgress.value = withTiming(0, { duration: 250 });
      pulseScale.value = withSpring(1, { damping: 15, stiffness: 120 });
    }
  }, [playActive, playProgress, pulseScale, reducedMotion]);

  const playAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { scale: (holdVisible.value ? 1 : pulseScale.value) * pressScale.value },
    ],
    backgroundColor: interpolateColor(
      playProgress.value,
      [0, 1],
      [colors.buttonSecondary, colors.primary]
    ),
    shadowOpacity: playProgress.value * 0.4,
  }));

  return (
    <View
      style={[
        styles.container,
        compact && styles.compactContainer,
        narrow && styles.narrowContainer,
      ]}
    >
      {/* Everyday actions up front; rarer ones in the More menu */}
      <View style={styles.actionsRow}>
        {!largeText &&
          (hasPendingTiles ? (
            <SmallActionButton
              iconName="arrow-undo-outline"
              label="Recall"
              onPress={onRecall}
              disabled={recallDisabled}
            />
          ) : (
            <SmallActionButton
              iconName="shuffle-outline"
              label="Shuffle"
              onPress={onMix}
              disabled={disabled}
            />
          ))}
        {!largeText && (
          <SmallActionButton
            iconName="swap-horizontal-outline"
            label="Swap"
            onPress={onSwap}
            disabled={turnDisabled}
          />
        )}
        <MenuView
          testID="more-actions"
          style={styles.smallActionButtonWrapper}
          shouldOpenOnLongPress={false}
          actions={[
            ...(largeText
              ? [
                  {
                    id: hasPendingTiles ? 'recall' : 'shuffle',
                    title: hasPendingTiles ? 'Recall' : 'Shuffle',
                    image: hasPendingTiles ? 'arrow.uturn.backward' : 'shuffle',
                    attributes: {
                      disabled: hasPendingTiles
                        ? recallDisabled
                        : disabled || !onMix,
                    },
                  },
                  {
                    id: 'swap',
                    title: 'Swap',
                    image: 'arrow.left.arrow.right',
                    attributes: { disabled: turnDisabled || !onSwap },
                  },
                ]
              : []),
            {
              id: 'pass',
              title: 'Pass',
              image: 'forward.end',
              attributes: { disabled: turnDisabled },
            },
            {
              id: 'dictionary',
              title: 'Dictionary',
              image: 'book',
              attributes: { disabled: !onDictionary },
            },
            {
              id: 'resign',
              title: 'Resign',
              image: 'flag',
              attributes: {
                destructive: true,
                disabled: disabled || !onResign,
              },
            },
          ]}
          onPressAction={({ nativeEvent }) => {
            if (nativeEvent.event === 'shuffle' && !disabled) onMix?.();
            if (nativeEvent.event === 'recall' && !recallDisabled) onRecall();
            if (nativeEvent.event === 'swap' && !turnDisabled) onSwap?.();
            if (nativeEvent.event === 'pass') onPass();
            if (nativeEvent.event === 'dictionary') onDictionary?.();
            if (nativeEvent.event === 'resign') onResign?.();
          }}
        >
          <View
            accessible
            accessibilityRole="button"
            accessibilityLabel={largeText ? 'Actions' : 'More'}
            style={styles.smallActionButton}
          >
            <Ionicons
              name="ellipsis-horizontal"
              size={20}
              color={colors.textPrimary}
            />
            <Text maxFontSizeMultiplier={2} style={styles.smallActionLabel}>
              {largeText ? 'Actions' : 'More'}
            </Text>
          </View>
        </MenuView>
      </View>

      {/* Round PLAY button */}
      <AnimatedPressable
        accessibilityRole="button"
        accessibilityLabel="Play"
        accessibilityHint="Tap to review your move. Long press, then keep holding for two seconds to play without confirmation. Release early to cancel the charge."
        accessibilityState={{ disabled: playDisabled, busy: isLoading }}
        style={[
          styles.playButton,
          { width: playSize, height: playSize, borderRadius: playSize / 2 },
          playAnimatedStyle,
        ]}
        onPress={() => {
          if (!playDisabled && !submitting.current && !suppressTap.current)
            onPlay();
        }}
        onAccessibilityTap={() => {
          if (!playDisabled && !submitting.current) onPlay();
        }}
        onTouchStart={() => {
          suppressTap.current = false;
        }}
        onPressIn={() => {
          if (!playDisabled && !submitting.current) {
            pressScale.value = reducedMotion
              ? 1
              : withSpring(0.96, { damping: 15, stiffness: 400 });
          }
        }}
        onLongPress={beginHold}
        onPressOut={endHold}
        onTouchCancel={cancelHold}
        disabled={playDisabled}
      >
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            {
              position: 'absolute',
              top: -24,
              left: -24,
              width: playSize + 48,
              height: playSize + 48,
            },
            haloStyle,
          ]}
        >
          {aurora && (
            <Animated.View style={[StyleSheet.absoluteFill, auroraStyle]}>
              <Svg width="100%" height="100%" viewBox="-24 -24 120 120">
                <Defs>
                  {['#47CFFF', '#8B7CFF', '#4F99FF'].map((color, index) => (
                    <RadialGradient id={`aurora-${index}`} key={color}>
                      <Stop offset="0" stopColor={color} stopOpacity={0.65} />
                      <Stop
                        offset="0.45"
                        stopColor={color}
                        stopOpacity={0.25}
                      />
                      <Stop offset="1" stopColor={color} stopOpacity={0} />
                    </RadialGradient>
                  ))}
                </Defs>
                <Circle cx={12} cy={4} r={20} fill="url(#aurora-0)" />
                <Circle cx={76} cy={36} r={20} fill="url(#aurora-1)" />
                <Circle cx={20} cy={72} r={20} fill="url(#aurora-2)" />
              </Svg>
            </Animated.View>
          )}
          <Svg width="100%" height="100%" viewBox="-24 -24 120 120">
            <Defs>
              <LinearGradient
                id="aurora-progress"
                x1="0%"
                y1="0%"
                x2="100%"
                y2="100%"
              >
                <Stop offset="0" stopColor="#62DEFF" />
                <Stop offset="0.5" stopColor="#639EFF" />
                <Stop offset="1" stopColor="#B69AFF" />
              </LinearGradient>
            </Defs>
            {aurora &&
              [10, 4, 1.5].map((width) => (
                <AnimatedCircle
                  key={`bloom-${width}`}
                  cx={36}
                  cy={36}
                  animatedProps={bloomProps}
                  fill="none"
                  stroke="url(#aurora-progress)"
                  strokeWidth={width}
                  strokeOpacity={width === 1.5 ? 0.7 : 0.12}
                />
              ))}
            <Circle
              cx={36}
              cy={36}
              r={HALO_RADIUS}
              fill="none"
              stroke={colors.primary}
              strokeWidth={1}
              opacity={0.18}
            />
            {(aurora
              ? [
                  { width: 14, opacity: 0.08 },
                  { width: 9, opacity: 0.13 },
                  { width: 5, opacity: 0.22 },
                  { width: 1.8, opacity: 1 },
                ]
              : [{ width: 1.8, opacity: 1 }]
            ).map(({ width, opacity }) => (
              <AnimatedPath
                key={width}
                animatedProps={haloProps}
                fill="none"
                stroke={aurora ? 'url(#aurora-progress)' : colors.primaryLight}
                strokeWidth={width}
                strokeOpacity={opacity}
                strokeLinecap="round"
              />
            ))}
            {aurora && (
              <AnimatedCircle
                animatedProps={pointProps}
                r={3.5}
                fill="#9CEAFF"
                opacity={0.35}
              />
            )}
            {aurora && (
              <AnimatedCircle
                animatedProps={pointProps}
                r={1.6}
                fill={lightTheme ? '#278CB8' : '#FFFFFF'}
              />
            )}
          </Svg>
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[StyleSheet.absoluteFill, fillStyle]}
        >
          <Svg width="100%" height="100%" viewBox="0 0 72 72">
            <AnimatedPath
              fill={lightTheme ? '#000000' : '#FFFFFF'}
              fillOpacity={0.3}
              animatedProps={fillProps}
            />
          </Svg>
        </Animated.View>
        <View style={styles.playContent}>
          {isLoading ? (
            <ActivityIndicator color={labelColor} />
          ) : (
            <>
              <Text
                maxFontSizeMultiplier={2}
                style={[
                  styles.playText,
                  { color: labelColor },
                  playDisabled && styles.playTextDisabled,
                ]}
              >
                PLAY
              </Text>
              {pendingScore > 0 && (
                <Text
                  maxFontSizeMultiplier={2}
                  style={[
                    styles.playScore,
                    { color: labelColor },
                    playDisabled && styles.playTextDisabled,
                  ]}
                >
                  {pendingScore}
                </Text>
              )}
            </>
          )}
        </View>
      </AnimatedPressable>
    </View>
  );
}

const PLAY_SIZE = 72;

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 24,
      paddingHorizontal: 26,
      paddingBottom: 24,
      gap: 28,
      maxWidth: LAYOUT.gameControlsMaxWidth,
      width: '100%',
      alignSelf: 'center',
    },
    compactContainer: {
      paddingVertical: 12,
      paddingBottom: 12,
    },
    narrowContainer: {
      paddingHorizontal: 8,
      paddingVertical: 4,
      paddingBottom: 4,
      gap: 8,
    },
    actionsRow: {
      flex: 1,
      flexDirection: 'row',
      gap: 8,
    },
    smallActionButtonWrapper: {
      flex: 1,
    },
    smallActionButton: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 56,
      paddingVertical: 8,
      backgroundColor: colors.backgroundLight,
      borderRadius: 14,
    },
    smallActionLabel: {
      fontSize: 12,
      color: colors.textSecondary,
      marginTop: 3,
    },
    actionTextDisabled: {
      color: colors.textMuted,
    },
    playButton: {
      width: PLAY_SIZE,
      height: PLAY_SIZE,
      borderRadius: PLAY_SIZE / 2,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 0 },
      shadowOpacity: 0.4,
      shadowRadius: 8,
      elevation: 8,
    },
    playContent: {
      alignItems: 'center',
      minWidth: 46,
      paddingHorizontal: 4,
      paddingVertical: 4,
      justifyContent: 'center',
    },
    playText: {
      color: colors.onPrimary,
      fontSize: 13,
      fontWeight: 'bold',
      letterSpacing: 1,
    },
    playTextDisabled: {
      opacity: 0.65,
    },
    playScore: {
      color: colors.onPrimary,
      opacity: 0.75,
      fontSize: 11,
      fontWeight: '600',
      marginTop: 1,
    },
  });
