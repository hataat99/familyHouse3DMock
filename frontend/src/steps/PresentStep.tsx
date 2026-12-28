import { LoadingFrame } from '../components/LoadingFrame';
import { useMemo, useRef, useState } from 'react';
import { FindingList } from '../components/FindingList';
import { FloorPlan2D } from '../components/FloorPlan2D';
import { Scene3D } from '../components/Scene3D';
import { saveViewpoint } from '../lib/api';
import { m2ToJo, m2ToTsubo, polygonAreaM2 } from '../lib/coords';
import { currentDiagnosis, describeExterior, findRevision, overviewCamera, solarLabel } from '../lib/plan';
import { useTask } from '../lib/useTask';
import type { BuildingModel, CameraSnapshot, Selection, Viewpoint } from '../types/model';
import type { StepProps } from './types';

type ViewMode = '3d' | '2d' | 'split';

const SOURCE_LABEL: Record<string, string> = {
  measured: '現地採寸',
  drawing: '既存図面',
  assumed: '仮定（要確認）',
};

interface Detail {
  title: string;
  rows: [string, string][];
}

function detailOf(m: BuildingModel, selection: Selection): Detail | null {
  if (!selection) return null;
  if (selection.kind === 'wall') {
    const w = m.walls.find((x) => x.id === selection.id);
    if (!w) return null;
    const len = Math.round(Math.hypot(w.end[0] - w.start[0], w.end[1] - w.start[1]));
    return {
      title: w.label,
      rows: [
        ['種別', w.exterior ? '外周壁' : '間仕切り壁'],
        ['長さ', `${len.toLocaleString()} mm`],
        ['厚さ', `${w.thickness} mm`],
        ['高さ', `${w.height} mm`],
        ['寸法根拠', SOURCE_LABEL[w.dimensionSource ?? ''] ?? '未設定'],
        ['確認状況', w.confirmed ? '確認済み' : '要現地確認'],
        ...(w.note ? [['メモ', w.note] as [string, string]] : []),
      ],
    };
  }
  if (selection.kind === 'opening') {
    const op = m.openings.find((x) => x.id === selection.id);
    if (!op) return null;
    return {
      title: op.label,
      rows: [
        ['種別', op.type === 'window' ? '窓' : '出入口・建具'],
        ['幅', `${op.width} mm`],
        ['高さ', `${op.height} mm`],
        ['床からの下端高', `${op.sillHeight} mm`],
      ],
    };
  }
  if (selection.kind === 'room') {
    const r = m.rooms.find((x) => x.id === selection.id);
    if (!r) return null;
    const area = polygonAreaM2(r.polygon);
    return {
      title: r.name,
      rows: [
        ['面積', `${area.toFixed(1)} ㎡（約${m2ToJo(area).toFixed(1)}畳）`],
        ['床仕上げ', m.materials.find((x) => x.id === r.floorMaterialId)?.name ?? r.floorMaterialId],
        ['寸法根拠', SOURCE_LABEL[r.dimensionSource ?? ''] ?? '未設定'],
        ['確認状況', r.confirmed ? '確認済み' : '要現地確認'],
      ],
    };
  }
  const f = m.fixtures.find((x) => x.id === selection.id);
  if (!f) return null;
  return {
    title: f.name,
    rows: [
      ['幅', `${f.width} mm`],
      ['奥行', `${f.depth} mm`],
      ['高さ', `${f.height} mm`],
    ],
  };
}

interface Props extends StepProps {
  presenting: boolean;
  onPresentingChange: (value: boolean) => void;
}

