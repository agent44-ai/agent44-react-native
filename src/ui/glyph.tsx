import { I18nManager, View, type StyleProp, type ViewStyle } from 'react-native';

import { glyphShapes, MIRRORED, type GlyphName, type GlyphShape } from './glyphShapes';

export type { GlyphName } from './glyphShapes';

interface GlyphProps {
  name: GlyphName;
  size?: number;
  color: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * An icon: the Flutter SDK's line icons (`glyphShapes`), drawn with views: each straight
 * run a thin rounded bar, circles as bordered views, fills from border triangles. No icon
 * font or SVG dependency. Directional ones (back, chevron, send) mirror in right-to-left
 * layouts.
 */
export function Glyph({ name, size = 20, color, style }: GlyphProps) {
  const k = size / 24;
  // Flutter's 2-unit stroke on the 24 grid, never thinner than 1.5pt.
  const stroke = Math.max(1.5, 2 * k);
  const flip: ViewStyle | undefined = I18nManager.isRTL && MIRRORED.has(name) ? { transform: [{ scaleX: -1 }] } : undefined;
  return (
    <View
      style={[{ width: size, height: size }, flip, style]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {glyphShapes(name).map((shape, i) => (
        <Shape key={i} shape={shape} k={k} stroke={stroke} color={color} />
      ))}
    </View>
  );
}

function Shape({ shape, k, stroke, color }: { shape: GlyphShape; k: number; stroke: number; color: string }) {
  switch (shape.kind) {
    case 'line': {
      const [x1, y1] = shape.from;
      const [x2, y2] = shape.to;
      const length = Math.hypot(x2 - x1, y2 - y1) * k;
      // Round ends: the bar runs half a stroke past each end, so runs that meet join round.
      const width = length + stroke;
      const cx = ((x1 + x2) / 2) * k;
      const cy = ((y1 + y2) / 2) * k;
      const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
      return (
        <View
          style={{
            position: 'absolute',
            left: cx - width / 2,
            top: cy - stroke / 2,
            width,
            height: stroke,
            borderRadius: stroke / 2,
            backgroundColor: color,
            transform: [{ rotate: `${angle}deg` }],
          }}
        />
      );
    }
    case 'ring': {
      const r = shape.r * k + stroke / 2;
      return (
        <View
          style={{
            position: 'absolute',
            left: shape.center[0] * k - r,
            top: shape.center[1] * k - r,
            width: r * 2,
            height: r * 2,
            borderRadius: r,
            borderWidth: stroke,
            borderColor: color,
          }}
        />
      );
    }
    case 'dot': {
      const r = shape.r * k;
      return (
        <View
          style={{ position: 'absolute', left: shape.center[0] * k - r, top: shape.center[1] * k - r, width: r * 2, height: r * 2, borderRadius: r, backgroundColor: color }}
        />
      );
    }
    case 'triangle': {
      const [ax, ay] = shape.apex;
      const [mx, my] = shape.baseMid;
      const height = Math.hypot(ax - mx, ay - my) * k;
      const base = shape.base * k;
      // A zero-size view whose bottom border is the triangle (apex up), turned to point at the apex.
      const angle = (Math.atan2(ax - mx, -(ay - my)) * 180) / Math.PI;
      const cx = ((ax + mx) / 2) * k;
      const cy = ((ay + my) / 2) * k;
      return (
        <View
          style={{
            position: 'absolute',
            left: cx - base / 2,
            top: cy - height / 2,
            width: 0,
            height: 0,
            borderLeftWidth: base / 2,
            borderRightWidth: base / 2,
            borderBottomWidth: height,
            borderLeftColor: 'transparent',
            borderRightColor: 'transparent',
            borderBottomColor: color,
            transform: [{ rotate: `${angle}deg` }],
          }}
        />
      );
    }
  }
}
