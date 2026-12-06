import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

// Shared by the board and its appearance swatch. All gameplay renders above it.
export function BasketballCourt() {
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
        <Rect width="300" height="300" fill="#E5B77D" />
        {Array.from({ length: 15 }, (_, row) => (
          <G key={row}>
            <Rect
              y={row * 20}
              width="300"
              height="20"
              fill={
                row % 3 === 0
                  ? '#EDC590'
                  : row % 3 === 1
                    ? '#E5B77D'
                    : '#DFAC6C'
              }
            />
            <Path
              d={`M0 ${row * 20} H300 M${row % 2 === 0 ? 85 : 195} ${row * 20} v20`}
              stroke="#A66D34"
              strokeOpacity="0.25"
              strokeWidth="0.6"
            />
            <Path
              d={`M0 ${row * 20 + 6} H300 M0 ${row * 20 + 13} H300`}
              stroke="#FFF0D3"
              strokeOpacity="0.18"
              strokeWidth="0.5"
            />
          </G>
        ))}
        <G fill="#B94712" fillOpacity="0.22">
          <Rect x="7" y="105" width="55" height="90" />
          <Rect x="238" y="105" width="55" height="90" />
        </G>
        <G fill="none" stroke="#FFF4DD" strokeWidth="1.8" strokeOpacity="0.85">
          <Rect x="7" y="7" width="286" height="286" />
          <Path d="M150 7 V293" />
          <Circle cx="150" cy="150" r="39" />
          <Path d="M7 105 H62 V195 H7 M293 105 H238 V195 H293" />
          <Circle cx="62" cy="150" r="29" />
          <Circle cx="238" cy="150" r="29" />
          <Path d="M7 34 H25 C151 46 151 254 25 266 H7 M293 34 H275 C149 46 149 254 275 266 H293" />
          <Path d="M15 137 V163 M285 137 V163" strokeWidth="3" />
          <Circle cx="24" cy="150" r="7" />
          <Circle cx="276" cy="150" r="7" />
        </G>
        <BasketballMark />
      </Svg>
    </View>
  );
}

// The same ball is used at center court and on the Basketball Play button.
export function BasketballMark() {
  return (
    <G>
      <Circle
        cx="150"
        cy="150"
        r="28"
        fill="#DC6A22"
        stroke="#FFF4DD"
        strokeWidth="2"
      />
      <G fill="none" stroke="#68351C" strokeWidth="1.8">
        <Circle cx="150" cy="150" r="25" />
        <Path d="M125 150 H175 M150 125 V175 M132 132 C155 140 155 160 132 168 M168 132 C145 140 145 160 168 168" />
      </G>
    </G>
  );
}
