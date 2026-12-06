import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useVerticalBarEdgeIOS } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlowingBackground } from './GlowingBackground';
import { useThemeColors } from '../../hooks/useThemeColors';

/**
 * Opaque background for every stack screen. Each screen paints its own
 * background (and glow) so screens never show through each other during
 * push, pop and the swipe-back gesture. Content is padded below the
 * transparent native header, which floats over the glow.
 */
export function ScreenBackground({ children }: { children: React.ReactNode }) {
  const colors = useThemeColors();
  const isFocused = useIsFocused();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const railEdge = useVerticalBarEdgeIOS();

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <GlowingBackground paused={!isFocused} />
      <View
        style={[
          styles.content,
          {
            paddingTop: Math.max(insets.top, headerHeight),
            // The system rail needs 84pt even while safe-area updates settle.
            paddingLeft: Math.max(insets.left, railEdge === 'leading' ? 84 : 0),
            paddingRight: Math.max(
              insets.right,
              railEdge === 'trailing' ? 84 : 0
            ),
            paddingBottom: insets.bottom,
          },
        ]}
      >
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
});
