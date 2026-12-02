import forge from 'node-forge'
import katex from 'katex'
import type {
  IaEncryptedEnvelope,
  IaVaultPayload,
  SeeDecryptedPayload,
} from '@/types/qpVault'

export const KATEX_PRINT_HEAD_HTML =
  '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css" />'

const PBKDF2_V2_ITERATIONS = 100_000
const LEGACY_V1_SALT_PREFIX = 'AMC_IA_VAULT_'

interface VersionedIaEnvelope extends IaEncryptedEnvelope {
  alg?: 'AES-256-GCM' | 'AES-256-CBC'
  tag?: string
  pin_tag?: string
  kdf_salt?: string
  kdf_iters?: number
  kdf_hash?: 'sha256'
  aad?: string
}

export function generateCoeRsaKeypair(): Promise<{
  publicKeyPem: string
  privateKeyPem: string
  fingerprint: string
}> {
  return new Promise((resolve, reject) => {
    forge.pki.rsa.generateKeyPair({ bits: 2048, e: 0x10001 }, (err, keypair) => {
      if (err || !keypair) {
        reject(err ?? new Error('RSA keypair generation failed'))
        return
      }
      const publicKeyPem = forge.pki.publicKeyToPem(keypair.publicKey)
      const privateKeyPem = forge.pki.privateKeyToPem(keypair.privateKey)
      const md = forge.md.sha256.create()
      md.update(publicKeyPem)
      const fingerprint = md.digest().toHex().slice(0, 16).toUpperCase()
      resolve({ publicKeyPem, privateKeyPem, fingerprint })
    })
  })
}

export function validatePrivateKeyPem(pemText: string): boolean {
  try {
    forge.pki.privateKeyFromPem(pemText.trim())
    return true
  } catch {
    return false
  }
}

export function encryptIaEnvelope(
  payloadObj: IaVaultPayload,
  pin: string,
  facultyCode: string,
  coePublicKeyPem: string | null,
  institutionScope = ''
): string {
  const jsonUtf8 = forge.util.encodeUtf8(JSON.stringify(payloadObj))
  const paperKey = forge.random.getBytesSync(32)
  const iv = forge.random.getBytesSync(12)
  const cleanFac = facultyCode.trim().toUpperCase()
  const aad = `MT_IA_V2|${institutionScope.trim()}|${cleanFac}|${payloadObj.qpPattern ?? ''}`

  const cipher = forge.cipher.createCipher('AES-GCM', paperKey)
  cipher.start({ iv, additionalData: aad, tagLength: 128 })
  cipher.update(forge.util.createBuffer(jsonUtf8))
  if (!cipher.finish()) throw new Error('Unable to encrypt IA question paper payload.')
  const cipherB64 = forge.util.encode64(cipher.output.getBytes())
  const tagB64 = forge.util.encode64(cipher.mode.tag.getBytes())

  const randomSalt = forge.random.getBytesSync(16)
  const pinDerivedKey = forge.pkcs5.pbkdf2(pin.trim(), randomSalt, PBKDF2_V2_ITERATIONS, 32, 'sha256')
  const pinIv = forge.random.getBytesSync(12)
  const pinAad = `MT_PIN_V2|${cleanFac}`

  const pinCipher = forge.cipher.createCipher('AES-GCM', pinDerivedKey)
  pinCipher.start({ iv: pinIv, additionalData: pinAad, tagLength: 128 })
  pinCipher.update(forge.util.createBuffer(paperKey))
  if (!pinCipher.finish()) throw new Error('Unable to lock IA paper key with faculty PIN.')
  const facultyLockB64 = forge.util.encode64(pinCipher.output.getBytes())
  const pinTagB64 = forge.util.encode64(pinCipher.mode.tag.getBytes())

  let coeLockB64: string | null = null
  if (coePublicKeyPem) {
    const pubKey = forge.pki.publicKeyFromPem(coePublicKeyPem)
    const rsaEnc = pubKey.encrypt(paperKey, 'RSA-OAEP')
    coeLockB64 = forge.util.encode64(rsaEnc)
  }

  const envelope: VersionedIaEnvelope = {
    v: 2,
    alg: 'AES-256-GCM',
    encrypted: true,
    qp_pattern: payloadObj.qpPattern,
    iv: forge.util.encode64(iv),
    cipher: cipherB64,
    tag: tagB64,
    aad,
    pin_iv: forge.util.encode64(pinIv),
    pin_tag: pinTagB64,
    kdf_salt: forge.util.encode64(randomSalt),
    kdf_iters: PBKDF2_V2_ITERATIONS,
    kdf_hash: 'sha256',
    faculty_lock: facultyLockB64,
    coe_lock: coeLockB64,
  }
  return JSON.stringify(envelope)
}

