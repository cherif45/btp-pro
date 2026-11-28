import React from 'react';
import { motion } from 'motion/react';

export type KpiAccent = 'navy' | 'orange' | 'steel' | 'danger' | 'success';

interface KpiCardProps {
  label: string;
  value: React.ReactNode;
  sublabel?: React.ReactNode;
  icon?: React.ReactNode;
  accent?: KpiAccent;
  onClick?: () => void;
  className?: string;
}

const ACCENT_ICON_STYLES: Record<KpiAccent, string> = {
  navy: 'bg-[#14243A] text-[#FFB15C] border border-[#203B59]',
  orange: 'bg-[#FF8A24]/18 text-[#C25400] border border-[#FF8A24]/45',
  steel: 'bg-[#203B59]/10 text-[#203B59] border border-[#7892AA]/35',
  danger: 'bg-red-50 text-red-700 border border-red-200',
  success: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
};

export const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  sublabel,
  icon,
  accent = 'navy',
  onClick,
  className = '',
}) => {
  const interactive = Boolean(onClick);
  const Wrapper = interactive ? motion.button : motion.div;

  return (
    <Wrapper
      type={interactive ? 'button' : undefined}
      onClick={onClick}
      whileHover={{ y: -2 }}
      transition={{ duration: 0.18, ease: 'easeOut' }}
      className={`group relative overflow-hidden bg-white border border-slate-200/90 rounded-2xl p-5 shadow-[0_2px_10px_-4px_rgba(20,36,58,0.06)] hover:shadow-[0_10px_24px_-8px_rgba(20,36,58,0.14)] hover:border-[#7892AA]/50 transition-colors text-left w-full ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 truncate">
          {label}
        </p>
        {icon && (
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${ACCENT_ICON_STYLES[accent]}`}
          >
            {icon}
          </div>
        )}
      </div>
      <div className="mt-2 text-lg xl:text-[20px] font-display font-extrabold text-[#14243A] tabular-nums leading-tight tracking-tight break-words">
        {value}
      </div>
      {sublabel && (
        <div className="mt-3 pt-2.5 border-t border-slate-100 text-xs text-slate-600 tabular-nums">
          {sublabel}
        </div>
      )}
    </Wrapper>
  );
};

interface ChartCardProps {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const ChartCard: React.FC<ChartCardProps> = ({
  title,
  subtitle,
  action,
  children,
  className = '',
}) => (
  <motion.div
    initial={{ opacity: 0, y: 10 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.28, ease: 'easeOut' }}
    className={`bg-white border border-slate-200/90 rounded-2xl p-5 shadow-[0_2px_12px_-4px_rgba(20,36,58,0.06)] ${className}`}
  >
    <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
      <div className="min-w-0">
        <h3 className="text-base font-display font-bold text-[#14243A] truncate">
          {title}
        </h3>
        {subtitle && (
          <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
    {children}
  </motion.div>
);

interface SegmentedOption<T extends string> {
  id: T;
  label: string;
}

interface SegmentedTabsProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  layoutId?: string;
  className?: string;
}

export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  className = '',
}: SegmentedTabsProps<T>) {
  return (
    <div
      className={`inline-flex flex-wrap items-center gap-1 p-1 bg-[#14243A]/[0.06] border border-slate-200/80 rounded-xl ${className}`}
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`relative px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              active
                ? 'text-[#14243A]'
                : 'text-slate-600 hover:text-[#14243A]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                className="absolute inset-0 bg-white rounded-lg shadow-xs border border-slate-200/80"
                style={{ zIndex: 0 }}
              />
            )}
            <span className="relative z-10">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
