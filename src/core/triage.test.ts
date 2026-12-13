import { describe, expect, it } from 'vitest';
import { defaultSettings } from '@/settings/schema';
import { triageCandidate, type TriageInput } from './triage';

const base: TriageInput = {
  username: 'cuenta_ficticia',
  fullName: '',
  socialContext: null,
  isVerified: false,
  isPrivate: false,
};

describe('triageCandidate', () => {
  it.each<[string, Partial<TriageInput>, { known?: boolean }, string]>([
    ['keyword in name', { fullName: 'Ficticia | Peluquería' }, {}, 'open'],
    ['uruguay in name', { fullName: 'Ficticia | Pocitos' }, {}, 'open'],
    ['keyword in username', { username: 'barberia_ficticia' }, {}, 'open'],
    ['nothing relevant', { fullName: 'Juan Pérez' }, {}, 'skip:no_keyword_no_uruguay'],
    ['known', { fullName: 'Peluquería Pocitos' }, { known: true }, 'skip:already_known'],
    ['verified', { fullName: 'Peluquería', isVerified: true }, {}, 'skip:verified'],
    ['private', { fullName: 'Peluquería', isPrivate: true }, {}, 'skip:private'],
    ['exclude keyword', { fullName: 'Peluquería Oficial' }, {}, 'skip:exclude_keyword'],
    [
      'too many followers',
      { fullName: 'Peluquería', socialContext: '120K followers' },
      {},
      'skip:followers_out_of_range',
    ],
    [
      'too few followers',
      { fullName: 'Peluquería', socialContext: '40 seguidores' },
      {},
      'skip:followers_out_of_range',
    ],
    ['follower slack', { fullName: 'Peluquería', socialContext: '15.5K followers' }, {}, 'open'],
    [
      'followed by context',
      { fullName: 'Peluquería', socialContext: 'Followed by alguien' },
      {},
      'open',
    ],
  ])('%s', (_label, input, opts, expected) => {
    const r = triageCandidate({ ...base, ...input }, defaultSettings(), {
      known: opts.known ?? false,
    });
    expect(r.decision === 'open' ? 'open' : `skip:${r.reason}`).toBe(expected);
  });

  it('opens everything not known when triage is disabled', () => {
    const s = defaultSettings();
    s.triageEnabled = false;
    expect(triageCandidate({ ...base, fullName: 'Juan Pérez' }, s, { known: false }).decision).toBe(
      'open',
    );
    expect(triageCandidate(base, s, { known: true }).decision).toBe('skip');
  });

  it('ranks keyword + uruguay highest', () => {
    const both = triageCandidate({ ...base, fullName: 'Peluquería Pocitos' }, defaultSettings(), {
      known: false,
    });
    const one = triageCandidate({ ...base, fullName: 'Peluquería' }, defaultSettings(), {
      known: false,
    });
    expect(
      both.decision === 'open' && one.decision === 'open' && both.priority > one.priority,
    ).toBe(true);
  });
});