function decryptIaPayloadBytes(env: VersionedIaEnvelope, paperKey: string): IaVaultPayload {
  const iv = forge.util.decode64(env.iv)
  const encCipher = forge.util.decode64(env.cipher)

  if (env.v >= 2 && env.alg === 'AES-256-GCM') {
    if (!env.tag) throw new Error('Missing GCM authentication tag: envelope integrity cannot be verified.')
    const decipher = forge.cipher.createDecipher('AES-GCM', paperKey)
    decipher.start({
      iv,
      additionalData: env.aad ?? '',
      tagLength: 128,
      tag: forge.util.createBuffer(forge.util.decode64(env.tag)),
    })
    decipher.update(forge.util.createBuffer(encCipher))
    if (!decipher.finish()) {
      throw new Error('Authentication failed: question paper envelope was tampered with or key is invalid.')
    }
    return JSON.parse(forge.util.decodeUtf8(decipher.output.getBytes())) as IaVaultPayload
  }

  const decipher = forge.cipher.createDecipher('AES-CBC', paperKey)
  decipher.start({ iv })
  decipher.update(forge.util.createBuffer(encCipher))
  if (!decipher.finish()) {
    throw new Error('Vault cipher corrupted or invalid decryption key.')
  }
  return JSON.parse(forge.util.decodeUtf8(decipher.output.getBytes())) as IaVaultPayload
}

export function decryptIaEnvelopeWithPin(
  envelope: IaEncryptedEnvelope,
  pin: string,
  facultyCode: string
): IaVaultPayload {
  const env = envelope as VersionedIaEnvelope
  const cleanFac = facultyCode.trim().toUpperCase()
  const pinIv = forge.util.decode64(env.pin_iv)
  const encPaperKey = forge.util.decode64(env.faculty_lock)

  let paperKey: string
  if (env.v >= 2 && env.alg === 'AES-256-GCM' && env.kdf_salt && env.pin_tag) {
    const salt = forge.util.decode64(env.kdf_salt)
    const iters = env.kdf_iters ?? PBKDF2_V2_ITERATIONS
    const pinDerivedKey = forge.pkcs5.pbkdf2(pin.trim(), salt, iters, 32, env.kdf_hash ?? 'sha256')
    const pinDecipher = forge.cipher.createDecipher('AES-GCM', pinDerivedKey)
    pinDecipher.start({
      iv: pinIv,
      additionalData: `MT_PIN_V2|${cleanFac}`,
      tagLength: 128,
      tag: forge.util.createBuffer(forge.util.decode64(env.pin_tag)),
    })
    pinDecipher.update(forge.util.createBuffer(encPaperKey))
    if (!pinDecipher.finish()) {
      throw new Error('Invalid 4-Digit PIN: unable to unlock encrypted question paper.')
    }
    paperKey = pinDecipher.output.getBytes()
  } else {
    const salt = forge.util.encodeUtf8(`${LEGACY_V1_SALT_PREFIX}${cleanFac}`)
    const pinDerivedKey = forge.pkcs5.pbkdf2(pin.trim(), salt, 1000, 32)
    const pinDecipher = forge.cipher.createDecipher('AES-CBC', pinDerivedKey)
    pinDecipher.start({ iv: pinIv })
    pinDecipher.update(forge.util.createBuffer(encPaperKey))
    if (!pinDecipher.finish()) {
      throw new Error('Invalid 4-Digit PIN: unable to unlock encrypted question paper.')
    }
    paperKey = pinDecipher.output.getBytes()
  }

  return decryptIaPayloadBytes(env, paperKey)
}

