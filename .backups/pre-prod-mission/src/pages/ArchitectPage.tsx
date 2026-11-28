import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Compass,
  FolderPlus,
  Layers,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  ArchitecturalBrief,
  ArchitecturalConceptType,
  ArchitecturalDesignRecord,
  BtpAppState,
  CardinalOrientation,
  ConstructionPart,
  Phase,
  PlotShape,
  Project,
} from '../types/btp';
import { SENEGAL_REGIONS } from '../config/btpConstants';
import { createId, filterByOrganization } from '../services/repository';
import {
  computePlotEnvelope,
  generateArchitecturalProposals,
} from '../utils/architectEngine';
import { formatXOF } from '../utils/calculations';
import { askNiaArchitectNote } from '../services/niaService';
import { FloorPlan2DSvg } from '../components/architect/FloorPlan2DSvg';
import { ConfirmDialog } from '../components/ui/Modal';

interface ArchitectPageProps {
  state: BtpAppState;
  organizationId: string;
  organizationName: string;
  currentUserName: string;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
  onOpenCreatedProject: (projectId: string) => void;
}

const DEFAULT_BRIEF: ArchitecturalBrief = {
  title: 'Nouvelle esquisse villa familiale',
  landAreaSqm: 300,
  landLengthM: 20,
  landWidthM: 15,
  plotShape: 'rectangulaire',
  region: 'Dakar',
  city: 'Dakar',
  orientation: 'Nord-Ouest',
  roadAccessSide: 'Ouest',
  accessibleFacades: 2,
  slopePercent: 2,
  adjoiningConstraints: 'Mitoyenneté latérale standard — recul avant 3 m.',
  setbackFrontM: 3,
  setbackSideM: 1.5,
  setbackBackM: 2,
  floors: 2,
  availableBudgetXOF: 60000000,
  bedrooms: 4,
  bathrooms: 3,
  hasLivingDining: true,
  hasKitchen: true,
  garageSpaces: 1,
  terraceAreaSqm: 20,
  hasGardenOrCourtyard: true,
  hasPool: false,
  hasLaundry: true,
  hasOutbuilding: false,
  hasStairs: true,
  storageRooms: 1,
  customRooms: [],
};

const ORIENTATIONS: CardinalOrientation[] = [
  'Nord',
  'Sud',
  'Est',
  'Ouest',
  'Nord-Est',
  'Nord-Ouest',
  'Sud-Est',
  'Sud-Ouest',
];

const PLOT_SHAPES: Array<{ value: PlotShape; label: string }> = [
  { value: 'rectangulaire', label: 'Rectangulaire' },
  { value: 'carree', label: 'Carrée' },
  { value: 'angle', label: 'Parcelle d’angle (2 rues)' },
  { value: 'trapezoidale', label: 'Trapèze' },
  { value: 'irreguliere', label: 'Irrégulière' },
];

