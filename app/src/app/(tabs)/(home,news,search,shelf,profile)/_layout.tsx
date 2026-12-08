import { Stack } from 'expo-router';

import { colors } from '@/theme';

// A crashed screen shows a friendly page (retry / report) instead of going blank.
export { ErrorScreen as ErrorBoundary } from '@/components/ErrorScreen';

// One stack per tab (home, news, search/add, shelf, profile) sharing the same screens,
// so albums, artists, collections and profiles open *inside* the tab and the
// bottom bar is always there.
export const unstable_settings = {
  initialRouteName: 'index',
  news: { initialRouteName: 'news' },
  search: { initialRouteName: 'search' },
  shelf: { initialRouteName: 'shelf' },
  profile: { initialRouteName: 'me' },
};

const pushed = { headerShown: true, title: '', headerBackTitle: '', headerShadowVisible: false } as const;

export default function TabStack() {
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="news" />
      <Stack.Screen name="search" />
      <Stack.Screen name="shelf" />
      <Stack.Screen name="me" />
      <Stack.Screen name="album/[id]" options={pushed} />
      <Stack.Screen name="artist/[mbid]" options={pushed} />
      <Stack.Screen name="collection/[id]" options={pushed} />
      <Stack.Screen name="u/[username]" options={pushed} />
      <Stack.Screen name="settings/index" options={pushed} />
      <Stack.Screen name="top4" options={pushed} />
      <Stack.Screen name="notifications" options={pushed} />
      <Stack.Screen name="review/[id]" options={pushed} />
      <Stack.Screen name="follows" options={pushed} />
      <Stack.Screen name="physical/[username]" options={pushed} />
      <Stack.Screen name="post/[id]" options={pushed} />
      <Stack.Screen name="inbox/index" options={pushed} />
      <Stack.Screen name="inbox/[username]" options={pushed} />
    </Stack>
  );
}
