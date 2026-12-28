import { useMemo, useState } from 'react';
import { overviewCamera } from '../lib/plan';
import type { BuildingModel, Selection } from '../types/model';
import { FloorPlan2D } from './FloorPlan2D';
import { Scene3D } from './Scene3D';

interface Props {
  model: BuildingModel;
  /** 同じ値の間は、間取りが変わっても3Dの視点を保つ。 */
  cameraKey: string;
  selection?: Selection;
  onSelect?: (s: Selection) => void;
}

export function ModelPreview({ model, cameraKey, selection, onSelect }: Props) {
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const house = !!model.exterior;
  const [local, setLocal] = useState<Selection>(null);
  const current = selection === undefined ? local : selection;
  const select = onSelect ?? setLocal;
  const command = useMemo(
    () => ({ seq: 0, snapshot: overviewCamera(model) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cameraKey]
  );

  return (
    <div className="preview">
      {!house && <div className="preview-tabs">
        <button className={`btn ${mode === '2d' ? 'active' : ''}`} onClick={() => setMode('2d')}>
          2D
        </button>
        <button className={`btn ${mode === '3d' ? 'active' : ''}`} onClick={() => setMode('3d')}>
          3D
        </button>
      </div>}
      {mode === '2d' && !house ? (
        <FloorPlan2D model={model} selection={current} showDimensions onSelect={select} />
      ) : (
        <Scene3D
          model={model}
          selection={current}
          lowWallMode={false}
          cameraCommand={command}
          onSelect={select}
        />
      )}
    </div>
  );
}
