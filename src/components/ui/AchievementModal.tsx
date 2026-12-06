import type { ThemeColors } from '../../config/theme';
import { useThemeColors, useThemedStyles } from '../../hooks/useThemeColors';
import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { BaseModal } from './BaseModal';
import { Button } from './Button';
import { FadeSlideIn } from './FadeSlideIn';
import { SPACING } from '../../config/constants';
import type { Achievement } from '../../types';

interface AchievementModalProps {
  visible: boolean;
  achievement: Achievement | null;
  onDismiss: () => void;
  onShow?: () => void;
  onClosed?: () => void;
}

export function AchievementModal({
  visible,
  achievement,
  onDismiss,
  onShow,
  onClosed,
}: AchievementModalProps) {
  const colors = useThemeColors();
  const styles = useThemedStyles(createStyles);
  // Keep the closing card mounted until its native dismissal completes.
  const [lastAchievement, setLastAchievement] = useState(achievement);
  if (achievement && achievement !== lastAchievement) {
    setLastAchievement(achievement);
  }
  const displayedAchievement = achievement ?? lastAchievement;
  if (!displayedAchievement) return null;

  return (
    <BaseModal
      visible={visible}
      onClose={onDismiss}
      onShow={onShow}
      onClosed={onClosed}
      overlayOpacity={0.7}
      backdropBlur
      contentStyle={styles.modal}
    >
      <View style={styles.content}>
        <FadeSlideIn delay={0} visible={visible}>
          <Text style={styles.achievementLabel}>Achievement Unlocked!</Text>
        </FadeSlideIn>
        <FadeSlideIn delay={80} visible={visible}>
          <View style={styles.iconContainer}>
            <Text style={styles.iconText}>{displayedAchievement.icon}</Text>
          </View>
        </FadeSlideIn>
        <FadeSlideIn delay={160} visible={visible}>
          <Text style={styles.title}>{displayedAchievement.name}</Text>
        </FadeSlideIn>
        <FadeSlideIn delay={240} visible={visible}>
          <Text style={styles.description}>
            {displayedAchievement.description}
          </Text>
        </FadeSlideIn>
        <FadeSlideIn delay={320} visible={visible} fullWidth>
          <Button
            label="Awesome!"
            onPress={onDismiss}
            color={colors.primary}
            fullWidth
            rounded
            size="lg"
          />
        </FadeSlideIn>
      </View>
    </BaseModal>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    modal: {
      padding: SPACING.xxxl,
    },
    content: {
      alignItems: 'center',
      width: '100%',
    },
    achievementLabel: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.primary,
      textTransform: 'uppercase',
      letterSpacing: 1,
      marginBottom: SPACING.lg,
    },
    iconContainer: {
      width: 100,
      height: 100,
      borderRadius: 50,
      backgroundColor: colors.backgroundLight,
      justifyContent: 'center',
      alignItems: 'center',
      marginBottom: SPACING.xl,
      borderWidth: 3,
      borderColor: colors.primary,
    },
    iconText: {
      fontSize: 48,
    },
    title: {
      fontSize: 24,
      fontWeight: 'bold',
      color: colors.textPrimary,
      marginBottom: SPACING.md,
      textAlign: 'center',
    },
    description: {
      fontSize: 16,
      color: colors.textSecondary,
      textAlign: 'center',
      marginBottom: SPACING.xxl,
      lineHeight: 22,
    },
  });
