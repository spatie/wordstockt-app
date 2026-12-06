import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

export type ResultPresentation = 0 | 1 | 2 | 3 | 4;

type ArtworkProps = {
  won: boolean;
  presentation: ResultPresentation;
  accent: string;
  reducedMotion: boolean;
};

function ResultLetter({
  letter,
  index,
  count,
  progress,
  won,
  presentation,
  accent,
}: Omit<ArtworkProps, 'reducedMotion'> & {
  letter: string;
  index: number;
  count: number;
  progress: SharedValue<number>;
}) {
  const style = useAnimatedStyle(() => {
    const start = 0.12 + index * 0.045;
    const p = interpolate(
      progress.value,
      [start, start + 0.26],
      [0, 1],
      'clamp'
    );
    const bounce = Math.sin(p * Math.PI) * (1 - p);
    const direction = index % 2 === 0 ? -1 : 1;
    let x = 0;
    let y = -130 * (1 - p) - 25 * bounce;
    let rotation = direction * 18 * (1 - p);
    let scale = 1 + 0.12 * bounce;

    if (presentation === 1) {
      x = Math.sin(p * Math.PI * 2) * 75 * (1 - p);
      y = (won ? Math.cos(p * Math.PI * 2) * 65 : 85) * (1 - p);
      rotation = direction * 32 * (1 - p);
    }
    if (presentation === 2) {
      x = direction * 90 * (1 - p);
      y = (won ? -50 : 40) * (1 - p) - 22 * bounce;
      rotation = direction * 45 * (1 - p);
      scale = 0.65 + p * 0.35 + 0.15 * bounce;
    }
    if (presentation === 3) {
      y = 75 * (1 - p) - 30 * bounce;
      rotation = direction * 25 * (1 - p);
      scale = 0.75 + 0.25 * p;
    }
    if (presentation === 4) {
      x = (won ? direction : 1) * 100 * (1 - p);
      y = -12 * bounce;
      rotation = (won ? 120 : -20) * (1 - p);
      scale = 0.7 + 0.3 * p;
    }
    if (!won && presentation === 0) {
      y = -100 * (1 - p) + 34 * bounce;
      rotation = direction * 150 * (1 - p);
    }
    return {
      opacity: p,
      transform: [
        { translateX: x },
        { translateY: y },
        { rotate: `${rotation}deg` },
        { scale },
      ],
    };
  });

  return (
    <Animated.View
      style={[
        styles.letter,
        { left: 130 - (count * 49 - 5) / 2 + index * 49, borderColor: accent },
        style,
      ]}
    >
      <Text allowFontScaling={false} style={styles.letterText}>
        {letter}
      </Text>
      <View style={[styles.letterMark, { backgroundColor: accent }]} />
    </Animated.View>
  );
}

function Ornament({
  index,
  progress,
  won,
  presentation,
  accent,
}: Omit<ArtworkProps, 'reducedMotion'> & {
  index: number;
  progress: SharedValue<number>;
}) {
  const angle = index * ((Math.PI * 2) / 16);
  const style = useAnimatedStyle(() => {
    const p = interpolate(
      progress.value,
      [0.18 + index * 0.008, 0.9],
      [0, 1],
      'clamp'
    );
    const radius = 28 + p * (85 + (index % 3) * 10);
    let x = Math.cos(angle) * radius;
    let y = Math.sin(angle) * radius;
    let opacity = Math.sin(p * Math.PI) * 0.9;
    let rotation = p * 240 + index * 25;
    if (presentation === 1 && won) {
      x = Math.cos(angle + p * 3) * 107;
      y = Math.sin(angle + p * 3) * 71;
      opacity = p * 0.7;
    }
    if (!won && presentation === 1) {
      x = -91 + (index % 8) * 26;
      y = -55 + ((p * 130 + index * 17) % 145);
      rotation = 15;
      opacity = Math.sin(p * Math.PI) * 0.45;
    }
    if (!won && presentation === 2) {
      x = Math.cos(angle) * 105;
      y = Math.sin(angle) * 82;
      opacity = p * (0.4 + 0.4 * Math.sin(index + p * Math.PI));
    }
    if (presentation === 3) {
      x = won
        ? Math.cos(angle) * 105 * p
        : -110 + p * 210 + Math.sin(index) * 18;
      y = won
        ? Math.sin(angle) * 82 * p
        : -75 + (index % 5) * 31 + Math.sin(p * 5 + index) * 20;
      opacity = won ? p * 0.8 : Math.sin(p * Math.PI) * 0.65;
      rotation = won ? index * 22.5 : p * 180 + index * 25;
    }
    return {
      opacity,
      transform: [
        { translateX: x },
        { translateY: y },
        { rotate: `${rotation}deg` },
        { scale: Math.min(1, p * 5) },
      ],
    };
  });
  const leaf = presentation === 3;
  return (
    <Animated.View
      style={[
        styles.ornament,
        {
          backgroundColor: accent,
          width: leaf ? 10 : 5,
          height: leaf ? 20 : !won && presentation === 1 ? 16 : 9,
          borderTopLeftRadius: leaf ? 12 : 2,
          borderBottomRightRadius: leaf ? 12 : 2,
        },
        style,
      ]}
    />
  );
}

