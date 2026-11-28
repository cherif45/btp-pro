import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Building2,
  CreditCard,
  Edit3,
  Layers,
  Megaphone,
  Shield,
  Sliders,
  Users,
} from 'lucide-react';
import type { BtpAppState, Organization, SaasPlan } from '../types/btp';
import { ROLE_LABELS } from '../config/btpConstants';
import { SUPABASE_STORAGE_BUCKETS, SUPABASE_TABLES_MAPPING } from '../services/supabaseSchema';
import { createId } from '../services/repository';
import { formatXOF } from '../utils/calculations';
import { ConfirmDialog, Modal } from '../components/ui/Modal';
import { StatusLabel } from '../components/ui/StatusBadge';
import { AnimatedNumber } from '../components/ui/AnimatedNumber';
import { ChartCard, KpiCard, SegmentedTabs } from '../components/ui/PremiumCard';
import { ChartTooltip } from '../components/ui/ChartTooltip';

interface AdminPageProps {
  state: BtpAppState;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
  currentUserName: string;
}

export const AdminPage: React.FC<AdminPageProps> = ({
  state,
  onUpdateState,
  currentUserName,
}) => {
  const [subTab, setSubTab] = useState<'overview' | 'plans' | 'audit' | 'supabase'>('overview');
  const [editingPlan, setEditingPlan] = useState<SaasPlan | null>(null);
  const [orgToToggle, setOrgToToggle] = useState<Organization | null>(null);
  const [globalNoticeTitle, setGlobalNoticeTitle] = useState('');
  const [globalNoticeMsg, setGlobalNoticeMsg] = useState('');
  const [noticeSentFeedback, setNoticeSentFeedback] = useState('');

  const [planForm, setPlanForm] = useState({
    monthlyPriceXOF: '0',
    maxProjects: '1',
    maxSites: '1',
    maxUsers: '2',
    maxStorageMB: '250',
    maxNiaMessages: '30',
  });

  const orgMetricsChartData = useMemo(
    () =>
      state.organizations.map((org) => ({
        nom: org.name.length > 16 ? `${org.name.slice(0, 15)}…` : org.name,
        fullName: org.name,
        projets: state.projects.filter((p) => p.organizationId === org.id).length,
        utilisateurs: state.users.filter((u) => u.organizationId === org.id).length,
      })),
    [state.organizations, state.projects, state.users]
  );

  const planAdoptionData = useMemo(
    () =>
      state.plans.map((pl) => {
        const count = state.organizations.filter((o) => o.planId === pl.id).length;
        return {
          plan: pl.name,
          organisations: count,
          mrrK: Math.round((count * pl.monthlyPriceXOF) / 1000),
        };
      }),
    [state.plans, state.organizations]
  );

  const openEditPlan = (plan: SaasPlan) => {
    setEditingPlan(plan);
    setPlanForm({
      monthlyPriceXOF: String(plan.monthlyPriceXOF),
      maxProjects: String(plan.maxProjects),
      maxSites: String(plan.maxSites),
      maxUsers: String(plan.maxUsers),
      maxStorageMB: String(plan.maxStorageMB),
      maxNiaMessages: String(plan.maxNiaMessages),
    });
  };

  const handleSavePlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan) return;
    onUpdateState((prev) => ({
      ...prev,
      plans: prev.plans.map((p) =>
        p.id === editingPlan.id
          ? {
              ...p,
              monthlyPriceXOF: Math.max(0, Number(planForm.monthlyPriceXOF) || 0),
              maxProjects: Math.max(1, Number(planForm.maxProjects) || 1),
              maxSites: Math.max(1, Number(planForm.maxSites) || 1),
              maxUsers: Math.max(1, Number(planForm.maxUsers) || 1),
              maxStorageMB: Math.max(50, Number(planForm.maxStorageMB) || 50),
              maxNiaMessages: Math.max(0, Number(planForm.maxNiaMessages) || 0),
            }
          : p
      ),
      auditLogs: [
        {
          id: createId('aud'),
          organizationId: prev.organizations[0]?.id || 'global',
          actorName: currentUserName,
          action: 'CONFIG_PLAN_SAAS',
          entity: 'SaasPlan',
          details: `Modification tarif/quotas du plan ${editingPlan.name}`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));
    setEditingPlan(null);
  };

  const handleToggleOrgStatus = () => {
    if (!orgToToggle) return;
    const nextStatus = orgToToggle.status === 'active' ? 'suspended' : 'active';
    onUpdateState((prev) => ({
      ...prev,
      organizations: prev.organizations.map((o) =>
        o.id === orgToToggle.id ? { ...o, status: nextStatus } : o
      ),
      auditLogs: [
        {
          id: createId('aud'),
          organizationId: orgToToggle.id,
          actorName: currentUserName,
          action: nextStatus === 'suspended' ? 'SUSPENSION_ORG' : 'REACTIVATION_ORG',
          entity: 'Organization',
          details: `${orgToToggle.name} -> ${nextStatus}`,
          timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        },
        ...prev.auditLogs,
      ],
    }));
    setOrgToToggle(null);
  };

  const handleAssignOrgPlan = (orgId: string, planId: string) => {
    onUpdateState((prev) => ({
      ...prev,
      organizations: prev.organizations.map((o) =>
        o.id === orgId ? { ...o, planId } : o
      ),
    }));
  };

  const handleBroadcastNotification = (e: React.FormEvent) => {
    e.preventDefault();
    if (!globalNoticeTitle.trim() || !globalNoticeMsg.trim()) return;
    onUpdateState((prev) => ({
      ...prev,
      notifications: [
        ...prev.organizations.map((org) => ({
          id: createId('not'),
          organizationId: org.id,
          type: 'echeance_proche' as const,
          level: 'info' as const,
          title: globalNoticeTitle.trim(),
          message: globalNoticeMsg.trim(),
          date: new Date().toISOString().slice(0, 10),
          read: false,
        })),
        ...prev.notifications,
      ],
    }));
    setGlobalNoticeTitle('');
    setGlobalNoticeMsg('');
    setNoticeSentFeedback('Notification diffusée à toutes les organisations.');
    setTimeout(() => setNoticeSentFeedback(''), 3500);
  };

  return (
    <div className="space-y-6">
      {/* KPIs Plateforme */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Organisations / Tenants"
          accent="navy"
          icon={<Building2 className="w-4 h-4" />}
          value={<AnimatedNumber value={state.organizations.length} />}
          sublabel={`${state.organizations.filter((o) => o.status === 'active').length} actives`}
        />
        <KpiCard
          label="Utilisateurs enregistrés"
          accent="steel"
          icon={<Users className="w-4 h-4" />}
          value={<AnimatedNumber value={state.users.length} />}
          sublabel="Multi-rôles RBAC"
        />
        <KpiCard
          label="Projets sur la plateforme"
          accent="orange"
          icon={<Layers className="w-4 h-4" />}
          value={<AnimatedNumber value={state.projects.length} />}
          sublabel={`${state.parts.length} parties personnalisées`}
        />
        <KpiCard
          label="Plans tarifaires actifs"
          accent="navy"
          icon={<CreditCard className="w-4 h-4" />}
          value={<AnimatedNumber value={state.plans.filter((p) => p.isActive).length} />}
          sublabel="Configurables en FCFA"
        />
      </div>

      {/* Navigation Admin */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-3 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
        <SegmentedTabs
          layoutId="admin-subtab"
          value={subTab}
          onChange={setSubTab}
          options={[
            { id: 'overview', label: 'Organisations & Utilisateurs' },
            { id: 'plans', label: 'Plans & Quotas configurables' },
            { id: 'audit', label: `Journal d'audit (${state.auditLogs.length})` },
            { id: 'supabase', label: 'Architecture Supabase & Paiement SN' },
          ]}
        />
      </div>

      {subTab === 'overview' && (
        <div className="space-y-6">
          {/* Graphiques Plateforme réels */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <ChartCard
              title="Activité par organisation"
              subtitle="Nombre de chantiers et d'utilisateurs actifs par tenant"
            >
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={orgMetricsChartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="nom" tick={{ fontSize: 11, fill: '#203B59' }} axisLine={{ stroke: '#CBD5E1' }} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#7892AA' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      cursor={{ fill: 'rgba(20, 36, 58, 0.04)' }}
                      content={
                        <ChartTooltip
                          labelFormatter={(_l, p) => String(p?.[0]?.payload?.fullName || _l)}
                        />
                      }
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="projets" name="Projets" fill="#14243A" radius={[5, 5, 0, 0]} />
                    <Bar dataKey="utilisateurs" name="Utilisateurs" fill="#FF8A24" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title="Répartition des abonnements SaaS"
              subtitle="Tenants affectés par formule tarifaire"
            >
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={planAdoptionData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="plan" tick={{ fontSize: 11, fill: '#203B59' }} axisLine={{ stroke: '#CBD5E1' }} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#7892AA' }} axisLine={false} tickLine={false} />
                    <Tooltip cursor={{ fill: 'rgba(20, 36, 58, 0.04)' }} content={<ChartTooltip />} />
                    <Bar dataKey="organisations" name="Organisations" fill="#203B59" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>
          </div>

          <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-display font-bold text-[#14243A]">
                Organisations & Abonnements
              </h3>
            </div>
            <div className="overflow-x-auto btp-scroll-light">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F5F7FA] text-[11px] font-bold uppercase tracking-wider text-[#203B59]">
                    <th className="py-3.5 px-4">Organisation</th>
                    <th className="py-3.5 px-3">Type</th>
                    <th className="py-3.5 px-3">Plan actif</th>
                    <th className="py-3.5 px-3">Projets</th>
                    <th className="py-3.5 px-3">Statut</th>
                    <th className="py-3.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.organizations.map((org) => {
                    const projCount = state.projects.filter(
                      (p) => p.organizationId === org.id
                    ).length;
                    return (
                      <tr key={org.id} className="hover:bg-[#F5F7FA]/65">
                        <td className="py-3.5 px-4 font-semibold text-[#14243A]">
                          {org.name}
                        </td>
                        <td className="py-3.5 px-3 capitalize text-slate-700">
                          {org.type}
                        </td>
                        <td className="py-3.5 px-3">
                          <select
                            aria-label={`Plan de ${org.name}`}
                            value={org.planId}
                            onChange={(e) => handleAssignOrgPlan(org.id, e.target.value)}
                            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-[#14243A]"
                          >
                            {state.plans.map((pl) => (
                              <option key={pl.id} value={pl.id}>
                                {pl.name} ({formatXOF(pl.monthlyPriceXOF)}/mois)
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3.5 px-3 font-mono font-semibold tabular-nums">{projCount}</td>
                        <td className="py-3.5 px-3">
                          <StatusLabel
                            label={org.status === 'active' ? 'Actif' : 'Suspendu'}
                            tone={org.status === 'active' ? 'success' : 'danger'}
                          />
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setOrgToToggle(org)}
                            className={`px-3 py-1 text-xs font-semibold rounded-lg border transition-colors ${
                              org.status === 'active'
                                ? 'text-red-700 bg-red-50 border-red-200 hover:bg-red-100'
                                : 'text-emerald-700 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                            }`}
                          >
                            {org.status === 'active' ? 'Suspendre' : 'Réactiver'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Utilisateurs + Annonce globale */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
                <Users className="w-4 h-4 text-[#203B59]" />
                <h3 className="text-sm font-display font-bold text-[#14243A]">
                  Utilisateurs de la plateforme
                </h3>
              </div>
              <div className="overflow-x-auto btp-scroll-light">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#F5F7FA] text-[11px] font-bold uppercase tracking-wider text-[#203B59]">
                      <th className="py-3 px-4">Nom</th>
                      <th className="py-3 px-3">Email</th>
                      <th className="py-3 px-3">Rôle</th>
                      <th className="py-3 px-4">Organisation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {state.users.map((u) => {
                      const org = state.organizations.find(
                        (o) => o.id === u.organizationId
                      );
                      return (
                        <tr key={u.id} className="hover:bg-[#F5F7FA]/65">
                          <td className="py-3 px-4 font-semibold text-[#14243A]">
                            {u.name}
                          </td>
                          <td className="py-3 px-3 text-slate-600">{u.email}</td>
                          <td className="py-3 px-3 text-slate-800">
                            {ROLE_LABELS[u.role]}
                          </td>
                          <td className="py-3 px-4 text-slate-600">{org?.name}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
              <h3 className="text-sm font-display font-bold text-[#14243A] flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-[#FF8A24]" />
                Notification globale
              </h3>
              <form onSubmit={handleBroadcastNotification} className="space-y-3">
                <input
                  type="text"
                  required
                  placeholder="Titre de l'annonce"
                  value={globalNoticeTitle}
                  onChange={(e) => setGlobalNoticeTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl"
                />
                <textarea
                  rows={3}
                  required
                  placeholder="Message envoyé aux organisations..."
                  value={globalNoticeMsg}
                  onChange={(e) => setGlobalNoticeMsg(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl"
                />
                <button
                  type="submit"
                  className="w-full py-2.5 text-xs btp-btn-navy rounded-xl"
                >
                  Diffuser la notification
                </button>
                {noticeSentFeedback && (
                  <p className="text-xs text-emerald-700 font-medium">
                    {noticeSentFeedback}
                  </p>
                )}
              </form>
            </div>
          </div>
        </div>
      )}

      {subTab === 'plans' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
          {state.plans.map((plan) => (
            <div
              key={plan.id}
              className="bg-white border border-slate-200/90 rounded-2xl p-5 flex flex-col justify-between space-y-4 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)] hover:border-[#FF8A24]/60 transition-colors"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-display font-bold text-[#14243A]">{plan.name}</h3>
                  <button
                    type="button"
                    onClick={() => openEditPlan(plan)}
                    aria-label={`Configurer le plan ${plan.name}`}
                    className="p-1.5 text-slate-500 hover:text-[#FF8A24] rounded-lg hover:bg-slate-100"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs text-slate-500 mt-1">{plan.targetAudience}</p>
                <p className="mt-3 text-xl font-display font-extrabold text-[#14243A] tabular-nums">
                  {formatXOF(plan.monthlyPriceXOF)}
                  <span className="text-xs font-normal text-slate-500"> / mois</span>
                </p>

                <dl className="mt-4 pt-3 border-t border-slate-100 space-y-1.5 text-xs tabular-nums">
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Projets max</dt>
                    <dd className="font-semibold text-[#14243A]">{plan.maxProjects}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Chantiers max</dt>
                    <dd className="font-semibold text-[#14243A]">{plan.maxSites}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Utilisateurs max</dt>
                    <dd className="font-semibold text-[#14243A]">{plan.maxUsers}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Stockage docs</dt>
                    <dd className="font-semibold text-[#14243A]">{plan.maxStorageMB} Mo</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Requêtes NIA / mois</dt>
                    <dd className="font-semibold text-[#14243A]">{plan.maxNiaMessages}</dd>
                  </div>
                </dl>
              </div>
              <button
                type="button"
                onClick={() => openEditPlan(plan)}
                className="w-full py-2 text-xs font-semibold text-[#14243A] bg-[#F5F7FA] border border-slate-200 rounded-xl hover:bg-slate-100 transition-colors"
              >
                <Sliders className="w-3.5 h-3.5 inline mr-1.5 text-[#FF8A24]" />
                Configurer prix & limites
              </button>
            </div>
          ))}
        </div>
      )}

      {subTab === 'audit' && (
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
          <div className="overflow-x-auto btp-scroll-light">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F5F7FA] text-[11px] font-bold uppercase tracking-wider text-[#203B59]">
                  <th className="py-3.5 px-4">Horodatage</th>
                  <th className="py-3.5 px-3">Acteur</th>
                  <th className="py-3.5 px-3">Action</th>
                  <th className="py-3.5 px-3">Entité</th>
                  <th className="py-3.5 px-4">Détails</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#F5F7FA]/65">
                    <td className="py-3 px-4 font-mono text-slate-500 tabular-nums">
                      {log.timestamp}
                    </td>
                    <td className="py-3 px-3 font-semibold text-[#14243A]">
                      {log.actorName}
                    </td>
                    <td className="py-3 px-3 font-mono text-[#203B59]">{log.action}</td>
                    <td className="py-3 px-3 text-slate-600">{log.entity}</td>
                    <td className="py-3 px-4 text-slate-700">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'supabase' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-3 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
            <h3 className="text-sm font-display font-bold text-[#14243A] flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#FF8A24]" />
              Préparation Schéma Supabase (Non connecté)
            </h3>
            <p className="text-xs text-slate-600">
              Toutes les entités frontend sont alignées sur les futures tables PostgreSQL avec isolation multi-tenant par <code className="font-mono">organization_id</code> et politiques RLS.
            </p>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 text-xs btp-scroll-light">
              {SUPABASE_TABLES_MAPPING.map((t) => (
                <div key={t.table} className="py-2 flex justify-between gap-3">
                  <span className="font-mono font-semibold text-[#14243A]">{t.table}</span>
                  <span className="text-slate-600 text-right">{t.description}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-5">
            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-3 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
              <h3 className="text-sm font-display font-bold text-[#14243A]">
                Buckets Supabase Storage prévus
              </h3>
              {SUPABASE_STORAGE_BUCKETS.map((b) => (
                <div key={b.name} className="p-3 bg-[#F5F7FA] border border-slate-200/70 rounded-xl text-xs">
                  <p className="font-mono font-semibold text-[#14243A]">{b.name}</p>
                  <p className="text-slate-600 mt-0.5">
                    {b.visibility} · {b.purpose}
                  </p>
                </div>
              ))}
            </div>

            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-2 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
              <h3 className="text-sm font-display font-bold text-[#14243A]">
                Passerelle de paiement Sénégal (Architecture prête)
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Aucun faux système de paiement n’est simulé en production. Les webhooks et adaptateurs backend sont prévus pour raccorder ultérieurement Wave Business, Orange Money Sénégal et PayDunya / CinetPay via Edge Functions sécurisées.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Modal Config Plan */}
      <Modal
        open={Boolean(editingPlan)}
        onClose={() => setEditingPlan(null)}
        title={`Configurer le plan ${editingPlan?.name ?? ''}`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSavePlan} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Tarif mensuel (FCFA)
            </label>
            <input
              type="number"
              min={0}
              value={planForm.monthlyPriceXOF}
              onChange={(e) => setPlanForm({ ...planForm, monthlyPriceXOF: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Projets max</label>
              <input
                type="number"
                min={1}
                value={planForm.maxProjects}
                onChange={(e) => setPlanForm({ ...planForm, maxProjects: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Chantiers max</label>
              <input
                type="number"
                min={1}
                value={planForm.maxSites}
                onChange={(e) => setPlanForm({ ...planForm, maxSites: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Utilisateurs max</label>
              <input
                type="number"
                min={1}
                value={planForm.maxUsers}
                onChange={(e) => setPlanForm({ ...planForm, maxUsers: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Stockage (Mo)</label>
              <input
                type="number"
                min={50}
                value={planForm.maxStorageMB}
                onChange={(e) => setPlanForm({ ...planForm, maxStorageMB: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Quota messages NIA / mois
            </label>
            <input
              type="number"
              min={0}
              value={planForm.maxNiaMessages}
              onChange={(e) => setPlanForm({ ...planForm, maxNiaMessages: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-mono"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setEditingPlan(null)}
              className="px-4 py-2 text-sm font-medium text-[#14243A] border border-slate-300 rounded-xl"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm btp-btn-primary rounded-xl"
            >
              Enregistrer
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(orgToToggle)}
        onClose={() => setOrgToToggle(null)}
        onConfirm={handleToggleOrgStatus}
        title={
          orgToToggle?.status === 'active'
            ? `Suspendre ${orgToToggle.name} ?`
            : `Réactiver ${orgToToggle?.name} ?`
        }
        message="Cette action met à jour le statut de l'organisation et l'enregistre dans le journal d'audit."
        confirmLabel={orgToToggle?.status === 'active' ? 'Suspendre' : 'Réactiver'}
        danger={orgToToggle?.status === 'active'}
      />
    </div>
  );
};
