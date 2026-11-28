import React from 'react';

interface TooltipPayloadEntry {
  name?: string;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
  payload?: Record<string, unknown>;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string | number;
  valueFormatter?: (value: number, name: string, entry: TooltipPayloadEntry) => string;
  labelFormatter?: (label: string | number, payload?: TooltipPayloadEntry[]) => string;
  footerText?: string;
}

export const ChartTooltip: React.FC<ChartTooltipProps> = ({
  active,
  payload,
  label,
  valueFormatter,
  labelFormatter,
  footerText,
}) => {
  if (!active || !payload || payload.length === 0) return null;

  const formattedLabel = labelFormatter
    ? labelFormatter(label ?? '', payload)
    : label !== undefined && label !== ''
      ? String(label)
      : undefined;

  return (
    <div className="min-w-[175px] max-w-[260px] rounded-xl bg-[#14243A]/95 backdrop-blur-md border border-[#203B59] px-3.5 py-2.5 shadow-xl text-white">
      {formattedLabel && (
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#FFB15C] pb-1.5 mb-1.5 border-b border-[#203B59]">
          {formattedLabel}
        </p>
      )}
      <div className="space-y-1.5">
        {payload.map((entry, idx) => {
          const numericVal = Number(entry.value ?? 0);
          const name = String(entry.name ?? entry.dataKey ?? 'Valeur');
          const formattedValue = valueFormatter
            ? valueFormatter(numericVal, name, entry)
            : new Intl.NumberFormat('fr-FR').format(numericVal);
          return (
            <div key={`${name}-${idx}`} className="flex items-center justify-between gap-4 text-xs">
              <span className="flex items-center gap-2 text-slate-200 truncate">
                <span
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: entry.color || '#FF8A24' }}
                />
                <span className="truncate">{name}</span>
              </span>
              <span className="font-mono font-semibold text-white tabular-nums shrink-0">
                {formattedValue}
              </span>
            </div>
          );
        })}
      </div>
      {footerText && (
        <p className="mt-2 pt-1.5 border-t border-[#203B59] text-[10px] text-[#9BB2C7]">
          {footerText}
        </p>
      )}
    </div>
  );
};
