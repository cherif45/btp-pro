import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowLeftRight,
  Building,
  Plus,
  Search,
} from 'lucide-react';
import type {
  BtpAppState,
  MaterialCatalogItem,
  MaterialCategory,
  StockMovementType,
} from '../types/btp';
import { MATERIAL_CATEGORIES } from '../config/btpConstants';
import { createId, filterByOrganization } from '../services/repository';
import {
  calculateMaterialSummary,
  formatDateFR,
  formatXOF,
} from '../utils/calculations';
import { todayIsoDate } from '../utils/interconnections';
import { Modal } from '../components/ui/Modal';
import { EmptyState, Pagination } from '../components/ui/EmptyState';
import { StatusLabel } from '../components/ui/StatusBadge';
import { MaterialsCalculatorPanel } from '../components/materials/MaterialsCalculatorPanel';
import { ChartCard, SegmentedTabs } from '../components/ui/PremiumCard';
import { ChartTooltip } from '../components/ui/ChartTooltip';

interface MaterialsPageProps {
  state: BtpAppState;
  organizationId: string;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
  currentUserName: string;
}

const MOVEMENT_LABELS: Record<StockMovementType, string> = {
  entree: 'Entrée (Réception)',
  sortie: 'Sortie magasin',
  utilisation: 'Utilisation chantier',
  retour: 'Retour en stock',
  perte: 'Perte / Casse',
  transfert: 'Transfert entre dépôts',
  correction: 'Correction inventaire',
};

const CAT_COLORS = [
  '#14243A',
  '#FF8A24',
  '#203B59',
  '#FFB15C',
  '#7892AA',
  '#C95A00',
];

