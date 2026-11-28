import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Crosshair,
  ExternalLink,
  MapPin,
  Navigation,
  Route,
} from 'lucide-react';
import type { BtpAppState, GeoCoordinates } from '../types/btp';
import { createId, filterByOrganization } from '../services/repository';
import {
  buildNavigationUrl,
  calculateDistanceKm,
  isValidCoordinates,
} from '../utils/geoEngine';
import { ConfirmDialog } from '../components/ui/Modal';
import { SegmentedTabs } from '../components/ui/PremiumCard';

interface GeolocationPageProps {
  state: BtpAppState;
  organizationId: string;
  currentUserName: string;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
}

export const GeolocationPage: React.FC<GeolocationPageProps> = ({
  state,
  organizationId,
  currentUserName,
  onUpdateState,
}) => {
  const orgProjects = useMemo(
    () => filterByOrganization(state.projects, organizationId),
    [state.projects, organizationId]
  );
  const orgDepots = useMemo(
    () => filterByOrganization(state.depots, organizationId),
    [state.depots, organizationId]
  );

  const [selectedKind, setSelectedKind] = useState<'project' | 'depot'>('project');
  const [selectedId, setSelectedId] = useState<string>(orgProjects[0]?.id || '');
  const [mapScope, setMapScope] = useState<'dakar' | 'senegal'>('dakar');

  const selectedEntity = useMemo(() => {
    if (selectedKind === 'project') {
      return orgProjects.find((p) => p.id === selectedId) ?? orgProjects[0];
    }
    return orgDepots.find((d) => d.id === selectedId) ?? orgDepots[0];
  }, [selectedKind, selectedId, orgProjects, orgDepots]);

  const [latInput, setLatInput] = useState<string>(
    selectedEntity?.geo ? String(selectedEntity.geo.lat) : ''
  );
  const [lngInput, setLngInput] = useState<string>(
    selectedEntity?.geo ? String(selectedEntity.geo.lng) : ''
  );
  const [geoError, setGeoError] = useState('');
  const [geoSuccess, setGeoSuccess] = useState('');
  const [askGpsConsent, setAskGpsConsent] = useState(false);

  const handleSelectEntity = (kind: 'project' | 'depot', id: string) => {
    setSelectedKind(kind);
    setSelectedId(id);
    const entity =
      kind === 'project'
        ? orgProjects.find((p) => p.id === id)
        : orgDepots.find((d) => d.id === id);
    setLatInput(entity?.geo ? String(entity.geo.lat) : '');
    setLngInput(entity?.geo ? String(entity.geo.lng) : '');
    setGeoError('');
    setGeoSuccess('');
  };

  const saveCoordinates = (geo: GeoCoordinates) => {
    if (!selectedEntity) return;
    onUpdateState((prev) => ({
      ...prev,
      projects:
        selectedKind === 'project'
          ? prev.projects.map((p) =>
              p.id === selectedEntity.id ? { ...p, geo } : p
            )
          : prev.projects,
      depots:
        selectedKind === 'depot'
          ? prev.depots.map((d) =>
              d.id === selectedEntity.id ? { ...d, geo } : d
            )
          : prev.depots,
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: currentUserName,
          action: 'MISE_A_JOUR_GPS',
          entity: selectedKind === 'project' ? 'Project' : 'Depot',
          details: `Coordonnées réelles (${geo.lat.toFixed(4)}, ${geo.lng.toFixed(4)}) enregistrées pour ${selectedEntity.name}`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));
  };

  const handleSaveManualCoords = (e: React.FormEvent) => {
    e.preventDefault();
    const lat = Number(latInput);
    const lng = Number(lngInput);
    if (!isValidCoordinates(lat, lng)) {
      setGeoError(
        'Coordonnées invalides. Renseignez une latitude (-90 à 90) et longitude (-180 à 180) exactes.'
      );
      return;
    }
    setGeoError('');
    saveCoordinates({
      lat,
      lng,
      source: 'manual',
      updatedAt: new Date().toISOString().slice(0, 10),
    });
    setGeoSuccess('Coordonnées enregistrées manuellement avec succès.');
  };

  const handleCaptureBrowserGps = () => {
    setAskGpsConsent(false);
    setGeoError('');
    if (!navigator.geolocation) {
      setGeoError(
        'La géolocalisation navigateur n’est pas disponible sur cet appareil. Saisissez les coordonnées manuellement.'
      );
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Math.round(pos.coords.latitude * 100000) / 100000;
        const lng = Math.round(pos.coords.longitude * 100000) / 100000;
        setLatInput(String(lat));
        setLngInput(String(lng));
        saveCoordinates({
          lat,
          lng,
          source: 'gps',
          updatedAt: new Date().toISOString().slice(0, 10),
        });
        setGeoSuccess(`Position GPS capturée (${lat}, ${lng}).`);
      },
      (err) => {
        setGeoError(`Capture GPS refusée ou indisponible (${err.message}).`);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const bounds =
    mapScope === 'dakar'
      ? { minLat: 14.62, maxLat: 14.8, minLng: -17.56, maxLng: -17.12 }
      : { minLat: 12.2, maxLat: 16.7, minLng: -17.6, maxLng: -11.3 };

  const projectPoint = (lat: number, lng: number) => {
    const x =
      ((lng - bounds.minLng) / Math.max(0.001, bounds.maxLng - bounds.minLng)) *
        580 +
      40;
    const y =
      320 -
      ((lat - bounds.minLat) / Math.max(0.001, bounds.maxLat - bounds.minLat)) *
        280 +
      20;
    return {
      x: Math.max(24, Math.min(636, x)),
      y: Math.max(24, Math.min(356, y)),
    };
  };

  const geolocatedProjects = orgProjects.filter(
    (p) => p.geo && isValidCoordinates(p.geo.lat, p.geo.lng)
  );
  const geolocatedDepots = orgDepots.filter(
    (d) => d.geo && isValidCoordinates(d.geo.lat, d.geo.lng)
  );

  // Liaisons logistiques visibles sur la carte entre dépôts et le chantier actif (ou tous les chantiers si dépôt actif)
  const routeSegments = useMemo(() => {
    const segs: Array<{
      id: string;
      from: { x: number; y: number };
      to: { x: number; y: number };
      km: number;
    }> = [];
    if (geolocatedDepots.length === 0 || geolocatedProjects.length === 0) return segs;

    if (selectedKind === 'project') {
      const targetProj =
        geolocatedProjects.find((p) => p.id === selectedEntity?.id) ??
        geolocatedProjects[0];
      if (!targetProj?.geo) return segs;
      const to = projectPoint(targetProj.geo.lat, targetProj.geo.lng);
      for (const dep of geolocatedDepots) {
        const from = projectPoint(dep.geo!.lat, dep.geo!.lng);
        segs.push({
          id: `${dep.id}-${targetProj.id}`,
          from,
          to,
          km: calculateDistanceKm(dep.geo!, targetProj.geo!),
        });
      }
    } else {
      const targetDep =
        geolocatedDepots.find((d) => d.id === selectedEntity?.id) ??
        geolocatedDepots[0];
      if (!targetDep?.geo) return segs;
      const from = projectPoint(targetDep.geo.lat, targetDep.geo.lng);
      for (const proj of geolocatedProjects) {
        const to = projectPoint(proj.geo!.lat, proj.geo!.lng);
        segs.push({
          id: `${targetDep.id}-${proj.id}`,
          from,
          to,
          km: calculateDistanceKm(targetDep.geo!, proj.geo!),
        });
      }
    }
    return segs;
  }, [geolocatedDepots, geolocatedProjects, selectedKind, selectedEntity, mapScope]);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-[#14243A] text-[#FFB15C] border border-[#203B59] rounded-xl shrink-0">
            <MapPin className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-display font-bold text-[#14243A]">
              Géolocalisation des chantiers & dépôts
            </h2>
            <p className="text-xs text-slate-500">
              Carte multi-sites, distances logistiques Haversine réelles et itinéraire externe (coordonnées jamais inventées)
            </p>
          </div>
        </div>

        <SegmentedTabs
          layoutId="geo-scope-tabs"
          options={[
            { id: 'dakar', label: 'Dakar & Diamniadio' },
            { id: 'senegal', label: 'Vue Sénégal' },
          ]}
          value={mapScope}
          onChange={(v) => setMapScope(v as 'dakar' | 'senegal')}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Carte interactive SVG Dark Navy */}
        <div className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#14243A]">
              {geolocatedProjects.length} chantier(s) & {geolocatedDepots.length} dépôt(s) géolocalisés
            </span>
            <div className="flex items-center gap-4 text-slate-600 font-medium">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-[#FF8A24] ring-2 ring-[#FFB15C]/40" /> Chantier
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-[#203B59] border border-[#7892AA]" /> Dépôt / Magasin
              </span>
            </div>
          </div>

          <div className="border border-[#203B59] rounded-2xl bg-[#14243A] overflow-hidden shadow-inner">
            <svg
              viewBox="0 0 660 380"
              className="w-full h-auto"
              role="img"
              aria-label="Carte des chantiers et dépôts géolocalisés"
            >
              <rect x="0" y="0" width="660" height="380" fill="#14243A" />

              {/* Relief terre stylisé Cap-Vert / Sénégal */}
              {mapScope === 'dakar' ? (
                <path
                  d="M 42 150 Q 110 115 210 140 T 390 120 T 630 85 L 660 85 L 660 380 L 180 380 Q 120 310 75 245 Z"
                  fill="#1A304A"
                  opacity="0.72"
                />
              ) : (
                <path
                  d="M 55 95 L 220 45 L 540 90 L 620 215 L 590 345 L 140 350 L 65 250 L 36 165 Z"
                  fill="#1A304A"
                  opacity="0.72"
                />
              )}

              {/* Grille méridiens/parallèles */}
              {[95, 190, 285].map((y) => (
                <line
                  key={`h-${y}`}
                  x1="20"
                  y1={y}
                  x2="640"
                  y2={y}
                  stroke="#2B4C70"
                  strokeWidth="0.9"
                  strokeDasharray="4 4"
                />
              ))}
              {[160, 330, 500].map((x) => (
                <line
                  key={`v-${x}`}
                  x1={x}
                  y1="20"
                  x2={x}
                  y2="360"
                  stroke="#2B4C70"
                  strokeWidth="0.9"
                  strokeDasharray="4 4"
                />
              ))}

              {/* Liaisons logistiques Dépôt <-> Chantier actif */}
              {routeSegments.map((seg) => {
                const mx = (seg.from.x + seg.to.x) / 2;
                const my = (seg.from.y + seg.to.y) / 2;
                return (
                  <g key={seg.id}>
                    <line
                      x1={seg.from.x}
                      y1={seg.from.y}
                      x2={seg.to.x}
                      y2={seg.to.y}
                      stroke="#FFB15C"
                      strokeWidth="1.4"
                      strokeOpacity="0.65"
                      strokeDasharray="5 4"
                    />
                    <rect
                      x={mx - 24}
                      y={my - 9}
                      width="48"
                      height="18"
                      rx="5"
                      fill="#14243A"
                      stroke="#FFB15C"
                      strokeOpacity="0.55"
                      strokeWidth="1"
                    />
                    <text
                      x={mx}
                      y={my + 3.5}
                      textAnchor="middle"
                      fontSize="9"
                      fontFamily="monospace"
                      fontWeight="700"
                      fill="#FFB15C"
                    >
                      {seg.km} km
                    </text>
                  </g>
                );
              })}

              {/* Dépôts */}
              {geolocatedDepots.map((d, idx) => {
                const pt = projectPoint(d.geo!.lat, d.geo!.lng);
                const isSel = selectedKind === 'depot' && selectedId === d.id;
                const alignRight = pt.x > 400;
                const nearProject = geolocatedProjects.some(
                  (pr) =>
                    Math.abs(projectPoint(pr.geo!.lat, pr.geo!.lng).x - pt.x) < 110 &&
                    Math.abs(projectPoint(pr.geo!.lat, pr.geo!.lng).y - pt.y) < 35
                );
                const labelY = nearProject
                  ? pt.y + 22 + (idx % 3) * 14
                  : pt.y + 18 + (idx % 2) * 14;
                return (
                  <g
                    key={d.id}
                    className="cursor-pointer"
                    onClick={() => handleSelectEntity('depot', d.id)}
                  >
                    {isSel && (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r="16"
                        fill="rgba(255, 138, 36, 0.25)"
                        stroke="#FF8A24"
                        strokeWidth="1.5"
                      />
                    )}
                    <rect
                      x={pt.x - 7}
                      y={pt.y - 7}
                      width="14"
                      height="14"
                      rx="3"
                      fill="#203B59"
                      stroke={isSel ? '#FF8A24' : '#B2C3D4'}
                      strokeWidth="2.2"
                    />
                    <text
                      x={alignRight ? pt.x - 12 : pt.x + 12}
                      y={labelY}
                      textAnchor={alignRight ? 'end' : 'start'}
                      fontSize="10"
                      fontWeight="600"
                      fill="#CBD5E1"
                    >
                      {d.name}
                    </text>
                  </g>
                );
              })}

              {/* Chantiers */}
              {geolocatedProjects.map((p, idx) => {
                const pt = projectPoint(p.geo!.lat, p.geo!.lng);
                const isSel = selectedKind === 'project' && selectedId === p.id;
                const alignRight = pt.x > 400;
                const yShift = (idx % 2) * -18;
                return (
                  <g
                    key={p.id}
                    className="cursor-pointer"
                    onClick={() => handleSelectEntity('project', p.id)}
                  >
                    {isSel && (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r="18"
                        fill="rgba(255, 138, 36, 0.28)"
                        stroke="#FFB15C"
                        strokeWidth="1.5"
                      />
                    )}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isSel ? 9.5 : 7.5}
                      fill="#FF8A24"
                      stroke="#FFFFFF"
                      strokeWidth="2.2"
                    />
                    <text
                      x={alignRight ? pt.x - 13 : pt.x + 13}
                      y={pt.y - 11 + yShift}
                      textAnchor={alignRight ? 'end' : 'start'}
                      fontSize="11"
                      fontWeight="700"
                      fill="#FFFFFF"
                    >
                      {p.name}
                    </text>
                    <text
                      x={alignRight ? pt.x - 13 : pt.x + 13}
                      y={pt.y + 2 + yShift}
                      textAnchor={alignRight ? 'end' : 'start'}
                      fontSize="9.5"
                      fontFamily="monospace"
                      fill="#94A3B8"
                    >
                      {p.geo!.lat.toFixed(4)}, {p.geo!.lng.toFixed(4)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Distances réelles Haversine Dépôt -> Chantier */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-[#14243A] flex items-center gap-1.5">
              <Route className="w-4 h-4 text-[#FF8A24]" />
              Distances logistiques Dépôt → Chantier (vol d’oiseau Haversine)
            </h3>
            {geolocatedProjects.length === 0 || geolocatedDepots.length === 0 ? (
              <p className="text-xs text-slate-500">
                Renseignez les coordonnées d’un chantier et d’un dépôt pour calculer la distance.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {geolocatedProjects.map((proj) =>
                  geolocatedDepots.map((dep) => (
                    <div
                      key={`${proj.id}-${dep.id}`}
                      className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-2"
                    >
                      <span className="truncate text-slate-700">
                        {dep.name} → <strong className="text-[#14243A]">{proj.name}</strong>
                      </span>
                      <span className="font-mono font-bold text-[#C25400] shrink-0">
                        {calculateDistanceKm(dep.geo!, proj.geo!)} km
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Sites sans coordonnées */}
          {(orgProjects.some((p) => !p.geo) || orgDepots.some((d) => !d.geo)) && (
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <p className="text-xs font-semibold text-[#C25400]">
                Sites avec coordonnées non renseignées
              </p>
              <div className="flex flex-wrap gap-2">
                {orgProjects
                  .filter((p) => !p.geo)
                  .map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectEntity('project', p.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#FF8A24]/[0.1] border border-[#FF8A24]/35 text-[#14243A] rounded-xl hover:bg-[#FF8A24]/[0.18]"
                    >
                      <span>{p.name}</span>
                      <span className="text-[10px] font-bold text-[#C25400]">
                        · Renseigner
                      </span>
                    </button>
                  ))}
                {orgDepots
                  .filter((d) => !d.geo)
                  .map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => handleSelectEntity('depot', d.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#FF8A24]/[0.1] border border-[#FF8A24]/35 text-[#14243A] rounded-xl hover:bg-[#FF8A24]/[0.18]"
                    >
                      <span>{d.name}</span>
                      <span className="text-[10px] font-bold text-[#C25400]">
                        · Renseigner
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>

        {/* Inspecteur & Saisie / Capture GPS avec consentement */}
        <div className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
          <h3 className="text-sm font-display font-bold text-[#14243A]">
            Fiche coordonnées & itinéraire
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Type</label>
              <select
                value={selectedKind}
                onChange={(e) => {
                  const k = e.target.value as 'project' | 'depot';
                  const firstId = k === 'project' ? orgProjects[0]?.id : orgDepots[0]?.id;
                  handleSelectEntity(k, firstId || '');
                }}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-xl bg-white"
              >
                <option value="project">Chantier ({orgProjects.length})</option>
                <option value="depot">Dépôt / Magasin ({orgDepots.length})</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Élément</label>
              <select
                value={selectedEntity?.id || ''}
                onChange={(e) => handleSelectEntity(selectedKind, e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-xl bg-white"
              >
                {(selectedKind === 'project' ? orgProjects : orgDepots).map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedEntity && !selectedEntity.geo && (
            <div className="bg-[#FF8A24]/[0.1] border border-[#FF8A24]/35 rounded-xl p-3 text-xs text-[#14243A] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[#C25400] shrink-0 mt-0.5" />
              <span>
                <strong>Coordonnées non renseignées :</strong> BTP PRO n’invente jamais de position GPS. Saisissez les coordonnées exactes ou capturez votre position sur place.
              </span>
            </div>
          )}

          <form onSubmit={handleSaveManualCoords} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Latitude (ex. 14.7453)
                </label>
                <input
                  type="number"
                  step="any"
                  value={latInput}
                  onChange={(e) => setLatInput(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Longitude (ex. -17.5152)
                </label>
                <input
                  type="number"
                  step="any"
                  value={lngInput}
                  onChange={(e) => setLngInput(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                />
              </div>
            </div>

            {geoError && (
              <p className="text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                {geoError}
              </p>
            )}
            {geoSuccess && (
              <p className="text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                {geoSuccess}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                className="btp-btn-navy inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold rounded-xl"
              >
                <Navigation className="w-3.5 h-3.5 text-[#FFB15C]" />
                Enregistrer coordonnées
              </button>
              <button
                type="button"
                onClick={() => setAskGpsConsent(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 font-semibold text-[#14243A] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors"
              >
                <Crosshair className="w-3.5 h-3.5 text-[#FF8A24]" />
                Capturer GPS actuel
              </button>
            </div>
          </form>

          {selectedEntity?.geo &&
            isValidCoordinates(selectedEntity.geo.lat, selectedEntity.geo.lng) && (
              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 font-mono">
                  Source : {selectedEntity.geo.source} · MàJ {selectedEntity.geo.updatedAt}
                </span>
                <a
                  href={buildNavigationUrl(selectedEntity.geo)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-bold text-[#C25400] hover:text-[#14243A] transition-colors"
                >
                  Ouvrir itinéraire OSM
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}
        </div>
      </div>

      <ConfirmDialog
        open={askGpsConsent}
        onClose={() => setAskGpsConsent(false)}
        onConfirm={handleCaptureBrowserGps}
        title="Autoriser la capture de votre position GPS ?"
        message={`Votre navigateur va demander l'autorisation de lire votre position actuelle pour l'associer à « ${selectedEntity?.name ?? ''} ».`}
        confirmLabel="Capturer ma position"
        danger={false}
      />
    </div>
  );
};
