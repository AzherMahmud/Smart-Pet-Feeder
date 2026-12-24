import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/** The phone's encrypted storage. Browsers have none, so the web build uses localStorage. */
const web = Platform.OS === 'web';

export const storage = {
  get: async (key: string) => (web ? localStorage.getItem(key) : SecureStore.getItemAsync(key)),
  set: async (key: string, value: string) => (web ? localStorage.setItem(key, value) : SecureStore.setItemAsync(key, value)),
  remove: async (key: string) => (web ? localStorage.removeItem(key) : SecureStore.deleteItemAsync(key)),
};
