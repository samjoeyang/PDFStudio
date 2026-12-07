/**
 * 新增功能的本地冒烟测试：AcroForm 读写、加密往返、CSV 序列化。
 * 用法：node scripts/verify-features.mjs
 */
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const entry = `
import { PDFDocument } from 'pdf-lib';
import { encryptBytes, decryptBytes, isEncrypted } from '${root}/src/lib/encryption';
import { readFormFields, fillFormBytes } from '${root}/src/lib/form';
import { tablesToCsv } from '${root}/src/lib/table';

const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); };

// --- 加密往返 ---
const doc = await PDFDocument.create();
doc.addPage([300, 200]);
doc.addPage([300, 200]);
const plain = await doc.save();
const enc = await encryptBytes(plain, { password: 'test123' });
assert(await isEncrypted(enc), '导出文件应标记为加密');
const dec = await decryptBytes(enc, 'test123');
assert((await PDFDocument.load(dec)).getPageCount() === 2, '解密后页数应一致');
let wrongRejected = false;
try { await decryptBytes(enc, 'wrong-password'); } catch { wrongRejected = true; }
assert(wrongRejected, '错误密码必须被拒绝');
console.log('[ok] 加密往返 / 错误密码拒绝');

// --- AcroForm ---
const fdoc = await PDFDocument.create();
const page = fdoc.addPage([400, 400]);
const form = fdoc.getForm();
const tf = form.createTextField('name');
tf.addToPage(page, { x: 50, y: 300, width: 200, height: 20 });
const cb = form.createCheckBox('agree');
cb.addToPage(page, { x: 50, y: 260, width: 20, height: 20 });
const dd = form.createDropdown('city');
dd.setOptions(['SH', 'BJ']);
dd.addToPage(page, { x: 50, y: 220, width: 200, height: 20 });
const fbytes = await fdoc.save();

const fields = await readFormFields(fbytes);
assert(fields.length === 3, '应读取到 3 个字段');
assert(fields.find((f) => f.name === 'name')?.type === 'text', 'name 应为文本字段');
assert(fields.find((f) => f.name === 'city')?.options.includes('BJ'), '下拉选项应完整');
console.log('[ok] 字段读取: ' + fields.map((f) => f.name + '(' + f.type + ')').join(', '));

const filled = await fillFormBytes(fbytes, { name: 'Tom', agree: true, city: 'BJ' });
const f2 = await PDFDocument.load(filled);
assert(f2.getForm().getTextField('name').getText() === 'Tom', '文本字段值应写入');
assert(f2.getForm().getCheckBox('agree').isChecked(), '复选框应勾选');
assert(f2.getForm().getDropdown('city').getSelected()[0] === 'BJ', '下拉值应选中');
console.log('[ok] 文本 / 复选框 / 下拉填写');

const flat = await fillFormBytes(fbytes, { name: 'Tom' }, { flatten: true });
assert((await PDFDocument.load(flat)).getForm().getFields().length === 0, '固化后不应残留字段');
console.log('[ok] 字段固化');

// --- CSV 转义 ---
const csv = tablesToCsv([{ pageNumber: 1, rows: [['a,b', '说"话'], ['1', '2']] }]);
assert(csv.includes('"a,b"') && csv.includes('说""话'), 'CSV 引号与逗号转义');
console.log('[ok] CSV 转义');

console.log('全部通过');
`;

const result = await build({
  stdin: { contents: entry, resolveDir: root, loader: 'ts' },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'error',
  plugins: [{
    name: 'vite-url-loader',
    setup(b) {
      b.onResolve({ filter: /\?url$/ }, (args) => ({ path: args.path, namespace: 'vite-url' }));
      b.onLoad({ filter: /.*/, namespace: 'vite-url' }, () => ({
        contents: 'export default ""', loader: 'js',
      }));
    },
  }],
});

const tmp = join(await mkdtemp(join(tmpdir(), 'pdfstudio-verify-')), 'run.mjs');
await writeFile(tmp, result.outputFiles[0].contents);
await import(pathToFileURL(tmp).href);