export function decryptIaEnvelopeWithCoePem(
  envelope: IaEncryptedEnvelope,
  privateKeyPem: string
): IaVaultPayload {
  const env = envelope as VersionedIaEnvelope
  if (!env.coe_lock) {
    throw new Error('Missing coe_lock: this paper was saved before a tenant COE Public Key was published.')
  }
  const privKey = forge.pki.privateKeyFromPem(privateKeyPem.trim())
  const encPaperKey = forge.util.decode64(env.coe_lock)
  let paperKey: string
  try {
    paperKey = privKey.decrypt(encPaperKey, 'RSA-OAEP')
  } catch {
    paperKey = privKey.decrypt(encPaperKey, 'RSAES-PKCS1-V1_5')
  }

  return decryptIaPayloadBytes(env, paperKey)
}

export function encryptSeeEnvelope(
  payload: SeeDecryptedPayload,
  coePublicKeyPem: string
): { encryptedAesKey: string; encryptedPayload: string } {
  const aesKey = forge.random.getBytesSync(32)
  const iv = forge.random.getBytesSync(12)
  const cipher = forge.cipher.createCipher('AES-GCM', aesKey)
  cipher.start({ iv, additionalData: 'MT_SEE_V2', tagLength: 128 })
  cipher.update(forge.util.createBuffer(forge.util.encodeUtf8(JSON.stringify(payload))))
  if (!cipher.finish()) throw new Error('Unable to encrypt SEE payload.')

  const tagB64 = forge.util.encode64(cipher.mode.tag.getBytes())
  const rsaPublicKey = forge.pki.publicKeyFromPem(coePublicKeyPem.trim())
  const envelopeHeader = `v2::${forge.util.encode64(aesKey)}::${forge.util.encode64(iv)}::${tagB64}`
  const encryptedAesKey = forge.util.encode64(rsaPublicKey.encrypt(envelopeHeader, 'RSA-OAEP'))
  const encryptedPayload = forge.util.encode64(cipher.output.getBytes())
  return { encryptedAesKey, encryptedPayload }
}

export function decryptSeeEnvelopeWithCoePem(
  encryptedAesKey: string,
  encryptedPayload: string,
  privateKeyPem: string
): SeeDecryptedPayload {
  const privKey = forge.pki.privateKeyFromPem(privateKeyPem.trim())
  const rawEncKey = forge.util.decode64(encryptedAesKey)
  let header: string
  try {
    header = privKey.decrypt(rawEncKey, 'RSA-OAEP')
  } catch {
    header = privKey.decrypt(rawEncKey, 'RSAES-PKCS1-V1_5')
  }

  if (header.startsWith('v2::')) {
    const [, aesKey64, iv64, tag64] = header.split('::')
    if (!aesKey64 || !iv64 || !tag64) throw new Error('Invalid v2 AEAD envelope header.')
    const decipher = forge.cipher.createDecipher('AES-GCM', forge.util.decode64(aesKey64))
    decipher.start({
      iv: forge.util.decode64(iv64),
      additionalData: 'MT_SEE_V2',
      tagLength: 128,
      tag: forge.util.createBuffer(forge.util.decode64(tag64)),
    })
    decipher.update(forge.util.createBuffer(forge.util.decode64(encryptedPayload)))
    if (!decipher.finish()) {
      throw new Error('Authentication failed: SEE paper was tampered with or .pem key does not match.')
    }
    return JSON.parse(forge.util.decodeUtf8(decipher.output.getBytes())) as SeeDecryptedPayload
  }

  const [aesKey64, iv64] = header.split('::')
  if (!aesKey64 || !iv64) throw new Error('Invalid AES envelope header.')
  const decipher = forge.cipher.createDecipher('AES-CBC', forge.util.decode64(aesKey64))
  decipher.start({ iv: forge.util.decode64(iv64) })
  decipher.update(forge.util.createBuffer(forge.util.decode64(encryptedPayload)))
  if (!decipher.finish()) {
    throw new Error('Decryption failed: loaded .pem key does not match this SEE paper.')
  }
  return JSON.parse(forge.util.decodeUtf8(decipher.output.getBytes())) as SeeDecryptedPayload
}

