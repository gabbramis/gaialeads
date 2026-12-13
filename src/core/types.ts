/**
 * Normalized, Instagram-agnostic shapes produced by the adapter and consumed by core logic.
 * Timestamps are epoch milliseconds.
 */

export interface BioLink {
  url: string;
  title: string | null;
}

export interface ProfileSnapshot {
  pk: string;
  username: string;
  fullName: string;
  biography: string;
  externalUrl: string | null;
  bioLinks: BioLink[];
  followers: number | null;
  following: number | null;
  mediaCount: number | null;
  isBusiness: boolean | null;
  category: string | null;
  city: string | null;
  address: string | null;
  zip: string | null;
  isPrivate: boolean | null;
  isVerified: boolean | null;
  /** Latest story timestamp ("latest_reel_media"). */
  latestReelMediaAt: number | null;
}

export interface TimelineSnapshot {
  username: string | null;
  /** Post timestamps, newest first. */
  postTimestamps: number[];
}

export interface SearchUser {
  pk: string;
  username: string;
  fullName: string;
  isVerified: boolean | null;
  socialContext: string | null;
  position: number | null;
}

export interface ChainingUser {
  pk: string;
  username: string;
  fullName: string;
  isVerified: boolean | null;
  isPrivate: boolean | null;
}

export interface SearchResult {
  users: SearchUser[];
}

export interface ChainingResult {
  users: ChainingUser[];
}

export type LeadTag = 'web' | 'redes';
export type LeadStatus = 'new' | 'contacted' | 'replied' | 'discarded' | 'won';
export const LEAD_STATUSES: readonly LeadStatus[] = [
  'new',
  'contacted',
  'replied',
  'discarded',
  'won',
];
