import { useEffect, useMemo, useState } from 'react';
import { readFormFields, fillFormBytes } from '../lib/form';
import type { FormFieldInfo } from '../lib/form';
import type { DocItem } from '../lib/types';

interface Props {
  docs: DocItem[];
  onApply: (docId: string, bytes: Uint8Array) => void;
  onClose: () => void;
  notify: (text: string, kind?: 'ok' | 'err') => void;
}

const TYPE_LABEL: Record<FormFieldInfo['type'], string> = {
  text: '文本',
  checkbox: '勾选',
  radio: '单选',
  choice: '下拉',
  signature: '签名',
  unknown: '未知',
};

export default function FormPanel({ docs, onApply, onClose, notify }: Props) {
  const [docFields, setDocFields] = useState<Record<string, FormFieldInfo[]>>({});
  const [docId, setDocId] = useState('');
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [flatten, setFlatten] = useState(false);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const entries = await Promise.all(docs.map(async (d) => {
        try { return [d.id, await readFormFields(d.bytes)] as const; }
        catch { return [d.id, []] as const; }
      }));
      if (cancelled) return;
      const map = Object.fromEntries(entries);
      setDocFields(map);
      const first = entries.find(([, fields]) => fields.length > 0);
      if (first) setDocId(first[0]);
      setBusy(false);
    })();
    return () => { cancelled = true; };
  }, [docs]);

  const candidates = useMemo(() => docs.filter((d) => (docFields[d.id]?.length ?? 0) > 0), [docs, docFields]);
  const fields = docFields[docId] ?? [];
  const doc = docs.find((d) => d.id === docId);

  const setValue = (name: string, value: string | boolean) =>
    setValues((prev) => ({ ...prev, [name]: value }));

  const apply = async () => {
    if (!doc || !fields.length) return;
    setBusy(true);
    try {
      const bytes = await fillFormBytes(doc.bytes, values, { flatten });
      onApply(doc.id, bytes);
      notify(`已填写 ${fields.length} 个字段${flatten ? '并固化' : ''}`);
    } catch (e) {
      notify(`填写失败：${e instanceof Error ? e.message : String(e)}`, 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal modal-form">
        <div className="modal-head">
          <div>
            <h3>AcroForm 表单填写</h3>
            <span>识别 PDF 内嵌字段，按名称填值；扫描件表格不适用</span>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">×</button>
        </div>

        <div className="form-body">
          {busy && <p className="muted">正在扫描表单字段…</p>}
          {!busy && candidates.length === 0 && (
            <div className="empty-hint">
              未检测到可填写字段。<br />
              只有原生 AcroForm 表单（官方申请表、电子合同等）支持；扫描件或打印表格请直接用「批注 / 签名」叠加文字。
            </div>
          )}

          {candidates.length > 0 && (
            <>
              <div className="form-doc-row">
                <label>文档
                  <select value={docId} onChange={(e) => { setDocId(e.target.value); setValues({}); }}>
                    {candidates.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}（{docFields[d.id].length} 个字段）</option>
                    ))}
                  </select>
                </label>
                <label className="checkline">
                  <input type="checkbox" checked={flatten} onChange={(e) => setFlatten(e.target.checked)} />
                  填完固化字段（导出后不可再编辑）
                </label>
              </div>

              <div className="form-field-list">
                {fields.map((f) => (
                  <div className="form-field" key={f.name}>
                    <div className="form-field-head">
                      <strong>{f.name}</strong>
                      <span>{TYPE_LABEL[f.type]} · 第 {f.page} 页</span>
                    </div>
                    {f.type === 'checkbox' ? (
                      <label className="checkline">
                        <input type="checkbox"
                          checked={Boolean(values[f.name] ?? f.value)}
                          onChange={(e) => setValue(f.name, e.target.checked)} />
                        选中
                      </label>
                    ) : f.type === 'radio' || f.type === 'choice' ? (
                      <select value={String(values[f.name] ?? f.value ?? '')}
                        onChange={(e) => setValue(f.name, e.target.value)}>
                        <option value="">（未选择）</option>
                        {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    ) : f.type === 'signature' ? (
                      <span className="muted small">签名字段需由签名工具处理，不能按文本填入</span>
                    ) : (
                      <input type="text" value={String(values[f.name] ?? f.value ?? '')}
                        onChange={(e) => setValue(f.name, e.target.value)}
                        placeholder="填写字段值" />
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="modal-foot">
          <span className="muted small">填写结果会写回工作区，可继续合并、水印、加密后导出</span>
          <button className="btn" onClick={onClose}>关闭</button>
          <button className="btn btn-primary" onClick={() => void apply()} disabled={busy || !fields.length}>
            应用到工作区
          </button>
        </div>
      </div>
    </div>
  );
}
