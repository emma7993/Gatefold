import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { colors } from '@/theme';

/** Album art with a sleeve-colored fallback when there is no image (or it fails). */
export function Cover({ uri, size, radius = 3, style, label }: { uri?: string | null; size: number; radius?: number; style?: ViewStyle; label?: string }) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(uri) && !failed;
  return (
    <View
      style={[styles.box, { width: size, height: size, borderRadius: radius }, style]}
      accessibilityRole="image"
      accessibilityLabel={label}
    >
      {showImage ? (
        <Image
          source={{ uri: uri! }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={150}
          recyclingKey={uri!}
          cachePolicy="memory-disk"
          onError={() => setFailed(true)}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <Ionicons name="disc-outline" size={Math.max(16, size * 0.36)} color={colors.textFaint} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: colors.sleeve,
    borderWidth: 1,
    borderColor: colors.innerLine,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
