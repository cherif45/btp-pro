import React from 'react';
import { ChevronLeft, ChevronRight, FolderOpen } from 'lucide-react';

interface EmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  actionLabel,
  onAction,
}) => (
  <div className="flex flex-col items-center justify-center py-12 px-6 text-center bg-white border border-slate-200/90 rounded-2xl shadow-[0_2px_10px_-4px_rgba(20,36,58,0.05)]">
    <div className="w-12 h-12 rounded-2xl bg-[#14243A] text-[#FFB15C] flex items-center justify-center mb-3.5 shadow-sm">
      <FolderOpen className="w-5 h-5" />
    </div>
    <h3 className="text-base font-display font-bold text-[#14243A]">{title}</h3>
    <p className="mt-1.5 text-sm text-slate-600 max-w-md">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-5 px-4 py-2 text-sm btp-btn-primary rounded-xl whitespace-nowrap"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

interface PaginationProps {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
}

export const Pagination: React.FC<PaginationProps> = ({
  page,
  pageSize,
  totalItems,
  onPageChange,
}) => {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-slate-200 bg-[#F5F7FA]/80 text-xs text-slate-600">
      <span className="tabular-nums font-medium">
        Page {page} sur {totalPages} · {totalItems} élément{totalItems > 1 ? 's' : ''}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page <= 1}
          aria-label="Page précédente"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white rounded-lg font-medium text-[#14243A] hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none transition-colors"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Précédent
        </button>
        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          aria-label="Page suivante"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white rounded-lg font-medium text-[#14243A] hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none transition-colors"
        >
          Suivant
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
