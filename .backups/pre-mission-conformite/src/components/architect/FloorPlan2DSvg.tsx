import React, { useState } from 'react';
import { Compass, Info, RotateCcw, Wind, ZoomIn, ZoomOut } from 'lucide-react';
import type { ArchitecturalBrief, ArchitecturalProposal, ArchitecturalRoomPlan } from '../../types/btp';
import { computePlotEnvelope } from '../../utils/architectEngine';
import { SegmentedTabs } from '../ui/PremiumCard';

interface FloorPlan2DSvgProps {
  brief: ArchitecturalBrief;
  proposal: ArchitecturalProposal;
  activeFloor: number;
  onSelectFloor: (floor: number) => void;
}

const ZONE_STYLE: Record<
  ArchitecturalRoomPlan['zone'],
  { fill: string; stroke: string; labelColor: string; legend: string }
> = {
  jour: {
    fill: '#EFF6FF',
    stroke: '#203B59',
    labelColor: '#14243A',
    legend: 'Zone Jour',
  },
  nuit: {
    fill: '#FFF7ED',
    stroke: '#FF8A24',
    labelColor: '#7C2D12',
    legend: 'Zone Nuit',
  },
  service: {
    fill: '#F1F5F9',
    stroke: '#475569',
    labelColor: '#14243A',
    legend: 'Services & Eau',
  },
  circulation: {
    fill: '#FEF3C7',
    stroke: '#D97706',
    labelColor: '#78350F',
    legend: 'Circulation / Escalier',
  },
  exterieur: {
    fill: '#ECFDF5',
    stroke: '#047857',
    labelColor: '#064E3B',
    legend: 'Extérieur / Patio / Garage',
  },
};

