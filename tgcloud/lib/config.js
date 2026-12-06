// DEPLOY CHECKLIST — BotFather Main Mini App URL, Menu Button, commands,
// Stars test — see docs/DEPLOY_CHECKLIST.md, with blanks only.
// Nothing in this file invents a real URL: MINI_APP_URL stays a placeholder
// until `npm run telegram:deploy` prints the real tgcloud URL, and
// assertMiniAppUrlConfigured() below fails loudly if anyone deploys (or
// smoke-tests) while it is still a placeholder. The /start handler does
// NOT call it — that would break /start before setup — instead
// telegram:deploy must run it as a post-deploy smoke check
// (see docs/DEPLOY_CHECKLIST.md and the telegram:verify script).
import { api, db } from 'sdk';
import { eq } from 'sdk/db';
import { botMeta } from '../schema.js';

// After `npm run telegram:deploy`, replace this placeholder with your printed `https://app<id>.tgcloud.ai/` URL
// or leave it if using @BotFather Main Mini App + `t.me/<bot>?startapp` links.
// Current season id — the single source of truth, kept here (not in
// seasons.js) so tgcloud/lib/profile.js can read it without a circular
// import (seasons.js imports profile.js). Bump it when a new season starts.
export const SEASON_ID = 'S1';

export const MINI_APP_URL = 'https://app<your-app-id>.tgcloud.ai/';

export function isMiniAppUrlConfigured() {
  return MINI_APP_URL.startsWith('https://') && !MINI_APP_URL.includes('<');
}

// Fail-loud post-deploy smoke check. Throws if MINI_APP_URL is still the
// placeholder above. Run it after `tgcloud push` prints the real URL and
// the value has been replaced — never before setup, and never from the
// /start handler (that would break /start for every user pre-setup).
export function assertMiniAppUrlConfigured() {
  if (!isMiniAppUrlConfigured()) {
    throw new Error(
      'MINI_APP_URL is still the placeholder in tgcloud/lib/config.js (MINI_APP_URL export, line 16): '
      + 'replace it with the https://app<id>.tgcloud.ai/ URL printed by `tgcloud push`, '
      + 'set the same URL as the Main Mini App URL in @BotFather, then re-run the '
      + 'post-deploy smoke check in docs/DEPLOY_CHECKLIST.md.'
    );
  }
  return true;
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
