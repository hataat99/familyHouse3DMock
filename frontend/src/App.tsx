import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FloorPlan2D } from './components/FloorPlan2D';
import { Scene3D } from './components/Scene3D';
import { fetchProject, saveViewpoint } from './lib/api';
import { m2ToJo, m2ToTsubo, polygonAreaM2 } from './lib/coords';
import type {
  CameraSnapshot,
  Project,
  Revision,
  Selection,
  Viewpoint,
} from './types/model';

type ViewMode = '3d' | '2d' | 'split';

const DEFAULT_CAMERA: CameraSnapshot = {
  position: [8.6, 6.2, 4.6],
  target: [3.2, 0.8, -2.3],
  fov: 42,
};

const SOURCE_LABEL: Record<string, string> = {
  measured: '現地採寸',
  drawing: '既存図面',
  assumed: '仮定（要確認）',
};

export function App() {
  const [project, setProject] = useState<Project | null>(null);
  const [apiStatus, setApiStatus] = useState<'loading' | 'connected' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [activeKind, setActiveKind] = useState<'existing' | 'proposal'>('proposal');
  const [viewMode, setViewMode] = useState<ViewMode>('3d');
  const [presentationMode, setPresentationMode] = useState(false);
  const [lowWallMode, setLowWallMode] = useState(false);
  const [showDimensions, setShowDimensions] = useState(true);
  const [selection, setSelection] = useState<Selection>(null);
  const [newVpName, setNewVpName] = useState('');
  const [cameraCommand, setCameraCommand] = useState<{
    seq: number;
    snapshot: CameraSnapshot;
  } | null>(null);
  const latestCameraRef = useRef<CameraSnapshot>(DEFAULT_CAMERA);

  const load = useCallback(async () => {
    setApiStatus('loading');
    setErrorMessage('');
    try {
      const data = await fetchProject();
      setProject(data);
      setApiStatus('connected');
    } catch (err) {
      setApiStatus('error');
      setErrorMessage(
        err instanceof Error
          ? `${err.message} — backend（go run ./cmd/server）が起動しているか確認してください。`
          : 'API接続エラー'
      );
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const activeRevision: Revision | null = useMemo(() => {
    if (!project) return null;
    const targetId =
      activeKind === 'existing'
        ? project.latestExistingRevisionId
        : project.latestProposalRevisionId;
    return (
      project.revisions.find((r) => r.id === targetId) ??
      project.revisions.find((r) => r.kind === activeKind) ??
      project.revisions[0] ??
      null
    );
  }, [project, activeKind]);

  const totalAreaM2 = useMemo(() => {
    if (!activeRevision) return 0;
    return polygonAreaM2(activeRevision.model.floor.outline);
  }, [activeRevision]);

  const assumedCount = useMemo(() => {
    if (!activeRevision) return 0;
    const m = activeRevision.model;
    return (
      m.walls.filter((w) => w.dimensionSource === 'assumed' || !w.confirmed).length +
      m.rooms.filter((r) => r.dimensionSource === 'assumed' || !r.confirmed).length
    );
  }, [activeRevision]);

  const applyViewpoint = useCallback((vp: Viewpoint) => {
    setLowWallMode(vp.lowWallMode);
    setCameraCommand((prev) => ({
      seq: (prev?.seq ?? 0) + 1,
      snapshot: {
        position: vp.cameraPosition,
        target: vp.target,
        fov: vp.fov,
      },
    }));
  }, []);

  const handleResetView = useCallback(() => {
    setLowWallMode(false);
    setCameraCommand((prev) => ({
      seq: (prev?.seq ?? 0) + 1,
      snapshot: DEFAULT_CAMERA,
    }));
  }, []);

  const handleSaveViewpoint = useCallback(async () => {
    if (!project || !newVpName.trim()) return;
    try {
      const saved = await saveViewpoint(project.id, {
        name: newVpName.trim(),
        cameraPosition: latestCameraRef.current.position,
        target: latestCameraRef.current.target,
        fov: latestCameraRef.current.fov,
        lowWallMode,
      });
      setProject((prev) =>
        prev ? { ...prev, viewpoints: [...prev.viewpoints, saved] } : prev
      );
      setNewVpName('');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '視点保存に失敗しました');
    }
  }, [project, newVpName, lowWallMode]);

  const selectionDetail = useMemo(() => {
    if (!activeRevision || !selection) return null;
    const m = activeRevision.model;
    if (selection.kind === 'wall') {
      const w = m.walls.find((x) => x.id === selection.id);
      if (!w) return null;
      const len = Math.round(Math.hypot(w.end[0] - w.start[0], w.end[1] - w.start[1]));
      return {
        title: w.label,
        rows: [
          ['種別', w.exterior ? '外壁・界壁' : '間仕切り壁'],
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
          ['壁始点から', `${op.offset} mm`],
        ],
      };
    }
    if (selection.kind === 'room') {
      const r = m.rooms.find((x) => x.id === selection.id);
      if (!r) return null;
      const area = polygonAreaM2(r.polygon);
      const floorMat = m.materials.find((x) => x.id === r.floorMaterialId);
      return {
        title: r.name,
        rows: [
          ['面積', `${area.toFixed(1)} ㎡（約${m2ToJo(area).toFixed(1)}畳）`],
          ['床仕上げ', floorMat?.name ?? r.floorMaterialId],
          ['寸法根拠', SOURCE_LABEL[r.dimensionSource ?? ''] ?? '未設定'],
          ['確認状況', r.confirmed ? '確認済み' : '要現地確認'],
        ],
      };
    }
    if (selection.kind === 'fixture') {
      const f = m.fixtures.find((x) => x.id === selection.id);
      if (!f) return null;
      return {
        title: f.name,
        rows: [
          ['カテゴリ', f.category],
          ['幅 (W)', `${f.width} mm`],
          ['奥行 (D)', `${f.depth} mm`],
          ['高さ (H)', `${f.height} mm`],
        ],
      };
    }
    return null;
  }, [activeRevision, selection]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">FH</span>
          <div>
            <div className="brand-title">
              {project ? project.name : 'FamilyHouse3DMock'}
            </div>
            <div className="brand-sub">
              {presentationMode ? '顧客向け提案モード' : '社内編集・比較ビューア（ローカル版）'}
            </div>
          </div>
          {!presentationMode && (
            <span
              className={`badge ${apiStatus === 'connected' ? 'badge-ok' : 'badge-warn'}`}
            >
              {apiStatus === 'connected'
                ? 'Go API 接続済み'
                : apiStatus === 'loading'
                  ? '読み込み中...'
                  : 'API未接続'}
            </span>
          )}
        </div>

        <div className="toolbar-group">
          <button
            className={`btn ${activeKind === 'existing' ? 'active' : ''}`}
            onClick={() => setActiveKind('existing')}
          >
            現況
          </button>
          <button
            className={`btn ${activeKind === 'proposal' ? 'active' : ''}`}
            onClick={() => setActiveKind('proposal')}
          >
            改修案
          </button>
          <button
            className={`btn ${viewMode === '3d' ? 'active' : ''}`}
            onClick={() => setViewMode('3d')}
          >
            3D
          </button>
          <button
            className={`btn ${viewMode === '2d' ? 'active' : ''}`}
            onClick={() => setViewMode('2d')}
          >
            2D
          </button>
          <button
            className={`btn ${viewMode === 'split' ? 'active' : ''}`}
            onClick={() => setViewMode('split')}
          >
            分割
          </button>
          <button
            className={`btn ${presentationMode ? 'primary' : ''}`}
            onClick={() => setPresentationMode((v) => !v)}
          >
            {presentationMode ? '編集モードへ戻る' : '提案モード'}
          </button>
        </div>
      </header>

      {errorMessage && (
        <div className="error-banner">
          {errorMessage}{' '}
          <button className="btn" onClick={() => void load()}>
            再試行
          </button>
        </div>
      )}

      <main className={`workspace ${presentationMode ? 'presentation' : ''}`}>
        {!presentationMode && (
          <aside className="sidebar left">
            <div className="panel-section">
              <h3>表示中の版</h3>
              <div className="card">
                <strong>{activeRevision?.label ?? '—'}</strong>
                <p className="hint" style={{ marginTop: 6 }}>
                  {activeRevision?.summary ?? ''}
                </p>
              </div>
            </div>

            <div className="panel-section">
              <h3>保存視点</h3>
              <div className="viewpoint-list">
                {(project?.viewpoints ?? []).map((vp) => (
                  <button
                    key={vp.id}
                    className="btn vp-btn"
                    onClick={() => applyViewpoint(vp)}
                  >
                    {vp.name}
                  </button>
                ))}
              </div>
              <div className="vp-save-row">
                <input
                  className="input"
                  placeholder="新しい視点名"
                  value={newVpName}
                  onChange={(e) => setNewVpName(e.target.value)}
                />
                <button
                  className="btn primary"
                  onClick={() => void handleSaveViewpoint()}
                  disabled={!newVpName.trim()}
                >
                  保存
                </button>
              </div>
            </div>

            <div className="panel-section">
              <h3>操作ガイド</h3>
              <p className="hint">
                ・左ドラッグ / 1本指：回転
                <br />
                ・ホイール / ピンチ：拡大縮小
                <br />
                ・右ドラッグ / 2本指：平行移動
                <br />
                ・部材クリック：2D/3D連動選択
              </p>
            </div>
          </aside>
        )}

        <section className="viewport-area">
          {!activeRevision ? (
            <div className="canvas-host" style={{ display: 'grid', placeItems: 'center' }}>
              <p className="hint">データを読み込んでいます...</p>
            </div>
          ) : viewMode === '3d' ? (
            <Scene3D
              model={activeRevision.model}
              selection={selection}
              lowWallMode={lowWallMode}
              cameraCommand={cameraCommand}
              onSelect={setSelection}
              onCameraChange={(snap) => {
                latestCameraRef.current = snap;
              }}
            />
          ) : viewMode === '2d' ? (
            <FloorPlan2D
              model={activeRevision.model}
              selection={selection}
              showDimensions={showDimensions}
              onSelect={setSelection}
            />
          ) : (
            <div className="split-host">
              <div className="split-pane">
                <FloorPlan2D
                  model={activeRevision.model}
                  selection={selection}
                  showDimensions={showDimensions}
                  onSelect={setSelection}
                />
              </div>
              <div className="split-pane">
                <Scene3D
                  model={activeRevision.model}
                  selection={selection}
                  lowWallMode={lowWallMode}
                  cameraCommand={cameraCommand}
                  onSelect={setSelection}
                  onCameraChange={(snap) => {
                    latestCameraRef.current = snap;
                  }}
                />
              </div>
            </div>
          )}

          <div className="floating-controls">
            <button
              className={`btn ${lowWallMode ? 'active' : ''}`}
              onClick={() => setLowWallMode((v) => !v)}
            >
              壁を低く表示
            </button>
            <button
              className={`btn ${showDimensions ? 'active' : ''}`}
              onClick={() => setShowDimensions((v) => !v)}
            >
              寸法線
            </button>
            <button className="btn" onClick={handleResetView}>
              視点リセット
            </button>
            {presentationMode &&
              (project?.viewpoints ?? []).map((vp) => (
                <button key={vp.id} className="btn" onClick={() => applyViewpoint(vp)}>
                  {vp.name}
                </button>
              ))}
          </div>

          <div className="disclaimer">
            完成イメージです。寸法・仕上げ・施工可否は現地調査等により変わる場合があります。
          </div>
        </section>

        {!presentationMode && (
          <aside className="sidebar right">
            <div className="panel-section">
              <h3>選択部材のプロパティ</h3>
              {selectionDetail ? (
                <div className="card">
                  <div style={{ fontWeight: 700, marginBottom: 8 }}>
                    {selectionDetail.title}
                  </div>
                  <div className="prop-table">
                    {selectionDetail.rows.map(([k, v]) => (
                      <div key={k} style={{ display: 'contents' }}>
                        <span className="prop-label">{k}</span>
                        <span className="prop-value">{v}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="card">
                  <p className="hint">2D図面または3Dモデル上の壁・窓・部屋・設備をクリックすると詳細を表示します。</p>
                </div>
              )}
            </div>

            <div className="panel-section">
              <h3>確認状況</h3>
              <div className="card">
                {assumedCount > 0 ? (
                  <span className="badge badge-warn">
                    要現地確認・仮定項目: {assumedCount}件
                  </span>
                ) : (
                  <span className="badge badge-ok">すべての項目を確認済み</span>
                )}
              </div>
            </div>
          </aside>
        )}
      </main>

      <footer className="statusbar">
        <span>
          対象面積: {totalAreaM2.toFixed(1)}㎡ ｜ 約{m2ToJo(totalAreaM2).toFixed(1)}畳 ｜{' '}
          {m2ToTsubo(totalAreaM2).toFixed(2)}坪
        </span>
        <span>座標系: mm / Z-up（現況・改修案で原点共有）</span>
      </footer>
    </div>
  );
}