export const FloorPlan2DSvg: React.FC<FloorPlan2DSvgProps> = ({
  brief,
  proposal,
  activeFloor,
  onSelectFloor,
}) => {
  const [zoom, setZoom] = useState<number>(1);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);

  const envelope = computePlotEnvelope(brief);
  const floorRooms = proposal.rooms.filter((r) => r.floor === activeFloor);
  const floorsList = Array.from({ length: Math.max(1, brief.floors) }, (_, idx) => idx);
  const selectedRoom = floorRooms.find((r) => r.id === selectedRoomId) ?? null;

  const scale = 28; // px per meter
  const padPx = 44;
  const plotW = Math.max(10, brief.landWidthM || 15);
  const plotL = Math.max(12, brief.landLengthM || 20);

  const svgWidth = Math.max(480, Math.round(plotW * scale + padPx * 2));
  const svgHeight = Math.max(440, Math.round(plotL * scale + padPx * 2));

  const buildOffsetX = padPx + (brief.setbackSideM || 1.5) * scale;
  const buildOffsetY = padPx + (brief.setbackFrontM || 2) * scale;
  const buildBoxW = envelope.buildableWidthM * scale;
  const buildBoxH = envelope.buildableLengthM * scale;

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-display font-bold text-[#14243A]">
            Plan schématique 2D — {proposal.label}
          </h3>
          <p className="text-xs text-slate-500">
            Parcelle {plotW} m × {plotL} m ({brief.landAreaSqm} m²) · Orientation {brief.orientation} · Voie d’accès {brief.roadAccessSide}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl text-xs">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.15) * 100) / 100))}
              aria-label="Dézoomer le plan"
              className="p-1.5 rounded-lg text-[#14243A] hover:bg-white transition-colors"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              title="Réinitialiser le zoom"
              className="px-2 py-1 font-mono font-semibold text-[#14243A] hover:bg-white rounded-lg transition-colors inline-flex items-center gap-1"
            >
              <span>{Math.round(zoom * 100)}%</span>
              {zoom !== 1 && <RotateCcw className="w-3 h-3 text-[#7892AA]" />}
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.75, Math.round((z + 0.15) * 100) / 100))}
              aria-label="Zoomer le plan"
              className="p-1.5 rounded-lg text-[#14243A] hover:bg-white transition-colors"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <SegmentedTabs
            layoutId="architect-floor-tabs"
            options={floorsList.map((fl) => ({
              id: String(fl),
              label: fl === 0 ? 'RDC' : `Étage R+${fl}`,
            }))}
            value={String(activeFloor)}
            onChange={(val) => {
              onSelectFloor(Number(val));
              setSelectedRoomId(null);
            }}
          />
        </div>
      </div>

      {/* Bandeau avertissement honnête */}
      <div className="flex items-start gap-2.5 px-3.5 py-2.5 bg-[#FF8A24]/[0.1] border border-[#FF8A24]/35 rounded-xl text-xs text-[#14243A]">
        <Info className="w-4 h-4 text-[#C25400] shrink-0 mt-0.5" />
        <p>
          <strong>Proposition préliminaire schématique 2D :</strong> plan calculé automatiquement à l’échelle pour comparer les surfaces et flux. Cliquez sur une pièce pour inspecter ses cotes et aménagements.
        </p>
      </div>

      {/* Canvas SVG interactif avec grille blueprint & zoom */}
      <div className="overflow-auto btp-scroll-light border border-slate-200 rounded-xl btp-blueprint-grid p-3 max-h-[540px]">
        <div
          className="mx-auto transition-[width] duration-200 ease-out"
          style={{ width: `${Math.round(zoom * 100)}%`, minWidth: '460px', maxWidth: `${Math.round(780 * zoom)}px` }}
        >
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-auto bg-white rounded-xl border border-slate-200 shadow-xs"
            role="img"
            aria-label={`Plan schématique 2D ${proposal.label} niveau ${activeFloor === 0 ? 'RDC' : `R+${activeFloor}`}`}
          >
            <defs>
              <pattern id="grid1m" width={scale} height={scale} patternUnits="userSpaceOnUse">
                <path
                  d={`M ${scale} 0 L 0 0 0 ${scale}`}
                  fill="none"
                  stroke="#E9EEF4"
                  strokeWidth="1"
                />
              </pattern>
            </defs>
            <rect x={0} y={0} width={svgWidth} height={svgHeight} fill="url(#grid1m)" />

            {/* Limite parcelle */}
            <rect
              x={padPx}
              y={padPx}
              width={plotW * scale}
              height={plotL * scale}
              fill="none"
              stroke="#14243A"
              strokeWidth="2.2"
            />
            <text
              x={padPx + 6}
              y={padPx - 12}
              fontSize="11"
              fontWeight="700"
              fill="#14243A"
            >
              Parcelle : {plotW} m × {plotL} m ({brief.landAreaSqm} m²) — Accès {brief.roadAccessSide}
            </text>

            {/* Enveloppe constructible après reculs */}
            <rect
              x={buildOffsetX}
              y={buildOffsetY}
              width={buildBoxW}
              height={buildBoxH}
              fill="#F8FAFC"
              stroke="#7892AA"
              strokeWidth="1.3"
              strokeDasharray="5 4"
            />
            <text
              x={buildOffsetX + 4}
              y={buildOffsetY - 6}
              fontSize="9.5"
              fontWeight="600"
              fill="#5D7790"
            >
              Zone constructible ({envelope.buildableWidthM} m × {envelope.buildableLengthM} m)
            </text>

            {/* Pièces positionnées sans chevauchement */}
            {floorRooms.map((room) => {
              const st = ZONE_STYLE[room.zone];
              const rx = buildOffsetX + room.xM * scale;
              const ry = buildOffsetY + room.yM * scale;
              const rw = Math.max(38, room.widthM * scale);
              const rh = Math.max(34, room.depthM * scale);
              const isSelected = selectedRoom?.id === room.id;

              return (
                <g
                  key={room.id}
                  onClick={() =>
                    setSelectedRoomId((prev) => (prev === room.id ? null : room.id))
                  }
                  className="cursor-pointer"
                >
                  <rect
                    x={rx}
                    y={ry}
                    width={rw}
                    height={rh}
                    fill={isSelected ? 'rgba(255, 138, 36, 0.18)' : st.fill}
                    stroke={isSelected ? '#FF8A24' : st.stroke}
                    strokeWidth={isSelected ? '2.6' : '1.6'}
                    rx="3"
                  />
                  {/* Symbole porte */}
                  {room.doorsCount > 0 && (
                    <line
                      x1={rx + rw * 0.25}
                      y1={ry}
                      x2={rx + rw * 0.25 + 14}
                      y2={ry}
                      stroke="#FF8A24"
                      strokeWidth="3.2"
                    />
                  )}
                  {/* Symbole fenêtre */}
                  {room.windowsCount > 0 && (
                    <line
                      x1={rx + rw * 0.45}
                      y1={ry + rh}
                      x2={rx + rw * 0.45 + 18}
                      y2={ry + rh}
                      stroke="#7892AA"
                      strokeWidth="3.2"
                    />
                  )}
                  <text
                    x={rx + rw / 2}
                    y={ry + rh / 2 - 4}
                    textAnchor="middle"
                    fontSize={rw < 72 ? '8.5' : '10'}
                    fontWeight="700"
                    fill={isSelected ? '#14243A' : st.labelColor}
                  >
                    {room.name.length > 19 ? `${room.name.slice(0, 17)}…` : room.name}
                  </text>
                  <text
                    x={rx + rw / 2}
                    y={ry + rh / 2 + 10}
                    textAnchor="middle"
                    fontSize="9"
                    fontFamily="monospace"
                    fill="#475569"
                  >
                    {room.widthM}×{room.depthM}m · {room.areaSqm}m²
                  </text>
                </g>
              );
            })}

            {/* Boussole & vent dominant */}
            <g transform={`translate(${svgWidth - 52}, 38)`}>
              <circle cx="0" cy="0" r="18" fill="#14243A" stroke="#7892AA" strokeWidth="1.5" />
              <text x="0" y="-6" textAnchor="middle" fontSize="9" fontWeight="800" fill="#FFB15C">
                N
              </text>
              <path d="M 0 -2 L 4 8 L 0 5 L -4 8 Z" fill="#FFFFFF" />
            </g>
          </svg>
        </div>
      </div>

      {/* Inspecteur de pièce sélectionnée */}
      {selectedRoom && (
        <div className="bg-[#14243A] text-white rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-[#FF8A24] text-[#14243A]">
                {ZONE_STYLE[selectedRoom.zone].legend}
              </span>
              <h4 className="text-sm font-display font-bold text-white">
                {selectedRoom.name}
              </h4>
            </div>
            <p className="text-xs text-[#CBD5E1]">
              Aménagement : {selectedRoom.furnitureHint}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums shrink-0">
            <div>
              <span className="block text-[10px] text-[#7892AA]">Dimensions</span>
              <span className="font-bold text-white">
                {selectedRoom.widthM} m × {selectedRoom.depthM} m
              </span>
            </div>
            <div>
              <span className="block text-[10px] text-[#7892AA]">Surface</span>
              <span className="font-bold text-[#FFB15C]">{selectedRoom.areaSqm} m²</span>
            </div>
            <div>
              <span className="block text-[10px] text-[#7892AA]">Ouvertures</span>
              <span className="font-bold text-white">
                {selectedRoom.doorsCount} P · {selectedRoom.windowsCount} F
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Légende + Inventaire chiffré du niveau */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {Object.entries(ZONE_STYLE).map(([zone, st]) => (
            <span key={zone} className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
              <span
                className="w-3 h-3 rounded-xs border"
                style={{ backgroundColor: st.fill, borderColor: st.stroke }}
              />
              {st.legend}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-3 text-slate-500">
          <span className="inline-flex items-center gap-1">
            <Compass className="w-3.5 h-3.5 text-[#FF8A24]" />
            Orientation : {brief.orientation}
          </span>
          <span className="inline-flex items-center gap-1">
            <Wind className="w-3.5 h-3.5 text-[#203B59]" />
            Alizés NO-SE
          </span>
        </div>
      </div>

      {/* Tableau cotes & mobilier du niveau */}
      <div className="overflow-x-auto border border-slate-200 rounded-xl">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#14243A]/[0.04] border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              <th className="py-2.5 px-3">Pièce / Zone</th>
              <th className="py-2.5 px-3">Dimensions</th>
              <th className="py-2.5 px-3 text-right">Surface</th>
              <th className="py-2.5 px-3">Ouvertures</th>
              <th className="py-2.5 px-3">Aménagement suggéré</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 tabular-nums">
            {floorRooms.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-4 px-3 text-center text-slate-500">
                  Aucune pièce assignée à ce niveau.
                </td>
              </tr>
            ) : (
              floorRooms.map((rm) => {
                const isSelected = selectedRoom?.id === rm.id;
                return (
                  <tr
                    key={rm.id}
                    onClick={() =>
                      setSelectedRoomId((prev) => (prev === rm.id ? null : rm.id))
                    }
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#FF8A24]/[0.1]' : 'hover:bg-slate-50/80'
                    }`}
                  >
                    <td className="py-2 px-3 font-semibold text-[#14243A]">{rm.name}</td>
                    <td className="py-2 px-3 font-mono text-slate-600">
                      {rm.widthM} m × {rm.depthM} m
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-bold text-[#14243A]">
                      {rm.areaSqm} m²
                    </td>
                    <td className="py-2 px-3 text-slate-600">
                      {rm.doorsCount} porte(s) · {rm.windowsCount} fenêtre(s)
                    </td>
                    <td className="py-2 px-3 text-slate-500">{rm.furnitureHint}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
