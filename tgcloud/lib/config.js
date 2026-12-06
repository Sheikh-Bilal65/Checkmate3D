import { api, db } from 'sdk';
import { eq } from 'sdk/db';
import { botMeta } from '../schema.js';

// After `npm run telegram:deploy`, replace this placeholder with your printed `https://app<id>.tgcloud.ai/` URL
// or leave it if using @BotFather Main Mini App + `t.me/<bot>?startapp` links.
export const MINI_APP_URL = 'https://app<your-app-id>.tgcloud.ai/';

export function isMiniAppUrlConfigured() {
  return MINI_APP_URL.startsWith('https://') && !MINI_APP_URL.includes('<');
}

export async function getBotUsername() {
  try {
    const cached = await db.select().from(botMeta).where(eq(botMeta.key, 'bot_username')).get();
    if (cached?.value) return cached.value;

    const me = await api.getMe();
    const username = typeof me?.username === 'string' ? me.username : '';
    if (username) {
      await db.insert(botMeta)
        .values({ key: 'bot_username', value: username })
        .onConflictDoUpdate({ target: botMeta.key, set: { value: username } })
        .run();
    }
    return username;
  } catch {
    return '';
  }
}

export function buildMiniAppDeepLink(botUsername, startParam = '') {
  if (!botUsername) return isMiniAppUrlConfigured() ? MINI_APP_URL : '';
  return startParam
    ? `https://t.me/${botUsername}?startapp=${encodeURIComponent(startParam)}`
    : `https://t.me/${botUsername}?startapp=home`;
}
