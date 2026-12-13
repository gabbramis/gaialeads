import type { ProfileSnapshot } from '@/core/types';

/** Synthetic profile builder. All data is fake. */
export function makeProfile(overrides: Partial<ProfileSnapshot> = {}): ProfileSnapshot {
  return {
    pk: '1000000001',
    username: 'estudio_ficticio_pocitos',
    fullName: 'Estudio Ficticio | Peluquería | Pocitos',
    biography: 'Cortes y color ✂️\nReservas por WhatsApp 099 123 456\n📍 Pocitos, Montevideo',
    externalUrl: null,
    bioLinks: [],
    followers: 1800,
    following: 300,
    mediaCount: 120,
    isBusiness: true,
    category: 'Hair Salon',
    city: 'Montevideo',
    address: null,
    zip: null,
    isPrivate: false,
    isVerified: false,
    latestReelMediaAt: null,
    ...overrides,
  };
}
