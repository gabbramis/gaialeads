import { describe, expect, it } from 'vitest';
import { fixtures } from '@/test/fixtures/instagram';
import { extractRequestHints, processResponse } from './capture';
import { isGraphqlUrl } from './operations';

const NOW = 1_800_000_000_000;

function body(friendly: string, variables: unknown): string {
  return new URLSearchParams({
    av: '17841400000000000',
    fb_dtsg: 'FAKE_DTSG_TOKEN',
    lsd: 'FAKE_LSD',
    jazoest: '12345',
    fb_api_req_friendly_name: friendly,
    variables: JSON.stringify(variables),
    doc_id: '1234567890',
  }).toString();
}

describe('extractRequestHints', () => {
  it('reads only the whitelisted hint fields', () => {
    const hints = extractRequestHints(
      body('PolarisSearchBoxRefetchableQuery', {
        data: {
          context: 'blended',
          query: 'peluquería pocitos',
          rank_token: 'r',
          search_session_id: 's',
        },
        hasQuery: true,
      }),
    );
    expect(hints).toEqual({
      friendlyName: 'PolarisSearchBoxRefetchableQuery',
      query: 'peluquería pocitos',
    });
    expect(JSON.stringify(hints)).not.toMatch(/FAKE|12345|1234567890|rank_token|session/);
  });

  it.each([
    ['profile id', { id: '9000000001', render_surface: 'PROFILE' }, { userId: '9000000001' }],
    ['timeline username', { username: 'fixture_x', first: 12 }, { username: 'fixture_x' }],
    ['chaining target', { module: 'profile', target_id: 9000000001 }, { targetId: '9000000001' }],
  ])('%s', (_label, variables, expected) => {
    expect(extractRequestHints(body('Anything', variables))).toEqual({
      friendlyName: 'Anything',
      ...expected,
    });
  });

  it('supports URLSearchParams and FormData bodies and survives garbage', () => {
    const params = new URLSearchParams({ fb_api_req_friendly_name: 'X', variables: '{"id":"1"}' });
    expect(extractRequestHints(params)).toEqual({ friendlyName: 'X', userId: '1' });
    const form = new FormData();
    form.set('fb_api_req_friendly_name', 'Y');
    expect(extractRequestHints(form)).toEqual({ friendlyName: 'Y' });
    expect(extractRequestHints(new URLSearchParams({ variables: '{nope' }))).toEqual({});
    expect(extractRequestHints(null)).toEqual({});
    expect(extractRequestHints(new Blob(['x']))).toEqual({});
  });
});

describe('processResponse', () => {
  const searchHints = { friendlyName: 'PolarisSearchBoxRefetchableQuery', query: 'q' };

  it('captures a whitelisted search with the for(;;) prefix', () => {
    const c = processResponse(searchHints, 200, `for (;;);${JSON.stringify(fixtures.search)}`, NOW);
    expect(c).toMatchObject({ operation: 'search', ok: true, status: 200, capturedAt: NOW });
    expect(c?.operation === 'search' && c.data?.users).toHaveLength(3);
  });

  it('identifies by root key when the friendly name is unknown', () => {
    expect(processResponse({}, 200, fixtures.chaining, NOW)?.operation).toBe('chaining');
    expect(processResponse({}, 200, fixtures.profile, NOW)?.operation).toBe('profile');
    expect(processResponse({}, 200, fixtures.timelineEdges, NOW)?.operation).toBe('timeline');
  });

  it('drops everything not whitelisted', () => {
    expect(
      processResponse({ friendlyName: 'PolarisFeedQuery' }, 200, { data: { feed: [] } }, NOW),
    ).toBeNull();
    expect(processResponse({}, 200, { data: { user: { username: 'viewer' } } }, NOW)).toBeNull();
    expect(processResponse({}, 500, 'oops', NOW)).toBeNull();
  });

  it('flags HTTP errors, GraphQL errors and unreadable bodies on whitelisted operations', () => {
    expect(processResponse(searchHints, 429, '', NOW)).toMatchObject({
      operation: 'search',
      ok: false,
      status: 429,
    });
    expect(
      processResponse(
        { friendlyName: 'PolarisProfilePageContentQuery' },
        200,
        fixtures.profileErrors,
        NOW,
      ),
    ).toMatchObject({ operation: 'profile', ok: false, graphqlErrors: true });
    expect(processResponse(searchHints, 200, '<html>', NOW)).toMatchObject({
      ok: false,
      missingPaths: ['<response body>'],
    });
  });

  it('reports parse failures with paths only', () => {
    const c = processResponse(
      searchHints,
      200,
      { data: { xdt_api__v1__fbsearch__topsearch_connection: { users: 3 } } },
      NOW,
    );
    expect(c).toMatchObject({
      ok: false,
      missingPaths: ['data.xdt_api__v1__fbsearch__topsearch_connection.users'],
    });
  });
});

describe('isGraphqlUrl', () => {
  it.each([
    ['/api/graphql', true],
    ['https://www.instagram.com/api/graphql', true],
    ['/graphql/query/?a=1', true],
    ['/api/v1/users/web_profile_info/', false],
    ['https://evil.example/api/graphql', false],
    ['/ajax/bz', false],
  ])('%s', (url, expected) => {
    expect(isGraphqlUrl(url)).toBe(expected);
  });
});
