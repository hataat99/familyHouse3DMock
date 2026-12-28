import { useMemo, useState } from 'react';
import { ModelPreview } from '../components/ModelPreview';
import { createPlan, saveRevision } from '../lib/api';
import {
  FIXTURE_PRESETS,
  addedFixtureId,
  applyOps,
  describeOp,
  findRevision,
  newOp,
} from '../lib/plan';
import { useTask } from '../lib/useTask';
import type { FixtureCategory, PlanOp, Selection } from '../types/model';
import type { StepProps } from './types';

const MOVES: [string, number, number][] = [
  ['←', -200, 0],
  ['→', 200, 0],
  ['↑', 0, 200],
  ['↓', 0, -200],
];

export function PlanStep({ project, aiEnabled, reload, goTo }: StepProps) {
  const existing = findRevision(project, project.latestExistingRevisionId);
  const proposal = findRevision(project, project.latestProposalRevisionId);
  const [ops, setOps] = useState<PlanOp[]>(proposal?.ops ?? []);
  const [notes, setNotes] = useState<string[]>([]);
  const [selection, setSelection] = useState<Selection>(null);
  const [category, setCategory] = useState<FixtureCategory>('counter');
  const [roomId, setRoomId] = useState(existing?.model.rooms[0]?.id ?? '');
  const { busy, error, run } = useTask();

  const model = useMemo(
    () => (existing ? applyOps(existing.model, ops) : null),
    [existing, ops]
  );
  if (!existing || !model) return <p className="empty">先に現況を保存してください。</p>;

  const add = (op: PlanOp) => setOps((list) => [...list, op]);
  const wall = selection?.kind === 'wall' ? model.walls.find((w) => w.id === selection.id) : undefined;
  const room = selection?.kind === 'room' ? model.rooms.find((r) => r.id === selection.id) : undefined;
  const fixture =
    selection?.kind === 'fixture' ? model.fixtures.find((f) => f.id === selection.id) : undefined;

  const setFloor = (targetId: string, materialId: string) =>
    setOps((list) => [
      ...list.filter((op) => !(op.type === 'set_floor' && op.targetId === targetId)),
      ...(existing.model.rooms.find((r) => r.id === targetId)?.floorMaterialId === materialId
        ? []
        : [newOp('set_floor', { targetId, materialId })]),
    ]);

  const moveFixture = (dx: number, dy: number) => {
    if (!fixture) return;
    const xs = model.floor.outline.map((p) => p[0]);
    const ys = model.floor.outline.map((p) => p[1]);
    const x = Math.max(Math.min(...xs), Math.min(Math.max(...xs) - fixture.width, fixture.x + dx));
    const y = Math.max(Math.min(...ys), Math.min(Math.max(...ys) - fixture.depth, fixture.y + dy));
    setOps((list) =>
      list.some((op) => op.type === 'add_fixture' && addedFixtureId(op) === fixture.id)
        ? list.map((op) => (addedFixtureId(op) === fixture.id ? { ...op, x, y } : op))
        : [
            ...list.filter((op) => !(op.type === 'move_fixture' && op.targetId === fixture.id)),
            newOp('move_fixture', { targetId: fixture.id, x, y }),
          ]
    );
  };

  const removeFixture = () => {
    if (!fixture) return;
    const id = fixture.id;
    setOps((list) => {
      const rest = list.filter((op) => addedFixtureId(op) !== id && op.targetId !== id);
      return existing.model.fixtures.some((f) => f.id === id)
        ? [...rest, newOp('remove_fixture', { targetId: id })]
        : rest;
    });
    setSelection(null);
  };

  const addFixture = () => {
    const target = model.rooms.find((r) => r.id === roomId) ?? model.rooms[0];
    if (!target) return;
    const preset = FIXTURE_PRESETS[category];
    const xs = target.polygon.map((p) => p[0]);
    const ys = target.polygon.map((p) => p[1]);
    const center = (v: number[], size: number) =>
      Math.round((Math.min(...v) + Math.max(...v) - size) / 2);
    const op = newOp('add_fixture', {
      category,
      name: preset.label,
      width: preset.width,
      depth: preset.depth,
      height: Math.min(preset.height, model.floor.ceilingHeight),
      x: center(xs, preset.width),
      y: center(ys, preset.depth),
    });
    add(op);
    setSelection({ kind: 'fixture', id: addedFixtureId(op) });
  };

  const generate = () =>
    run('改修案を作成しています…', async () => {
      const plan = await createPlan(project.id);
      setNotes(plan.notes);
      if (plan.mode === 'ai') {
        setOps(plan.ops);
        setSelection(null);
      }
    });

  const save = () =>
    run('保存しています…', async () => {
      const unchanged = proposal && JSON.stringify(proposal.ops ?? []) === JSON.stringify(ops);
      if (!unchanged) {
        await saveRevision(project.id, {
          baseRevisionId: project.latestProposalRevisionId,
          baseExistingRevisionId: existing.id,
          kind: 'proposal',
          label: '改修案',
          summary: ops.map((op) => describeOp(op, existing.model)).join('、'),
          model,
          ops,
        });
        await reload();
      }
      goTo('diagnosis');
    });

  // 旧サンプルのように変更内容の記録がない改修案は、そのまま使うか作り直す。
  const legacy = proposal !== null && !proposal.ops?.length && ops.length === 0;

  return (
    <div className="step-layout">
      <section className="step-panel">
        <h2>改修案をつくる</h2>
        <button
          className="btn primary"
          disabled={busy !== '' || !aiEnabled || project.brief.items.length === 0}
          onClick={() => void generate()}
        >
          要望と提案から案を作成
        </button>
        {!aiEnabled && (
          <p className="notice">Claude APIキーが未設定のため、図面から手動で変更してください。</p>
        )}
        {aiEnabled && project.brief.items.length === 0 && (
          <p className="hint">前の画面で要望か提案を登録すると、AIで案を作れます。</p>
        )}
        {aiEnabled && ops.length > 0 && (
          <p className="hint">作成すると、今の変更内容は置き換わります。</p>
        )}
        {notes.length > 0 && (
          <div className="card">
            <strong>補足</strong>
            <ul>{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
          </div>
        )}

        <h3>図面から変更</h3>
        <div className="card">
          {wall && (
            <>
              <strong>{wall.label}</strong>
              {wall.exterior ? (
                <p className="hint">外周の壁は撤去できません。</p>
              ) : (
                <button
                  className="btn"
                  onClick={() => {
                    add(newOp('remove_wall', { targetId: wall.id }));
                    setSelection(null);
                  }}
                >
                  この壁を撤去
                </button>
              )}
            </>
          )}
          {room && (
            <label className="field">
              {room.name}の床
              <select
                className="input"
                value={room.floorMaterialId}
                onChange={(e) => setFloor(room.id, e.target.value)}
              >
                {model.materials
                  .filter((m) => m.category === 'floor')
                  .map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
              </select>
            </label>
          )}
          {fixture && (
            <>
              <strong>{fixture.name}</strong>
              <div className="row">
                {MOVES.map(([text, dx, dy]) => (
                  <button
                    key={text}
                    className="btn"
                    aria-label={`${text}へ20cm移動`}
                    onClick={() => moveFixture(dx, dy)}
                  >
                    {text}
                  </button>
                ))}
                <button className="btn" onClick={removeFixture}>撤去</button>
              </div>
            </>
          )}
          {!wall && !room && !fixture && (
            <p className="hint">壁、部屋、設備を図面上で選ぶと変更できます。</p>
          )}
        </div>
        <div className="row">
          <select
            className="input"
            aria-label="追加する設備"
            value={category}
            onChange={(e) => setCategory(e.target.value as FixtureCategory)}
          >
            {Object.entries(FIXTURE_PRESETS).map(([id, p]) => (
              <option key={id} value={id}>{p.label}</option>
            ))}
          </select>
          <select
            className="input"
            aria-label="追加する部屋"
            value={roomId}
            onChange={(e) => setRoomId(e.target.value)}
          >
            {model.rooms.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
          <button className="btn" onClick={addFixture}>追加</button>
        </div>

        <h3>変更内容（{ops.length}件）</h3>
        {ops.map((op) => {
          const related = project.brief.items.filter((it) => op.briefItemIds.includes(it.id));
          return (
            <div key={op.id} className="card">
              <div className="row spread">
                <strong>{describeOp(op, existing.model)}</strong>
                <button
                  className="btn"
                  onClick={() => setOps((list) => list.filter((x) => x.id !== op.id))}
                >
                  取り消す
                </button>
              </div>
              {op.reason && <p className="hint">{op.reason}</p>}
              {related.length > 0 && (
                <p className="hint">関連：{related.map((it) => it.text).join('、')}</p>
              )}
            </div>
          );
        })}
        {busy && <p className="hint" role="status">{busy}</p>}
        {error && <p className="error-text" role="alert">{error}</p>}
        {legacy ? (
          <>
            <p className="notice">
              保存済みの改修案があります。ここで変更を加えると、現況から作り直した新しい案になります。
            </p>
            <button className="btn primary" onClick={() => goTo('diagnosis')}>
              保存済みの案で診断へ
            </button>
          </>
        ) : (
          <button
            className="btn primary"
            disabled={busy !== '' || ops.length === 0}
            onClick={() => void save()}
          >
            保存して診断へ
          </button>
        )}
      </section>
      <section className="step-main">
        <ModelPreview
          model={legacy && proposal ? proposal.model : model}
          cameraKey={existing.id}
          selection={selection}
          onSelect={setSelection}
        />
      </section>
    </div>
  );
}
