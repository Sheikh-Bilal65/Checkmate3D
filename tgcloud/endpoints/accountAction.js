import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { players } from '../schema.js';
import {
  extractDisplayName,
  getOrCreatePlayer,
  publicProfile,
  telegramUserId,
} from '../lib/profile.js';

export default async function (input, ctx) {
  const userId = telegramUserId(ctx);
  const current = await getOrCreatePlayer(userId, extractDisplayName(ctx?.initData?.user));
  const action = typeof input?.action === 'string' ? input.action : 'updateProfile';

  if (action === 'updateProfile') {
    const rawUsername = typeof input?.username === 'string' ? input.username.trim().replace(/[^a-zA-Z0-9_]/g, '').slice(0, 20) : current.username;
    const rawDisplay = typeof input?.displayName === 'string' ? input.displayName.trim().slice(0, 24) : '';
    const rawBio = typeof input?.bio === 'string' ? input.bio.trim().slice(0, 80) : current.bio;

    if (rawUsername && rawUsername.length < 3) {
      throw new EndpointError('Handle must be at least 3 characters (letters, numbers, underscore).', { code: 'BAD_USERNAME' });
    }

    const updated = await db.update(players)
      .set({
        username: rawUsername || current.username,
        displayName: rawDisplay || (rawUsername ? `@${rawUsername}` : current.displayName),
        bio: rawBio,
      })
      .where(eq(players.userId, userId))
      .returning()
      .run();

    return { ok: true, profile: publicProfile(updated.rows?.[0] || current) };
  }

  throw new EndpointError('Unknown account action.', { code: 'BAD_ACTION' });
}
