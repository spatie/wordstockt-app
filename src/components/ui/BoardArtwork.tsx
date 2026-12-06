import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, G, Path, Pattern, Rect } from 'react-native-svg';
import { palettes } from '../../config/theme';
import type { AppearanceName } from '../../stores/appearanceStore';
import { BasketballCourt } from './BasketballCourt';

// Materials only: the real cells, bonus squares, grid and tiles render above this.
export function BoardArtwork({ appearance }: { appearance: AppearanceName }) {
  if (
    !['forest', 'plum', 'paper', 'sky', 'sage', 'basketball'].includes(
      appearance
    )
  )
    return null;
  if (appearance === 'basketball') return <BasketballCourt />;

  const colors = palettes[appearance];
  const textureId = `board-material-${appearance}`;

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 300 300"
        preserveAspectRatio="xMidYMid slice"
      >
        <Defs>
          <Pattern
            id={textureId}
            patternUnits="userSpaceOnUse"
            width="6"
            height="6"
          >
            {appearance === 'forest' ? (
              <Path
                d="M1 2 L2 1 M4 5 L5 4 M1 5 h0.5"
                stroke={colors.primaryLight}
                strokeWidth="0.5"
                strokeOpacity="0.055"
              />
            ) : (
              <G
                stroke={colors.textPrimary}
                strokeOpacity={appearance === 'plum' ? 0.04 : 0.06}
                strokeWidth="0.35"
              >
                <Path d="M0 1 H6 M0 4 H6" />
                {appearance === 'sage' && <Path d="M1 0 V6 M4 0 V6" />}
              </G>
            )}
          </Pattern>
        </Defs>
        <Rect width="300" height="300" fill={colors.boardBackground} />
        {appearance !== 'sky' && (
          <Rect width="300" height="300" fill={`url(#${textureId})`} />
        )}
        {appearance === 'forest' && (
          <G
            fill="none"
            stroke={colors.primaryLight}
            strokeWidth="0.7"
            strokeOpacity="0.36"
          >
            {[false, true].map((mirrored) => (
              <G
                key={String(mirrored)}
                transform={
                  mirrored ? 'translate(300 300) rotate(180)' : undefined
                }
              >
                {[35, 115, 205].map((y) => (
                  <G key={y} transform={`translate(3 ${y})`}>
                    <Path d="M8 0 Q22 28 7 65 M10 8 L3 4 M10 8 L17 3 M13 17 L3 11 M13 17 L23 10 M14 26 L3 20 M14 26 L27 20 M14 35 L2 29 M14 35 L27 29 M12 44 L2 38 M12 44 L24 39 M10 53 L1 47 M10 53 L20 49 M8 61 L2 55 M8 61 L16 57" />
                  </G>
                ))}
                <Path d="M30 9 Q54 25 85 9 M40 13 L35 20 M40 13 L44 5 M52 16 L49 24 M52 16 L57 7 M65 15 L65 23 M65 15 L72 6 M77 12 L80 19" />
              </G>
            ))}
          </G>
        )}
        {appearance === 'plum' && (
          <G
            fill="none"
            stroke="#B68AAB"
            strokeWidth="0.65"
            strokeOpacity="0.48"
          >
            {[0, 90, 180, 270].map((angle) => (
              <G key={angle} transform={`rotate(${angle} 150 150)`}>
                <Path d="M4 66 V20 Q4 4 20 4 H66 M9 52 V23 Q9 9 23 9 H52 M4 41 L41 4 M9 51 Q20 22 51 9 M13 36 Q12 23 23 18 Q25 31 13 36 M28 19 Q27 8 38 8 Q39 17 28 19" />
              </G>
            ))}
            <Path d="M106 6 H139 L150 12 L161 6 H194 M106 294 H139 L150 288 L161 294 H194" />
          </G>
        )}
        {appearance === 'paper' && (
          <G>
            <Path
              d="M3 44 V3 H44 M297 256 V297 H256"
              fill="none"
              stroke="#A58D6D"
              strokeWidth="0.7"
              strokeOpacity="0.5"
            />
            <Path d="M0 38 L38 0 L36 37 Z" fill="#BDA681" fillOpacity="0.18" />
            <Path
              d="M0 34 L34 0 L31 30 Z"
              fill="#FFF9E9"
              stroke="#BBA481"
              strokeWidth="0.7"
            />
          </G>
        )}
        {appearance === 'sky' && (
          <G>
            <G fill="#FFFFFF" fillOpacity="0.55">
              <Path d="M20 24 C8 25 5 15 14 10 C12 -2 34 -5 39 9 C49 2 64 13 57 21 C68 20 75 28 71 31 H16 Z" />
              <Path d="M219 26 C210 18 219 8 230 10 C236 -3 255 0 257 12 C276 5 290 19 280 29 H217 Z" />
              <Path d="M-7 91 C4 82 17 87 18 98 C34 96 40 111 29 117 C39 130 22 143 12 136 C4 151 -10 145 -13 132 Z" />
              <Path d="M291 156 C278 148 263 158 269 169 C253 177 262 192 275 190 C273 207 292 210 300 200 L309 163 Z" />
              <Path d="M11 280 C4 266 20 255 31 264 C34 248 55 250 59 263 C75 258 85 272 75 282 C87 286 87 300 75 304 H6 Z" />
              <Path d="M208 300 C205 284 219 275 230 282 C234 268 253 272 256 284 C273 276 284 292 276 302 Z" />
            </G>
            <G transform="translate(0 40)">
              <Circle
                cx="253"
                cy="51"
                r="10"
                fill="#F2D391"
                fillOpacity="0.7"
              />
              <Path
                d="M253 35 V30 M253 67 V72 M237 51 H232 M269 51 H274 M242 40 L239 37 M264 62 L268 66 M264 40 L268 36 M242 62 L239 65"
                stroke="#C9A25D"
                strokeOpacity="0.5"
                strokeWidth="0.7"
                strokeLinecap="round"
              />
            </G>
          </G>
        )}
        {appearance === 'sage' && (
          <G
            fill="#6F8B70"
            fillOpacity="0.2"
            stroke="#54705A"
            strokeOpacity="0.5"
            strokeWidth="0.65"
          >
            {[false, true].map((mirrored) => (
              <G
                key={String(mirrored)}
                transform={
                  mirrored ? 'translate(300 300) rotate(180)' : undefined
                }
              >
                {[35, 128, 216].map((y) => (
                  <G key={y} transform={`translate(2 ${y})`}>
                    <Path d="M12 57 Q20 27 10 0" fill="none" />
                    <Path d="M15 44 Q0 43 3 31 Q15 32 15 44 M17 34 Q30 27 26 18 Q16 23 17 34 M16 25 Q2 24 5 13 Q15 16 16 25 M13 14 Q23 7 19 0 Q11 4 13 14" />
                  </G>
                ))}
                <Path d="M31 8 Q53 24 77 8 M42 14 Q31 24 30 13 Q32 6 42 14 M53 16 Q50 2 59 5 Q65 12 53 16 M65 13 Q63 24 73 18 Q79 13 65 13" />
              </G>
            ))}
          </G>
        )}
      </Svg>
    </View>
  );
}
