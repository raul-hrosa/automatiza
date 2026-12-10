import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Segredos de canal (tokens da Meta) guardados em ChannelAccount.config (spec 3.4 e 17.4).
 * AES-256-GCM com a chave de CHANNEL_SECRETS_KEY, que fica fora do banco.
 *
 * Formato: `v1.<iv>.<tag>.<cifra>`, cada parte em base64url. O prefixo de versão permite
 * trocar de chave depois (rotação): uma `v2` conviveria com a `v1` até tudo ser regravado.
 */
const VERSION = 'v1';
const IV_BYTES = 12;

function keyFrom(base64Key: string): Buffer {
  const key = Buffer.from(base64Key, 'base64');
  if (key.length !== 32) throw new Error('CHANNEL_SECRETS_KEY precisa ter 32 bytes em base64');
  return key;
}

export function encryptSecret(plain: string, base64Key: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(base64Key), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const parts = [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url'));
  return [VERSION, ...parts].join('.');
}

/** Lança erro se a chave estiver errada ou o valor tiver sido adulterado (GCM autentica). */
export function decryptSecret(sealed: string, base64Key: string): string {
  const [version, iv, tag, data] = sealed.split('.');
  if (version !== VERSION || !iv || !tag || !data) throw new Error('Segredo em formato inválido');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    keyFrom(base64Key),
    Buffer.from(iv, 'base64url'),
  );
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(data, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}
