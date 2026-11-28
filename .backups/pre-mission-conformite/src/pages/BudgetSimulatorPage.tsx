import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CheckCircle2,
  Coins,
  FolderPlus,
  Info,
  Save,
} from 'lucide-react';
import type {
  BtpAppState,
  BudgetSimulationLine,
  BudgetSimulationRecord,
  ConstructionPart,
  ConstructionType,
  FinishTier,
  Project,
} from '../types/btp';
import { CONSTRUCTION_TYPES, SENEGAL_REGIONS } from '../config/btpConstants';
import { createId, filterByOrganization } from '../services/repository';
import {
  DEFAULT_LOT_SHARES,
  DEFAULT_UNIT_PRICES_PER_SQM,
  simulateBudgetScenarios,
} from '../utils/budgetSimulator';
import { formatDateFR, formatXOF } from '../utils/calculations';
import { ConfirmDialog } from '../components/ui/Modal';
import { ChartCard } from '../components/ui/PremiumCard';
import { ChartTooltip } from '../components/ui/ChartTooltip';

interface BudgetSimulatorPageProps {
  state: BtpAppState;
  organizationId: string;
  currentUserName: string;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
  onOpenCreatedProject: (projectId: string) => void;
}

const LOT_COLORS = [
  '#14243A',
  '#FF8A24',
  '#203B59',
  '#FFB15C',
  '#7892AA',
  '#2D4F73',
  '#C95A00',
  '#4B6B8A',
  '#9BB2C7',
];

