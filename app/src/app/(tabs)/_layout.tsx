import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { StyleSheet, View, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { FeedbackFab } from '@/components/FeedbackFab';
import { badgeInset } from '@/lib/webInsets';
import { colors } from '@/theme';

type IconName = keyof typeof Ionicons.glyphMap;

function icon(name: IconName, focusedName: IconName) {
  return ({ focused, color, size }: { focused: boolean; color: ColorValue; size: number }) => (
    <Ionicons name={focused ? focusedName : name} size={size} color={color as string} />
  );
}

export default function TabsLayout() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const tabBarHeight = 68 + insets.bottom + badgeInset;
  return (
    <View style={{ flex: 1 }}>
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textFaint,
        tabBarStyle: {
          backgroundColor: colors.bg,
          borderTopColor: colors.border,
          height: tabBarHeight,
          paddingTop: 4,
          paddingBottom: Math.max(insets.bottom, 8) + badgeInset,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600', lineHeight: 14 },
      }}
    >
      <Tabs.Screen name="(home)" options={{ title: t('tabs.home'), tabBarIcon: icon('disc-outline', 'disc') }} />
      <Tabs.Screen name="(search)" options={{ title: t('tabs.search'), tabBarIcon: icon('search-outline', 'search') }} />
      <Tabs.Screen
        name="log"
        // ⊕ is not a tab: it opens the "Agregar a colección" sheet.
        listeners={{
          tabPress: (e) => {
            e.preventDefault();
            router.push('/add-to-collection');
          },
        }}
        options={{
          title: t('tabs.log'),
          tabBarAccessibilityLabel: t('tabs.log'),
          tabBarIcon: () => (
            <View style={styles.logButton}>
              <Ionicons name="add" size={22} color={colors.accentText} />
            </View>
          ),
        }}
      />
      <Tabs.Screen name="(shelf)" options={{ title: t('tabs.shelf'), tabBarIcon: icon('albums-outline', 'albums') }} />
      <Tabs.Screen name="(profile)" options={{ title: t('tabs.profile'), tabBarIcon: icon('person-circle-outline', 'person-circle') }} />
    </Tabs>
    <FeedbackFab bottom={tabBarHeight + 12} />
    </View>
  );
}

const styles = StyleSheet.create({
  logButton: {
    width: 34,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
