import { useEffect, useState } from 'react';

export interface HashRoute {
  path: string;
  params: URLSearchParams;
}

function parse(): HashRoute {
  const raw = window.location.hash.replace(/^#/, '') || '/overview';
  const [path = '/overview', query = ''] = raw.split('?');
  return { path, params: new URLSearchParams(query) };
}

/** Minimal hash router: "#/leads?status=new". */
export function useHashRoute(): HashRoute {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const onChange = () => setRoute(parse());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