export const BudgetSimulatorPage: React.FC<BudgetSimulatorPageProps> = ({
  state,
  organizationId,
  currentUserName,
  onUpdateState,
  onOpenCreatedProject,
}) => {
  const orgSimulations = useMemo(
    () => filterByOrganization(state.budgetSimulations, organizationId),
    [state.budgetSimulations, organizationId]
  );

  const [title, setTitle] = useState('Simulation Villa Familiale R+1');
  const [landAreaSqm, setLandAreaSqm] = useState('350');
  const [builtAreaSqm, setBuiltAreaSqm] = useState('220');
  const [floors, setFloors] = useState('2');
  const [buildingType, setBuildingType] = useState<ConstructionType>('Villa R+1');
  const [roomsCount, setRoomsCount] = useState('7');
  const [region, setRegion] = useState('Dakar');
  const [maxBudgetXOF, setMaxBudgetXOF] = useState('62000000');

  const [unitPrices, setUnitPrices] = useState<Record<FinishTier, number>>(
    DEFAULT_UNIT_PRICES_PER_SQM
  );
  const [lotShares, setLotShares] =
    useState<Record<BudgetSimulationLine['lot'], number>>(DEFAULT_LOT_SHARES);
  const [selectedTier, setSelectedTier] = useState<FinishTier>('standard');

  const [confirmConvert, setConfirmConvert] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  const simulation = useMemo(
    () =>
      simulateBudgetScenarios({
        landAreaSqm: Number(landAreaSqm) || 0,
        builtAreaSqm: Number(builtAreaSqm) || 100,
        floors: Number(floors) || 1,
        buildingType,
        roomsCount: Number(roomsCount) || 4,
        region,
        maxBudgetXOF: Number(maxBudgetXOF) || 0,
        unitPricesPerSqm: unitPrices,
        lotShares,
      }),
    [
      landAreaSqm,
      builtAreaSqm,
      floors,
      buildingType,
      roomsCount,
      region,
      maxBudgetXOF,
      unitPrices,
      lotShares,
    ]
  );

  const activeScenario =
    simulation.scenarios.find((s) => s.tier === selectedTier) ??
    simulation.scenarios[1];

  const scenarioComparisonData = useMemo(
    () =>
      simulation.scenarios.map((sc) => ({
        tier: sc.tier,
        label: sc.label,
        totalM: Math.round((sc.totalEstimatedXOF / 1000000) * 10) / 10,
        raw: sc.totalEstimatedXOF,
      })),
    [simulation.scenarios]
  );

  const maxBudgetM = useMemo(
    () => Math.round(((Number(maxBudgetXOF) || 0) / 1000000) * 10) / 10,
    [maxBudgetXOF]
  );

  const lotChartData = useMemo(
    () =>
      activeScenario.lines.map((ln, idx) => ({
        name: ln.lot,
        value: ln.amountXOF,
        share: lotShares[ln.lot],
        color: LOT_COLORS[idx % LOT_COLORS.length],
      })),
    [activeScenario.lines, lotShares]
  );

  const handleSaveSimulation = () => {
    const rec: BudgetSimulationRecord = {
      id: createId('sim'),
      organizationId,
      title: title.trim() || `Simulation ${buildingType}`,
      createdAt: new Date().toISOString().slice(0, 10),
      landAreaSqm: Number(landAreaSqm) || 0,
      builtAreaSqm: Number(builtAreaSqm) || 100,
      floors: Number(floors) || 1,
      buildingType,
      roomsCount: Number(roomsCount) || 4,
      region,
      maxBudgetXOF: Number(maxBudgetXOF) || 0,
      selectedTier,
      totalEstimatedXOF: activeScenario.totalEstimatedXOF,
    };

    onUpdateState((prev) => ({
      ...prev,
      budgetSimulations: [rec, ...prev.budgetSimulations],
    }));
    setSavedMsg('Simulation budgétaire archivée dans votre historique.');
  };

  const handleLoadSimulation = (sim: BudgetSimulationRecord) => {
    setTitle(sim.title);
    setLandAreaSqm(String(sim.landAreaSqm));
    setBuiltAreaSqm(String(sim.builtAreaSqm));
    setFloors(String(sim.floors));
    setBuildingType(sim.buildingType);
    setRoomsCount(String(sim.roomsCount));
    setRegion(sim.region);
    setMaxBudgetXOF(String(sim.maxBudgetXOF));
    setSelectedTier(sim.selectedTier);
    setSavedMsg(`Simulation « ${sim.title} » chargée dans le simulateur.`);
  };

  const handleConfirmConvertToProject = () => {
    const projectId = createId('proj');
    const today = new Date().toISOString().slice(0, 10);
    const expectedEnd = new Date(Date.now() + 270 * 86400000)
      .toISOString()
      .slice(0, 10);

    const newProject: Project = {
      id: projectId,
      organizationId,
      name: title.trim() || `Projet ${buildingType}`,
      type: buildingType,
      description: `Projet prévisionnel issu du simulateur (${activeScenario.label} · ${builtAreaSqm} m² · ${region}).`,
      address: `${region} — À préciser`,
      region,
      city: region,
      district: 'Centre',
      landArea: Number(landAreaSqm) || 0,
      builtArea: Number(builtAreaSqm) || 100,
      floors: Number(floors) || 1,
      rooms: Number(roomsCount) || 4,
      initialBudget: activeScenario.totalEstimatedXOF,
      startDate: today,
      expectedEndDate: expectedEnd,
      managerName: currentUserName,
      photoUrl: '/src/assets/images/project_villa_almadies_1795694530182.jpg',
      status: 'planifie',
    };

    const mainPart: ConstructionPart = {
      id: createId('part'),
      organizationId,
      projectId,
      name: 'Ouvrage principal (budget simulé)',
      category: 'Bâtiment principal',
      description: `Ventilation indicative ${activeScenario.label}`,
      dimensions: `${builtAreaSqm} m²`,
      plannedBudget: activeScenario.totalEstimatedXOF,
      weight: 100,
      startDate: today,
      endDate: expectedEnd,
      managerName: currentUserName,
      archived: false,
    };

    onUpdateState((prev) => ({
      ...prev,
      projects: [newProject, ...prev.projects],
      parts: [mainPart, ...prev.parts],
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: currentUserName,
          action: 'CONVERSION_SIMULATION_PROJET',
          entity: 'Project',
          details: `Création du projet prévisionnel « ${newProject.name} » (${formatXOF(newProject.initialBudget)})`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));
    setConfirmConvert(false);
    onOpenCreatedProject(projectId);
  };

  return (
    <div className="space-y-6">
      {/* En-tête */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.06)]">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 bg-[#14243A] text-[#FFB15C] rounded-xl flex items-center justify-center shrink-0">
            <Coins className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-display font-bold text-[#14243A]">
              Simulateur de budget avant construction (FCFA)
            </h2>
            <p className="text-xs text-slate-500">
              3 scénarios comparés sur 9 postes · Ratios et prix au m² entièrement paramétrables
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleSaveSimulation}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#14243A] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors"
          >
            <Save className="w-3.5 h-3.5 text-[#203B59]" />
            Sauvegarder
          </button>
          <button
            type="button"
            onClick={() => setConfirmConvert(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs btp-btn-primary rounded-xl"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            Convertir scénario en projet
          </button>
        </div>
      </div>

      {/* Disclaimer obligatoire */}
      <div className="flex items-start gap-2.5 px-4 py-3 bg-[#FF8A24]/12 border border-[#FF8A24]/40 rounded-2xl text-xs text-[#14243A]">
        <Info className="w-4 h-4 text-[#C25400] shrink-0 mt-0.5" />
        <p>{simulation.disclaimer}</p>
      </div>

      {savedMsg && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 text-xs font-medium text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          {savedMsg}
        </div>
      )}

      {/* Paramètres & Ratios éditables */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
          <h3 className="text-sm font-display font-bold text-[#14243A]">Paramètres du projet</h3>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Intitulé de la simulation
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Type de bâtiment
              </label>
              <select
                value={buildingType}
                onChange={(e) => setBuildingType(e.target.value as ConstructionType)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                {CONSTRUCTION_TYPES.map((ct) => (
                  <option key={ct} value={ct}>
                    {ct}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Région (coeff. ×{simulation.regionFactor})
              </label>
              <select
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                {SENEGAL_REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Terrain (m²)
              </label>
              <input
                type="number"
                min={50}
                value={landAreaSqm}
                onChange={(e) => setLandAreaSqm(e.target.value)}
                className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Surface bâtie (m²)
              </label>
              <input
                type="number"
                min={20}
                value={builtAreaSqm}
                onChange={(e) => setBuiltAreaSqm(e.target.value)}
                className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Niveaux / Pièces
              </label>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={floors}
                  onChange={(e) => setFloors(e.target.value)}
                  className="w-1/2 px-2 py-2 text-sm border border-slate-300 rounded-xl font-mono"
                />
                <input
                  type="number"
                  min={1}
                  value={roomsCount}
                  onChange={(e) => setRoomsCount(e.target.value)}
                  className="w-1/2 px-2 py-2 text-sm border border-slate-300 rounded-xl font-mono"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Budget maximum disponible (FCFA)
            </label>
            <input
              type="number"
              min={0}
              step={500000}
              value={maxBudgetXOF}
              onChange={(e) => setMaxBudgetXOF(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
            />
            <p className="text-[11px] text-slate-500 mt-1">{simulation.regionHint}</p>
          </div>

          {/* Prix au m² modifiables */}
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <p className="text-xs font-semibold text-[#14243A]">
              Prix de référence éditables (FCFA / m² avant coef. régional)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              {(
                [
                  ['economique', 'Économique'],
                  ['standard', 'Standard'],
                  ['haut_de_gamme', 'Haut de gamme'],
                ] as const
              ).map(([tier, lbl]) => (
                <div key={tier}>
                  <label className="text-slate-600 block mb-1">{lbl}</label>
                  <input
                    type="number"
                    min={50000}
                    step={5000}
                    value={unitPrices[tier]}
                    onChange={(e) =>
                      setUnitPrices((prev) => ({
                        ...prev,
                        [tier]: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono bg-[#F5F7FA]"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 3 Scénarios & Graphiques + Ventilation */}
        <div className="lg:col-span-7 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {simulation.scenarios.map((sc) => {
              const isSelected = sc.tier === activeScenario.tier;
              const isWithinBudget = sc.budgetGapXOF >= 0;
              return (
                <button
                  key={sc.tier}
                  type="button"
                  onClick={() => setSelectedTier(sc.tier)}
                  className={`text-left p-4 rounded-2xl border transition-all ${
                    isSelected
                      ? 'border-[#FF8A24] bg-[#14243A] text-white shadow-lg ring-2 ring-[#FF8A24]/35'
                      : 'border-slate-200 bg-white hover:border-[#7892AA] text-[#14243A]'
                  }`}
                >
                  <p className={`text-xs font-bold uppercase tracking-wider ${isSelected ? 'text-[#FFB15C]' : 'text-slate-500'}`}>
                    {sc.label}
                  </p>
                  <p className="mt-2 text-lg font-display font-extrabold font-mono tabular-nums">
                    {formatXOF(sc.totalEstimatedXOF).replace(/\u202f/g, '\u00a0')}
                  </p>
                  <p className={`text-[11px] font-mono mt-0.5 ${isSelected ? 'text-[#B2C3D4]' : 'text-slate-500'}`}>
                    {formatXOF(sc.unitCostPerSqmXOF)} / m² effectif
                  </p>
                  <p
                    className={`mt-2.5 text-[11px] font-semibold tabular-nums ${
                      isWithinBudget
                        ? isSelected
                          ? 'text-emerald-300'
                          : 'text-emerald-700'
                        : isSelected
                          ? 'text-red-300'
                          : 'text-red-600'
                    }`}
                  >
                    {isWithinBudget
                      ? `Marge : +${formatXOF(sc.budgetGapXOF)}`
                      : `Dépassement : ${formatXOF(sc.budgetGapXOF)}`}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Graphiques comparatifs des scénarios & postes */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <ChartCard
              title="Comparatif 3 scénarios"
              subtitle="Ligne orange = budget plafond saisi"
            >
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={scenarioComparisonData}
                    margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      interval={0}
                      tickFormatter={(v: string) =>
                        v.replace('Construction ', '').replace('économique', 'Éco.').replace('standard', 'Standard').replace('haut de gamme', 'Haut de gamme')
                      }
                      tick={{ fontSize: 11, fill: '#203B59' }}
                      axisLine={{ stroke: '#CBD5E1' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#7892AA' }}
                      axisLine={false}
                      tickLine={false}
                      unit=" M"
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(20, 36, 58, 0.04)' }}
                      content={
                        <ChartTooltip
                          valueFormatter={(_v, _n, entry) =>
                            formatXOF(Number(entry.payload?.raw ?? 0))
                          }
                        />
                      }
                    />
                    {maxBudgetM > 0 && (
                      <ReferenceLine
                        y={maxBudgetM}
                        stroke="#FF8A24"
                        strokeDasharray="4 4"
                        strokeWidth={2}
                      />
                    )}
                    <Bar
                      dataKey="totalM"
                      name="Estimation"
                      radius={[6, 6, 0, 0]}
                      onClick={(data) => {
                        const t = (data as unknown as { tier?: FinishTier })?.tier;
                        if (t) setSelectedTier(t);
                      }}
                    >
                      {scenarioComparisonData.map((entry) => (
                        <Cell
                          key={entry.tier}
                          cursor="pointer"
                          fill={entry.tier === selectedTier ? '#FF8A24' : '#14243A'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title="Répartition sur 9 lots"
              subtitle={`Scénario actif : ${activeScenario.label}`}
            >
              <div className="relative h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={lotChartData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={58}
                      outerRadius={84}
                      paddingAngle={2}
                      stroke="#FFFFFF"
                      strokeWidth={2}
                      animationBegin={0}
                      animationDuration={360}
                    >
                      {lotChartData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={
                        <ChartTooltip
                          valueFormatter={(val, _n, entry) =>
                            `${formatXOF(val)} (${entry.payload?.share ?? 0}%)`
                          }
                        />
                      }
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-12">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Total simulé
                  </span>
                  <span className="text-[11px] font-display font-extrabold text-[#14243A] tabular-nums mt-0.5 max-w-[104px]">
                    {formatXOF(activeScenario.totalEstimatedXOF).replace(/\u202f/g, '\u00a0')}
                  </span>
                </div>
              </div>
            </ChartCard>
          </div>

          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-3 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-display font-bold text-[#14243A]">
                Ventilation détaillée — {activeScenario.label}
              </h3>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                Somme pondérations : {simulation.totalSharePercent}%
              </span>
            </div>

            <div className="overflow-x-auto btp-scroll-light">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-[#203B59]">
                    <th className="py-2.5 pr-3">Poste de dépense</th>
                    <th className="py-2.5 px-3 text-right">Part éditable (%)</th>
                    <th className="py-2.5 pl-3 text-right">Montant indicatif (FCFA)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {activeScenario.lines.map((ln) => (
                    <tr key={ln.lot} className="hover:bg-[#F5F7FA]/75">
                      <td className="py-2.5 pr-3 font-medium text-[#14243A]">{ln.lot}</td>
                      <td className="py-2.5 px-3 text-right">
                        <input
                          type="number"
                          min={0}
                          max={80}
                          aria-label={`Part ${ln.lot}`}
                          value={lotShares[ln.lot]}
                          onChange={(e) =>
                            setLotShares((prev) => ({
                              ...prev,
                              [ln.lot]: Math.max(0, Number(e.target.value) || 0),
                            }))
                          }
                          className="w-16 px-2 py-1 text-right font-mono border border-slate-300 rounded-lg bg-white"
                        />
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono font-bold text-[#14243A]">
                        {formatXOF(ln.amountXOF)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {orgSimulations.length > 0 && (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-2 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
              <h3 className="text-sm font-display font-bold text-[#14243A]">
                Simulations sauvegardées ({orgSimulations.length})
              </h3>
              <div className="divide-y divide-slate-100 text-xs">
                {orgSimulations.map((s) => (
                  <div
                    key={s.id}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-semibold text-[#14243A]">{s.title}</p>
                      <p className="text-slate-500">
                        {s.builtAreaSqm} m² · {s.region} · {formatDateFR(s.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono font-bold text-[#14243A] tabular-nums">
                        {formatXOF(s.totalEstimatedXOF)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleLoadSimulation(s)}
                        className="px-2.5 py-1 text-[11px] font-semibold text-[#14243A] bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                      >
                        Charger
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmConvert}
        onClose={() => setConfirmConvert(false)}
        onConfirm={handleConfirmConvertToProject}
        title="Créer un projet prévisionnel à partir de ce scénario ?"
        message={`Le projet « ${title} » sera créé au statut « Planifié » avec un budget initial indicatif de ${formatXOF(activeScenario.totalEstimatedXOF)}.`}
        confirmLabel="Créer le projet prévisionnel"
        danger={false}
      />
    </div>
  );
};