export function renderMathToHtmlString(rawText = ''): string {
  if (!rawText) return ''
  const escapePlain = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br/>')

  const tokens = String(rawText).split(/(\$\$[\s\S]+?\$\$|\$[^$]+?\$)/g)
  return tokens
    .map((token) => {
      if (token.startsWith('$$') && token.endsWith('$$')) {
        try {
          return katex.renderToString(normalizeMathExpression(token.slice(2, -2)), { displayMode: true, throwOnError: false })
        } catch {
          return escapePlain(token)
        }
      }
      if (token.startsWith('$') && token.endsWith('$')) {
        try {
          return katex.renderToString(normalizeMathExpression(token.slice(1, -1)), { displayMode: false, throwOnError: false })
        } catch {
          return escapePlain(token)
        }
      }
      return escapePlain(token)
    })
    .join('')
}

export function compressDiagramToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please select a valid image file (PNG, JPG, WebP).'))
      return
    }
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Unable to read image file.'))
    reader.onload = (e) => {
      const img = new Image()
      img.onerror = () => reject(new Error('Corrupted image content.'))
      img.onload = () => {
        const maxW = 520
        const maxH = 240
        const ratio = Math.min(1, maxW / img.width, maxH / img.height)
        let w = Math.max(1, Math.round(img.width * ratio))
        let h = Math.max(1, Math.round(img.height * ratio))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) return reject(new Error('Canvas unavailable'))
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, w, h)
        ctx.drawImage(img, 0, 0, w, h)
        let dataUrl = canvas.toDataURL('image/jpeg', 0.55)
        if (dataUrl.length > 24500) {
          w = Math.max(1, Math.round(w * 0.82))
          h = Math.max(1, Math.round(h * 0.82))
          canvas.width = w
          canvas.height = h
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, w, h)
          ctx.drawImage(img, 0, 0, w, h)
          dataUrl = canvas.toDataURL('image/jpeg', 0.42)
        }
        resolve(dataUrl)
      }
      img.src = String(e.target?.result ?? '')
    }
    reader.readAsDataURL(file)
  })
}

export function containsMathOrSpecialSymbols(str = ''): boolean {
  if (!str) return false
  return /\$|\\(frac|int|iint|sum|prod|sqrt|lim|alpha|beta|gamma|delta|theta|lambda|mu|pi|sigma|tau|phi|omega|Omega|Delta|infty|pm|leq|geq|neq|approx|times|div|partial|nabla|vec|hat|bar|begin|cdot|rightarrow|rightleftharpoons|equiv)|[^\x00-\x7F]/.test(
    String(str)
  )
}

export function normalizeMathExpression(expr = ''): string {
  let s = String(expr).trim()
  s = s.replace(/\\left\[\s*\\begin\{matrix\}([\s\S]*?)\\end\{matrix\}\s*\\right\]/g, '\\begin{bmatrix}$1\\end{bmatrix}')
  s = s.replace(/\[\s*\\begin\{matrix\}([\s\S]*?)\\end\{matrix\}\s*\]/g, '\\begin{bmatrix}$1\\end{bmatrix}')
  s = s.replace(/\\left\(\s*\\begin\{matrix\}([\s\S]*?)\\end\{matrix\}\s*\\right\)/g, '\\begin{pmatrix}$1\\end{pmatrix}')
  s = s.replace(/\(\s*\\begin\{matrix\}([\s\S]*?)\\end\{matrix\}\s*\)/g, '\\begin{pmatrix}$1\\end{pmatrix}')
  s = s.replace(/\\left\|\s*\\begin\{matrix\}([\s\S]*?)\\end\{matrix\}\s*\\right\|/g, '\\begin{vmatrix}$1\\end{vmatrix}')
  s = s.replace(/\|\s*\\begin\{matrix\}([\s\S]*?)\\end\{matrix\}\s*\|/g, '\\begin{vmatrix}$1\\end{vmatrix}')
  s = s.replace(/\\?\bmod\s*~\s*/gi, '\\text{mod } ')
  s = s.replace(/~/g, '\\ ')
  return s
}

export function getBase64SizeKB(dataUrl = ''): number {
  return dataUrl ? Math.max(1, Math.round((dataUrl.length * 0.75) / 1024)) : 0
}
