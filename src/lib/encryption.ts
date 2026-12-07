/**
 * PDF 加密 / 解密。
 *
 * 上游 pdf-lib 至今未提供加密 API（issue #243 / #1680 长期未落地），
 * 这里用 pdf-lib-encrypt 在 pdf-lib 解析好的对象图上实现标准安全处理器。
 * 纯 JS + Web Crypto，无原生依赖、无 WASM，符合本地离线分发要求。
 */
import * as pdfLib from 'pdf-lib';
import { configure, lock, unlockInPlace } from 'pdf-lib-encrypt';

configure(pdfLib);

export type EncryptAlgorithm = 'aes256' | 'rc4';

export interface EncryptPermissions {
  printing?: boolean;
  modifying?: boolean;
  copying?: boolean;
  annotating?: boolean;
  fillingForms?: boolean;
}

export interface EncryptOptions {
  /** 打开密码（该库不支持单独设置所有者密码） */
  password: string;
  algorithm?: EncryptAlgorithm;
  permissions?: EncryptPermissions;
}

const DEFAULT_PERMISSIONS: Required<EncryptPermissions> = {
  printing: true,
  modifying: true,
  copying: true,
  annotating: true,
  fillingForms: true,
};

/** PDF /P 权限位：bit3 打印、bit4 修改、bit5 复制、bit6 批注、bit9 填表 */
function permissionBits(p: EncryptPermissions): number {
  const v = { ...DEFAULT_PERMISSIONS, ...p };
  // 库默认 /P = -4（允许全部），保留位按库的约定置 0
  let bits = -4;
  if (!v.printing) bits &= ~4;
  if (!v.modifying) bits &= ~8;
  if (!v.copying) bits &= ~16;
  if (!v.annotating) bits &= ~32;
  if (!v.fillingForms) bits &= ~256;
  return bits;
}

export async function encryptBytes(bytes: Uint8Array, opts: EncryptOptions): Promise<Uint8Array> {
  if (!opts.password) throw new Error('请填写打开密码');
  return lock(bytes, opts.password, {
    algo: opts.algorithm ?? 'aes256',
    permissions: permissionBits(opts.permissions ?? {}),
  });
}

/** 判断文档是否加密。不解密、不改动原字节。 */
export async function isEncrypted(bytes: Uint8Array): Promise<boolean> {
  try {
    const doc = await pdfLib.PDFDocument.load(bytes, { ignoreEncryption: true });
    return doc.isEncrypted;
  } catch {
    return false;
  }
}

/**
 * 校验密码并解密。密码错误会抛错，绝不返回损坏文档。
 * 保存时关闭对象流：部分阅读器对加密 + 对象流组合兼容性较差。
 */
export async function decryptBytes(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  const doc = await pdfLib.PDFDocument.load(bytes, { ignoreEncryption: true });
  await unlockInPlace(doc, password);
  return doc.save({ useObjectStreams: false });
}

/** 错误信息归一化为可展示的中文提示 */
export function encryptionError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/password|密码|hash|invalid/i.test(msg)) return '密码错误或该加密方式不受支持';
  if (/unsupported|not support|AES-128|AESV2|public-key/i.test(msg)) return '该 PDF 使用了不支持的加密方式（如 AES-128 / 公钥加密）';
  return msg;
}
