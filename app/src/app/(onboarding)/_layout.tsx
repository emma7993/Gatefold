import { Stack } from 'expo-router';

import { colors } from '@/theme';

export const unstable_settings = { initialRouteName: 'username' };

export default function OnboardingLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        headerTransparent: true,
        headerTitle: '',
        headerTintColor: colors.text,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="username" />
      <Stack.Screen name="preferences" options={{ headerShown: true }} />
      <Stack.Screen name="taste" options={{ headerShown: true }} />
    </Stack>
  );
}
