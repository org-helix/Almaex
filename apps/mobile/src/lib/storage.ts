/**
 * Small values kept on the device: the system keychain on phones (expo-secure-store), the
 * browser's localStorage on the web, where there is no keychain.
 */
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const web = Platform.OS === 'web';

export const storage = {
  get: async (key: string): Promise<string | null> => {
    try {
      return web ? localStorage.getItem(key) : await SecureStore.getItemAsync(key);
    } catch {
      return null;
    }
  },
  set: async (key: string, value: string | null): Promise<void> => {
    try {
      if (web && value === null) localStorage.removeItem(key);
      else if (web) localStorage.setItem(key, value!);
      else if (value === null) await SecureStore.deleteItemAsync(key);
      else await SecureStore.setItemAsync(key, value);
    } catch {
      // Not stored: the value only lasts this session.
    }
  },
};
