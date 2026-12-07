declare module 'pdf-lib-encrypt' {
  import type { PDFDocument } from 'pdf-lib';

  export function configure(pdfLib: typeof import('pdf-lib')): void;

  export function lock(
    bytes: Uint8Array,
    password: string,
    opts?: { algo?: 'aes256' | 'rc4'; permissions?: number },
  ): Promise<Uint8Array>;

  /** 返回 true=已解锁，false=原本未加密；密码错误或不支持的加密方式会抛错 */
  export function unlockInPlace(doc: PDFDocument, password: string): Promise<boolean>;
}
