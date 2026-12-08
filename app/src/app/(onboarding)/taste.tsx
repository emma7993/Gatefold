import { useAuth } from '@/auth/AuthProvider';
import { TasteQuiz } from '@/components/TasteQuiz';
import { track } from '@/lib/analytics';
import { supabase } from '@/lib/supabase';

// Last onboarding step: the music questionnaire. Finishing it enters the app.
export default function TasteStep() {
  const { profile, refreshProfile } = useAuth();
  return (
    <TasteQuiz
      topInset={56} // transparent header with the back arrow
      onDone={async () => {
        if (!profile) return;
        await supabase.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('id', profile.id);
        track('onboarding_done');
        await refreshProfile(); // the root layout swaps to the app
      }}
    />
  );
}
