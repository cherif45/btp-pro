import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ClipboardPlus,
  ShoppingCart,
} from 'lucide-react';
import type {
  BtpAppState,
  MaterialCatalogItem,
  PartMaterialRequirement,
  PurchaseOrder,
} from '../../types/btp';
import {
  calculateWorkMaterials,
  DEFAULT_CALCULATOR_HYPOTHESES,
  type CalculatorWorkType,
} from '../../utils/materialsCalculator';
import { formatXOF } from '../../utils/calculations';
import {
  addDaysIso,
  mergePartMaterialRequirement,
  todayIsoDate,
} from '../../utils/interconnections';
import { createId, filterByOrganization } from '../../services/repository';
import { ConfirmDialog } from '../ui/Modal';

interface MaterialsCalculatorPanelProps {
  state: BtpAppState;
  organizationId: string;
  currentUserName: string;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
}

const WORK_TYPES: CalculatorWorkType[] = [
  'Fondations',
  'Béton',
  'Poteaux',
  'Poutres',
  'Dalles',
  'Murs',
  'Cloisons',
  'Enduits',
  'Carrelage',
  'Peinture',
  'Toiture',
  'Plomberie',
  'Électricité',
];

export const MaterialsCalculatorPanel: React.FC<MaterialsCalculatorPanelProps> = ({
  state,
  organizationId,
  currentUserName,
  onUpdateState,
}) => {
  const orgProjects = useMemo(
    () => filterByOrganization(state.projects, organizationId),
    [state.projects, organizationId]
  );
  const orgParts = useMemo(
    () => filterByOrganization(state.parts, organizationId),
    [state.parts, organizationId]
  );
  const orgMaterials = useMemo(
    () => filterByOrganization(state.materialsCatalog, organizationId),
    [state.materialsCatalog, organizationId]
  );
  const orgReqs = useMemo(
    () => filterByOrganization(state.requirements, organizationId),
    [state.requirements, organizationId]
  );
  const orgMovements = useMemo(
    () => filterByOrganization(state.stockMovements, organizationId),
    [state.stockMovements, organizationId]
  );
  const orgDepots = useMemo(
    () => filterByOrganization(state.depots, organizationId),
    [state.depots, organizationId]
  );
  const orgSuppliers = useMemo(
    () => filterByOrganization(state.suppliers, organizationId),
    [state.suppliers, organizationId]
  );

  const [workType, setWorkType] = useState<CalculatorWorkType>('Dalles');
  const [lengthM, setLengthM] = useState('12');
  const [widthM, setWidthM] = useState('10');
  const [heightOrThicknessM, setHeightOrThicknessM] = useState('0.20');
  const [count, setCount] = useState('1');
  const [wasteMarginPercent, setWasteMarginPercent] = useState(
    String(DEFAULT_CALCULATOR_HYPOTHESES.wasteMarginPercent)
  );
  const [cementBagsPerM3, setCementBagsPerM3] = useState(
    String(DEFAULT_CALCULATOR_HYPOTHESES.cementBagsPerM3Concrete)
  );
  const [steelKgPerM3, setSteelKgPerM3] = useState(
    String(DEFAULT_CALCULATOR_HYPOTHESES.steelKgPerM3Concrete)
  );
  const [blocksPerSqm, setBlocksPerSqm] = useState(
    String(DEFAULT_CALCULATOR_HYPOTHESES.blocksPerSqm)
  );
  const [paintCoverage, setPaintCoverage] = useState(
    String(DEFAULT_CALCULATOR_HYPOTHESES.paintCoverageSqmPerLitre)
  );
  const [paintCoats, setPaintCoats] = useState(
    String(DEFAULT_CALCULATOR_HYPOTHESES.paintCoats)
  );

  const [customUnitPrices, setCustomUnitPrices] = useState<Record<string, number>>({});
  const [targetProjectId, setTargetProjectId] = useState<string>(orgProjects[0]?.id || '');
  const [targetPartId, setTargetPartId] = useState<string>(
    orgParts.find((pt) => pt.projectId === (orgProjects[0]?.id || ''))?.id || ''
  );
  const [targetSupplierId, setTargetSupplierId] = useState<string>(orgSuppliers[0]?.id || '');

  const [confirmMode, setConfirmMode] = useState<'requirements' | 'draft_order' | null>(
    null
  );
  const [feedbackMsg, setFeedbackMsg] = useState('');

  const effectiveProjectId = orgProjects.some((p) => p.id === targetProjectId)
    ? targetProjectId
    : orgProjects[0]?.id || '';
  const effectivePartId = orgParts.some(
    (pt) => pt.id === targetPartId && pt.projectId === effectiveProjectId
  )
    ? targetPartId
    : orgParts.find((pt) => pt.projectId === effectiveProjectId)?.id || '';
  const effectiveSupplierId = orgSuppliers.some((s) => s.id === targetSupplierId)
    ? targetSupplierId
    : orgSuppliers[0]?.id || '';

  const result = useMemo(
    () =>
      calculateWorkMaterials(
        {
          workType,
          lengthM: Number(lengthM) || 0,
          widthM: Number(widthM) || 0,
          heightOrThicknessM: Number(heightOrThicknessM) || 0,
          count: Number(count) || 1,
          wasteMarginPercent: Number(wasteMarginPercent) || 0,
          cementBagsPerM3Concrete: Number(cementBagsPerM3) || 7,
          steelKgPerM3Concrete: Number(steelKgPerM3) || 85,
          blocksPerSqm: Number(blocksPerSqm) || 12.5,
          mortarVolumePerSqmWall: DEFAULT_CALCULATOR_HYPOTHESES.mortarVolumePerSqmWall,
          paintCoverageSqmPerLitre: Number(paintCoverage) || 9,
          paintCoats: Number(paintCoats) || 2,
        },
        orgMaterials,
        orgReqs,
        orgMovements,
        customUnitPrices
      ),
    [
      workType,
      lengthM,
      widthM,
      heightOrThicknessM,
      count,
      wasteMarginPercent,
      cementBagsPerM3,
      steelKgPerM3,
      blocksPerSqm,
      paintCoverage,
      paintCoats,
      orgMaterials,
      orgReqs,
      orgMovements,
      customUnitPrices,
    ]
  );

  const handleConfirmAction = () => {
    if (!effectiveProjectId) {
      setConfirmMode(null);
      return;
    }

    if (confirmMode === 'requirements') {
      const depotId = orgDepots[0]?.id || 'dep-default';
      onUpdateState((prev) => {
        const addedCatalog: MaterialCatalogItem[] = [];
        let nextReqs: PartMaterialRequirement[] = [...prev.requirements];
        let countLines = 0;

        for (const line of result.lines) {
          if (line.withWasteQty <= 0) continue;
          let matId = line.matchedCatalogId;
          if (!matId) {
            matId = createId('mat');
            addedCatalog.push({
              id: matId,
              organizationId,
              name: line.materialName,
              category: 'Autres',
              unit: line.unit,
              description: `Créé depuis le calculateur (${result.workType})`,
              estimatedUnitPrice: line.unitPriceXOF,
              minStockThreshold: Math.max(5, Math.round(line.withWasteQty * 0.15)),
              isCustom: true,
            });
          }
          countLines += 1;
          nextReqs = mergePartMaterialRequirement(nextReqs, {
            id: createId('req'),
            organizationId,
            projectId: effectiveProjectId,
            partId: effectivePartId,
            materialId: matId,
            depotId,
            plannedQty: Math.ceil(line.withWasteQty),
            orderedQty: 0,
            receivedQty: 0,
            usedQty: 0,
            lostQty: 0,
            estimatedUnitPrice: line.unitPriceXOF,
            actualTotalCost: 0,
          });
        }

        return {
          ...prev,
          materialsCatalog: [...prev.materialsCatalog, ...addedCatalog],
          requirements: nextReqs,
          auditLogs: [
            {
              id: createId('aud'),
              organizationId,
              actorName: currentUserName,
              action: 'CALCULATEUR_AJOUT_BESOINS',
              entity: 'PartMaterialRequirement',
              details: `${countLines} ligne(s) fusionnées (${result.workType}) avec confirmation utilisateur.`,
              timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
            },
            ...prev.auditLogs,
          ],
        };
      });
      setFeedbackMsg('Besoins enregistrés et cumulés dans « Besoins par partie » (aucune dépense créée automatiquement).');
    } else if (confirmMode === 'draft_order') {
      const linesToBuy = result.lines.filter((l) => l.remainingToBuyQty > 0);
      if (linesToBuy.length > 0) {
        const items = linesToBuy.map((l) => ({
          materialId: l.matchedCatalogId || createId('mat'),
          materialName: l.materialName,
          unit: l.unit,
          quantity: Math.ceil(l.remainingToBuyQty),
          deliveredQty: 0,
          unitPrice: l.unitPriceXOF,
        }));
        const totalAmount = items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
        const today = todayIsoDate();
        const expected = addDaysIso(today, 5);

        const draftOrder: PurchaseOrder = {
          id: createId('po'),
          organizationId,
          projectId: effectiveProjectId,
          partId: effectivePartId,
          supplierId: effectiveSupplierId,
          reference: `BR-CALC-${Math.floor(100 + Math.random() * 899)}`,
          date: today,
          expectedDeliveryDate: expected,
          status: 'brouillon',
          items,
          totalAmount,
        };

        onUpdateState((prev) => ({
          ...prev,
          purchaseOrders: [draftOrder, ...prev.purchaseOrders],
          auditLogs: [
            {
              id: createId('aud'),
              organizationId,
              actorName: currentUserName,
              action: 'BROUILLON_COMMANDE_CALCULATEUR',
              entity: 'PurchaseOrder',
              details: `Brouillon ${draftOrder.reference} créé (${formatXOF(totalAmount)}) à valider dans Fournisseurs.`,
              timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
            },
            ...prev.auditLogs,
          ],
        }));
        setFeedbackMsg(
          `Brouillon de commande ${draftOrder.reference} créé dans « Fournisseurs & Commandes » (${formatXOF(totalAmount)}).`
        );
      }
    }

    setConfirmMode(null);
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-5 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-[#14243A] text-[#FFB15C] border border-[#203B59] rounded-xl shrink-0">
              <Calculator className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-display font-bold text-[#14243A]">
                Calculateur intelligent de matériaux BTP
              </h3>
              <p className="text-xs text-slate-500">
                13 types d’ouvrages · Formules transparentes · Comparaison en direct avec vos stocks catalogue
              </p>
            </div>
          </div>

          <div className="text-right tabular-nums">
            <span className="text-[11px] text-slate-500 block">{result.baseVolumeOrAreaLabel}</span>
            <span className="text-lg font-bold font-mono text-[#14243A]">
              {result.baseQuantity} {result.baseUnit}
            </span>
          </div>
        </div>

        {/* Paramètres principaux */}
        <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Type de travaux
            </label>
            <select
              value={workType}
              onChange={(e) => {
                const next = e.target.value as CalculatorWorkType;
                setWorkType(next);
                if (next === 'Murs' || next === 'Cloisons' || next === 'Peinture' || next === 'Enduits') {
                  setHeightOrThicknessM('3.0');
                } else if (next === 'Dalles') {
                  setHeightOrThicknessM('0.20');
                }
              }}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white font-medium"
            >
              {WORK_TYPES.map((wt) => (
                <option key={wt} value={wt}>
                  {wt}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Longueur (m)
            </label>
            <input
              type="number"
              min={0}
              step="0.1"
              value={lengthM}
              onChange={(e) => setLengthM(e.target.value)}
              className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {workType === 'Plomberie' || workType === 'Électricité'
                ? 'Nb points'
                : 'Largeur / Ép. (m)'}
            </label>
            <input
              type="number"
              min={0}
              step="0.05"
              value={widthM}
              onChange={(e) => setWidthM(e.target.value)}
              className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Hauteur / Ép. (m)
            </label>
            <input
              type="number"
              min={0}
              step="0.01"
              value={heightOrThicknessM}
              onChange={(e) => setHeightOrThicknessM(e.target.value)}
              className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nb / Pertes (%)
            </label>
            <div className="flex gap-1.5">
              <input
                type="number"
                min={1}
                value={count}
                onChange={(e) => setCount(e.target.value)}
                className="w-1/2 px-2 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                title="Nombre d'éléments"
              />
              <input
                type="number"
                min={0}
                max={40}
                value={wasteMarginPercent}
                onChange={(e) => setWasteMarginPercent(e.target.value)}
                className="w-1/2 px-2 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                title="Marge de perte %"
              />
            </div>
          </div>
        </div>

        {/* Hypothèses techniques éditables */}
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
          <p className="text-xs font-semibold text-slate-800 mb-2">
            Hypothèses de dosage & rendement (visibles et modifiables)
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div>
              <label className="text-slate-600 block mb-1">Sacs ciment / m³</label>
              <input
                type="number"
                min={1}
                step="0.5"
                value={cementBagsPerM3}
                onChange={(e) => setCementBagsPerM3(e.target.value)}
                className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
              />
            </div>
            <div>
              <label className="text-slate-600 block mb-1">Acier (kg / m³)</label>
              <input
                type="number"
                min={10}
                value={steelKgPerM3}
                onChange={(e) => setSteelKgPerM3(e.target.value)}
                className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
              />
            </div>
            <div>
              <label className="text-slate-600 block mb-1">Parpaings / m²</label>
              <input
                type="number"
                min={5}
                step="0.5"
                value={blocksPerSqm}
                onChange={(e) => setBlocksPerSqm(e.target.value)}
                className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
              />
            </div>
            <div>
              <label className="text-slate-600 block mb-1">Peinture (m²/L)</label>
              <input
                type="number"
                min={2}
                value={paintCoverage}
                onChange={(e) => setPaintCoverage(e.target.value)}
                className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
              />
            </div>
            <div>
              <label className="text-slate-600 block mb-1">Couches peinture</label>
              <input
                type="number"
                min={1}
                max={4}
                value={paintCoats}
                onChange={(e) => setPaintCoats(e.target.value)}
                className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono"
              />
            </div>
          </div>
        </div>

        {result.missingParameters.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5 text-xs text-amber-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Paramètre(s) manquant(s) pour cet ouvrage :{' '}
              <strong>{result.missingParameters.join(', ')}</strong>.
            </span>
          </div>
        )}

        {/* Résultats détaillés & prix modifiables */}
        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#14243A]/[0.04] border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                <th className="py-2.5 px-3">Matériau & Formule</th>
                <th className="py-2.5 px-2 text-right">Théorique</th>
                <th className="py-2.5 px-2 text-right">Avec pertes ({wasteMarginPercent}%)</th>
                <th className="py-2.5 px-2 text-right">Stock dispo</th>
                <th className="py-2.5 px-2 text-right">Reste à acheter</th>
                <th className="py-2.5 px-2 text-right">PU FCFA (éditable)</th>
                <th className="py-2.5 px-3 text-right">Coût estimé</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {result.lines.map((line) => (
                <tr key={line.key} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-3">
                    <p className="font-semibold text-slate-900">{line.materialName}</p>
                    <p className="text-[11px] text-slate-500">{line.formulaDescription}</p>
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono">
                    {line.theoreticalQty} {line.unit}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono font-semibold text-slate-900">
                    {line.withWasteQty} {line.unit}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono text-emerald-700">
                    {line.availableStock} {line.unit}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono font-bold text-orange-700">
                    {line.remainingToBuyQty} {line.unit}
                  </td>
                  <td className="py-2.5 px-2 text-right">
                    <input
                      type="number"
                      min={0}
                      aria-label={`Prix unitaire ${line.materialName}`}
                      value={line.unitPriceXOF}
                      onChange={(e) =>
                        setCustomUnitPrices((prev) => ({
                          ...prev,
                          [line.key]: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-24 px-2 py-1 text-right font-mono border border-slate-300 rounded bg-white"
                    />
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900">
                    {formatXOF(line.estimatedCostXOF)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50 border-t border-slate-200 font-bold text-xs">
                <td colSpan={6} className="py-2.5 px-3 text-right text-slate-700">
                  Total indicatif restant à acheter :
                </td>
                <td className="py-2.5 px-3 text-right font-mono text-sm text-orange-700">
                  {formatXOF(result.totalEstimatedCostXOF)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Liaison Chantier & Actions confirmées */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="Projet cible"
              value={effectiveProjectId}
              onChange={(e) => {
                const pid = e.target.value;
                setTargetProjectId(pid);
                setTargetPartId(orgParts.find((pt) => pt.projectId === pid)?.id || '');
              }}
              className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
            >
              {orgProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Partie cible"
              value={effectivePartId}
              onChange={(e) => setTargetPartId(e.target.value)}
              className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
            >
              {orgParts
                .filter((pt) => pt.projectId === effectiveProjectId)
                .map((pt) => (
                  <option key={pt.id} value={pt.id}>
                    {pt.name}
                  </option>
                ))}
            </select>
            <select
              aria-label="Fournisseur pour brouillon commande"
              value={effectiveSupplierId}
              onChange={(e) => setTargetSupplierId(e.target.value)}
              className="px-2.5 py-2 border border-slate-300 rounded-lg bg-white"
            >
              {orgSuppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmMode('requirements')}
              disabled={!effectiveProjectId || result.lines.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <ClipboardPlus className="w-3.5 h-3.5" />
              Ajouter aux besoins du chantier
            </button>
            <button
              type="button"
              onClick={() => setConfirmMode('draft_order')}
              disabled={!effectiveProjectId || result.totalEstimatedCostXOF <= 0}
              className="btp-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs rounded-xl disabled:opacity-50 whitespace-nowrap"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              Proposer commande (brouillon)
            </button>
          </div>
        </div>

        {feedbackMsg && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5 text-xs font-medium text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {feedbackMsg}
          </div>
        )}

        <p className="text-[11px] text-slate-500 border-t border-slate-100 pt-3">
          <strong>Avertissement technique :</strong> {result.engineeringDisclaimer}
        </p>
      </div>

      <ConfirmDialog
        open={Boolean(confirmMode)}
        onClose={() => setConfirmMode(null)}
        onConfirm={handleConfirmAction}
        title={
          confirmMode === 'draft_order'
            ? 'Créer un brouillon de commande fournisseur ?'
            : 'Ajouter ces quantités aux besoins du chantier ?'
        }
        message={
          confirmMode === 'draft_order'
            ? `Un bon de commande au statut « Brouillon » (${formatXOF(result.totalEstimatedCostXOF)}) sera créé pour les quantités manquantes. Aucune dépense n'est validée sans votre approbation.`
            : `Les quantités calculées avec pertes seront ajoutées dans « Besoins par partie » sans modifier les stocks réels ni la trésorerie.`
        }
        confirmLabel={confirmMode === 'draft_order' ? 'Créer le brouillon' : 'Ajouter les besoins'}
      />
    </div>
  );
};
