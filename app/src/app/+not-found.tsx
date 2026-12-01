import { Redirect } from 'expo-router';

// Any unknown or stale address (old links, typos) goes home; the root layout
// then sends the person to welcome, onboarding or the app as appropriate.
export default function NotFound() {
  return <Redirect href="/" />;
}