export function PresentStep({
  project,
  perspectives,
  reload,
  goTo,
  presenting,
  onPresentingChange,
}: Props) {
  const existing = findRevision(project, project.latestExistingRevisionId);
  const proposal = findRevision(project, project.latestProposalRevisionId);
  const [kind, setKind] = useState<'existing' | 'proposal'>(proposal ? 'proposal' : 'existing');
  const revision = kind === 'proposal' && proposal ? proposal : existing;

  const [viewMode, setViewMode] = useState<ViewMode>('3d');
  const [lowWallMode, setLowWallMode] = useState(false);
  const [showDimensions, setShowDimensions] = useState(true);
  const [showFindings, setShowFindings] = useState(true);
  const [selection, setSelection] = useState<Selection>(null);
  const [viewpointName, setViewpointName] = useState('');
  const [cameraCommand, setCameraCommand] = useState<{ seq: number; snapshot: CameraSnapshot } | null>(
    () => (existing ? { seq: 0, snapshot: overviewCamera(existing.model) } : null)
  );
  const cameraRef = useRef<CameraSnapshot | null>(cameraCommand?.snapshot ?? null);
  const { busy, error, run } = useTask();

  const detail = useMemo(
    () => (revision ? detailOf(revision.model, selection) : null),
    [revision, selection]
  );
  if (!existing || !revision) return <p className="empty">先に現況を保存してください。</p>;

  const model = revision.model;
  const house = model.exterior;
  const beforeLabel = existing.model.exterior ? `現況：${solarLabel(existing.model.exterior.solar)}` : '現況';
  const afterLabel = proposal?.model.exterior ? `改修案：${solarLabel(proposal.model.exterior.solar)}` : '改修案';
  const area = polygonAreaM2(model.floor.outline);
  const unconfirmed =
    model.walls.filter((w) => !w.confirmed).length + model.rooms.filter((r) => !r.confirmed).length;
  const latest = currentDiagnosis(project);
  const diagnosis = latest?.reviewed ? latest : null;

  const moveCamera = (snapshot: CameraSnapshot) => {
    cameraRef.current = snapshot;
    setCameraCommand((prev) => ({ seq: (prev?.seq ?? 0) + 1, snapshot }));
  };
  const applyViewpoint = (vp: Viewpoint) => {
    setLowWallMode(vp.lowWallMode);
    moveCamera({ position: vp.cameraPosition, target: vp.target, fov: vp.fov });
  };
  const changeView = (mode: ViewMode) => {
    // 3Dは表示のたびに作り直されるため、直前の視点を渡して維持する。
    if (cameraRef.current) moveCamera(cameraRef.current);
    setViewMode(mode);
  };
  const storeViewpoint = () =>
    run('保存しています…', async () => {
      const cam = cameraRef.current;
      if (!cam) return;
      await saveViewpoint(project.id, {
        name: viewpointName.trim(),
        cameraPosition: cam.position,
        target: cam.target,
        fov: cam.fov,
        lowWallMode,
      });
      setViewpointName('');
      await reload();
    });

  const plan2d = (
    <FloorPlan2D
      model={model}
      selection={selection}
      showDimensions={showDimensions}
      onSelect={setSelection}
    />
  );
  const scene3d = (
    <Scene3D
      model={model}
      selection={selection}
      lowWallMode={lowWallMode}
      cameraCommand={cameraCommand}
      onSelect={setSelection}
      onCameraChange={(snap) => {
        cameraRef.current = snap;
      }}
    />
  );

  return (
    <>
      <div className="view-toolbar">
        <div className="toolbar-group">
          <button
            className={`btn ${revision.kind === 'existing' ? 'active' : ''}`}
            onClick={() => setKind('existing')}
          >
            {beforeLabel}
          </button>
          <button
            className={`btn ${revision.kind === 'proposal' ? 'active' : ''}`}
            disabled={!proposal}
            onClick={() => setKind('proposal')}
          >
            {afterLabel}
          </button>
          {!house && (['3d', '2d', 'split'] as const).map((mode) => (
            <button
              key={mode}
              className={`btn ${viewMode === mode ? 'active' : ''}`}
              onClick={() => changeView(mode)}
            >
              {mode === 'split' ? '分割' : mode.toUpperCase()}
            </button>
          ))}
        </div>
        <div className="toolbar-group">
          {presenting && diagnosis && (
            <button
              className={`btn ${showFindings ? 'active' : ''}`}
              onClick={() => setShowFindings((v) => !v)}
            >
              メリット・デメリット
            </button>
          )}
          <button
            className={`btn ${presenting ? '' : 'primary'}`}
            onClick={() => onPresentingChange(!presenting)}
          >
            {presenting ? '編集へ戻る' : '提案モードを開始'}
          </button>
        </div>
      </div>

      <main
        className={`workspace ${presenting ? 'presentation' : ''} ${
          presenting && diagnosis && showFindings ? 'with-findings' : ''
        }`}
      >
        {!presenting && (
          <aside className="sidebar left">
            <div className="panel-section">
              <h3>表示中の案</h3>
              <div className="card">
                <strong>{revision.label}</strong>
                <p className="hint">{revision.summary}</p>
              </div>
            </div>
            <div className="panel-section">
              <h3>保存した視点</h3>
              <div className="viewpoint-list">
                {project.viewpoints.map((vp) => (
                  <button key={vp.id} className="btn vp-btn" onClick={() => applyViewpoint(vp)}>
                    {vp.name}
                  </button>
                ))}
              </div>
              <div className="vp-save-row">
                <input
                  className="input"
                  placeholder="新しい視点名"
                  value={viewpointName}
                  onChange={(e) => setViewpointName(e.target.value)}
                />
                <button
                  className="btn"
                  disabled={busy !== '' || !viewpointName.trim()}
                  onClick={() => void storeViewpoint()}
                >
                  保存
                </button>
              </div>
              {busy && <LoadingFrame compact label={busy} />}
              {error && <p className="error-text" role="alert">{error}</p>}
            </div>
          </aside>
        )}

        <section className="viewport-area">
          {house ? (
            scene3d
          ) : viewMode === 'split' ? (
            <div className="split-host">
              <div className="split-pane">{plan2d}</div>
              <div className="split-pane split-3d">{scene3d}</div>
            </div>
          ) : viewMode === '2d' ? (
            plan2d
          ) : (
            scene3d
          )}
          <div className="floating-controls">
            {!house && (
              <button
                className={`btn ${lowWallMode ? 'active' : ''}`}
                onClick={() => setLowWallMode((v) => !v)}
              >
                壁を低く表示
              </button>
            )}
            {!house && viewMode !== '3d' && (
              <button
                className={`btn ${showDimensions ? 'active' : ''}`}
                onClick={() => setShowDimensions((v) => !v)}
              >
                寸法線
              </button>
            )}
            <button
              className="btn"
              onClick={() => {
                setLowWallMode(false);
                moveCamera(overviewCamera(existing.model));
              }}
            >
              視点リセット
            </button>
            {presenting &&
              project.viewpoints.map((vp) => (
                <button key={vp.id} className="btn" onClick={() => applyViewpoint(vp)}>
                  {vp.name}
                </button>
              ))}
          </div>
          <div className="disclaimer">
            {house
              ? '完成イメージです。建物の形、パネルの枚数・配置は目安で、設置できる範囲は現地調査等により変わる場合があります。'
              : '完成イメージです。寸法・仕上げ・施工可否は現地調査等により変わる場合があります。カーテンなどの小物は演出です。'}
            {unconfirmed > 0 && '仮の寸法を含みます。'}
          </div>
        </section>

        {(!presenting || (diagnosis && showFindings)) && (
          <aside className="sidebar right">
            {!presenting && !house && (
              <div className="panel-section">
                <h3>選択中の部材</h3>
                <div className="card">
                  {detail ? (
                    <>
                      <strong>{detail.title}</strong>
                      <div className="prop-table">
                        {detail.rows.map(([k, v]) => (
                          <div key={k} style={{ display: 'contents' }}>
                            <span className="prop-label">{k}</span>
                            <span className="prop-value">{v}</span>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className="hint">壁、窓、部屋、設備を選ぶと詳細を表示します。</p>
                  )}
                </div>
              </div>
            )}
            {diagnosis ? (
              <FindingList diagnosis={diagnosis} perspectives={perspectives} />
            ) : (
              <div className="card">
                <p className="hint">確認済みの診断がありません。</p>
                <button className="btn" onClick={() => goTo('diagnosis')}>診断へ</button>
              </div>
            )}
          </aside>
        )}
      </main>

      <footer className="statusbar">
        <span>
          {house
            ? `${describeExterior(house)}／${solarLabel(house.solar)}`
            : `対象面積：${area.toFixed(1)}㎡（約${m2ToJo(area).toFixed(1)}畳 / ${m2ToTsubo(area).toFixed(2)}坪）`}
        </span>
        {!presenting && unconfirmed > 0 && <span>要現地確認：{unconfirmed}件</span>}
      </footer>
    </>
  );
}
