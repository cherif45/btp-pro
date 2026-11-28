import React, { useEffect, useState } from 'react';
import type { ConstructionPart, ProjectMediaItem } from '../../types/btp';
import { fileStorageService } from '../../services/fileStorage';
import { formatDateFR } from '../../utils/calculations';
import { SafeImage } from '../ui/SafeImage';
import { SegmentedTabs } from '../ui/PremiumCard';

interface BeforeAfterSliderProps {
  photos: ProjectMediaItem[];
  parts: ConstructionPart[];
}

function useResolvedUrl(prototypeFileId?: string, previewUrl?: string): string | undefined {
  const [url, setUrl] = useState<string | undefined>(previewUrl);

  useEffect(() => {
    let active = true;
    fileStorageService.getPreviewUrl(prototypeFileId, previewUrl).then((resolved) => {
      if (active) setUrl(resolved);
    });
    return () => {
      active = false;
    };
  }, [prototypeFileId, previewUrl]);

  return url;
}

export const BeforeAfterSlider: React.FC<BeforeAfterSliderProps> = ({ photos, parts }) => {
  const sortedAsc = React.useMemo(
    () =>
      [...photos]
        .filter((m) => m.mediaType === 'photo')
        .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)),
    [photos]
  );

  const [partFilter, setPartFilter] = useState<string>('all');
  const scopedPhotos = React.useMemo(
    () =>
      partFilter === 'all'
        ? sortedAsc
        : sortedAsc.filter((p) => p.partId === partFilter),
    [sortedAsc, partFilter]
  );

  const [beforeId, setBeforeId] = useState<string>(() => scopedPhotos[0]?.id || '');
  const [afterId, setAfterId] = useState<string>(
    () => scopedPhotos[scopedPhotos.length - 1]?.id || ''
  );
  const [splitPercent, setSplitPercent] = useState<number>(52);
  const [viewMode, setViewMode] = useState<'slider' | 'side_by_side'>('slider');

  useEffect(() => {
    if (scopedPhotos.length === 0) {
      setBeforeId('');
      setAfterId('');
      return;
    }
    if (!scopedPhotos.some((p) => p.id === beforeId)) {
      setBeforeId(scopedPhotos[0].id);
    }
    if (!scopedPhotos.some((p) => p.id === afterId)) {
      setAfterId(scopedPhotos[scopedPhotos.length - 1].id);
    }
  }, [scopedPhotos, beforeId, afterId]);

  const beforePhoto = scopedPhotos.find((p) => p.id === beforeId) ?? scopedPhotos[0];
  const afterPhoto =
    scopedPhotos.find((p) => p.id === afterId) ?? scopedPhotos[scopedPhotos.length - 1];

  const beforeUrl = useResolvedUrl(beforePhoto?.prototypeFileId, beforePhoto?.previewUrl);
  const afterUrl = useResolvedUrl(afterPhoto?.prototypeFileId, afterPhoto?.previewUrl);

  if (sortedAsc.length < 2) {
    return (
      <div className="bg-white border border-slate-200/90 rounded-2xl p-6 text-center space-y-2">
        <p className="text-sm font-display font-bold text-[#14243A]">
          Comparaison Avant / Après
        </p>
        <p className="text-xs text-slate-500">
          Importez au moins 2 photos à des dates ou étapes différentes sur ce chantier pour activer le comparateur interactif Avant / Après.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h4 className="text-base font-display font-bold text-[#14243A]">
            Comparaison Avant / Après — Évolution du chantier
          </h4>
          <p className="text-xs text-slate-500">
            Comparez deux étapes visuelles d’un même chantier ou d’une même partie.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrer la comparaison par partie"
            value={partFilter}
            onChange={(e) => setPartFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-xl bg-white text-[#14243A] font-medium"
          >
            <option value="all">Toutes les parties</option>
            {parts.map((pt) => (
              <option key={pt.id} value={pt.id}>
                {pt.name}
              </option>
            ))}
          </select>

          <SegmentedTabs
            layoutId="before-after-mode"
            options={[
              { id: 'slider', label: 'Curseur' },
              { id: 'side_by_side', label: 'Côte à côte' },
            ]}
            value={viewMode}
            onChange={(v) => setViewMode(v as 'slider' | 'side_by_side')}
          />
        </div>
      </div>

      {scopedPhotos.length < 2 ? (
        <p className="text-xs text-slate-500 py-4 text-center">
          Cette partie contient moins de 2 photos. Sélectionnez « Toutes les parties » ou importez une photo supplémentaire.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Photo Avant (État initial / antérieur)
              </label>
              <select
                aria-label="Sélectionner la photo Avant"
                value={beforePhoto?.id || ''}
                onChange={(e) => setBeforeId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-xl bg-white"
              >
                {scopedPhotos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {formatDateFR(p.capturedAt)} — {p.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Photo Après (État récent / avancé)
              </label>
              <select
                aria-label="Sélectionner la photo Après"
                value={afterPhoto?.id || ''}
                onChange={(e) => setAfterId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-xl bg-white"
              >
                {scopedPhotos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {formatDateFR(p.capturedAt)} — {p.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {viewMode === 'slider' && beforePhoto && afterPhoto ? (
            <div className="space-y-3">
              <div className="relative w-full h-72 sm:h-96 rounded-2xl overflow-hidden bg-[#14243A] border border-slate-200 select-none">
                <SafeImage
                  src={afterUrl}
                  alt={`Après : ${afterPhoto.title}`}
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div
                  className="absolute inset-0 overflow-hidden"
                  style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
                >
                  <SafeImage
                    src={beforeUrl}
                    alt={`Avant : ${beforePhoto.title}`}
                    className="w-full h-full object-cover"
                  />
                </div>
                {/* Ligne de séparation */}
                <div
                  className="absolute inset-y-0 w-0.5 bg-white shadow-md pointer-events-none"
                  style={{ left: `${splitPercent}%` }}
                >
                  <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[#FF8A24] text-[#14243A] border-2 border-white flex items-center justify-center text-xs font-extrabold shadow-lg">
                    ↔
                  </div>
                </div>
                {/* Repères bas Navy contrasté */}
                <div className="absolute bottom-3 left-3 px-3 py-1.5 rounded-lg bg-[#14243A]/90 backdrop-blur-xs text-white text-[11px] font-semibold border border-white/15">
                  Avant · {formatDateFR(beforePhoto.capturedAt)}
                </div>
                <div className="absolute bottom-3 right-3 px-3 py-1.5 rounded-lg bg-[#14243A]/90 backdrop-blur-xs text-[#FFB15C] text-[11px] font-semibold border border-[#FF8A24]/35">
                  Après · {formatDateFR(afterPhoto.capturedAt)}
                </div>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-[11px] font-semibold text-[#14243A] shrink-0">
                  Avant
                </span>
                <input
                  type="range"
                  aria-label="Curseur comparaison Avant Après"
                  min={5}
                  max={95}
                  value={splitPercent}
                  onChange={(e) => setSplitPercent(Number(e.target.value))}
                  className="w-full accent-[#FF8A24] cursor-ew-resize"
                />
                <span className="text-[11px] font-semibold text-[#C25400] shrink-0">
                  Après
                </span>
              </div>
            </div>
          ) : (
            beforePhoto &&
            afterPhoto && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-slate-200 rounded-2xl overflow-hidden bg-slate-50">
                  <div className="h-60 bg-slate-200">
                    <SafeImage
                      src={beforeUrl}
                      alt={beforePhoto.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-3.5 space-y-1">
                    <p className="text-[11px] font-semibold text-slate-500">
                      Avant · {formatDateFR(beforePhoto.capturedAt)}
                    </p>
                    <p className="text-sm font-bold text-[#14243A]">{beforePhoto.title}</p>
                    <p className="text-xs text-slate-600">{beforePhoto.description}</p>
                  </div>
                </div>
                <div className="border border-[#FF8A24]/35 rounded-2xl overflow-hidden bg-[#FF8A24]/[0.04]">
                  <div className="h-60 bg-slate-200">
                    <SafeImage
                      src={afterUrl}
                      alt={afterPhoto.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-3.5 space-y-1">
                    <p className="text-[11px] font-bold text-[#C25400]">
                      Après · {formatDateFR(afterPhoto.capturedAt)}
                    </p>
                    <p className="text-sm font-bold text-[#14243A]">{afterPhoto.title}</p>
                    <p className="text-xs text-slate-600">{afterPhoto.description}</p>
                  </div>
                </div>
              </div>
            )
          )}
        </>
      )}
    </div>
  );
};
