import React, { useMemo, useState } from 'react';
import { ArrowRight, Bell, CheckCheck } from 'lucide-react';
import type { AppTab, BtpAppState, NotificationLevel } from '../types/btp';
import { filterByOrganization } from '../services/repository';
import { formatDateFR } from '../utils/calculations';
import { getNotificationLevelMeta, StatusLabel } from '../components/ui/StatusBadge';
import { EmptyState } from '../components/ui/EmptyState';
import { SegmentedTabs } from '../components/ui/PremiumCard';

interface NotificationsPageProps {
  state: BtpAppState;
  organizationId: string;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
  onNavigate: (tab: AppTab, projectId?: string) => void;
}

export const NotificationsPage: React.FC<NotificationsPageProps> = ({
  state,
  organizationId,
  onUpdateState,
  onNavigate,
}) => {
  const [levelFilter, setLevelFilter] = useState<'all' | NotificationLevel>('all');
  const [onlyUnread, setOnlyUnread] = useState(false);

  const orgNotifications = useMemo(
    () =>
      filterByOrganization(state.notifications, organizationId).sort((a, b) =>
        b.date.localeCompare(a.date)
      ),
    [state.notifications, organizationId]
  );

  const filtered = useMemo(() => {
    return orgNotifications.filter((n) => {
      if (levelFilter !== 'all' && n.level !== levelFilter) return false;
      if (onlyUnread && n.read) return false;
      return true;
    });
  }, [orgNotifications, levelFilter, onlyUnread]);

  const markAllRead = () => {
    onUpdateState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.organizationId === organizationId ? { ...n, read: true } : n
      ),
    }));
  };

  const toggleRead = (id: string) => {
    onUpdateState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === id ? { ...n, read: !n.read } : n
      ),
    }));
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.06)] flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedTabs
            layoutId="notifications-level-tabs"
            value={levelFilter}
            onChange={setLevelFilter}
            options={[
              { id: 'all', label: 'Toutes' },
              { id: 'urgent', label: 'Urgent' },
              { id: 'attention', label: 'Attention' },
              { id: 'info', label: 'Information' },
            ]}
          />

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#14243A] cursor-pointer">
            <input
              type="checkbox"
              checked={onlyUnread}
              onChange={(e) => setOnlyUnread(e.target.checked)}
              className="rounded border-slate-300 accent-[#FF8A24]"
            />
            Non lues uniquement
          </label>
        </div>

        <button
          type="button"
          onClick={markAllRead}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#14243A] bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors"
        >
          <CheckCheck className="w-4 h-4 text-[#203B59]" />
          Tout marquer comme lu
        </button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Aucune notification"
          description="Toutes les alertes de stock, budget, tâches bloquées et livraisons apparaîtront ici."
        />
      ) : (
        <div className="bg-white border border-slate-200/90 rounded-2xl divide-y divide-slate-100 overflow-hidden shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)]">
          {filtered.map((notif) => {
            const meta = getNotificationLevelMeta(notif.level);
            return (
              <div
                key={notif.id}
                className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                  !notif.read ? 'bg-[#FF8A24]/[0.05]' : 'hover:bg-[#F5F7FA]/70'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusLabel label={meta.label} tone={meta.tone} />
                    <span className="text-xs text-slate-500 font-mono tabular-nums">
                      {formatDateFR(notif.date)}
                    </span>
                    {!notif.read && (
                      <span className="px-2 py-0.5 rounded-md bg-[#FF8A24]/15 text-[#C25400] text-[11px] font-bold">
                        Non lu
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm font-display font-bold text-[#14243A] flex items-center gap-2">
                    <Bell className={`w-3.5 h-3.5 shrink-0 ${!notif.read ? 'text-[#FF8A24]' : 'text-[#7892AA]'}`} />
                    {notif.title}
                  </h3>
                  <p className="text-xs text-slate-600">{notif.message}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => toggleRead(notif.id)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-xl hover:bg-slate-50"
                  >
                    {notif.read ? 'Marquer non lu' : 'Marquer lu'}
                  </button>
                  {notif.linkTab && (
                    <button
                      type="button"
                      onClick={() => onNavigate(notif.linkTab!, notif.projectId)}
                      className="btp-btn-navy inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-xl"
                    >
                      Ouvrir
                      <ArrowRight className="w-3.5 h-3.5 text-[#FFB15C]" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
