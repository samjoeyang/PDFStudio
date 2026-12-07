import { useState } from 'react';

interface Props {
  fileName: string;
  busy: boolean;
  error: string;
  onSubmit: (password: string) => void;
  onCancel: () => void;
}

export default function PasswordDialog({ fileName, busy, error, onSubmit, onCancel }: Props) {
  const [password, setPassword] = useState('');

  return (
    <div className="modal-backdrop">
      <div className="modal modal-password">
        <div className="modal-head">
          <div>
            <h3>该 PDF 已加密</h3>
            <span title={fileName}>{fileName}</span>
          </div>
          <button className="icon-btn" onClick={onCancel} aria-label="关闭">×</button>
        </div>

        <form className="password-body" onSubmit={(e) => { e.preventDefault(); onSubmit(password); }}>
          <label>
            <span>打开密码</span>
            <input type="password" autoFocus value={password}
              onChange={(e) => setPassword(e.target.value)} placeholder="输入密码后加入工作区" />
          </label>
          {error && <p className="password-error">{error}</p>}
          <p className="muted small">密码只在本机校验，文件不会上传到任何服务器。取消则跳过这些加密文件。</p>
          <div className="modal-foot">
            <button type="button" className="btn" onClick={onCancel}>取消</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !password}>
              {busy ? '校验中…' : '解密并打开'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
