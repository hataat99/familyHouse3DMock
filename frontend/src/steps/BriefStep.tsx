import { useState } from 'react';
import { fetchSuggestions, saveBrief } from '../lib/api';
import { newId } from '../lib/plan';
import { useTask } from '../lib/useTask';
import type { Brief, BriefItem, Decision, Suggestion } from '../types/model';
import type { StepProps } from './types';

const DECISIONS: [Decision, string][] = [
  ['adopted', '検討する'],
  ['later', '後で確認'],
  ['excluded', '対象外'],
];

const COLUMNS: { origin: BriefItem['origin']; title: string; placeholder: string }[] = [
  { origin: 'customer', title: 'お客さんの要望', placeholder: '例：料理中も家族と話したい' },
  { origin: 'company', title: '会社からの提案', placeholder: '例：間仕切りをなくし、カウンターを設ける' },
];

export function BriefStep({ project, perspectives, reload, goTo }: StepProps) {
  const [brief, setBrief] = useState<Brief>(project.brief);
  const [inputs, setInputs] = useState({ customer: '', company: '' });
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const { busy, error, run } = useTask();

  const label = (id: string) => perspectives.find((p) => p.id === id)?.label ?? 'その他';

  const addItem = (origin: BriefItem['origin'], text: string, perspectiveId = 'flow') => {
    if (!text.trim()) return;
    setBrief((b) => ({
      ...b,
      items: [...b.items, { id: newId('item'), origin, perspectiveId, text: text.trim(), priority: 'want' }],
    }));
  };
  const updateItem = (id: string, patch: Partial<BriefItem>) =>
    setBrief((b) => ({ ...b, items: b.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) }));
  const removeItem = (id: string) =>
    setBrief((b) => ({ ...b, items: b.items.filter((it) => it.id !== id) }));

  const persist = async () => {
    const items = brief.items.filter((it) => it.text.trim() !== '');
    // 入力欄に残っている文章も取りこぼさない。
    for (const { origin } of COLUMNS) {
      const text = inputs[origin].trim();
      if (text) items.push({ id: newId('item'), origin, perspectiveId: 'flow', text, priority: 'want' });
    }
    const saved = await saveBrief(project.id, { ...brief, items });
    setBrief(saved);
    setInputs({ customer: '', company: '' });
  };

  const suggest = () =>
    run('視点を探しています…', async () => {
      await persist();
      setSuggestions((await fetchSuggestions(project.id)).items);
      await reload();
    });

  const next = () =>
    run('保存しています…', async () => {
      await persist();
      await reload();
      goTo('plan');
    });

  return (
    <div className="step-scroll">
      <h2>要望と提案を整理する</h2>
      <div className="two-col">
        {COLUMNS.map(({ origin, title, placeholder }) => (
          <section key={origin} className="step-card">
            <h3>{title}</h3>
            {brief.items
              .filter((it) => it.origin === origin)
              .map((it) => (
                <div key={it.id} className="brief-item">
                  <input
                    className="input"
                    aria-label={`${title}の内容`}
                    value={it.text}
                    onChange={(e) => updateItem(it.id, { text: e.target.value })}
                  />
                  <div className="row">
                    <select
                      className="input"
                      aria-label="視点"
                      value={it.perspectiveId}
                      onChange={(e) => updateItem(it.id, { perspectiveId: e.target.value })}
                    >
                      {perspectives.map((p) => (
                        <option key={p.id} value={p.id}>{p.label}</option>
                      ))}
                    </select>
                    <select
                      className="input"
                      aria-label="優先度"
                      value={it.priority}
                      onChange={(e) =>
                        updateItem(it.id, { priority: e.target.value as BriefItem['priority'] })
                      }
                    >
                      <option value="must">必須</option>
                      <option value="want">できれば</option>
                    </select>
                    <button className="btn" onClick={() => removeItem(it.id)}>削除</button>
                  </div>
                </div>
              ))}
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                addItem(origin, inputs[origin]);
                setInputs((v) => ({ ...v, [origin]: '' }));
              }}
            >
              <input
                className="input"
                aria-label={`${title}を追加`}
                placeholder={placeholder}
                value={inputs[origin]}
                onChange={(e) => setInputs((v) => ({ ...v, [origin]: e.target.value }))}
              />
              <button className="btn" type="submit">追加</button>
            </form>
          </section>
        ))}
      </div>

      <section className="step-card">
        <div className="row spread">
          <h3>検討したい視点</h3>
          <button className="btn" disabled={busy !== ''} onClick={() => void suggest()}>
            足りない視点を提案してもらう
          </button>
        </div>
        {suggestions === null && (
          <p className="hint">今の部屋と要望をもとに、聞き漏らしやすい視点と質問例を表示します。</p>
        )}
        {suggestions?.length === 0 && <p className="hint">追加で提案する視点はありません。</p>}
        <div className="suggestions">
          {suggestions?.map((s) => (
            <div key={s.perspectiveId} className="card">
              <strong>{label(s.perspectiveId)}</strong>
              <p className="hint">{s.reason}</p>
              <p>質問例：{s.question}</p>
              {s.idea && <p>提案例：{s.idea}</p>}
              <div className="row">
                {DECISIONS.map(([value, text]) => (
                  <button
                    key={value}
                    className={`btn ${brief.decisions[s.perspectiveId] === value ? 'active' : ''}`}
                    onClick={() =>
                      setBrief((b) => ({
                        ...b,
                        decisions: { ...b.decisions, [s.perspectiveId]: value },
                      }))
                    }
                  >
                    {text}
                  </button>
                ))}
                {s.idea && !brief.items.some((it) => it.text === s.idea) && (
                  <button
                    className="btn"
                    onClick={() => addItem('company', s.idea, s.perspectiveId)}
                  >
                    会社の提案に追加
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {busy && <p className="hint" role="status">{busy}</p>}
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="row">
        <button className="btn primary" disabled={busy !== ''} onClick={() => void next()}>
          保存して改修案へ
        </button>
      </div>
    </div>
  );
}
