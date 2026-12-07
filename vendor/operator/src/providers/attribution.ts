// Changed by the Ensemble authors, 2026: rebranded to Operator.
import { getIdentityHeaders, type ClientIdentity } from '@earendil-works/pi-ai';

const app = { name: 'ensemble-operator' };

export const nodIdentity: ClientIdentity = {
  userAgent: { custom: app.name },
  attribution: null,
};

export const nodFetch: typeof fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  const headers = new Headers(
    init?.headers ?? (input instanceof Request ? input.headers : undefined),
  );
  const identity = getIdentityHeaders({ provider: '', baseUrl: url }, nodIdentity);
  for (const [name, value] of Object.entries(identity))
    if (!headers.has(name)) headers.set(name, value);
  return fetch(input, { ...init, headers });
};
