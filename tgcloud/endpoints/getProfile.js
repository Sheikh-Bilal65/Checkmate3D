import { EndpointError } from 'sdk';
import { getBotUsername } from '../lib/config.js';
import { STAR_CATALOG } from '../lib/catalog.js';
import {
  extractDisplayName,
  getOrCreatePlayer,
  grantRankUnlocksIfEligible,
  processReferralIfNeeded,
  publicProfile,
  telegramUserId,
  utcDay,
} from '../lib/profile.js';

export default async function (input, ctx) {
  const userId = telegramUserId(ctx);
  const displayName = extractDisplayName(ctx?.initData?.user);
  let row = await getOrCreatePlayer(userId, displayName);
  if (!row) throw new EndpointError('Could not load your Checkmate3D profile.');

  const startParam = typeof input?.startParam === 'string'
    ? input.startParam
    : (typeof ctx?.initData?.start_param === 'string' ? ctx.initData.start_param : '');

  row = await processReferralIfNeeded(row, startParam);
  row = await grantRankUnlocksIfEligible(row);
  const botUsername = await getBotUsername();

  return {
    profile: publicProfile(row, utcDay()),
    catalog: STAR_CATALOG,
    botUsername,
  };
}