function Scenery({
  won,
  presentation,
  accent,
  progress,
}: Omit<ArtworkProps, 'reducedMotion'> & { progress: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    const p = interpolate(progress.value, [0, 0.38], [0, 1], 'clamp');
    return {
      opacity: p,
      transform: [
        { translateY: presentation === 0 ? 28 * (1 - p) : 0 },
        { scaleX: presentation === 4 ? p : 0.85 + p * 0.15 },
        { scaleY: presentation === 3 ? p : 1 },
        { rotate: presentation === 2 && !won ? `${-15 * (1 - p)}deg` : '0deg' },
      ],
    };
  });
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]}>
      <Svg width={260} height={220} viewBox="0 0 260 220">
        <Circle cx="130" cy="108" r="92" fill={accent} opacity={0.07} />
        {presentation === 0 && won && (
          <G fill={accent}>
            <Rect x="42" y="151" width="176" height="17" rx="5" opacity=".2" />
            <Rect x="67" y="166" width="126" height="15" rx="4" opacity=".12" />
            <Path d="M112 53 107 33 122 40 130 24 139 40 154 33 148 53Z" />
            <Circle cx="130" cy="61" r="3" />
          </G>
        )}
        {presentation === 0 && !won && (
          <G stroke={accent} fill="none" strokeWidth="2" opacity=".45">
            <Ellipse cx="130" cy="164" rx="90" ry="10" />
            <Path
              d="M38 63 Q45 42 67 49M193 49 Q215 42 222 63"
              strokeDasharray="3 6"
            />
          </G>
        )}
        {presentation === 1 && won && (
          <G stroke={accent} fill="none">
            <Ellipse
              cx="130"
              cy="109"
              rx="114"
              ry="73"
              strokeWidth="1.5"
              transform="rotate(-22 130 109)"
              opacity=".5"
            />
            <Ellipse
              cx="130"
              cy="109"
              rx="100"
              ry="85"
              strokeDasharray="2 8"
              opacity=".4"
            />
            <Path
              d="m126 24 4-10 4 10 10 4-10 4-4 10-4-10-10-4Z"
              fill={accent}
            />
          </G>
        )}
        {presentation === 1 && !won && (
          <G fill={accent}>
            <Path
              d="M74 66a22 22 0 0 1 36-17 26 26 0 0 1 49-5 21 21 0 0 1 25 22Z"
              opacity=".45"
            />
            <Path
              d="M60 173q70 20 140 0"
              fill="none"
              stroke={accent}
              strokeWidth="2"
              opacity=".3"
            />
          </G>
        )}
        {presentation === 2 && won && (
          <G stroke={accent} strokeWidth="2.5" strokeLinecap="round">
            {Array.from({ length: 12 }, (_, i) => {
              const a = (i * Math.PI) / 6;
              return (
                <Path
                  key={i}
                  d={`M${130 + Math.cos(a) * 79} ${106 + Math.sin(a) * 79}l${Math.cos(a) * 21} ${Math.sin(a) * 21}`}
                  opacity=".55"
                />
              );
            })}
            <Circle
              cx="130"
              cy="106"
              r="68"
              fill="none"
              opacity=".2"
              strokeDasharray="2 8"
            />
          </G>
        )}
        {presentation === 2 && !won && (
          <G fill={accent}>
            <Path
              d="M163 24a64 64 0 1 0 41 99 57 57 0 0 1-41-99Z"
              opacity=".35"
            />
            <Path
              d="m67 38 3-8 3 8 8 3-8 3-3 8-3-8-8-3ZM204 162l3-8 3 8 8 3-8 3-3 8-3-8-8-3Z"
              opacity=".8"
            />
          </G>
        )}
        {presentation === 3 && (
          <G fill="none" stroke={accent} strokeWidth="2" opacity=".55">
            <Path d="M118 183Q25 168 43 79M142 183q93-15 75-104" />
            <Path
              d="M49 131q-31-4-23-29 24 4 23 29ZM53 149q-30 4-32-20 24-3 32 20ZM63 165q-26 11-34-9 21-12 34 9ZM211 131q31-4 23-29-24 4-23 29ZM207 149q30 4 32-20-24-3-32 20ZM197 165q26 11 34-9-21-12-34 9Z"
              fill={accent}
              opacity=".5"
            />
          </G>
        )}
        {presentation === 4 && won && (
          <G fill={accent}>
            <Path
              d="m22 85 24-9v71l-24-9 7-26ZM238 85l-24-9v71l24-9-7-26Z"
              opacity=".45"
            />
            <Rect x="39" y="73" width="182" height="78" rx="6" opacity=".15" />
            <Path d="m112 43 18-12 18 12-18 12Z" opacity=".8" />
          </G>
        )}
        {presentation === 4 && !won && (
          <G stroke={accent} strokeWidth="1.5">
            <Path d="M55 48h128l23 24v104H55Z" fill={accent} opacity=".13" />
            <Path
              d="M183 48v24h23M72 158h112M72 166h76"
              fill="none"
              opacity=".5"
            />
            <Path d="m195 176 11-22v22Z" fill={accent} opacity=".6" />
          </G>
        )}
      </Svg>
    </Animated.View>
  );
}

