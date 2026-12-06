import React, { useEffect, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  useReducedMotion,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { BaseModal } from '../ui/BaseModal';
import {
  GameResultArtwork,
  type ResultPresentation,
} from './GameResultArtwork';
import { useThemeColors, useThemedStyles } from '../../hooks/useThemeColors';
import type { ThemeColors } from '../../config/theme';
import type { Player } from '../../types';

type Outcome = 'won' | 'lost' | 'draw';
type ResultProps = {
  outcome: Outcome;
  players: Pick<Player, 'ulid' | 'username' | 'score'>[];
  currentUserUlid: string;
  onDismiss: () => void;
};

const PRESENTATIONS = {
  won: [
    {
      title: 'Beautifully played.',
      note: 'A little wordplay. A big finish.',
      accent: '#E8B85D',
    },
    {
      title: "You're on a roll.",
      note: 'The words aligned in your favor.',
      accent: '#B5A0F3',
    },
    {
      title: 'What a finish.',
      note: 'That calls for a little celebration.',
      accent: '#F3A56D',
    },
    {
      title: 'A well-earned win.',
      note: 'Good words. Great company.',
      accent: '#83C5A5',
    },
    {
      title: 'Take a bow.',
      note: 'You made every letter count.',
      accent: '#E8A6BE',
    },
  ],
  lost: [
    {
      title: 'A game well played.',
      note: 'There are more good words ahead.',
      accent: '#9AB9D8',
    },
    {
      title: 'Every game grows you.',
      note: 'A little rain. A fresh perspective.',
      accent: '#85BEC5',
    },
    {
      title: 'Not your night.',
      note: 'The next good word is still out there.',
      accent: '#B4A6D8',
    },
    {
      title: 'A fresh start awaits.',
      note: 'New letters. New possibilities.',
      accent: '#9ABB9B',
    },
    {
      title: 'Turn the page.',
      note: 'Every round writes a different story.',
      accent: '#CDB79A',
    },
  ],
} as const;

export function GameResultContent({
  outcome,
  players,
  currentUserUlid,
  onDismiss,
  presentation,
}: ResultProps & { presentation: ResultPresentation }) {
  const colors = useThemeColors();
  const styles = useThemedStyles(createStyles);
  const reducedMotion = useReducedMotion();
  const { height } = useWindowDimensions();
  const config =
    outcome === 'draw'
      ? {
          title: 'Perfectly matched.',
          note: 'Some games are too close to call.',
          accent: colors.primary,
        }
      : PRESENTATIONS[outcome][presentation];
  const progress = useSharedValue(reducedMotion ? 1 : 0);
  useEffect(() => {
    progress.value = reducedMotion
      ? 1
      : withDelay(450, withTiming(1, { duration: 450 }));
  }, [progress, reducedMotion]);
  const reveal = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * 14 }],
  }));

  return (
    <ScrollView
      style={{ maxHeight: height * 0.82 }}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Text style={[styles.eyebrow, { color: config.accent }]}>
        {outcome === 'won'
          ? 'A WORDSTOCKT VICTORY'
          : outcome === 'lost'
            ? 'UNTIL THE NEXT ROUND'
            : 'EVENLY MATCHED'}
      </Text>
      {outcome === 'draw' ? (
        <Text style={styles.draw}>DRAW</Text>
      ) : (
        <GameResultArtwork
          won={outcome === 'won'}
          presentation={presentation}
          accent={config.accent}
          reducedMotion={reducedMotion}
        />
      )}
      <Animated.View style={reveal}>
        <Text
          accessibilityRole="header"
          accessibilityLabel={
            outcome === 'draw'
              ? 'Draw'
              : outcome === 'won'
                ? 'You won'
                : 'You lost'
          }
          style={styles.title}
        >
          {config.title}
        </Text>
        <Text style={styles.note}>{config.note}</Text>
        <View style={styles.scorecard}>
          <Text style={styles.scoreHeading}>FINAL SCORE</Text>
          {players.map((player) => (
            <View key={player.ulid} style={styles.scoreRow}>
              <Text
                style={[
                  styles.player,
                  player.ulid === currentUserUlid && {
                    color: colors.textPrimary,
                  },
                ]}
              >
                {player.ulid === currentUserUlid ? 'You' : player.username}
              </Text>
              <Text style={styles.score}>{player.score}</Text>
            </View>
          ))}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Continue"
          onPress={onDismiss}
          style={({ pressed }) => [
            styles.continue,
            { backgroundColor: config.accent, opacity: pressed ? 0.8 : 1 },
          ]}
        >
          <Text style={styles.continueText}>Continue</Text>
        </Pressable>
      </Animated.View>
    </ScrollView>
  );
}

export function GameResultModal({
  visible,
  onClosed,
  ...props
}: ResultProps & { visible: boolean; onClosed?: () => void }) {
  const [presentation] = useState(
    () => Math.floor(Math.random() * 5) as ResultPresentation
  );
  const reducedMotion = useReducedMotion();
  return (
    <BaseModal
      visible={visible}
      onClose={props.onDismiss}
      onClosed={onClosed}
      overlayOpacity={0.7}
      backdropBlur
      reduceMotion={reducedMotion}
      contentStyle={modalStyle}
    >
      <GameResultContent {...props} presentation={presentation} />
    </BaseModal>
  );
}

const modalStyle = { padding: 24, borderRadius: 28 };
const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    content: { paddingVertical: 6 },
    eyebrow: {
      fontSize: 10,
      letterSpacing: 2.2,
      fontWeight: '700',
      textAlign: 'center',
      marginTop: 5,
    },
    draw: {
      fontSize: 44,
      fontWeight: '800',
      color: colors.primary,
      textAlign: 'center',
      marginVertical: 60,
    },
    title: {
      fontSize: 26,
      fontWeight: '800',
      color: colors.textPrimary,
      textAlign: 'center',
      letterSpacing: -0.6,
    },
    note: {
      fontSize: 14,
      color: colors.textSecondary,
      textAlign: 'center',
      marginTop: 10,
      marginBottom: 24,
    },
    scorecard: {
      backgroundColor: colors.background,
      borderRadius: 16,
      padding: 16,
      gap: 10,
    },
    scoreHeading: {
      fontSize: 9,
      fontWeight: '700',
      letterSpacing: 2,
      color: colors.textMuted,
      marginBottom: 3,
    },
    scoreRow: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
    player: {
      color: colors.textSecondary,
      fontSize: 15,
      flex: 1,
      flexShrink: 1,
    },
    score: {
      color: colors.textPrimary,
      fontSize: 22,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    continue: {
      minHeight: 52,
      padding: 14,
      borderRadius: 16,
      justifyContent: 'center',
      alignItems: 'center',
      marginTop: 20,
    },
    continueText: { color: '#172235', fontSize: 16, fontWeight: '700' },
  });
