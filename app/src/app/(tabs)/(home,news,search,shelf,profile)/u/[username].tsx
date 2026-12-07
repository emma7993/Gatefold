import { useLocalSearchParams } from 'expo-router';

import { ProfileView } from '@/components/ProfileView';
import { Screen } from '@/components/ui';

export default function UserProfile() {
  const { username } = useLocalSearchParams<{ username: string }>();
  return <Screen scroll>{username ? <ProfileView username={username} /> : null}</Screen>;
}
