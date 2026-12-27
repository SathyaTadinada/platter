import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/browser'

// Asking for a passkey. Besides proving who someone is, most can give the same secret bytes each time they're
// used on this site (WebAuthn calls it PRF), and those lock the Discogs sign-in an account keeps.

// Passkeys belong to the site's address (SITE in wrangler.jsonc) and localhost for testing
export const passkeysHere = () => browserSupportsWebAuthn() && (location.origin === __SITE__ || location.hostname === 'localhost')

type Secret = Uint8Array<ArrayBuffer>
type Prf = { enabled?: boolean; results?: { first?: BufferSource } }

// What the secret is for. Changing this changes the secret, so nothing kept before would open.
const FOR = new TextEncoder().encode('platter-login')
const ask = <T extends object>(options: T) => ({ ...options, extensions: { prf: { eval: { first: FOR } } } as object })

// The secret stays here: the answer goes to the server without it
function split<T extends { clientExtensionResults: object }>(answer: T): { response: T; secret: Secret | null; able: boolean } {
  const { prf } = answer.clientExtensionResults as { prf?: Prf }
  const first = prf?.results?.first
  const bytes =
    first && (ArrayBuffer.isView(first) ? new Uint8Array(first.buffer, first.byteOffset, first.byteLength) : new Uint8Array(first))
  const secret = bytes?.length === 32 ? new Uint8Array(bytes) : null
  return { response: { ...answer, clientExtensionResults: {} }, secret, able: Boolean(secret || prf?.enabled) }
}

// able: it can give the secret, though some only do the next time they're used
export const createPasskey = async (options: PublicKeyCredentialCreationOptionsJSON) =>
  split<RegistrationResponseJSON>(await startRegistration({ optionsJSON: ask(options) }))

export const askPasskey = async (options: PublicKeyCredentialRequestOptionsJSON) =>
  split<AuthenticationResponseJSON>(await startAuthentication({ optionsJSON: ask(options) }))

// The secret of one that's already on the account. The server has nothing to check, so the challenge is made here.
export async function secretOf(id: string): Promise<Secret | null> {
  const challenge = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
  const { secret } = await askPasskey({
    challenge: challenge.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''),
    allowCredentials: [{ id, type: 'public-key' }],
    userVerification: 'required',
  })
  return secret
}
