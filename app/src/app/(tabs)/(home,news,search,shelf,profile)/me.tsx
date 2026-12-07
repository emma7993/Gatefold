import { useAuth } from '@/auth/AuthProvider';
import { ProfileView } from '@/components/ProfileView';
import { Screen } from '@/components/ui';

export default function Me() {
  const { profile } = useAuth();
  return (
    <Screen scroll>
      {profile?.username ? <ProfileView username={profile.username} /> : null}
    </Screen>
  );
}
