import React from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { appearances, getMultiplierColors, palettes } from '../../config/theme';
import { useThemeColors } from '../../hooks/useThemeColors';
import { BoardArtwork } from '../ui/BoardArtwork';
import Svg, { G, Rect, Text as SvgText } from 'react-native-svg';
import {
  APPEARANCE_NAMES,
  useAppearanceStore,
} from '../../stores/appearanceStore';

export function ThemePicker({ showHeading = true }: { showHeading?: boolean }) {
  const appearance = useAppearanceStore((state) => state.appearance);
  const setAppearance = useAppearanceStore((state) => state.setAppearance);
  const followSystem = useAppearanceStore((state) => state.followSystem);
  const setFollowSystem = useAppearanceStore((state) => state.setFollowSystem);
  const colors = useThemeColors();

  return (
    <View style={{ gap: 12, marginBottom: 28 }}>
      {showHeading && (
        <Text
          style={{ color: colors.textPrimary, fontSize: 18, fontWeight: '700' }}
        >
          Appearance
        </Text>
      )}
      <Text style={{ color: colors.textSecondary, fontSize: 14 }}>
        Choose how the app looks on this device.
      </Text>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          backgroundColor: colors.backgroundLight,
          borderRadius: 12,
          paddingHorizontal: 16,
          paddingVertical: 12,
        }}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: colors.textPrimary, fontSize: 16 }}>
            Match system
          </Text>
          <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
            Paper in light mode, Navy in dark mode
          </Text>
        </View>
        <Switch
          accessibilityLabel="Match system appearance"
          value={followSystem}
          onValueChange={setFollowSystem}
          trackColor={{ true: colors.primary }}
        />
      </View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          rowGap: 14,
          marginHorizontal: -5,
        }}
      >
        {APPEARANCE_NAMES.map((name) => {
          const { label } = appearances[name];
          const preview = palettes[name];
          const bonusColors = getMultiplierColors(name);
          const selected = !followSystem && appearance === name;

          return (
            <Pressable
              key={name}
              accessibilityRole="radio"
              accessibilityLabel={`${label} theme`}
              accessibilityState={{ checked: selected }}
              onPress={() => setAppearance(name)}
              style={{ width: '33.333%', paddingHorizontal: 5, gap: 7 }}
            >
              <View
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{
                  height: 84,
                  borderRadius: 12,
                  overflow: 'hidden',
                  backgroundColor: preview.boardBackground,
                  borderWidth: selected ? 3 : 1,
                  borderColor: selected ? colors.primary : colors.border,
                  padding: 5,
                }}
              >
                <BoardArtwork appearance={name} />
                <Svg width="100%" height="100%" viewBox="0 0 98 70">
                  {Array.from({ length: 35 }, (_, index) => {
                    const x = index % 7;
                    const y = Math.floor(index / 7);
                    const isCorner =
                      (x === 0 || x === 6) && (y === 0 || y === 4);
                    const isLetterBonus =
                      (x === 2 || x === 4) && (y === 1 || y === 3);

                    return (
                      <Rect
                        key={index}
                        x={x * 14}
                        y={y * 14}
                        width="14"
                        height="14"
                        fill={
                          isCorner
                            ? bonusColors['3W']
                            : isLetterBonus
                              ? bonusColors['2L']
                              : preview.cellBackground
                        }
                        stroke={preview.gridLine}
                        strokeWidth="0.6"
                      />
                    );
                  })}
                  {['W', 'O', 'R', 'D', 'S'].map((letter, index) => (
                    <G key={letter}>
                      <Rect
                        x={15 + index * 14}
                        y="30"
                        width="12"
                        height="12"
                        rx="2"
                        fill={preview.tileEdgeDark}
                      />
                      <Rect
                        x={15 + index * 14}
                        y="28"
                        width="12"
                        height="12"
                        rx="2"
                        fill={preview.tileClassicBackground}
                        stroke={preview.tileEdgeLight}
                        strokeWidth="0.6"
                      />
                      <SvgText
                        x={21 + index * 14}
                        y="37"
                        textAnchor="middle"
                        fontSize="9"
                        fontWeight="700"
                        fill="#2A211B"
                      >
                        {letter}
                      </SvgText>
                    </G>
                  ))}
                </Svg>
                {selected && (
                  <View
                    style={{
                      position: 'absolute',
                      top: 3,
                      right: 3,
                      width: 18,
                      height: 18,
                      borderRadius: 9,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: colors.primary,
                    }}
                  >
                    <Text
                      style={{
                        color: colors.onPrimary,
                        fontSize: 12,
                        fontWeight: '800',
                      }}
                    >
                      ✓
                    </Text>
                  </View>
                )}
              </View>
              <Text
                style={{
                  color: colors.textPrimary,
                  fontSize: 13,
                  fontWeight: selected ? '700' : '500',
                  textAlign: 'center',
                }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
