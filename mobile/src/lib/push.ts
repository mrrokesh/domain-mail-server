import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { z } from 'zod';
import { apiRequest } from './api';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: false,
    shouldSetBadge: true,
  }),
});

const registerSchema = z.object({
  registered: z.literal(true),
  platform: z.string(),
});

export async function registerPushToken(): Promise<{ ok: boolean; reason?: string }> {
  const permissions = await Notifications.getPermissionsAsync();
  let status = permissions.status;
  if (status !== 'granted') {
    const asked = await Notifications.requestPermissionsAsync();
    status = asked.status;
  }
  if (status !== 'granted') return { ok: false, reason: 'permission_denied' };

  const token = await Notifications.getExpoPushTokenAsync();
  const platform = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'expo';
  try {
    await apiRequest('/api/v1/devices/push-token', registerSchema, {
      method: 'POST',
      auth: true,
      body: { token: token.data, platform },
    });
    return { ok: true };
  } catch {
    return { ok: false, reason: 'api_error' };
  }
}

/**
 * Removes this phone's token from the signed-in account, so a later user of
 * the same phone does not get this account's notifications. Never prompts.
 */
export async function unregisterPushToken(): Promise<void> {
  try {
    const permissions = await Notifications.getPermissionsAsync();
    if (permissions.status !== 'granted') return;
    const token = await Notifications.getExpoPushTokenAsync();
    await apiRequest('/api/v1/devices/push-token', z.null(), {
      method: 'DELETE',
      auth: true,
      body: { token: token.data },
    });
  } catch {
    // Signing out must still work offline.
  }
}