export const ArchitectPage: React.FC<ArchitectPageProps> = ({
  state,
  organizationId,
  organizationName,
  currentUserName,
  onUpdateState,
  onOpenCreatedProject,
}) => {
  const orgDesigns = useMemo(
    () => filterByOrganization(state.architecturalDesigns, organizationId),
    [state.architecturalDesigns, organizationId]
  );

  const [activeDesignId, setActiveDesignId] = useState<string | null>(
    orgDesigns[0]?.id || null
  );
  const [brief, setBrief] = useState<ArchitecturalBrief>(
    () => orgDesigns[0]?.brief ?? DEFAULT_BRIEF
  );
  const [selectedConcept, setSelectedConcept] = useState<ArchitecturalConceptType>(
    () => orgDesigns[0]?.selectedConcept ?? 'cour_interieure'
  );
  const [activeFloor, setActiveFloor] = useState<number>(0);

  const [customRoomName, setCustomRoomName] = useState('');
  const [customRoomArea, setCustomRoomArea] = useState('12');
  const [customRoomFloor, setCustomRoomFloor] = useState('0');

  const [aiNotes, setAiNotes] = useState<string>(
    () => orgDesigns[0]?.aiArchitecturalNotes ?? ''
  );
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [saveNotice, setSaveNotice] = useState('');
  const [confirmConvert, setConfirmConvert] = useState(false);

  const envelope = useMemo(() => computePlotEnvelope(brief), [brief]);
  const proposals = useMemo(() => generateArchitecturalProposals(brief), [brief]);

  const activeProposal = useMemo(
    () => proposals.find((p) => p.concept === selectedConcept) ?? proposals[0],
    [proposals, selectedConcept]
  );

  const loadDesign = (design: ArchitecturalDesignRecord) => {
    setActiveDesignId(design.id);
    setBrief(design.brief);
    setSelectedConcept(design.selectedConcept);
    setAiNotes(design.aiArchitecturalNotes || '');
    setAiError('');
    setSaveNotice('');
    setActiveFloor(0);
  };

  const handleAddCustomRoom = () => {
    if (!customRoomName.trim()) return;
    setBrief((prev) => ({
      ...prev,
      customRooms: [
        ...prev.customRooms,
        {
          id: createId('crm'),
          name: customRoomName.trim(),
          areaSqm: Math.max(4, Number(customRoomArea) || 10),
          floorLevel: Math.max(0, Number(customRoomFloor) || 0),
        },
      ],
    }));
    setCustomRoomName('');
  };

  const handleRemoveCustomRoom = (id: string) => {
    setBrief((prev) => ({
      ...prev,
      customRooms: prev.customRooms.filter((r) => r.id !== id),
    }));
  };

  const handleSaveDesignVersion = () => {
    const today = new Date().toISOString().slice(0, 10);
    const id = activeDesignId || createId('arch');
    const record: ArchitecturalDesignRecord = {
      id,
      organizationId,
      createdAt:
        orgDesigns.find((d) => d.id === activeDesignId)?.createdAt || today,
      updatedAt: today,
      authorName: currentUserName,
      brief,
      proposals,
      selectedConcept,
      aiArchitecturalNotes: aiNotes || undefined,
    };

    onUpdateState((prev) => {
      const exists = prev.architecturalDesigns.some((d) => d.id === id);
      return {
        ...prev,
        architecturalDesigns: exists
          ? prev.architecturalDesigns.map((d) => (d.id === id ? record : d))
          : [record, ...prev.architecturalDesigns],
        auditLogs: [
          {
            id: createId('aud'),
            organizationId,
            actorName: currentUserName,
            action: 'SAUVEGARDE_ESQUISSE_ARCHI',
            entity: 'ArchitecturalDesignRecord',
            details: `Version sauvegardée : ${brief.title} (${activeProposal.label})`,
            timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
          },
          ...prev.auditLogs,
        ],
      };
    });
    setActiveDesignId(id);
    setSaveNotice('Version architecturale sauvegardée.');
  };

  const handleAskGeminiArchitect = async () => {
    setAiLoading(true);
    setAiError('');
    try {
      const res = await askNiaArchitectNote({
        brief,
        selectedConceptLabel: activeProposal.label,
        organizationName,
      });
      setAiNotes(res.notes);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Erreur NIA Architecte');
    } finally {
      setAiLoading(false);
    }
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
      name: brief.title.trim() || 'Projet issu de NIA Architecte',
      type:
        brief.floors === 1
          ? 'Villa basse'
          : brief.floors === 2
            ? 'Villa R+1'
            : 'Villa R+2',
      description: `Projet converti depuis l’esquisse « ${activeProposal.label} » (${activeProposal.totalBuiltAreaSqm} m² bâtis estimés).`,
      address: `${brief.city} — Parcelle ${brief.landLengthM}×${brief.landWidthM}m`,
      region: brief.region,
      city: brief.city,
      district: brief.city,
      landArea: brief.landAreaSqm,
      builtArea: Math.round(activeProposal.totalBuiltAreaSqm),
      floors: brief.floors,
      rooms: activeProposal.roomsCount,
      initialBudget:
        brief.availableBudgetXOF > 0
          ? brief.availableBudgetXOF
          : activeProposal.indicativeCostXOF,
      startDate: today,
      expectedEndDate: expectedEnd,
      managerName: currentUserName,
      photoUrl: '/src/assets/images/project_villa_almadies_1795694530182.jpg',
      status: 'planifie',
    };

    const mainPartId = createId('part');
    const parts: ConstructionPart[] = [
      {
        id: mainPartId,
        organizationId,
        projectId,
        name: 'Maison principale',
        category: 'Bâtiment principal',
        description: `${activeProposal.label} · ${brief.bedrooms} ch. · ${brief.floors} niveau(x)`,
        dimensions: `${Math.round(activeProposal.totalBuiltAreaSqm)} m²`,
        plannedBudget: Math.round(newProject.initialBudget * 0.82),
        weight: 80,
        startDate: today,
        endDate: expectedEnd,
        managerName: currentUserName,
        archived: false,
      },
    ];

    if (brief.terraceAreaSqm > 0 || brief.hasGardenOrCourtyard) {
      parts.push({
        id: createId('part'),
        organizationId,
        projectId,
        name: 'Terrasse & Aménagements extérieurs',
        category: 'Extérieur & Aménagement',
        description: `Terrasse ${brief.terraceAreaSqm} m² et cour/jardin`,
        dimensions: `${brief.terraceAreaSqm} m²`,
        plannedBudget: Math.round(newProject.initialBudget * 0.1),
        weight: 10,
        startDate: today,
        endDate: expectedEnd,
        managerName: currentUserName,
        archived: false,
      });
    }
    if (brief.hasPool) {
      parts.push({
        id: createId('part'),
        organizationId,
        projectId,
        name: 'Piscine',
        category: 'Ouvrage hydraulique',
        description: 'Bassin et local technique issu du programme architectural',
        dimensions: '7m x 4m',
        plannedBudget: Math.round(newProject.initialBudget * 0.08),
        weight: 10,
        startDate: today,
        endDate: expectedEnd,
        managerName: currentUserName,
        archived: false,
      });
    }

    const defaultPhases: Phase[] = [
      {
        id: createId('ph'),
        organizationId,
        projectId,
        partId: mainPartId,
        name: 'Fondations',
        order: 1,
        plannedBudget: Math.round(parts[0].plannedBudget * 0.25),
        startDate: today,
        endDate: expectedEnd,
        isTemplate: true,
      },
      {
        id: createId('ph'),
        organizationId,
        projectId,
        partId: mainPartId,
        name: 'Élévation des murs',
        order: 2,
        plannedBudget: Math.round(parts[0].plannedBudget * 0.35),
        startDate: today,
        endDate: expectedEnd,
        isTemplate: true,
      },
      {
        id: createId('ph'),
        organizationId,
        projectId,
        partId: mainPartId,
        name: 'Dalle & Finitions',
        order: 3,
        plannedBudget: Math.round(parts[0].plannedBudget * 0.4),
        startDate: today,
        endDate: expectedEnd,
        isTemplate: false,
      },
    ];

    onUpdateState((prev) => ({
      ...prev,
      projects: [newProject, ...prev.projects],
      parts: [...prev.parts, ...parts],
      phases: [...prev.phases, ...defaultPhases],
      architecturalDesigns: prev.architecturalDesigns.map((d) =>
        d.id === activeDesignId ? { ...d, convertedProjectId: projectId } : d
      ),
      auditLogs: [
        {
          id: createId('aud'),
          organizationId,
          actorName: currentUserName,
          action: 'CONVERSION_ARCHI_PROJET',
          entity: 'Project',
          details: `Conversion du programme "${newProject.name}" (${parts.length} parties) avec confirmation utilisateur.`,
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
      {/* Barre supérieure Versions & Actions */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
        <div className="flex flex-wrap items-center gap-3">
          <div className="p-2.5 bg-[#14243A] text-[#FFB15C] border border-[#203B59] rounded-xl shrink-0">
            <Compass className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-display font-bold text-[#14243A]">
              NIA Architecte — Conception & Optimisation
            </h2>
            <p className="text-xs text-slate-500">
              Analyse foncière, bioclimatisme Sénégal, 6 variantes comparées et plans schématiques 2D
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {orgDesigns.length > 0 && (
            <select
              aria-label="Charger une esquisse sauvegardée"
              value={activeDesignId || ''}
              onChange={(e) => {
                if (!e.target.value) {
                  setActiveDesignId(null);
                  setBrief(DEFAULT_BRIEF);
                  setSelectedConcept('cour_interieure');
                  setAiNotes('');
                  setAiError('');
                  setSaveNotice('');
                  setActiveFloor(0);
                  return;
                }
                const found = orgDesigns.find((d) => d.id === e.target.value);
                if (found) loadDesign(found);
              }}
              className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-xl bg-white max-w-full sm:max-w-[240px] text-[#14243A]"
            >
              <option value="">Nouvelle esquisse...</option>
              {orgDesigns.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.brief.title} ({d.updatedAt})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={handleSaveDesignVersion}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#14243A] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 whitespace-nowrap transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            Sauvegarder version
          </button>

          <button
            type="button"
            onClick={() => setConfirmConvert(true)}
            className="btp-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs rounded-xl whitespace-nowrap"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            Convertir en projet BTP
          </button>
        </div>
      </div>

      {saveNotice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 text-xs font-medium text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {saveNotice}
        </div>
      )}

      {/* Formulaire Terrain + Besoins */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Colonne gauche : Terrain & Programme */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
            <h3 className="text-sm font-display font-bold text-[#14243A]">
              1. Informations du terrain
            </h3>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nom de l’esquisse
              </label>
              <input
                type="text"
                value={brief.title}
                onChange={(e) => setBrief({ ...brief, title: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Superficie (m²)
                </label>
                <input
                  type="number"
                  min={40}
                  value={brief.landAreaSqm}
                  onChange={(e) =>
                    setBrief({ ...brief, landAreaSqm: Number(e.target.value) || 0 })
                  }
                  className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Longueur (m)
                </label>
                <input
                  type="number"
                  min={5}
                  step="0.5"
                  value={brief.landLengthM}
                  onChange={(e) =>
                    setBrief({ ...brief, landLengthM: Number(e.target.value) || 0 })
                  }
                  className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Largeur (m)
                </label>
                <input
                  type="number"
                  min={5}
                  step="0.5"
                  value={brief.landWidthM}
                  onChange={(e) =>
                    setBrief({ ...brief, landWidthM: Number(e.target.value) || 0 })
                  }
                  className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-xl font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Forme du terrain
                </label>
                <select
                  value={brief.plotShape}
                  onChange={(e) =>
                    setBrief({ ...brief, plotShape: e.target.value as PlotShape })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  {PLOT_SHAPES.map((ps) => (
                    <option key={ps.value} value={ps.value}>
                      {ps.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Région (Sénégal)
                </label>
                <select
                  value={brief.region}
                  onChange={(e) => setBrief({ ...brief, region: e.target.value })}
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
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Orientation
                </label>
                <select
                  value={brief.orientation}
                  onChange={(e) =>
                    setBrief({
                      ...brief,
                      orientation: e.target.value as CardinalOrientation,
                    })
                  }
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-xl bg-white"
                >
                  {ORIENTATIONS.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Accès route
                </label>
                <select
                  value={brief.roadAccessSide}
                  onChange={(e) =>
                    setBrief({
                      ...brief,
                      roadAccessSide: e.target.value as CardinalOrientation,
                    })
                  }
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-xl bg-white"
                >
                  {ORIENTATIONS.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Façades libres
                </label>
                <select
                  value={brief.accessibleFacades}
                  onChange={(e) =>
                    setBrief({
                      ...brief,
                      accessibleFacades: Number(e.target.value) as 1 | 2 | 3 | 4,
                    })
                  }
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-xl bg-white"
                >
                  <option value={1}>1 façade</option>
                  <option value={2}>2 façades</option>
                  <option value={3}>3 façades</option>
                  <option value={4}>4 façades</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Recul avant (m)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={brief.setbackFrontM}
                  onChange={(e) =>
                    setBrief({ ...brief, setbackFrontM: Number(e.target.value) || 0 })
                  }
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Recul latéral (m)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={brief.setbackSideM}
                  onChange={(e) =>
                    setBrief({ ...brief, setbackSideM: Number(e.target.value) || 0 })
                  }
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pente (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={45}
                  value={brief.slopePercent}
                  onChange={(e) =>
                    setBrief({ ...brief, slopePercent: Number(e.target.value) || 0 })
                  }
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-xl font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Niveaux (1=RDC, 2=R+1)
                </label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={brief.floors}
                  onChange={(e) =>
                    setBrief({
                      ...brief,
                      floors: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Budget disponible (FCFA)
                </label>
                <input
                  type="number"
                  min={0}
                  step={500000}
                  value={brief.availableBudgetXOF}
                  onChange={(e) =>
                    setBrief({
                      ...brief,
                      availableBudgetXOF: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mitoyenneté & servitudes connues
              </label>
              <input
                type="text"
                value={brief.adjoiningConstraints}
                onChange={(e) =>
                  setBrief({ ...brief, adjoiningConstraints: e.target.value })
                }
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl"
              />
            </div>
          </div>

          {/* Besoins de pièces */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
            <h3 className="text-sm font-display font-bold text-[#14243A]">
              2. Programme des pièces
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Chambres
                </label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={brief.bedrooms}
                  onChange={(e) =>
                    setBrief({ ...brief, bedrooms: Number(e.target.value) || 1 })
                  }
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Salles d’eau
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={brief.bathrooms}
                  onChange={(e) =>
                    setBrief({ ...brief, bathrooms: Number(e.target.value) || 1 })
                  }
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Garage (pl.)
                </label>
                <input
                  type="number"
                  min={0}
                  max={4}
                  value={brief.garageSpaces}
                  onChange={(e) =>
                    setBrief({ ...brief, garageSpaces: Number(e.target.value) || 0 })
                  }
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Terrasse (m²)
                </label>
                <input
                  type="number"
                  min={0}
                  value={brief.terraceAreaSqm}
                  onChange={(e) =>
                    setBrief({ ...brief, terraceAreaSqm: Number(e.target.value) || 0 })
                  }
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-xl font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {(
                [
                  ['hasLivingDining', 'Salon / Salle à manger'],
                  ['hasKitchen', 'Cuisine'],
                  ['hasLaundry', 'Buanderie'],
                  ['hasGardenOrCourtyard', 'Jardin / Cour intérieure'],
                  ['hasPool', 'Piscine'],
                  ['hasOutbuilding', 'Dépendance / Gardien'],
                ] as const
              ).map(([field, label]) => (
                <label
                  key={field}
                  className="flex items-center gap-2 p-2.5 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-50 transition-colors"
                >
                  <input
                    type="checkbox"
                    checked={brief[field]}
                    onChange={(e) => setBrief({ ...brief, [field]: e.target.checked })}
                    className="accent-[#FF8A24]"
                  />
                  <span className="font-medium text-[#14243A]">{label}</span>
                </label>
              ))}
            </div>

            {/* Pièces personnalisées libres */}
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <p className="text-xs font-semibold text-[#14243A]">
                Pièces personnalisées (libres)
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  placeholder="Ex. Bureau, Salle sport, Atelier..."
                  value={customRoomName}
                  onChange={(e) => setCustomRoomName(e.target.value)}
                  className="flex-1 min-w-[140px] px-2.5 py-1.5 text-xs border border-slate-300 rounded-xl"
                />
                <input
                  type="number"
                  min={4}
                  value={customRoomArea}
                  onChange={(e) => setCustomRoomArea(e.target.value)}
                  className="w-16 px-2 py-1.5 text-xs border border-slate-300 rounded-xl font-mono"
                  title="Surface m²"
                />
                <select
                  value={customRoomFloor}
                  onChange={(e) => setCustomRoomFloor(e.target.value)}
                  className="px-2 py-1.5 text-xs border border-slate-300 rounded-xl bg-white"
                >
                  {Array.from({ length: Math.max(1, brief.floors) }, (_, idx) => (
                    <option key={idx} value={String(idx)}>
                      {idx === 0 ? 'RDC' : `R+${idx}`}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAddCustomRoom}
                  className="btp-btn-navy inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-xl"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Ajouter
                </button>
              </div>
              {brief.customRooms.length > 0 && (
                <div className="space-y-1.5">
                  {brief.customRooms.map((cr) => (
                    <div
                      key={cr.id}
                      className="flex items-center justify-between text-xs bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200"
                    >
                      <span className="font-medium text-[#14243A]">
                        {cr.name} ({cr.areaSqm} m² · {cr.floorLevel === 0 ? 'RDC' : `R+${cr.floorLevel}`})
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomRoom(cr.id)}
                        className="text-red-600 hover:text-red-800 p-1"
                        aria-label={`Retirer ${cr.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Colonne droite : Enveloppe, 6 Concepts, Plan 2D, Comparatif & IA */}
        <div className="lg:col-span-7 space-y-5">
          {/* Enveloppe & alertes terrain */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-3 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-display font-bold text-[#14243A]">
                Analyse foncière & enveloppe constructible
              </h3>
              <span className="text-xs font-mono font-bold text-[#14243A] bg-[#14243A]/[0.06] px-2.5 py-1 rounded-lg">
                Emprise max au sol : {envelope.maxGroundFootprintSqm} m²
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs tabular-nums">
              <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl">
                <span className="text-slate-500 block">Zone constructible</span>
                <span className="font-bold text-[#14243A] text-sm">
                  {envelope.buildableWidthM} m × {envelope.buildableLengthM} m
                </span>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl">
                <span className="text-slate-500 block">Reculs & cours min</span>
                <span className="font-bold text-[#14243A] text-sm">
                  {envelope.setbacksAreaSqm} m²
                </span>
              </div>
              <div className="p-3 bg-[#FF8A24]/[0.1] border border-[#FF8A24]/30 rounded-xl">
                <span className="text-[#14243A] font-medium block">Coût indicatif retenu</span>
                <span className="font-extrabold text-[#C25400] text-sm">
                  {formatXOF(activeProposal.indicativeCostXOF)}
                </span>
              </div>
            </div>

            {activeProposal.warnings.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {activeProposal.warnings.map((w, i) => (
                  <p
                    key={i}
                    className="flex items-start gap-2 text-xs text-[#14243A] bg-[#FF8A24]/[0.12] border border-[#FF8A24]/40 rounded-xl px-3 py-2"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-[#C25400] shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </p>
                ))}
              </div>
            )}
          </div>

          {/* 6 Concepts architecturaux sélectionnables */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-3 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
            <h3 className="text-sm font-display font-bold text-[#14243A] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#FF8A24]" />
              Propositions architecturales (6 variantes)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {proposals.map((prop) => {
                const isActive = prop.concept === activeProposal.concept;
                return (
                  <motion.button
                    key={prop.concept}
                    type="button"
                    whileHover={{ y: -2 }}
                    transition={{ duration: 0.16 }}
                    onClick={() => setSelectedConcept(prop.concept)}
                    className={`text-left p-3.5 rounded-xl border transition-colors ${
                      isActive
                        ? 'border-[#FF8A24] bg-[#FF8A24]/[0.07] shadow-[0_0_0_1px_rgba(255,138,36,0.4)]'
                        : 'border-slate-200 bg-white hover:border-[#7892AA]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-[#14243A]">{prop.label}</p>
                      <span className="text-[11px] font-mono font-bold text-[#C25400] shrink-0">
                        {formatXOF(prop.indicativeCostXOF)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1 line-clamp-2">
                      {prop.summary}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-[#203B59] tabular-nums">
                      <span className="whitespace-nowrap">Bâti {prop.totalBuiltAreaSqm} m²</span>
                      <span className="whitespace-nowrap">Vent. {prop.ventilationScore}/10</span>
                      <span className="whitespace-nowrap">Lum. {prop.daylightScore}/10</span>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </div>

          {/* Plan schématique 2D */}
          <FloorPlan2DSvg
            brief={brief}
            proposal={activeProposal}
            activeFloor={activeFloor}
            onSelectFloor={setActiveFloor}
          />

          {/* Tableau comparatif multi-variantes */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-3 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
            <h3 className="text-sm font-display font-bold text-[#14243A]">
              Tableau comparatif des 6 variantes
            </h3>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#14243A]/[0.04] border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                    <th className="py-2.5 px-3">Concept</th>
                    <th className="py-2.5 px-2 text-right">Emprise sol</th>
                    <th className="py-2.5 px-2 text-right">Bâti total</th>
                    <th className="py-2.5 px-2 text-right">Cour / Jardin</th>
                    <th className="py-2.5 px-2 text-right">Vent / Lum</th>
                    <th className="py-2.5 px-3 text-right">Coût indicatif</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {proposals.map((p) => {
                    const active = p.concept === activeProposal.concept;
                    return (
                      <tr
                        key={p.concept}
                        onClick={() => setSelectedConcept(p.concept)}
                        className={`cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#FF8A24]/[0.1] font-semibold'
                            : 'hover:bg-slate-50/80'
                        }`}
                      >
                        <td className="py-2.5 px-3 text-[#14243A] font-medium">{p.label}</td>
                        <td className="py-2.5 px-2 text-right font-mono">{p.footprintAreaSqm} m²</td>
                        <td className="py-2.5 px-2 text-right font-mono">{p.totalBuiltAreaSqm} m²</td>
                        <td className="py-2.5 px-2 text-right font-mono">{p.remainingOutdoorAreaSqm} m²</td>
                        <td className="py-2.5 px-2 text-right font-mono">
                          {p.ventilationScore} / {p.daylightScore}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-[#14243A]">
                          {formatXOF(p.indicativeCostXOF)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Conseils bioclimatiques + Note NIA Gemini */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-display font-bold text-[#14243A]">
                Recommandations bioclimatiques & analyse NIA
              </h3>
              <button
                type="button"
                onClick={handleAskGeminiArchitect}
                disabled={aiLoading}
                className="btp-btn-navy inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl disabled:opacity-50"
              >
                <Bot className="w-3.5 h-3.5 text-[#FFB15C]" />
                {aiLoading ? 'Analyse en cours...' : 'Demander note architecturale NIA'}
              </button>
            </div>

            <ul className="space-y-1.5 text-xs text-slate-700">
              {activeProposal.bioclimaticRecommendations.map((tip, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="text-[#FF8A24] font-bold">•</span>
                  <span>{tip}</span>
                </li>
              ))}
              <li className="flex items-start gap-2">
                <span className="text-[#FF8A24] font-bold">•</span>
                <span>
                  <strong className="text-[#14243A]">Évolutivité :</strong>{' '}
                  {activeProposal.extensibilityNote}
                </span>
              </li>
            </ul>

            {aiError && (
              <p className="text-xs text-[#C25400] bg-[#FF8A24]/[0.1] border border-[#FF8A24]/35 rounded-xl px-3 py-2">
                {aiError}
              </p>
            )}
            {aiNotes && (
              <div className="p-4 bg-[#14243A]/[0.03] border border-[#7892AA]/35 rounded-xl text-xs text-[#14243A] whitespace-pre-wrap leading-relaxed">
                {aiNotes}
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmConvert}
        onClose={() => setConfirmConvert(false)}
        onConfirm={handleConfirmConvertToProject}
        title="Convertir cette esquisse en projet BTP PRO ?"
        message={`Cela créera un nouveau projet « ${brief.title} » (statut planifié) avec ses parties (Maison principale${brief.terraceAreaSqm > 0 || brief.hasGardenOrCourtyard ? ', Terrasse' : ''}${brief.hasPool ? ', Piscine' : ''}) et ses phases initiales.`}
        confirmLabel="Créer le projet"
        danger={false}
      />
    </div>
  );
};
