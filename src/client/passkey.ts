// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
/** Passkeys in the browser: asks the device for a new key or for a signature and hands the answer to the server. */
import { api } from './api';

const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const text = (b: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(b)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
/** Passkeys need a safe address (https, or localhost) and a browser that knows them. */
export const canPasskey = () => typeof PublicKeyCredential !== 'undefined' && !!navigator.credentials;
/** A signature for the challenge behind `path`, in the shape the server reads. Null when the person closed the window of the browser. */
export async function sign(path: string) {
  const o = await api(path, { method: 'POST' });
  let c: PublicKeyCredential | null;
  try {
    c = (await navigator.credentials.get({
      publicKey: {
        challenge: bytes(o.challenge),
        rpId: o.rpId,
        userVerification: 'required',
        allowCredentials: (o.allow ?? []).map((id: string) => ({ type: 'public-key', id: bytes(id) })),
      },
    })) as PublicKeyCredential | null;
  } catch {
    return null;
  }
  if (!c) return null;
  const r = c.response as AuthenticatorAssertionResponse;
  return {
    id: text(c.rawId),
    clientDataJSON: text(r.clientDataJSON),
    authenticatorData: text(r.authenticatorData),
    signature: text(r.signature),
  };
}
/** Makes a new passkey on this device and stores its public half on the server. False when the person gave up. */
export async function addPasskey(name: string) {
  const o = await api('/passkeys/options', { method: 'POST' });
  let c: PublicKeyCredential | null;
  try {
    c = (await navigator.credentials.create({
      publicKey: {
        challenge: bytes(o.challenge),
        rp: o.rp,
        user: { id: bytes(o.user.id), name: o.user.name, displayName: o.user.displayName },
        pubKeyCredParams: o.algs.map((alg: number) => ({ type: 'public-key', alg })),
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        attestation: 'none',
        excludeCredentials: o.exclude.map((id: string) => ({ type: 'public-key', id: bytes(id) })),
      },
    })) as PublicKeyCredential | null;
  } catch {
    return false;
  }
  if (!c) return false;
  const r = c.response as AuthenticatorAttestationResponse;
  await api('/passkeys', {
    body: { name, clientDataJSON: text(r.clientDataJSON), attestationObject: text(r.attestationObject) },
  });
  return true;
}
/** Sends the browser to Google. */
export async function outside(p: 'google', mode: 'in' | 'link' | 'proof', invite = '') {
  location.href = (await api(`/oidc/${p}/start`, { body: { mode, invite } })).url;
  await new Promise(() => {});
}
