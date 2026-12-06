import { EndpointError } from 'sdk';
import { getBotUsername } from '../lib/config.js';
import { STAR_CATALOG } from '../lib/catalog.js';
import { checkRateLimit } from '../lib/rateLimit.js';
import { ensureSeasonXp } from '../lib/seasons.js';
import { isInitDataVerifiable, verifyInitData } from '../lib/telegramAuth.js';
import {
  extractDisplayName,
  getOrCreatePlayer,
  grantRankUnlocksIfEligible,
  maybePayReferralReward,
  processReferralIfNeeded,
  publicProfile,
  telegramUserId,
  utcDay,
} from '../lib/profile.js';

export default async function (input, ctx) {
  const userId = telegramUserId(ctx);
  // Best-effort (fail-open in the helper): profile polling must never
  // take the app down if the limiter table has a problem.
  await checkRateLimit(userId, 'getProfile', { limit: 60, windowSec: 60 });
  const displayName = extractDisplayName(ctx?.initData?.user);
  let row = await getOrCreatePlayer(userId, displayName);
  if (!row) throw new EndpointError('Could not load your Checkmate3D profile.');
  // Season rollover: a new season id resets seasonXp to 0 on load.
  row = await ensureSeasonXp(row);

  // Referrals use ONLY the verified start_param from verifyInitData().
  // input.startParam is never read — a client-supplied start_param is
  // untrusted and could forge a referral (Sybil). If the initData is not
  // verifiable here, the referral is inert ('', verified: false) and
  // processReferralIfNeeded() ignores it; the profile still loads.
  let startParam = '';
  let startParamVerified = false;
  if (isInitDataVerifiable(ctx)) {
    try {
      startParam = verifyInitData(ctx).startParam || '';
      startParamVerified = true;
    } catch {
      startParam = '';
      startParamVerified = false;
    }
  }

  row = await processReferralIfNeeded(row, startParam, { verified: startParamVerified });
  row = await grantRankUnlocksIfEligible(row);
  // Pay the referral (both sides) once the referred player qualifies
  // (Level 2, totalXp >= 120). Idempotent: maybePayReferralReward only
  // pays while referralRewarded is still false.
  row = await maybePayReferralReward(row);
  const botUsername = await getBotUsername();

  return {
    profile: publicProfile(row, utcDay()),
    catalog: STAR_CATALOG,
    botUsername,
  };
}
