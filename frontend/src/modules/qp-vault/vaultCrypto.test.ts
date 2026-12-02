import forge from 'node-forge'
import { beforeAll, describe, expect, it } from 'vitest'
import type { IaEncryptedEnvelope, IaVaultPayload, SeeDecryptedPayload } from '@/types/qpVault'
import {
  containsMathOrSpecialSymbols,
  decryptIaEnvelopeWithCoePem,
  decryptIaEnvelopeWithPin,
  decryptSeeEnvelopeWithCoePem,
  encryptIaEnvelope,
  encryptSeeEnvelope,
  generateCoeRsaKeypair,
  normalizeMathExpression,
  validatePrivateKeyPem,
} from './vaultCrypto'

describe('vaultCrypto (v2 AES-256-GCM + legacy v1 compatibility)', () => {
  let publicKeyPem = ''
  let privateKeyPem = ''

  beforeAll(async () => {
    const kp = await generateCoeRsaKeypair()
    publicKeyPem = kp.publicKeyPem
    privateKeyPem = kp.privateKeyPem
    expect(validatePrivateKeyPem(privateKeyPem)).toBe(true)
    expect(validatePrivateKeyPem('not-a-pem')).toBe(false)
  }, 20_000)

  it('encrypts IA envelopes using v2 AES-256-GCM + PBKDF2-SHA256 100k with unique salts and decrypts by PIN & COE PEM', () => {
    const payload = {
      qpPattern: 'STANDARD_IA',
      courseCode: 'CS101',
      questions: [{ qNo: 1, text: 'Explain B-Tree balancing.' }],
    } as unknown as IaVaultPayload

    const raw1 = encryptIaEnvelope(payload, '4829', 'FAC01', publicKeyPem, 'INST-TEST')
    const raw2 = encryptIaEnvelope(payload, '4829', 'FAC01', publicKeyPem, 'INST-TEST')
    const env1 = JSON.parse(raw1) as IaEncryptedEnvelope
    const env2 = JSON.parse(raw2) as IaEncryptedEnvelope

    expect(env1.v).toBe(2)
    expect(env1.alg).toBe('AES-256-GCM')
    expect(env1.kdf_iters).toBe(100_000)
    expect(env1.kdf_salt).toBeTruthy()
    expect(env1.kdf_salt).not.toBe(env2.kdf_salt)
    expect(raw1).not.toContain('AMC_IA_VAULT_')

    expect(decryptIaEnvelopeWithPin(env1, '4829', 'FAC01')).toEqual(payload)
    expect(decryptIaEnvelopeWithCoePem(env1, privateKeyPem)).toEqual(payload)
    expect(() => decryptIaEnvelopeWithPin(env1, '9999', 'FAC01')).toThrow(/Invalid 4-Digit PIN/)
  })

  it('fails closed when v2 IA ciphertext is tampered with', () => {
    const payload = { qpPattern: 'STANDARD_IA', text: 'Confidential IA' } as unknown as IaVaultPayload
    const env = JSON.parse(
      encryptIaEnvelope(payload, '1234', 'FAC02', publicKeyPem, 'INST-TEST')
    ) as IaEncryptedEnvelope

    const bytes = forge.util.decode64(env.cipher)
    const tampered = String.fromCharCode(bytes.charCodeAt(0) ^ 0xff) + bytes.slice(1)
    const tamperedEnv: IaEncryptedEnvelope = { ...env, cipher: forge.util.encode64(tampered) }

    expect(() => decryptIaEnvelopeWithPin(tamperedEnv, '1234', 'FAC02')).toThrow(/Authentication failed/)
    expect(() => decryptIaEnvelopeWithCoePem(tamperedEnv, privateKeyPem)).toThrow(/Authentication failed/)
  })

  it('maintains backward read compatibility for legacy v1 AES-CBC IA envelopes', () => {
    const payload = { qpPattern: 'LEGACY_IA', title: 'Legacy Paper' } as unknown as IaVaultPayload
    const paperKey = forge.random.getBytesSync(32)
    const iv = forge.random.getBytesSync(16)
    const cipher = forge.cipher.createCipher('AES-CBC', paperKey)
    cipher.start({ iv })
    cipher.update(forge.util.createBuffer(forge.util.encodeUtf8(JSON.stringify(payload))))
    cipher.finish()

    const salt = forge.util.encodeUtf8('AMC_IA_VAULT_OLD01')
    const pinKey = forge.pkcs5.pbkdf2('2468', salt, 1000, 32)
    const pinIv = forge.random.getBytesSync(16)
    const pinCipher = forge.cipher.createCipher('AES-CBC', pinKey)
    pinCipher.start({ iv: pinIv })
    pinCipher.update(forge.util.createBuffer(paperKey))
    pinCipher.finish()

    const pub = forge.pki.publicKeyFromPem(publicKeyPem)
    const legacyEnv: IaEncryptedEnvelope = {
      v: 1,
      encrypted: true,
      qp_pattern: 'LEGACY_IA' as IaEncryptedEnvelope['qp_pattern'],
      iv: forge.util.encode64(iv),
      cipher: forge.util.encode64(cipher.output.getBytes()),
      pin_iv: forge.util.encode64(pinIv),
      faculty_lock: forge.util.encode64(pinCipher.output.getBytes()),
      coe_lock: forge.util.encode64(pub.encrypt(paperKey, 'RSA-OAEP')),
    }

    expect(decryptIaEnvelopeWithPin(legacyEnv, '2468', 'OLD01')).toEqual(payload)
    expect(decryptIaEnvelopeWithCoePem(legacyEnv, privateKeyPem)).toEqual(payload)
  })

  it('encrypts SEE envelopes with v2 AES-256-GCM and rejects tampered payloads', () => {
    const seePayload = {
      courseCode: 'EC201',
      modules: [{ module: 1, q1: 'Derive Nyquist criterion.' }],
    } as unknown as SeeDecryptedPayload

    const { encryptedAesKey, encryptedPayload } = encryptSeeEnvelope(seePayload, publicKeyPem)
    expect(decryptSeeEnvelopeWithCoePem(encryptedAesKey, encryptedPayload, privateKeyPem)).toEqual(seePayload)

    const raw = forge.util.decode64(encryptedPayload)
    const flipped = String.fromCharCode(raw.charCodeAt(0) ^ 0x01) + raw.slice(1)
    expect(() =>
      decryptSeeEnvelopeWithCoePem(encryptedAesKey, forge.util.encode64(flipped), privateKeyPem)
    ).toThrow(/Authentication failed/)
  })

  it('normalizes matrix and modulo math expressions', () => {
    expect(containsMathOrSpecialSymbols('Solve $\\frac{a}{b}$')).toBe(true)
    expect(containsMathOrSpecialSymbols('Plain English sentence')).toBe(false)
    expect(normalizeMathExpression('[\\begin{matrix}1&2\\end{matrix}]')).toBe('\\begin{bmatrix}1&2\\end{bmatrix}')
  })
})
