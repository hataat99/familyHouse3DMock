import { polygonAreaM2, polygonCenter } from '../lib/coords';
import type { BuildingModel, Material, Opening, Selection, Wall } from '../types/model';

interface FloorPlan2DProps {
  model: BuildingModel;
  selection: Selection;
  showDimensions: boolean;
  onSelect: (selection: Selection) => void;
}

function getBounds(model: BuildingModel) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of model.floor.outline) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 6000, maxY: 4500 };
  }
  return { minX, minY, maxX, maxY };
}

function materialById(materials: Material[], id: string): Material | undefined {
  return materials.find((m) => m.id === id);
}

function openingSegment(wall: Wall, op: Opening) {
  const dx = wall.end[0] - wall.start[0];
  const dy = wall.end[1] - wall.start[1];
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  return {
    x1: wall.start[0] + ux * op.offset,
    y1: wall.start[1] + uy * op.offset,
    x2: wall.start[0] + ux * (op.offset + op.width),
    y2: wall.start[1] + uy * (op.offset + op.width),
  };
}

export function FloorPlan2D({
  model,
  selection,
  showDimensions,
  onSelect,
}: FloorPlan2DProps) {
  const pad = 750;
  const { minX, minY, maxX, maxY } = getBounds(model);
  const totalW = maxX - minX;
  const totalH = maxY - minY;
  // Flip Y so model North (+Y) renders upward on screen.
  const toSvgY = (y: number) => maxY - (y - minY);

  const viewBox = `${minX - pad} ${minY - pad} ${totalW + pad * 2} ${totalH + pad * 2}`;
  const gridStep = 910;
  const gridLinesX: number[] = [];
  for (let x = minX; x <= maxX + 1; x += gridStep) gridLinesX.push(x);
  const gridLinesY: number[] = [];
  for (let y = minY; y <= maxY + 1; y += gridStep) gridLinesY.push(y);

  const wallById = new Map(model.walls.map((w) => [w.id, w]));

  return (
    <svg
      className="svg-host"
      viewBox={viewBox}
      preserveAspectRatio="xMidYMid meet"
      onClick={() => onSelect(null)}
    >
      {/* Background grid (910mm module) */}
      <g stroke="#e2e8f0" strokeWidth={12} opacity={0.85}>
        {gridLinesX.map((x) => (
          <line key={`gx-${x}`} x1={x} y1={toSvgY(minY)} x2={x} y2={toSvgY(maxY)} />
        ))}
        {gridLinesY.map((y) => (
          <line key={`gy-${y}`} x1={minX} y1={toSvgY(y)} x2={maxX} y2={toSvgY(y)} />
        ))}
      </g>

      {/* Rooms */}
      {model.rooms.map((room) => {
        const mat = materialById(model.materials, room.floorMaterialId);
        const pts = room.polygon.map(([x, y]) => `${x},${toSvgY(y)}`).join(' ');
        const [cx, cy] = polygonCenter(room.polygon);
        const area = polygonAreaM2(room.polygon);
        const selected = selection?.kind === 'room' && selection.id === room.id;
        return (
          <g
            key={room.id}
            style={{ cursor: 'pointer' }}
            onClick={(e) => {
              e.stopPropagation();
              onSelect({ kind: 'room', id: room.id });
            }}
          >
            <polygon
              points={pts}
              fill={mat?.color ?? '#e5e7eb'}
              fillOpacity={0.62}
              stroke={selected ? '#3b82f6' : 'none'}
              strokeWidth={selected ? 45 : 0}
            />
            <text
              x={cx}
              y={toSvgY(cy) - 120}
              textAnchor="middle"
              fontSize={240}
              fontWeight={700}
              fill="#0f172a"
            >
              {room.name}
            </text>
            <text
              x={cx}
              y={toSvgY(cy) + 170}
              textAnchor="middle"
              fontSize={165}
              fill="#334155"
            >
              {area.toFixed(1)}㎡（約{(area / 1.62).toFixed(1)}畳）
            </text>
          </g>
        );
      })}

      {/* Fixtures */}
      {model.fixtures.map((fx) => {
        const selected = selection?.kind === 'fixture' && selection.id === fx.id;
        return (
          <g
            key={fx.id}
            style={{ cursor: 'pointer' }}
            onClick={(e) => {
              e.stopPropagation();
              onSelect({ kind: 'fixture', id: fx.id });
            }}
          >
            <rect
              x={fx.x}
              y={toSvgY(fx.y + fx.depth)}
              width={fx.width}
              height={fx.depth}
              rx={35}
              fill={fx.color}
              stroke={selected ? '#3b82f6' : '#475569'}
              strokeWidth={selected ? 45 : 22}
              fillOpacity={0.92}
            />
            {fx.width >= 900 && (
              <text
                x={fx.x + fx.width / 2}
                y={toSvgY(fx.y + fx.depth / 2) + 45}
                textAnchor="middle"
                fontSize={115}
                fill="#1e293b"
                fontWeight={600}
              >
                {fx.name.length > 10 ? fx.name.slice(0, 10) : fx.name}
              </text>
            )}
          </g>
        );
      })}

      {/* Walls */}
      {model.walls.map((w) => {
        const selected = selection?.kind === 'wall' && selection.id === w.id;
        return (
          <line
            key={w.id}
            x1={w.start[0]}
            y1={toSvgY(w.start[1])}
            x2={w.end[0]}
            y2={toSvgY(w.end[1])}
            stroke={selected ? '#3b82f6' : w.exterior ? '#1e293b' : '#475569'}
            strokeWidth={w.thickness}
            strokeLinecap="square"
            style={{ cursor: 'pointer' }}
            onClick={(e) => {
              e.stopPropagation();
              onSelect({ kind: 'wall', id: w.id });
            }}
          />
        );
      })}

      {/* Openings */}
      {model.openings.map((op) => {
        const w = wallById.get(op.wallId);
        if (!w) return null;
        const seg = openingSegment(w, op);
        const selected = selection?.kind === 'opening' && selection.id === op.id;
        return (
          <line
            key={op.id}
            x1={seg.x1}
            y1={toSvgY(seg.y1)}
            x2={seg.x2}
            y2={toSvgY(seg.y2)}
            stroke={selected ? '#3b82f6' : op.type === 'window' ? '#0ea5e9' : '#f59e0b'}
            strokeWidth={w.thickness + 40}
            strokeLinecap="butt"
            style={{ cursor: 'pointer' }}
            onClick={(e) => {
              e.stopPropagation();
              onSelect({ kind: 'opening', id: op.id });
            }}
          />
        );
      })}

      {/* Overall dimensions */}
      {showDimensions && (
        <g stroke="#0d9488" strokeWidth={18} fill="#0f766e">
          <line x1={minX} y1={toSvgY(minY) + 400} x2={maxX} y2={toSvgY(minY) + 400} />
          <line x1={minX} y1={toSvgY(minY) + 320} x2={minX} y2={toSvgY(minY) + 480} />
          <line x1={maxX} y1={toSvgY(minY) + 320} x2={maxX} y2={toSvgY(minY) + 480} />
          <text
            x={(minX + maxX) / 2}
            y={toSvgY(minY) + 600}
            textAnchor="middle"
            stroke="none"
            fontSize={165}
            fontWeight={700}
          >
            {Math.round(totalW).toLocaleString()} mm
          </text>

          <line x1={minX - 380} y1={toSvgY(minY)} x2={minX - 380} y2={toSvgY(maxY)} />
          <line x1={minX - 460} y1={toSvgY(minY)} x2={minX - 300} y2={toSvgY(minY)} />
          <line x1={minX - 460} y1={toSvgY(maxY)} x2={minX - 300} y2={toSvgY(maxY)} />
          <text
            x={minX - 500}
            y={(toSvgY(minY) + toSvgY(maxY)) / 2}
            textAnchor="middle"
            stroke="none"
            fontSize={165}
            fontWeight={700}
            transform={`rotate(-90 ${minX - 500} ${(toSvgY(minY) + toSvgY(maxY)) / 2})`}
          >
            {Math.round(totalH).toLocaleString()} mm
          </text>
        </g>
      )}
    </svg>
  );
}
