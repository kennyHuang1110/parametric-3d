'use client';

import { useEffect, useState } from 'react';
import type { Values } from '@/lib/template';
import { deletePreset, fetchPresets, savePreset, type PresetInfo } from '@/lib/presets-client';

interface PresetBarProps {
  templateId: string;
  values: Values;
  /** Name of the preset the current values came from, if any. */
  current: string | null;
  onLoad: (preset: PresetInfo) => void;
  onCurrentChange: (name: string | null) => void;
  /** Presets fetched by the parent (so ?preset= can load before this mounts). */
  presets: PresetInfo[];
  onPresetsChange: (list: PresetInfo[]) => void;
}

const same = (a: Values, b: Values) =>
  Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]);

export default function PresetBar({
  templateId,
  values,
  current,
  onLoad,
  onCurrentChange,
  presets,
  onPresetsChange,
}: PresetBarProps) {
  const [mode, setMode] = useState<'idle' | 'save'>('idle');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const active = presets.find((p) => p.name === current) ?? null;
  const modified = !!active && !same(active.values, values);
  const exists = presets.some((p) => p.name === name.trim());

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 3000);
    return () => clearTimeout(t);
  }, [message]);

  const refresh = async () => onPresetsChange(await fetchPresets(templateId));

  const onSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const saved = await savePreset(templateId, name, values, exists);
      await refresh();
      onCurrentChange(saved.name);
      setMode('idle');
      setMessage({ kind: 'ok', text: `已儲存「${saved.name}」` });
    } catch (err) {
      setMessage({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const onOverwriteCurrent = async () => {
    if (!active) return;
    setBusy(true);
    try {
      await savePreset(templateId, active.name, values, true);
      await refresh();
      setMessage({ kind: 'ok', text: `已更新「${active.name}」` });
    } catch (err) {
      setMessage({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const onDelete = async () => {
    if (!active || !window.confirm(`刪除 preset「${active.name}」？`)) return;
    setBusy(true);
    try {
      await deletePreset(templateId, active.name);
      await refresh();
      onCurrentChange(null);
      setMessage({ kind: 'ok', text: `已刪除「${active.name}」` });
    } catch (err) {
      setMessage({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="presets" aria-label="Preset">
      <div className="presets-row">
        <select
          aria-label="選擇 preset"
          value={active?.name ?? ''}
          onChange={(e) => {
            const p = presets.find((x) => x.name === e.target.value);
            if (p) onLoad(p);
            else onCurrentChange(null);
          }}
        >
          <option value="">{presets.length ? '— 選擇 preset —' : '— 尚無 preset —'}</option>
          {presets.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setName(active?.name ?? '');
            setMode(mode === 'save' ? 'idle' : 'save');
          }}
          disabled={busy}
        >
          另存
        </button>
      </div>

      {active && (
        <div className="presets-status">
          <span>{modified ? '已修改，尚未儲存' : '與 preset 相同'}</span>
          <span className="presets-actions">
            {modified && (
              <button type="button" className="link" onClick={onOverwriteCurrent} disabled={busy}>
                更新
              </button>
            )}
            {modified && (
              <button type="button" className="link" onClick={() => onLoad(active)} disabled={busy}>
                還原
              </button>
            )}
            <button type="button" className="link danger" onClick={onDelete} disabled={busy}>
              刪除
            </button>
          </span>
        </div>
      )}

      {mode === 'save' && (
        <form className="presets-form" onSubmit={onSave}>
          <input
            type="text"
            className="text-input"
            aria-label="preset 名稱"
            placeholder="例如：抽屜 80×60"
            value={name}
            maxLength={60}
            autoFocus
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" disabled={busy || !name.trim()}>
            {exists ? '覆蓋' : '儲存'}
          </button>
        </form>
      )}

      {message && (
        <p className={`presets-msg ${message.kind}`} role={message.kind === 'error' ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}
    </section>
  );
}
