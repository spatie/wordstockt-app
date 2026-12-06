import React, { useCallback, useEffect, useRef } from 'react';
import { Text, Pressable, StyleSheet } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { AnimatedLogoTile } from './AnimatedLogoTile';
import { useThemeColors } from '../../hooks/useThemeColors';
import { SPACING } from '../../config/constants';

export function HeaderLogo() {
  const colors = useThemeColors();
  const logoAnimationTrigger = useSharedValue(0);
  const logoResetTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  useEffect(
    () => () => {
      if (logoResetTimeoutRef.current) {
        clearTimeout(logoResetTimeoutRef.current);
      }
    },
    []
  );

  const handleLogoPress = useCallback(() => {
    logoAnimationTrigger.set(logoAnimationTrigger.get() === 0 ? 1 : 0);
    if (logoResetTimeoutRef.current) {
      clearTimeout(logoResetTimeoutRef.current);
    }
    logoResetTimeoutRef.current = setTimeout(() => {
      logoAnimationTrigger.set(0);
    }, 600);
  }, [logoAnimationTrigger]);

  return (
    <Pressable
      style={({ pressed }) => [
        styles.container,
        { opacity: pressed ? 0.8 : 1 },
      ]}
      onPress={handleLogoPress}
    >
      <AnimatedLogoTile
        letter="W"
        size="small"
        animationTrigger={logoAnimationTrigger}
        delay={0}
      />
      <AnimatedLogoTile
        letter="S"
        size="small"
        animationTrigger={logoAnimationTrigger}
        delay={50}
      />
      <Text
        allowFontScaling={false}
        style={[styles.title, { color: colors.textPrimary }]}
      >
        WordStockt
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
    marginLeft: SPACING.sm,
    lineHeight: 24,
  },
});
