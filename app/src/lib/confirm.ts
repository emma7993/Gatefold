import { Alert, Platform } from 'react-native';

/** Destructive confirmation that works on web (window.confirm) and native (Alert). */
export function confirmAction(message: string, onYes: () => void, yes: string, no: string, detail?: string) {
  if (Platform.OS === 'web') {
    if (window.confirm(detail ? `${message}\n\n${detail}` : message)) onYes();
  } else {
    Alert.alert(message, detail, [{ text: no, style: 'cancel' }, { text: yes, style: 'destructive', onPress: onYes }]);
  }
}
