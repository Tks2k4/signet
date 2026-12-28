import { createPublicKey, verify as verifySignature } from 'node:crypto';

import { RegistryCoreError } from '../errors/registry-core-error.js';

export function normalizePem(value: string) {
  return value.trim().endsWith('\n') ? value.trim() : `${value.trim()}\n`;
}

// Strict encoding parsing, frozen by the shared verification conformance
// corpus (security/verification-vectors/): Node's hex parser silently
// truncates at invalid characters and both parsers tolerate trailing
// garbage; the Python SDK rejects those, so the strict semantics are
// normative for every verifier.
const SIGNATURE_HEX_RE = /^[0-9a-fA-F]+$/;
const SIGNATURE_BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export function parseSignatureBytes(signature: string) {
  if (signature.startsWith('base64:')) {
    const payload = signature.slice('base64:'.length);
    if (payload.length === 0 || payload.length % 4 !== 0 || !SIGNATURE_BASE64_RE.test(payload)) {
      throw new RegistryCoreError(
        'DETACHED_SIGNATURE_FORMAT_INVALID',
        'Detached signature base64 payload is not canonical padded base64.',
      );
    }
    return Buffer.from(payload, 'base64');
  }
  if (signature.startsWith('hex:')) {
    const payload = signature.slice('hex:'.length);
    if (payload.length === 0 || payload.length % 2 !== 0 || !SIGNATURE_HEX_RE.test(payload)) {
      throw new RegistryCoreError(
        'DETACHED_SIGNATURE_FORMAT_INVALID',
        'Detached signature hex payload is not even-length hexadecimal.',
      );
    }
    return Buffer.from(payload, 'hex');
  }
  throw new RegistryCoreError(
    'DETACHED_SIGNATURE_FORMAT_INVALID',
    'Detached signature must use a supported encoding prefix such as base64: or hex:.',
  );
}

// Strict key/algorithm binding (same corpus): Node's crypto.verify accepts
// an Ed448 key under the ed25519 label or a P-384 key under p256; the
// Python SDK rejects those. Every verifier must bind key type to the label.
export function keyMatchesAlgorithm(key: ReturnType<typeof createPublicKey>, algorithm: string): boolean {
  switch (algorithm) {
    case 'ed25519':
      return key.asymmetricKeyType === 'ed25519';
    case 'ed448':
      return key.asymmetricKeyType === 'ed448';
    case 'rsa-sha256':
      return key.asymmetricKeyType === 'rsa';
    case 'ecdsa-p256-sha256':
    case 'ecdsa-sha256':
      return key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1';
    case 'ecdsa-p384-sha384':
    case 'ecdsa-sha384':
      return key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'secp384r1';
    case 'ml-dsa-65':
      // FIPS 204 ML-DSA-65 (PQC); Node >= 24 / OpenSSL >= 3.5. Strict
      // binding across the classical/PQC boundary: Node's null-digest
      // verify would otherwise accept an ML-DSA key under ed25519.
      return key.asymmetricKeyType === 'ml-dsa-65';
    default:
      return false;
  }
}

// Exported for the shared verification conformance corpus runner
// (service/api/tests/unit/verification-vectors.test.ts): the registry core
// must produce the same verdicts as the TS SDK, operator CLI, and Python SDK.
export function verifyDetachedSignatureBytes(input: {
  algorithm: string;
  public_key_pem: string;
  message: string;
  signature: string;
}) {
  try {
    const key = createPublicKey(normalizePem(input.public_key_pem));
    if (!keyMatchesAlgorithm(key, input.algorithm)) return false;
    const signatureBytes = parseSignatureBytes(input.signature);
    const message = Buffer.from(input.message, 'utf8');
    switch (input.algorithm) {
      case 'ed25519':
      case 'ed448':
      case 'ml-dsa-65':
        // Pure EdDSA / ML-DSA: no pre-hash (empty context).
        return verifySignature(null, message, key, signatureBytes);
      case 'rsa-sha256':
      case 'ecdsa-p256-sha256':
      case 'ecdsa-sha256':
        return verifySignature('sha256', message, key, signatureBytes);
      case 'ecdsa-p384-sha384':
      case 'ecdsa-sha384':
        return verifySignature('sha384', message, key, signatureBytes);
      default:
        return false;
    }
  } catch {
    return false;
  }
}
