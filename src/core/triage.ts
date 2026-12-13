import type { Settings } from '@/settings/schema';
import { parseFollowerCount } from './socialContext';
import { findExactTerms, findTerms, usernameToWords } from './text';
import { detectUruguaySignals } from './uruguay';

export type SkipReason =
  | 'already_known'
  | 'verified'
  | 'private'
  | 'exclude_keyword'
  | 'followers_out_of_range'
  | 'no_keyword_no_uruguay';

export interface TriageInput {
  username: string;
  fullName: string;
  socialContext: string | null;
  isVerified: boolean | null;
  isPrivate: boolean | null;
}

export type TriageDecision =
  | { decision: 'open'; priority: number; keyword: boolean; uruguay: boolean }
  | { decision: 'skip'; reason: SkipReason };

/** Follower counts in search results are rounded ("24.5K"), so allow some slack. */
const FOLLOWER_TOLERANCE = 0.1;

/**
 * Decides, from search/chaining data only, whether a profile is worth opening. Priority is higher
 * for candidates that show both an ICP keyword and a Uruguay signal.
 */
export function triageCandidate(
  input: TriageInput,
  settings: Settings,
  opts: { known: boolean },
): TriageDecision {
  if (opts.known) return { decision: 'skip', reason: 'already_known' };
  const text = `${input.fullName}\n${usernameToWords(input.username)}`;
  const keyword =
    findTerms(text, [...settings.businessKeywords, ...settings.matchTerms]).length > 0;
  const uruguay =
    detectUruguaySignals({ fullName: text, biography: '', city: null, address: null, zip: null })
      .length > 0;
  const priority = (keyword ? 2 : 0) + (uruguay ? 1 : 0);
  if (!settings.triageEnabled) return { decision: 'open', priority, keyword, uruguay };

  const f = settings.filters;
  if (f.excludeVerified && input.isVerified === true)
    return { decision: 'skip', reason: 'verified' };
  if (f.excludePrivate && input.isPrivate === true) return { decision: 'skip', reason: 'private' };
  if (findExactTerms(input.fullName, f.excludeKeywords).length) {
    return { decision: 'skip', reason: 'exclude_keyword' };
  }
  const followers = parseFollowerCount(input.socialContext);
  if (
    followers !== null &&
    (followers < f.followersMin * (1 - FOLLOWER_TOLERANCE) ||
      followers > f.followersMax * (1 + FOLLOWER_TOLERANCE))
  ) {
    return { decision: 'skip', reason: 'followers_out_of_range' };
  }
  if (!keyword && !uruguay) return { decision: 'skip', reason: 'no_keyword_no_uruguay' };
  return { decision: 'open', priority, keyword, uruguay };
}