export const MaterialsPage: React.FC<MaterialsPageProps> = ({
  state,
  organizationId,
  onUpdateState,
  currentUserName,
}) => {
  const [subTab, setSubTab] = useState<'stock' | 'movements' | 'requirements' | 'depots' | 'calculator'>('stock');
  const [search, setSearch] = useState('');
  const [selectedDepotId, setSelectedDepotId] = useState<string>('all');
  const [page, setPage] = useState(1);

  const [showMaterialModal, setShowMaterialModal] = useState(false);
  const [showMovementModal, setShowMovementModal] = useState(false);
  const [showDepotModal, setShowDepotModal] = useState(false);

  const orgMaterials = useMemo(
    () => filterByOrganization(state.materialsCatalog, organizationId),
    [state.materialsCatalog, organizationId]
  );
  const orgDepots = useMemo(
    () => filterByOrganization(state.depots, organizationId),
    [state.depots, organizationId]
  );
  const orgProjects = useMemo(
    () => filterByOrganization(state.projects, organizationId),
    [state.projects, organizationId]
  );
  const orgParts = useMemo(
    () => filterByOrganization(state.parts, organizationId),
    [state.parts, organizationId]
  );
  const orgReqs = useMemo(
    () => filterByOrganization(state.requirements, organizationId),
    [state.requirements, organizationId]
  );
  const orgMovements = useMemo(
    () => filterByOrganization(state.stockMovements, organizationId),
    [state.stockMovements, organizationId]
  );

  // Forms
  const [matForm, setMatForm] = useState({
    name: '',
    category: 'Ciment' as MaterialCategory,
    unit: 'sacs',
    description: '',
    estimatedUnitPrice: '4200',
    minStockThreshold: '20',
  });

  const [mvForm, setMvForm] = useState(() => ({
    materialId: '',
    type: 'entree' as StockMovementType,
    quantity: '25',
    depotId: '',
    targetDepotId: '',
    projectId: '',
    partId: '',
    reason: '',
    reference: '',
    date: todayIsoDate(),
  }));
  const [mvError, setMvError] = useState('');

  const [depotForm, setDepotForm] = useState({
    name: '',
    location: '',
    managerName: currentUserName,
  });

  const stockRows = useMemo(() => {
    const depotFilter = selectedDepotId === 'all' ? undefined : selectedDepotId;
    return orgMaterials
      .filter((m) =>
        `${m.name} ${m.category}`.toLowerCase().includes(search.toLowerCase())
      )
      .map((mat) => ({
        material: mat,
        summary: calculateMaterialSummary(mat, orgReqs, orgMovements, depotFilter),
      }));
  }, [orgMaterials, orgReqs, orgMovements, selectedDepotId, search]);

  const lowStockItems = useMemo(
    () => stockRows.filter((r) => r.summary.isLowStock),
    [stockRows]
  );

  const stockChartData = useMemo(
    () =>
      stockRows.slice(0, 8).map(({ material, summary }) => ({
        nom: material.name.length > 14 ? `${material.name.slice(0, 13)}…` : material.name,
        fullName: `${material.name} (${material.unit})`,
        disponible: summary.availableStock,
        seuil: material.minStockThreshold,
        prevu: summary.plannedQty,
      })),
    [stockRows]
  );

  const stockValueByCategoryData = useMemo(() => {
    const map = new Map<string, number>();
    for (const { material, summary } of stockRows) {
      const val = Math.max(0, summary.availableStock) * material.estimatedUnitPrice;
      if (val > 0) {
        map.set(material.category, (map.get(material.category) ?? 0) + val);
      }
    }
    return Array.from(map.entries())
      .map(([name, value], idx) => ({
        name,
        value,
        color: CAT_COLORS[idx % CAT_COLORS.length],
      }))
      .sort((a, b) => b.value - a.value);
  }, [stockRows]);

  const totalStockValue = useMemo(
    () => stockValueByCategoryData.reduce((s, d) => s + d.value, 0),
    [stockValueByCategoryData]
  );

  const sortedMovements = useMemo(
    () =>
      [...orgMovements]
        .filter((mv) => {
          if (selectedDepotId !== 'all' && mv.depotId !== selectedDepotId && mv.targetDepotId !== selectedDepotId) {
            return false;
          }
          const mat = orgMaterials.find((m) => m.id === mv.materialId);
          return `${mat?.name || ''} ${mv.reference} ${mv.reason}`
            .toLowerCase()
            .includes(search.toLowerCase());
        })
        .sort((a, b) => b.date.localeCompare(a.date)),
    [orgMovements, orgMaterials, selectedDepotId, search]
  );

  const pageSize = 8;
  const pagedMovements = sortedMovements.slice((page - 1) * pageSize, page * pageSize);

  const handleCreateMaterial = (e: React.FormEvent) => {
    e.preventDefault();
    if (!matForm.name.trim()) return;
    const item: MaterialCatalogItem = {
      id: createId('mat'),
      organizationId,
      name: matForm.name.trim(),
      category: matForm.category,
      unit: matForm.unit.trim() || 'unités',
      description: matForm.description.trim(),
      estimatedUnitPrice: Math.max(0, Number(matForm.estimatedUnitPrice) || 0),
      minStockThreshold: Math.max(0, Number(matForm.minStockThreshold) || 0),
      isCustom: true,
    };
    onUpdateState((prev) => ({
      ...prev,
      materialsCatalog: [...prev.materialsCatalog, item],
    }));
    setMatForm({
      name: '',
      category: 'Ciment',
      unit: 'sacs',
      description: '',
      estimatedUnitPrice: '4200',
      minStockThreshold: '20',
    });
    setShowMaterialModal(false);
  };

  const openMovementModal = (presetMaterialId?: string) => {
    setMvError('');
    const defaultProj = orgProjects[0]?.id || '';
    const defaultPart = orgParts.find((p) => p.projectId === defaultProj)?.id || '';
    setMvForm({
      materialId: presetMaterialId || orgMaterials[0]?.id || '',
      type: 'entree',
      quantity: '20',
      depotId: orgDepots[0]?.id || '',
      targetDepotId: orgDepots[1]?.id || orgDepots[0]?.id || '',
      projectId: defaultProj,
      partId: defaultPart,
      reason: '',
      reference: `MV-${Math.floor(100 + Math.random() * 899)}`,
      date: new Date().toISOString().slice(0, 10),
    });
    setShowMovementModal(true);
  };

  const handleRecordMovement = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(mvForm.quantity);
    if (!mvForm.materialId || !mvForm.depotId || !Number.isFinite(qty) || qty === 0) {
      setMvError('Veuillez sélectionner un matériau, un dépôt et une quantité valide.');
      return;
    }
    if (mvForm.type !== 'correction' && qty < 0) {
      setMvError('La quantité doit être positive.');
      return;
    }
    if (mvForm.type === 'transfert' && mvForm.depotId === mvForm.targetDepotId) {
      setMvError('Le dépôt de destination doit être différent du dépôt source.');
      return;
    }

    const mat = orgMaterials.find((m) => m.id === mvForm.materialId);
    if (
      mat &&
      (mvForm.type === 'sortie' ||
        mvForm.type === 'utilisation' ||
        mvForm.type === 'perte' ||
        mvForm.type === 'transfert')
    ) {
      const currentSummary = calculateMaterialSummary(
        mat,
        orgReqs,
        orgMovements,
        mvForm.depotId
      );
      if (qty > currentSummary.availableStock) {
        setMvError(
          `Stock insuffisant dans ce dépôt (disponible : ${currentSummary.availableStock} ${mat.unit}).`
        );
        return;
      }
    }

    onUpdateState((prev) => {
      const newMovement = {
        id: createId('mv'),
        organizationId,
        projectId: mvForm.projectId,
        partId: mvForm.partId || undefined,
        depotId: mvForm.depotId,
        targetDepotId: mvForm.type === 'transfert' ? mvForm.targetDepotId : undefined,
        materialId: mvForm.materialId,
        type: mvForm.type,
        quantity: qty,
        date: mvForm.date,
        userName: currentUserName,
        reason: mvForm.reason.trim() || MOVEMENT_LABELS[mvForm.type],
        reference: mvForm.reference.trim() || `MV-${Date.now().toString().slice(-4)}`,
      };

      const updatedReqs = prev.requirements.map((r) => {
        if (
          r.materialId === mvForm.materialId &&
          r.partId === mvForm.partId &&
          r.depotId === mvForm.depotId
        ) {
          if (mvForm.type === 'entree') return { ...r, receivedQty: r.receivedQty + qty };
          if (mvForm.type === 'utilisation' || mvForm.type === 'sortie') {
            return { ...r, usedQty: r.usedQty + qty };
          }
          if (mvForm.type === 'retour') {
            return { ...r, usedQty: Math.max(0, r.usedQty - qty) };
          }
          if (mvForm.type === 'perte') return { ...r, lostQty: r.lostQty + qty };
        }
        return r;
      });

      return {
        ...prev,
        stockMovements: [newMovement, ...prev.stockMovements],
        requirements: updatedReqs,
      };
    });

    setShowMovementModal(false);
  };

  const handleCreateDepot = (e: React.FormEvent) => {
    e.preventDefault();
    if (!depotForm.name.trim()) return;
    onUpdateState((prev) => ({
      ...prev,
      depots: [
        ...prev.depots,
        {
          id: createId('dep'),
          organizationId,
          name: depotForm.name.trim(),
          location: depotForm.location.trim() || 'Dakar',
          managerName: depotForm.managerName.trim() || currentUserName,
        },
      ],
    }));
    setDepotForm({ name: '', location: '', managerName: currentUserName });
    setShowDepotModal(false);
  };

  return (
    <div className="space-y-6">
      {/* Alerte Stock Faible */}
      {lowStockItems.length > 0 && (
        <div className="bg-[#FF8A24]/14 border border-[#FF8A24]/45 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#C25400] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-display font-bold text-[#14243A]">
                {lowStockItems.length} matériau{lowStockItems.length > 1 ? 'x' : ''} sous le seuil d’alerte
              </p>
              <p className="text-xs text-[#203B59] mt-0.5">
                {lowStockItems
                  .map((i) => `${i.material.name} (${i.summary.availableStock} ${i.material.unit})`)
                  .join(' · ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openMovementModal(lowStockItems[0].material.id)}
            className="px-3.5 py-2 text-xs btp-btn-primary rounded-xl shrink-0 whitespace-nowrap"
          >
            Enregistrer une entrée
          </button>
        </div>
      )}

      {/* Barre d'outils */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
        <SegmentedTabs
          layoutId="materials-subtab"
          value={subTab}
          onChange={(t) => {
            setSubTab(t);
            setPage(1);
          }}
          options={[
            { id: 'stock', label: 'Catalogue & Stocks' },
            { id: 'movements', label: 'Mouvements' },
            { id: 'requirements', label: 'Besoins par partie' },
            { id: 'calculator', label: 'Calculateur intelligent' },
            { id: 'depots', label: 'Dépôts & Magasins' },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[200px]">
            <Search className="w-4 h-4 text-[#7892AA] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              placeholder="Rechercher un matériau..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-xl bg-[#F5F7FA] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FF8A24]"
            />
          </div>

          <select
            aria-label="Filtrer par dépôt"
            value={selectedDepotId}
            onChange={(e) => setSelectedDepotId(e.target.value)}
            className="px-3 py-1.5 text-sm border border-slate-300 rounded-xl bg-white text-[#14243A]"
          >
            <option value="all">Tous les dépôts ({orgDepots.length})</option>
            {orgDepots.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowMaterialModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#14243A] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Matériau
          </button>

          <button
            type="button"
            onClick={() => openMovementModal()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs btp-btn-primary rounded-xl whitespace-nowrap"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            Mouvement stock
          </button>
        </div>
      </div>

      {/* Onglet Catalogue & Stocks */}
      {subTab === 'stock' && (
        <div className="space-y-6">
          {stockRows.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <ChartCard
                className="lg:col-span-7"
                title="Stock disponible vs Seuil d'alerte"
                subtitle="Comparaison en unités physiques sur les matériaux actifs"
              >
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stockChartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis
                        dataKey="nom"
                        tick={{ fontSize: 11, fill: '#203B59' }}
                        axisLine={{ stroke: '#CBD5E1' }}
                        tickLine={false}
                      />
                      <YAxis tick={{ fontSize: 11, fill: '#7892AA' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        cursor={{ fill: 'rgba(20, 36, 58, 0.04)' }}
                        content={
                          <ChartTooltip
                            labelFormatter={(_l, payload) =>
                              String(payload?.[0]?.payload?.fullName || _l)
                            }
                          />
                        }
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Bar dataKey="disponible" name="Disponible" fill="#14243A" radius={[5, 5, 0, 0]} />
                      <Bar dataKey="seuil" name="Seuil alerte" fill="#FF8A24" radius={[5, 5, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartCard>

              <ChartCard
                className="lg:col-span-5"
                title="Valorisation stock par catégorie"
                subtitle="Estimation basée sur le stock réel disponible"
              >
                {stockValueByCategoryData.length === 0 ? (
                  <div className="h-60 flex items-center justify-center text-sm text-slate-500">
                    Aucun stock disponible valorisé actuellement.
                  </div>
                ) : (
                  <div className="relative h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={stockValueByCategoryData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={62}
                          outerRadius={88}
                          paddingAngle={3}
                          stroke="#FFFFFF"
                          strokeWidth={2}
                          animationBegin={0}
                          animationDuration={360}
                        >
                          {stockValueByCategoryData.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip content={<ChartTooltip valueFormatter={(v) => formatXOF(v)} />} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-12">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        Valeur stock
                      </span>
                      <span className="text-[11px] sm:text-xs font-display font-extrabold text-[#14243A] tabular-nums mt-0.5 max-w-[112px]">
                        {formatXOF(totalStockValue).replace(/\u202f/g, '\u00a0')}
                      </span>
                    </div>
                  </div>
                )}
              </ChartCard>
            </div>
          )}

          <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
            {stockRows.length === 0 ? (
              <EmptyState
                title="Aucun matériau trouvé"
                description="Ajoutez un matériau au catalogue pour suivre vos quantités et mouvements."
                actionLabel="+ Ajouter un matériau"
                onAction={() => setShowMaterialModal(true)}
              />
            ) : (
              <div className="overflow-x-auto btp-scroll-light">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#F5F7FA] text-[11px] font-bold uppercase tracking-wider text-[#203B59]">
                      <th className="py-3.5 px-4">Matériau</th>
                      <th className="py-3.5 px-3">Catégorie</th>
                      <th className="py-3.5 px-3 text-right">Prévu</th>
                      <th className="py-3.5 px-3 text-right">Reçu</th>
                      <th className="py-3.5 px-3 text-right">Utilisé</th>
                      <th className="py-3.5 px-3 text-right">Stock dispo</th>
                      <th className="py-3.5 px-3 text-right">Prix estimatif</th>
                      <th className="py-3.5 px-4 text-right">État</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {stockRows.map(({ material, summary }) => (
                      <tr key={material.id} className="hover:bg-[#F5F7FA]/75 transition-colors">
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-[#14243A]">{material.name}</p>
                          <p className="text-[11px] text-slate-500">
                            Unité : {material.unit} · Seuil min : {material.minStockThreshold}
                          </p>
                        </td>
                        <td className="py-3.5 px-3 text-slate-700">{material.category}</td>
                        <td className="py-3.5 px-3 text-right font-mono">{summary.plannedQty}</td>
                        <td className="py-3.5 px-3 text-right font-mono">{summary.receivedQty}</td>
                        <td className="py-3.5 px-3 text-right font-mono">{summary.usedQty}</td>
                        <td className="py-3.5 px-3 text-right font-mono font-bold text-[#14243A]">
                          {summary.availableStock} {material.unit}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono">
                          {formatXOF(material.estimatedUnitPrice)}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          {summary.isLowStock ? (
                            <StatusLabel label="Stock faible" tone="danger" />
                          ) : (
                            <StatusLabel label="Disponible" tone="success" />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Onglet Mouvements */}
      {subTab === 'movements' && (
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
          {pagedMovements.length === 0 ? (
            <EmptyState
              title="Aucun mouvement enregistré"
              description="Les réceptions, sorties, utilisations, pertes et transferts apparaîtront ici."
              actionLabel="+ Enregistrer un mouvement"
              onAction={() => openMovementModal()}
            />
          ) : (
            <>
              <div className="overflow-x-auto btp-scroll-light">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#F5F7FA] text-[11px] font-bold uppercase tracking-wider text-[#203B59]">
                      <th className="py-3.5 px-4">Date & Réf</th>
                      <th className="py-3.5 px-3">Type</th>
                      <th className="py-3.5 px-3">Matériau</th>
                      <th className="py-3.5 px-3 text-right">Quantité</th>
                      <th className="py-3.5 px-3">Dépôt / Chantier</th>
                      <th className="py-3.5 px-4">Auteur & Motif</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedMovements.map((mv) => {
                      const mat = orgMaterials.find((m) => m.id === mv.materialId);
                      const depot = orgDepots.find((d) => d.id === mv.depotId);
                      const targetDepot = mv.targetDepotId
                        ? orgDepots.find((d) => d.id === mv.targetDepotId)
                        : null;
                      const part = mv.partId
                        ? orgParts.find((p) => p.id === mv.partId)
                        : null;
                      return (
                        <tr key={mv.id} className="hover:bg-[#F5F7FA]/75 transition-colors">
                          <td className="py-3.5 px-4 tabular-nums">
                            <p className="font-mono font-bold text-[#14243A]">{mv.reference}</p>
                            <p className="text-[11px] text-slate-500">{formatDateFR(mv.date)}</p>
                          </td>
                          <td className="py-3.5 px-3">
                            <StatusLabel
                              label={MOVEMENT_LABELS[mv.type]}
                              tone={
                                mv.type === 'entree' || mv.type === 'retour'
                                  ? 'success'
                                  : mv.type === 'perte'
                                    ? 'danger'
                                    : mv.type === 'transfert'
                                      ? 'warning'
                                      : 'info'
                              }
                            />
                          </td>
                          <td className="py-3.5 px-3 font-medium text-[#14243A]">
                            {mat?.name || mv.materialId}
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono font-bold tabular-nums text-[#14243A]">
                            {mv.quantity} {mat?.unit || ''}
                          </td>
                          <td className="py-3.5 px-3 text-slate-700">
                            <p>{depot?.name || mv.depotId}</p>
                            {targetDepot && (
                              <p className="text-[11px] text-[#C25400] font-semibold">
                                → {targetDepot.name}
                              </p>
                            )}
                            {part && (
                              <p className="text-[11px] text-slate-500">Partie : {part.name}</p>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-slate-600">
                            <p className="font-semibold text-[#14243A]">{mv.userName}</p>
                            <p className="text-[11px] text-slate-500">{mv.reason}</p>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={page}
                pageSize={pageSize}
                totalItems={sortedMovements.length}
                onPageChange={setPage}
              />
            </>
          )}
        </div>
      )}

      {/* Onglet Besoins par partie */}
      {subTab === 'requirements' && (
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
          <div className="overflow-x-auto btp-scroll-light">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F5F7FA] text-[11px] font-bold uppercase tracking-wider text-[#203B59]">
                  <th className="py-3.5 px-4">Projet & Partie</th>
                  <th className="py-3.5 px-3">Matériau</th>
                  <th className="py-3.5 px-3 text-right">Prévue</th>
                  <th className="py-3.5 px-3 text-right">Commandée</th>
                  <th className="py-3.5 px-3 text-right">Reçue</th>
                  <th className="py-3.5 px-3 text-right">Utilisée</th>
                  <th className="py-3.5 px-3 text-right">Reste à acquérir</th>
                  <th className="py-3.5 px-4 text-right">Coût estimé</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {orgReqs.map((req) => {
                  const proj = orgProjects.find((p) => p.id === req.projectId);
                  const part = orgParts.find((pt) => pt.id === req.partId);
                  const mat = orgMaterials.find((m) => m.id === req.materialId);
                  const remaining = Math.max(0, req.plannedQty - req.receivedQty);
                  return (
                    <tr key={req.id} className="hover:bg-[#F5F7FA]/75 transition-colors">
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-[#14243A]">{part?.name || 'Partie'}</p>
                        <p className="text-[11px] text-slate-500">{proj?.name}</p>
                      </td>
                      <td className="py-3.5 px-3 font-medium text-[#14243A]">
                        {mat?.name} ({mat?.unit})
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono">{req.plannedQty}</td>
                      <td className="py-3.5 px-3 text-right font-mono">{req.orderedQty}</td>
                      <td className="py-3.5 px-3 text-right font-mono">{req.receivedQty}</td>
                      <td className="py-3.5 px-3 text-right font-mono">{req.usedQty}</td>
                      <td className="py-3.5 px-3 text-right font-mono font-bold text-[#C25400]">
                        {remaining}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono">
                        {formatXOF(req.plannedQty * req.estimatedUnitPrice)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Onglet Dépôts */}
      {subTab === 'depots' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowDepotModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs btp-btn-navy rounded-xl"
            >
              <Plus className="w-3.5 h-3.5 text-[#FFB15C]" />
              Ajouter un dépôt / magasin
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {orgDepots.map((depot) => (
              <div
                key={depot.id}
                className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-2 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)] hover:border-[#FF8A24]/60 transition-colors"
              >
                <div className="flex items-center gap-2.5 text-[#14243A] font-display font-bold">
                  <div className="w-8 h-8 rounded-lg bg-[#FF8A24]/15 text-[#C25400] flex items-center justify-center">
                    <Building className="w-4 h-4" />
                  </div>
                  <span>{depot.name}</span>
                </div>
                <p className="text-xs text-slate-600">{depot.location}</p>
                <p className="text-xs text-slate-500">Responsable : {depot.managerName}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Onglet Calculateur intelligent */}
      {subTab === 'calculator' && (
        <MaterialsCalculatorPanel
          state={state}
          organizationId={organizationId}
          currentUserName={currentUserName}
          onUpdateState={onUpdateState}
        />
      )}

      {/* Modal Nouveau Matériau */}
      <Modal
        open={showMaterialModal}
        onClose={() => setShowMaterialModal(false)}
        title="Ajouter un matériau au catalogue"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreateMaterial} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Désignation *</label>
            <input
              type="text"
              required
              placeholder="Ex. Fer à béton HA 10 mm"
              value={matForm.name}
              onChange={(e) => setMatForm({ ...matForm, name: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie</label>
              <select
                value={matForm.category}
                onChange={(e) =>
                  setMatForm({ ...matForm, category: e.target.value as MaterialCategory })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                {MATERIAL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Unité *</label>
              <input
                type="text"
                required
                placeholder="sacs, barres, m², m³..."
                value={matForm.unit}
                onChange={(e) => setMatForm({ ...matForm, unit: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Prix unitaire estimatif (FCFA)
              </label>
              <input
                type="number"
                min={0}
                value={matForm.estimatedUnitPrice}
                onChange={(e) =>
                  setMatForm({ ...matForm, estimatedUnitPrice: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Seuil alerte stock faible
              </label>
              <input
                type="number"
                min={0}
                value={matForm.minStockThreshold}
                onChange={(e) =>
                  setMatForm({ ...matForm, minStockThreshold: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowMaterialModal(false)}
              className="px-4 py-2 text-sm font-medium text-[#14243A] border border-slate-300 rounded-xl"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm btp-btn-primary rounded-xl"
            >
              Ajouter au catalogue
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Mouvement Stock */}
      <Modal
        open={showMovementModal}
        onClose={() => setShowMovementModal(false)}
        title="Enregistrer un mouvement de stock"
        subtitle="Les mouvements mettent à jour les quantités disponibles sans créer de dépense en double."
      >
        <form onSubmit={handleRecordMovement} className="space-y-4">
          {mvError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {mvError}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Type d’opération</label>
              <select
                value={mvForm.type}
                onChange={(e) =>
                  setMvForm({ ...mvForm, type: e.target.value as StockMovementType })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                {Object.entries(MOVEMENT_LABELS).map(([val, lbl]) => (
                  <option key={val} value={val}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Matériau *</label>
              <select
                value={mvForm.materialId}
                onChange={(e) => setMvForm({ ...mvForm, materialId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                {orgMaterials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.unit})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Quantité *</label>
              <input
                type="number"
                step="any"
                required
                value={mvForm.quantity}
                onChange={(e) => setMvForm({ ...mvForm, quantity: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {mvForm.type === 'transfert' ? 'Dépôt source *' : 'Dépôt / Magasin *'}
              </label>
              <select
                value={mvForm.depotId}
                onChange={(e) => setMvForm({ ...mvForm, depotId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                {orgDepots.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            {mvForm.type === 'transfert' ? (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Dépôt destinataire *
                </label>
                <select
                  value={mvForm.targetDepotId}
                  onChange={(e) => setMvForm({ ...mvForm, targetDepotId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  {orgDepots.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  value={mvForm.date}
                  onChange={(e) => setMvForm({ ...mvForm, date: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Chantier concerné</label>
              <select
                value={mvForm.projectId}
                onChange={(e) => {
                  const pid = e.target.value;
                  const firstPart = orgParts.find((pt) => pt.projectId === pid)?.id || '';
                  setMvForm({ ...mvForm, projectId: pid, partId: firstPart });
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                {orgProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Partie concernée</label>
              <select
                value={mvForm.partId}
                onChange={(e) => setMvForm({ ...mvForm, partId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                {orgParts
                  .filter((pt) => pt.projectId === mvForm.projectId)
                  .map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Référence BL / Bon</label>
              <input
                type="text"
                value={mvForm.reference}
                onChange={(e) => setMvForm({ ...mvForm, reference: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Motif</label>
              <input
                type="text"
                placeholder="Ex. Coulage dalle, livraison fournisseur..."
                value={mvForm.reason}
                onChange={(e) => setMvForm({ ...mvForm, reason: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowMovementModal(false)}
              className="px-4 py-2 text-sm font-medium text-[#14243A] border border-slate-300 rounded-xl"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm btp-btn-primary rounded-xl"
            >
              Valider le mouvement
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Dépôt */}
      <Modal
        open={showDepotModal}
        onClose={() => setShowDepotModal(false)}
        title="Nouveau dépôt ou magasin"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateDepot} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nom du dépôt *</label>
            <input
              type="text"
              required
              placeholder="Ex. Magasin Rufisque"
              value={depotForm.name}
              onChange={(e) => setDepotForm({ ...depotForm, name: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Localisation</label>
            <input
              type="text"
              value={depotForm.location}
              onChange={(e) => setDepotForm({ ...depotForm, location: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Responsable</label>
            <input
              type="text"
              value={depotForm.managerName}
              onChange={(e) => setDepotForm({ ...depotForm, managerName: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowDepotModal(false)}
              className="px-4 py-2 text-sm font-medium text-[#14243A] border border-slate-300 rounded-xl"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm btp-btn-navy rounded-xl"
            >
              Créer le dépôt
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
