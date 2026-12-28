import { useEffect, useRef, useState } from 'react';
import { buildHouse } from '../three/house';
import { buildInterior } from '../three/interior';
import { Viewer } from '../three/viewer';
import type { BuildingModel, CameraSnapshot, Selection } from '../types/model';

export interface Scene3DProps {
  model: BuildingModel;
  selection: Selection;
  lowWallMode: boolean;
  cameraCommand: { seq: number; snapshot: CameraSnapshot } | null;
  onSelect: (selection: Selection) => void;
  onCameraChange?: (snapshot: CameraSnapshot) => void;
}

/** 描画が途切れて復帰したときは、直前の視点のまま作り直す。 */
export function Scene3D(props: Scene3DProps) {
  const [generation, setGeneration] = useState(0);
  const camera = useRef<CameraSnapshot | null>(null);
  const { cameraCommand, onCameraChange } = props;
  useEffect(() => {
    camera.current = cameraCommand?.snapshot ?? null;
  }, [cameraCommand]);
  return (
    <SceneCanvas
      key={generation}
      {...props}
      startCamera={camera.current}
      onRestored={() => setGeneration((n) => n + 1)}
      onCameraChange={(snapshot) => {
        camera.current = snapshot;
        onCameraChange?.(snapshot);
      }}
    />
  );
}

interface CanvasProps extends Scene3DProps {
  startCamera: CameraSnapshot | null;
  onRestored: () => void;
}

/** 外観情報があれば家全体、なければ室内を表示する。描画の中身は src/three/ にある。 */
function SceneCanvas({
  model,
  selection,
  lowWallMode,
  cameraCommand,
  onSelect,
  onCameraChange,
  startCamera,
  onRestored,
}: CanvasProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<Viewer | null>(null);
  const handlers = useRef({ onSelect, onCameraChange, onRestored });
  handlers.current = { onSelect, onCameraChange, onRestored };
  const start = useRef(startCamera);

  // 一度だけ作る。現況と改修案を切り替えてもカメラは動かさない。
  useEffect(() => {
    if (!hostRef.current) return;
    const viewer = new Viewer(hostRef.current);
    viewer.onSelect = (s) => handlers.current.onSelect(s);
    viewer.onCameraChange = (c) => handlers.current.onCameraChange?.(c);
    viewer.onRestored = () => handlers.current.onRestored();
    viewerRef.current = viewer;
    return () => {
      viewer.dispose();
      viewerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer.setContent(
      model.exterior
        ? buildHouse(model, model.exterior, viewer.kit)
        : buildInterior(model, lowWallMode, viewer.kit)
    );
  }, [model, lowWallMode]);

  useEffect(() => {
    viewerRef.current?.setSelection(selection);
  }, [selection]);

  useEffect(() => {
    const snapshot = start.current ?? cameraCommand?.snapshot;
    start.current = null;
    if (snapshot) viewerRef.current?.setCamera(snapshot);
  }, [cameraCommand]);

  return <div ref={hostRef} className="canvas-host" />;
}