export function GameResultArtwork({
  won,
  presentation,
  accent,
  reducedMotion,
}: ArtworkProps) {
  const progress = useSharedValue(reducedMotion ? 1 : 0);
  useEffect(() => {
    progress.value = reducedMotion
      ? 1
      : withTiming(1, { duration: 3200, easing: Easing.linear });
  }, [progress, reducedMotion]);
  const word = won ? 'WIN' : 'LOST';
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.stage}
    >
      <Scenery
        won={won}
        presentation={presentation}
        accent={accent}
        progress={progress}
      />
      {!reducedMotion &&
        Array.from({ length: 16 }, (_, index) => (
          <Ornament
            key={index}
            index={index}
            won={won}
            presentation={presentation}
            accent={accent}
            progress={progress}
          />
        ))}
      {word.split('').map((letter, index) => (
        <ResultLetter
          key={index}
          letter={letter}
          index={index}
          count={word.length}
          progress={progress}
          won={won}
          presentation={presentation}
          accent={accent}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { width: 260, height: 220, alignSelf: 'center' },
  letter: {
    position: 'absolute',
    top: 84,
    width: 44,
    height: 56,
    borderRadius: 8,
    borderWidth: 1,
    borderBottomWidth: 4,
    backgroundColor: '#F4EFE3',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 5 },
  },
  letterText: { color: '#263142', fontSize: 30, fontWeight: '800' },
  letterMark: {
    position: 'absolute',
    bottom: 5,
    right: 5,
    width: 3,
    height: 3,
    borderRadius: 2,
    opacity: 0.6,
  },
  ornament: { position: 'absolute', left: 128, top: 106 },
});
