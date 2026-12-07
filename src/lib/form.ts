/**
 * AcroForm 表单字段读取与填写。
 * 全部基于 pdf-lib 原生能力，不引入额外依赖。
 */
import {
  PDFDocument,
  PDFTextField,
  PDFCheckBox,
  PDFRadioGroup,
  PDFDropdown,
  PDFOptionList,
  PDFSignature,
  PDFName,
} from 'pdf-lib';
import type { PDFField, PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

export type FormFieldType = 'text' | 'checkbox' | 'radio' | 'choice' | 'signature' | 'unknown';

export interface FormFieldInfo {
  name: string;
  type: FormFieldType;
  /** text/radio/choice 为字符串；checkbox 为布尔；signature 恒为空 */
  value: string | boolean;
  options: string[];
  /** 1-based 页码 */
  page: number;
}

const FONT_URL = '/ocr/fonts/NotoSansCJKsc-Regular.otf';

function typeOf(field: PDFField): FormFieldType {
  if (field instanceof PDFTextField) return 'text';
  if (field instanceof PDFCheckBox) return 'checkbox';
  if (field instanceof PDFRadioGroup) return 'radio';
  if (field instanceof PDFDropdown || field instanceof PDFOptionList) return 'choice';
  if (field instanceof PDFSignature) return 'signature';
  return 'unknown';
}

/** 从 widget 的 /P 反查字段所在页（1-based） */
function fieldPage(field: PDFField, doc: PDFDocument): number {
  const widget = field.acroField.getWidgets()[0];
  if (!widget) return 1;
  const pageRef = widget.dict.lookup(PDFName.of('P'));
  if (!pageRef) return 1;
  const idx = doc.getPages().findIndex((p) => p.ref.toString() === pageRef.toString());
  return idx >= 0 ? idx + 1 : 1;
}

/** 读取文档中的可填写字段。无 AcroForm 时返回空数组。 */
export async function readFormFields(bytes: Uint8Array): Promise<FormFieldInfo[]> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const form = doc.getForm();
  return form.getFields().map((field) => {
    const info: FormFieldInfo = {
      name: field.getName(),
      type: typeOf(field),
      value: '',
      options: [],
      page: fieldPage(field, doc),
    };
    if (field instanceof PDFTextField) info.value = field.getText() ?? '';
    else if (field instanceof PDFCheckBox) info.value = field.isChecked();
    else if (field instanceof PDFRadioGroup) {
      info.value = field.getSelected() ?? '';
      info.options = field.getOptions();
    } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
      info.value = field.getSelected()?.[0] ?? '';
      info.options = field.getOptions();
    }
    return info;
  });
}

export interface FillFormOptions {
  /** 填完后把字段值固化为静态内容，导出后不可再编辑 */
  flatten?: boolean;
}

/**
 * 按字段名写入值并生成新 PDF。
 * 含中文的值会嵌入随应用打包的思源黑体，避免内置字体显示成黑框。
 */
export async function fillFormBytes(
  bytes: Uint8Array,
  values: Record<string, string | boolean>,
  opts: FillFormOptions = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const form = doc.getForm();
  let hasCjk = false;

  for (const [name, value] of Object.entries(values)) {
    let field: PDFField;
    try { field = form.getField(name); } catch { continue; }
    if (field instanceof PDFTextField) {
      const text = String(value ?? '');
      field.setText(text);
      if (/[^\x00-\x7F]/.test(text)) hasCjk = true;
    } else if (field instanceof PDFCheckBox) {
      if (value) field.check(); else field.uncheck();
    } else if (field instanceof PDFRadioGroup) {
      const v = String(value ?? '');
      if (v && field.getOptions().includes(v)) field.select(v);
    } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
      const v = String(value ?? '');
      if (v && field.getOptions().includes(v)) field.select(v);
    }
  }

  let customFont: PDFFont | undefined;
  if (hasCjk) {
    const res = await fetch(FONT_URL);
    if (!res.ok) throw new Error('表单字体加载失败');
    doc.registerFontkit(fontkit);
    customFont = await doc.embedFont(new Uint8Array(await res.arrayBuffer()), { subset: true });
  }

  if (customFont) form.updateFieldAppearances(customFont);
  if (opts.flatten) form.flatten();

  // 自定义字体已手动刷新外观，避免 save() 用默认字体再次覆盖
  return doc.save({ updateFieldAppearances: !customFont });
}
