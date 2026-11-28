import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { PackageCheck, Phone, Plus, Search, Star, Truck } from 'lucide-react';
import type { BtpAppState, Expense, OrderStatus, PurchaseOrder, Supplier } from '../types/btp';
import { createId, filterByOrganization } from '../services/repository';
import { formatDateFR, formatXOF } from '../utils/calculations';
import {
  addDaysIso,
  applyPurchaseOrderToRequirements,
  todayIsoDate,
} from '../utils/interconnections';
import { Modal } from '../components/ui/Modal';
import { EmptyState } from '../components/ui/EmptyState';
import { getOrderStatusMeta, StatusLabel } from '../components/ui/StatusBadge';
import { SegmentedTabs } from '../components/ui/PremiumCard';

interface SuppliersPageProps {
  state: BtpAppState;
  organizationId: string;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
  currentUserName: string;
}

export const SuppliersPage: React.FC<SuppliersPageProps> = ({
  state,
  organizationId,
  onUpdateState,
  currentUserName,
}) => {
  const [subTab, setSubTab] = useState<'orders' | 'suppliers' | 'compare'>('orders');
  const [search, setSearch] = useState('');
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [deliveryOrder, setDeliveryOrder] = useState<PurchaseOrder | null>(null);
  const [deliveryDepotId, setDeliveryDepotId] = useState('');
  const [recordInvoiceInFinances, setRecordInvoiceInFinances] = useState(false);

  const orgSuppliers = useMemo(
    () => filterByOrganization(state.suppliers, organizationId),
    [state.suppliers, organizationId]
  );
  const orgOrders = useMemo(
    () => filterByOrganization(state.purchaseOrders, organizationId),
    [state.purchaseOrders, organizationId]
  );
  const orgExpenses = useMemo(
    () => filterByOrganization(state.expenses, organizationId),
    [state.expenses, organizationId]
  );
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
  const orgDepots = useMemo(
    () => filterByOrganization(state.depots, organizationId),
    [state.depots, organizationId]
  );

  const [supForm, setSupForm] = useState({
    name: '',
    phone: '+221 ',
    address: '',
    email: '',
    products: '',
  });

  const [orderForm, setOrderForm] = useState(() => ({
    projectId: '',
    partId: '',
    supplierId: '',
    materialId: '',
    quantity: '50',
    unitPrice: '4200',
    expectedDeliveryDate: addDaysIso(todayIsoDate(), 5),
  }));

  const [compareProductFilter, setCompareProductFilter] = useState('');

  const handleCreateSupplier = (e: React.FormEvent) => {
    e.preventDefault();
    if (!supForm.name.trim()) return;
    const newSup: Supplier = {
      id: createId('sup'),
      organizationId,
      name: supForm.name.trim(),
      phone: supForm.phone.trim(),
      address: supForm.address.trim() || 'Dakar',
      email: supForm.email.trim(),
      products: supForm.products
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      rating: 4.5,
    };
    onUpdateState((prev) => ({
      ...prev,
      suppliers: [newSup, ...prev.suppliers],
    }));
    setSupForm({ name: '', phone: '+221 ', address: '', email: '', products: '' });
    setShowSupplierModal(false);
  };

  const openOrderModal = () => {
    const pid = orgProjects[0]?.id || '';
    const ptid = orgParts.find((pt) => pt.projectId === pid)?.id || '';
    const mat = orgMaterials[0];
    setOrderForm({
      projectId: pid,
      partId: ptid,
      supplierId: orgSuppliers[0]?.id || '',
      materialId: mat?.id || '',
      quantity: '50',
      unitPrice: String(mat?.estimatedUnitPrice || 4200),
      expectedDeliveryDate: addDaysIso(todayIsoDate(), 5),
    });
    setShowOrderModal(true);
  };

  const handleCreateOrder = (e: React.FormEvent) => {
    e.preventDefault();
    const mat = orgMaterials.find((m) => m.id === orderForm.materialId);
    if (!mat || !orderForm.supplierId || !orderForm.projectId) return;
    const qty = Math.max(1, Number(orderForm.quantity) || 1);
    const unitPrice = Math.max(0, Number(orderForm.unitPrice) || mat.estimatedUnitPrice);

    const newOrder: PurchaseOrder = {
      id: createId('po'),
      organizationId,
      projectId: orderForm.projectId,
      partId: orderForm.partId,
      supplierId: orderForm.supplierId,
      reference: `CMD-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`,
      date: todayIsoDate(),
      expectedDeliveryDate: orderForm.expectedDeliveryDate,
      status: 'validee',
      items: [
        {
          materialId: mat.id,
          materialName: mat.name,
          unit: mat.unit,
          quantity: qty,
          deliveredQty: 0,
          unitPrice,
        },
      ],
      totalAmount: Math.round(qty * unitPrice),
    };

    onUpdateState((prev) => ({
      ...prev,
      purchaseOrders: [newOrder, ...prev.purchaseOrders],
      requirements: applyPurchaseOrderToRequirements(prev.requirements, newOrder, 'ordered'),
    }));
    setShowOrderModal(false);
  };

  const handleUpdateOrderStatus = (order: PurchaseOrder, nextStatus: OrderStatus) => {
    const promotesToOrdered =
      order.status === 'brouillon' &&
      (nextStatus === 'envoyee' || nextStatus === 'validee');
    onUpdateState((prev) => ({
      ...prev,
      purchaseOrders: prev.purchaseOrders.map((po) =>
        po.id === order.id ? { ...po, status: nextStatus } : po
      ),
      requirements: promotesToOrdered
        ? applyPurchaseOrderToRequirements(prev.requirements, order, 'ordered')
        : prev.requirements,
    }));
  };

  const openDeliveryModal = (order: PurchaseOrder) => {
    if (order.status === 'livree' || order.status === 'annulee') return;
    setDeliveryOrder(order);
    setDeliveryDepotId(orgDepots[0]?.id || '');
    setRecordInvoiceInFinances(false);
  };

  // Confirmer réception : alimente le stock dans un dépôt réel + requirements.receivedQty,
  // protège contre les doubles réceptions et doublons de facture.
  const handleConfirmDelivery = (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveryOrder) return;
    const order = deliveryOrder;
    if (order.status === 'livree' || order.status === 'annulee') {
      setDeliveryOrder(null);
      return;
    }

    const today = todayIsoDate();
    const supplier = orgSuppliers.find((s) => s.id === order.supplierId);

    onUpdateState((prev) => {
      const latestOrder = prev.purchaseOrders.find((po) => po.id === order.id);
      if (!latestOrder || latestOrder.status === 'livree' || latestOrder.status === 'annulee') {
        return prev;
      }

      const existingDepots = prev.depots.filter((d) => d.organizationId === organizationId);
      let targetDepotId = deliveryDepotId && existingDepots.some((d) => d.id === deliveryDepotId)
        ? deliveryDepotId
        : existingDepots[0]?.id || '';
      const createdDepots = [...prev.depots];
      if (!targetDepotId) {
        targetDepotId = createId('dep');
        createdDepots.push({
          id: targetDepotId,
          organizationId,
          name: 'Dépôt principal',
          location: 'Site principal',
          managerName: currentUserName,
        });
      }

      const newMovements = latestOrder.items
        .map((item) => {
          const remainingToDeliver = Math.max(0, item.quantity - item.deliveredQty);
          if (remainingToDeliver <= 0) return null;
          return {
            id: createId('mv'),
            organizationId,
            projectId: latestOrder.projectId,
            partId: latestOrder.partId,
            depotId: targetDepotId,
            materialId: item.materialId,
            type: 'entree' as const,
            quantity: remainingToDeliver,
            date: today,
            userName: currentUserName,
            reason: `Réception commande ${latestOrder.reference}`,
            reference: latestOrder.reference,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const hasExistingExpense = prev.expenses.some(
        (ex) =>
          ex.organizationId === organizationId &&
          ex.receiptRef === latestOrder.reference &&
          ex.status !== 'annulee'
      );

      const optionalExpense: Expense[] =
        recordInvoiceInFinances && !hasExistingExpense && newMovements.length > 0
          ? [
              {
                id: createId('exp'),
                organizationId,
                projectId: latestOrder.projectId,
                partId: latestOrder.partId || '',
                supplierId: latestOrder.supplierId,
                category: 'Matériaux',
                stage: 'facture_recue',
                label: `Facture réception ${latestOrder.reference} — ${supplier?.name || 'Fournisseur'}`,
                amount: latestOrder.totalAmount,
                paidAmount: 0,
                date: today,
                status: 'validee',
                paymentMethod: 'Virement bancaire',
                receiptRef: latestOrder.reference,
                authorName: currentUserName,
              },
            ]
          : [];

      return {
        ...prev,
        depots: createdDepots,
        purchaseOrders: prev.purchaseOrders.map((po) =>
          po.id === latestOrder.id
            ? {
                ...po,
                status: 'livree',
                items: po.items.map((it) => ({ ...it, deliveredQty: it.quantity })),
              }
            : po
        ),
        stockMovements: [...newMovements, ...prev.stockMovements],
        requirements: applyPurchaseOrderToRequirements(
          prev.requirements,
          latestOrder,
          'received'
        ),
        expenses: [...optionalExpense, ...prev.expenses],
        auditLogs: [
          {
            id: createId('aud'),
            organizationId,
            actorName: currentUserName,
            action: 'RECEPTION_COMMANDE',
            entity: 'PurchaseOrder',
            details: `Réception ${latestOrder.reference} dans dépôt ${targetDepotId}${
              optionalExpense.length > 0 ? ' + écriture comptable' : ''
            }`,
            timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
          },
          ...prev.auditLogs,
        ],
      };
    });
    setDeliveryOrder(null);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.06)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <SegmentedTabs
          layoutId="suppliers-tabs"
          value={subTab}
          onChange={setSubTab}
          options={[
            { id: 'orders', label: `Commandes (${orgOrders.length})` },
            { id: 'suppliers', label: `Fournisseurs (${orgSuppliers.length})` },
            { id: 'compare', label: 'Comparateur fournisseurs' },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="w-4 h-4 text-[#7892AA] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              placeholder="Rechercher..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full sm:w-56 pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-xl bg-[#F5F7FA] focus:bg-white focus:border-[#FF8A24] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowSupplierModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#14243A] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 whitespace-nowrap transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Fournisseur
          </button>
          <button
            type="button"
            onClick={openOrderModal}
            className="btp-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs rounded-xl whitespace-nowrap"
          >
            <Truck className="w-3.5 h-3.5" />
            Nouvelle commande
          </button>
        </div>
      </div>

      {subTab === 'orders' && (
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
          {orgOrders.length === 0 ? (
            <EmptyState
              title="Aucune commande fournisseur"
              description="Créez une commande, suivez l'envoi et confirmez la livraison pour alimenter le stock."
              actionLabel="+ Nouvelle commande"
              onAction={openOrderModal}
            />
          ) : (
            <div className="overflow-x-auto btp-scroll-light">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#14243A]/[0.03] text-[11px] font-bold uppercase tracking-wider text-[#203B59]">
                    <th className="py-3 px-4">Référence</th>
                    <th className="py-3 px-3">Fournisseur & Chantier</th>
                    <th className="py-3 px-3">Articles</th>
                    <th className="py-3 px-3 text-right">Montant</th>
                    <th className="py-3 px-3">Statut</th>
                    <th className="py-3 px-4 text-right">Workflow</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orgOrders
                    .filter((o) =>
                      `${o.reference} ${o.items.map((i) => i.materialName).join(' ')}`
                        .toLowerCase()
                        .includes(search.toLowerCase())
                    )
                    .map((po) => {
                      const sup = orgSuppliers.find((s) => s.id === po.supplierId);
                      const proj = orgProjects.find((p) => p.id === po.projectId);
                      const st = getOrderStatusMeta(po.status);
                      return (
                        <tr key={po.id} className="hover:bg-slate-50/60">
                          <td className="py-3 px-4 tabular-nums">
                            <p className="font-mono font-semibold text-slate-900">{po.reference}</p>
                            <p className="text-[11px] text-slate-500">
                              Prév. {formatDateFR(po.expectedDeliveryDate)}
                            </p>
                          </td>
                          <td className="py-3 px-3">
                            <p className="font-semibold text-slate-900">{sup?.name || 'Fournisseur'}</p>
                            <p className="text-[11px] text-slate-500">{proj?.name}</p>
                          </td>
                          <td className="py-3 px-3">
                            {po.items.map((it, idx) => (
                              <p key={idx} className="text-slate-700">
                                {it.quantity} {it.unit} · {it.materialName}
                              </p>
                            ))}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                            {formatXOF(po.totalAmount)}
                          </td>
                          <td className="py-3 px-3">
                            <StatusLabel label={st.label} tone={st.tone} />
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {po.status === 'brouillon' && (
                                <button
                                  type="button"
                                  onClick={() => handleUpdateOrderStatus(po, 'envoyee')}
                                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 rounded hover:bg-slate-200"
                                >
                                  Envoyer
                                </button>
                              )}
                              {(po.status === 'validee' ||
                                po.status === 'envoyee' ||
                                po.status === 'livraison_partielle') && (
                                <button
                                  type="button"
                                  onClick={() => openDeliveryModal(po)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100"
                                >
                                  <PackageCheck className="w-3.5 h-3.5" />
                                  Réceptionner
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'suppliers' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {orgSuppliers
            .filter((s) =>
              `${s.name} ${s.products.join(' ')}`.toLowerCase().includes(search.toLowerCase())
            )
            .map((sup) => {
              const supExpenses = orgExpenses.filter(
                (e) => e.supplierId === sup.id && e.status !== 'annulee'
              );
              const totalBilled = supExpenses.reduce((sum, e) => sum + e.amount, 0);
              const totalPaid = supExpenses.reduce((sum, e) => sum + e.paidAmount, 0);
              const balance = Math.max(0, totalBilled - totalPaid);

              return (
                <motion.div
                  key={sup.id}
                  whileHover={{ y: -2 }}
                  transition={{ duration: 0.16, ease: 'easeOut' }}
                  className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-3 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.06)] hover:border-[#7892AA]/60 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-display font-bold text-[#14243A]">{sup.name}</h3>
                      <p className="text-xs text-slate-500">{sup.address}</p>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#14243A] text-[#FFB15C] text-xs font-mono font-bold">
                      <Star className="w-3 h-3 fill-[#FF8A24] text-[#FF8A24]" />
                      {sup.rating}/5
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 space-y-1.5">
                    <p className="flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-[#7892AA]" />
                      {sup.phone}
                    </p>
                    <p className="text-slate-600">
                      <span className="font-semibold text-[#203B59]">Produits :</span>{' '}
                      {sup.products.join(' · ')}
                    </p>
                  </div>
                  <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs tabular-nums">
                    <div>
                      <span className="text-slate-500 block">Facturé</span>
                      <span className="font-bold text-[#14243A]">{formatXOF(totalBilled)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Solde dû</span>
                      <span
                        className={`font-bold ${
                          balance > 0 ? 'text-[#C25400]' : 'text-emerald-700'
                        }`}
                      >
                        {formatXOF(balance)}
                      </span>
                    </div>
                  </div>
                </motion.div>
              );
            })}
        </div>
      )}

      {subTab === 'compare' && (
        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-4 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-display font-bold text-[#14243A]">
                Comparateur multicritères des fournisseurs
              </h3>
              <p className="text-xs text-slate-500">
                Comparez la fiabilité, les spécialités produits, le volume commandé et les encours.
              </p>
            </div>
            <input
              type="text"
              placeholder="Filtrer par produit (ex. Ciment, Fer)..."
              value={compareProductFilter}
              onChange={(e) => setCompareProductFilter(e.target.value)}
              className="px-3 py-1.5 text-sm border border-slate-300 rounded-xl bg-[#F5F7FA] focus:bg-white focus:border-[#FF8A24] focus:outline-none"
            />
          </div>
          <div className="overflow-x-auto btp-scroll-light">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-[#14243A]/[0.03] text-[11px] font-bold uppercase tracking-wider text-[#203B59]">
                  <th className="py-3 px-4">Fournisseur</th>
                  <th className="py-3 px-3">Catalogue couvert</th>
                  <th className="py-3 px-3 text-right">Note qualité</th>
                  <th className="py-3 px-3 text-right">Commandes</th>
                  <th className="py-3 px-4 text-right">Volume facturé</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {orgSuppliers
                  .filter(
                    (s) =>
                      !compareProductFilter.trim() ||
                      s.products
                        .join(' ')
                        .toLowerCase()
                        .includes(compareProductFilter.toLowerCase())
                  )
                  .sort((a, b) => b.rating - a.rating)
                  .map((sup) => {
                    const countOrders = orgOrders.filter((o) => o.supplierId === sup.id).length;
                    const billed = orgExpenses
                      .filter((e) => e.supplierId === sup.id && e.status !== 'annulee')
                      .reduce((sum, e) => sum + e.amount, 0);
                    return (
                      <tr key={sup.id} className="hover:bg-[#F5F7FA]/80">
                        <td className="py-3 px-4 font-semibold text-[#14243A]">{sup.name}</td>
                        <td className="py-3 px-3 text-slate-600">{sup.products.join(', ')}</td>
                        <td className="py-3 px-3 text-right font-mono font-bold text-[#14243A]">
                          {sup.rating}/5
                        </td>
                        <td className="py-3 px-3 text-right font-mono">{countOrders}</td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-[#14243A]">{formatXOF(billed)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Nouveau Fournisseur */}
      <Modal
        open={showSupplierModal}
        onClose={() => setShowSupplierModal(false)}
        title="Ajouter un fournisseur"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreateSupplier} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nom / Raison sociale *</label>
            <input
              type="text"
              required
              value={supForm.name}
              onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone</label>
              <input
                type="text"
                value={supForm.phone}
                onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={supForm.email}
                onChange={(e) => setSupForm({ ...supForm, email: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Adresse</label>
            <input
              type="text"
              value={supForm.address}
              onChange={(e) => setSupForm({ ...supForm, address: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Produits proposés (séparés par des virgules)
            </label>
            <input
              type="text"
              placeholder="Ciment, Fer à béton, Gravier"
              value={supForm.products}
              onChange={(e) => setSupForm({ ...supForm, products: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowSupplierModal(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="btp-btn-primary px-4 py-2 text-sm rounded-xl"
            >
              Enregistrer
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Nouvelle Commande */}
      <Modal
        open={showOrderModal}
        onClose={() => setShowOrderModal(false)}
        title="Créer une commande fournisseur"
        subtitle="Une commande validée n'alimente le stock qu'à la confirmation de réception."
      >
        <form onSubmit={handleCreateOrder} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Fournisseur *</label>
              <select
                value={orderForm.supplierId}
                onChange={(e) => setOrderForm({ ...orderForm, supplierId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {orgSuppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Chantier *</label>
              <select
                value={orderForm.projectId}
                onChange={(e) => {
                  const pid = e.target.value;
                  const firstPart = orgParts.find((pt) => pt.projectId === pid)?.id || '';
                  setOrderForm({ ...orderForm, projectId: pid, partId: firstPart });
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {orgProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Matériau *</label>
              <select
                value={orderForm.materialId}
                onChange={(e) => {
                  const mat = orgMaterials.find((m) => m.id === e.target.value);
                  setOrderForm({
                    ...orderForm,
                    materialId: e.target.value,
                    unitPrice: String(mat?.estimatedUnitPrice || 0),
                  });
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {orgMaterials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.unit})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Partie</label>
              <select
                value={orderForm.partId}
                onChange={(e) => setOrderForm({ ...orderForm, partId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {orgParts
                  .filter((pt) => pt.projectId === orderForm.projectId)
                  .map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.name}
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
                min={1}
                required
                value={orderForm.quantity}
                onChange={(e) => setOrderForm({ ...orderForm, quantity: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Prix unitaire (FCFA)
              </label>
              <input
                type="number"
                min={0}
                required
                value={orderForm.unitPrice}
                onChange={(e) => setOrderForm({ ...orderForm, unitPrice: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Livraison souhaitée
              </label>
              <input
                type="date"
                value={orderForm.expectedDeliveryDate}
                onChange={(e) =>
                  setOrderForm({ ...orderForm, expectedDeliveryDate: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowOrderModal(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="btp-btn-primary px-4 py-2 text-sm rounded-xl"
            >
              Créer la commande
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Confirmation Réception */}
      <Modal
        open={Boolean(deliveryOrder)}
        onClose={() => setDeliveryOrder(null)}
        title={`Réceptionner ${deliveryOrder?.reference || ''}`}
        subtitle="Choisissez le dépôt de stockage cible et confirmez l’entrée en stock."
        maxWidthClass="max-w-md"
      >
        {deliveryOrder && (
          <form onSubmit={handleConfirmDelivery} className="space-y-4">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1">
              <p className="font-semibold text-[#14243A]">
                Articles livrés ({formatXOF(deliveryOrder.totalAmount)})
              </p>
              {deliveryOrder.items.map((it, idx) => (
                <p key={idx} className="text-slate-600">
                  {Math.max(0, it.quantity - it.deliveredQty)} {it.unit} · {it.materialName}
                </p>
              ))}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Dépôt de réception *
              </label>
              <select
                value={deliveryDepotId}
                onChange={(e) => setDeliveryDepotId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              >
                {orgDepots.length === 0 ? (
                  <option value="dep-default">Dépôt principal</option>
                ) : (
                  orgDepots.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.location})
                    </option>
                  ))
                )}
              </select>
            </div>

            <label className="flex items-start gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={recordInvoiceInFinances}
                onChange={(e) => setRecordInvoiceInFinances(e.target.checked)}
                className="mt-0.5 accent-[#FF8A24]"
              />
              <span className="text-slate-700">
                <strong className="text-[#14243A] block">
                  Enregistrer également la facture en Finances (Comptabilité)
                </strong>
                Décochez si la facture a déjà été saisie manuellement dans Finances pour éviter tout doublon.
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeliveryOrder(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="btp-btn-primary px-4 py-2 text-sm rounded-xl"
              >
                Confirmer la réception
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
