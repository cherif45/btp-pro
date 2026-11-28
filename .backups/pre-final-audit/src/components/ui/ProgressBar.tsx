import React from 'react';

interface ProgressBarProps {
  label: string;
  percent: number;
  sublabel?: string;
  tone?: 'physical' | 'budget' | 'danger' | 'neutral';
  size?: 'sm' | 'md';
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  label,
  percent,
  sublabel,
  tone = 'physical',
  size = 'md',
}) => {
  const safePercent = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));

  const barStyle =
    tone === 'danger' || (tone === 'budget' && percent > 100)
      ? 'bg-red-600'
      : tone === 'budget'
        ? percent > 85
          ? 'bg-[#FF8A24]'
          : 'bg-gradient-to-r from-[#FF8A24] to-[#FFB15C]'
        : tone === 'physical'
          ? 'bg-gradient-to-r from-[#14243A] to-[#203B59]'
          : 'bg-[#7892AA]';

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-slate-700 truncate">{label}</span>
        <span className="font-mono font-bold text-[#14243A] tabular-nums shrink-0">
          {percent.toFixed(1).replace(/\.0$/, '')}%
        </span>
      </div>
      <div
        className={`w-full bg-slate-200/80 rounded-full overflow-hidden ${
          size === 'sm' ? 'h-1.5' : 'h-2.5'
        }`}
        role="progressbar"
        aria-valuenow={Math.round(safePercent)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <div
          className={`h-full origin-left rounded-full transition-transform duration-500 ease-out ${barStyle}`}
          style={{ transform: `scaleX(${safePercent / 100})` }}
        />
      </div>
      {sublabel && (
        <p className="text-[11px] text-slate-500 tabular-nums">{sublabel}</p>
      )}
    </div>
  );
};
