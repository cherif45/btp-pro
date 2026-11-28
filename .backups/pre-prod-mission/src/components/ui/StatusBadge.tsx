import React from 'react';
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  PauseCircle,
  XCircle,
} from 'lucide-react';
import type {
  ExpenseStatus,
  NotificationLevel,
  OrderStatus,
  ProjectStatus,
  TaskStatus,
} from '../../types/btp';

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const TONE_CLASSES: Record<Tone, string> = {
  success: 'text-emerald-800 bg-emerald-50 border-emerald-200/90',
  warning: 'text-[#9A4200] bg-[#FF8A24]/15 border-[#FF8A24]/45',
  danger: 'text-red-700 bg-red-50 border-red-200',
  info: 'text-[#14243A] bg-[#203B59]/10 border-[#7892AA]/35',
  neutral: 'text-slate-600 bg-slate-100 border-slate-200',
};

const TONE_ICONS: Record<Tone, React.ReactNode> = {
  success: <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" />,
  warning: <Clock className="w-3.5 h-3.5 shrink-0 text-[#D96500]" />,
  danger: <AlertCircle className="w-3.5 h-3.5 shrink-0 text-red-600" />,
  info: <PauseCircle className="w-3.5 h-3.5 shrink-0 text-[#203B59]" />,
  neutral: <XCircle className="w-3.5 h-3.5 shrink-0 text-slate-500" />,
};

export const StatusLabel: React.FC<{ label: string; tone: Tone }> = ({
  label,
  tone,
}) => (
  <span
    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-semibold border rounded-md whitespace-nowrap shrink-0 ${TONE_CLASSES[tone]}`}
  >
    {TONE_ICONS[tone]}
    {label}
  </span>
);

export function getProjectStatusMeta(status: ProjectStatus): {
  label: string;
  tone: Tone;
} {
  switch (status) {
    case 'en_cours':
      return { label: 'En cours', tone: 'info' };
    case 'termine':
      return { label: 'Terminé', tone: 'success' };
    case 'en_retard':
      return { label: 'En retard', tone: 'danger' };
    case 'planifie':
      return { label: 'Planifié', tone: 'neutral' };
  }
}

export function getTaskStatusMeta(status: TaskStatus): {
  label: string;
  tone: Tone;
} {
  switch (status) {
    case 'a_faire':
      return { label: 'À faire', tone: 'neutral' };
    case 'en_cours':
      return { label: 'En cours', tone: 'info' };
    case 'en_attente':
      return { label: 'En attente', tone: 'warning' };
    case 'bloque':
      return { label: 'Bloqué', tone: 'danger' };
    case 'termine':
      return { label: 'Terminé', tone: 'success' };
  }
}

export function getExpenseStatusMeta(status: ExpenseStatus): {
  label: string;
  tone: Tone;
} {
  switch (status) {
    case 'payee':
      return { label: 'Payée', tone: 'success' };
    case 'validee':
      return { label: 'Validée', tone: 'info' };
    case 'en_attente':
      return { label: 'En attente', tone: 'warning' };
    case 'annulee':
      return { label: 'Annulée', tone: 'neutral' };
  }
}

export function getOrderStatusMeta(status: OrderStatus): {
  label: string;
  tone: Tone;
} {
  switch (status) {
    case 'brouillon':
      return { label: 'Brouillon', tone: 'neutral' };
    case 'validee':
      return { label: 'Validée', tone: 'info' };
    case 'envoyee':
      return { label: 'Envoyée', tone: 'info' };
    case 'livraison_partielle':
      return { label: 'Livraison partielle', tone: 'warning' };
    case 'livree':
      return { label: 'Livrée', tone: 'success' };
    case 'annulee':
      return { label: 'Annulée', tone: 'danger' };
  }
}

export function getNotificationLevelMeta(level: NotificationLevel): {
  label: string;
  tone: Tone;
} {
  switch (level) {
    case 'urgent':
      return { label: 'Urgent', tone: 'danger' };
    case 'attention':
      return { label: 'Attention', tone: 'warning' };
    case 'info':
      return { label: 'Information', tone: 'info' };
  }
}
