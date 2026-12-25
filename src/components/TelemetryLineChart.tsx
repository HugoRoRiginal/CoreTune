import React, { useMemo, useRef, useState } from 'react';

export interface ChartSeries {
  id: string;
  label: string;
  color: string;
  values: number[];
  unit: string;
  decimals?: number;
  fillArea?: boolean;
  dashed?: boolean;
  strokeWidth?: number;
}

interface TelemetryLineChartProps {
  title: string;
  subtitle?: string;
  labels: string[];
  series: ChartSeries[];
  height?: number;
  yMin?: number;
  yMax?: number;
  yUnit: string;
  referenceLine?: {
    value: number;
    label: string;
    color: string;
  };
  headerRight?: React.ReactNode;
  emptyMessage?: string;
}

export const TelemetryLineChart: React.FC<TelemetryLineChartProps> = ({
  title,
  subtitle,
  labels,
  series,
  height = 240,
  yMin,
  yMax,
  yUnit,
  referenceLine,
  headerRight,
  emptyMessage = 'A aguardar amostras de telemetria...',
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const viewWidth = 820;
  const viewHeight = height;
  const padTop = 16;
  const padRight = 56;
  const padBottom = 28;
  const padLeft = 12;
  const plotW = viewWidth - padLeft - padRight;
  const plotH = viewHeight - padTop - padBottom;

  const pointCount = labels.length;

  const { domainMin, domainMax, yTicks } = useMemo(() => {
    const allValues: number[] = [];
    for (const s of series) {
      for (const v of s.values) {
        if (Number.isFinite(v)) allValues.push(v);
      }
    }
    if (referenceLine && Number.isFinite(referenceLine.value)) {
      allValues.push(referenceLine.value);
    }

    if (allValues.length === 0) {
      return { domainMin: 0, domainMax: 100, yTicks: [0, 25, 50, 75, 100] };
    }

    const rawMin = Math.min(...allValues);
    const rawMax = Math.max(...allValues);
    const span = Math.max(1, rawMax - rawMin);

    const computedMin = yMin !== undefined ? yMin : Math.max(0, Math.floor((rawMin - span * 0.14) * 10) / 10);
    const computedMax = yMax !== undefined ? yMax : Math.ceil((rawMax + span * 0.14) * 10) / 10;
    const safeMax = computedMax <= computedMin ? computedMin + 10 : computedMax;

    const tickCount = 4;
    const ticks: number[] = [];
    for (let i = 0; i <= tickCount; i++) {
      ticks.push(computedMin + ((safeMax - computedMin) * i) / tickCount);
    }

    return { domainMin: computedMin, domainMax: safeMax, yTicks: ticks };
  }, [series, yMin, yMax, referenceLine]);

  const xForIndex = (idx: number): number => {
    if (pointCount <= 1) return padLeft + plotW;
    return padLeft + (idx / (pointCount - 1)) * plotW;
  };

  const yForValue = (val: number): number => {
    const clamped = Math.max(domainMin, Math.min(domainMax, val));
    const ratio = (clamped - domainMin) / Math.max(0.0001, domainMax - domainMin);
    return padTop + plotH - ratio * plotH;
  };

  const xTickIndices = useMemo(() => {
    if (pointCount <= 1) return [0];
    const desired = 5;
    const indices: number[] = [];
    for (let i = 0; i < desired; i++) {
      const idx = Math.round((i * (pointCount - 1)) / (desired - 1));
      if (!indices.includes(idx)) indices.push(idx);
    }
    return indices;
  }, [pointCount]);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (pointCount === 0 || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const relX = ((e.clientX - rect.left) / rect.width) * viewWidth;
    const clamped = Math.max(padLeft, Math.min(padLeft + plotW, relX));
    const ratio = (clamped - padLeft) / plotW;
    const idx = Math.round(ratio * Math.max(0, pointCount - 1));
    setHoverIndex(Math.max(0, Math.min(pointCount - 1, idx)));
  };

  const activeIdx = hoverIndex !== null ? hoverIndex : pointCount > 0 ? pointCount - 1 : null;

  const primarySeries = series[0];
  const stats = useMemo(() => {
    if (!primarySeries || primarySeries.values.length === 0) return null;
    const vals = primarySeries.values;
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    const latest = vals[vals.length - 1];
    return { min, max, avg, latest };
  }, [primarySeries]);

  const formatVal = (val: number, decimals = 1) => {
    return decimals === 0 ? Math.round(val).toString() : val.toFixed(decimals);
  };

  return (
    <section className="bg-[#121721] border border-[#1E2633] rounded-xl p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <h3 className="text-sm font-semibold text-[#F1F5F9] tracking-tight">{title}</h3>
            {activeIdx !== null && labels[activeIdx] && (
              <span className="text-xs font-mono tabular-nums text-[#64748B]">
                {hoverIndex !== null ? `Amostra ${labels[activeIdx]}` : `Atualizado ${labels[activeIdx]}`}
              </span>
            )}
          </div>
          {subtitle && <p className="text-xs text-[#94A3B8] mt-1">{subtitle}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-4">
          {headerRight}
          {stats && primarySeries && (
            <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-[#94A3B8]">
              <span>
                Mín{' '}
                <strong className="text-[#CBD5E1] font-medium">
                  {formatVal(stats.min, primarySeries.decimals ?? 1)}
                </strong>
              </span>
              <span aria-hidden="true" className="text-[#334155]">
                ·
              </span>
              <span>
                Méd{' '}
                <strong className="text-[#CBD5E1] font-medium">
                  {formatVal(stats.avg, primarySeries.decimals ?? 1)}
                </strong>
              </span>
              <span aria-hidden="true" className="text-[#334155]">
                ·
              </span>
              <span>
                Máx{' '}
                <strong className="text-[#F1F5F9] font-semibold">
                  {formatVal(stats.max, primarySeries.decimals ?? 1)} {primarySeries.unit}
                </strong>
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Interactive legend & live/hovered numeric readout */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
        {series.map((s) => {
          const val = activeIdx !== null ? s.values[activeIdx] : undefined;
          return (
            <div key={s.id} className="flex items-center gap-2">
              <span
                className="inline-block w-3 h-0.5 shrink-0"
                style={{
                  backgroundColor: s.dashed ? 'transparent' : s.color,
                  borderTop: s.dashed ? `2px dashed ${s.color}` : undefined,
                }}
              />
              <span className="text-[#94A3B8]">{s.label}</span>
              <span className="font-mono tabular-nums font-semibold text-[#F1F5F9]">
                {val !== undefined ? `${formatVal(val, s.decimals ?? 1)} ${s.unit}` : '—'}
              </span>
            </div>
          );
        })}
        {referenceLine && (
          <div className="flex items-center gap-2">
            <span
              className="inline-block w-3 h-0 border-t border-dashed shrink-0"
              style={{ borderColor: referenceLine.color }}
            />
            <span className="text-[#94A3B8]">{referenceLine.label}</span>
            <span className="font-mono tabular-nums text-[#CBD5E1]">
              {referenceLine.value} {yUnit}
            </span>
          </div>
        )}
      </div>

      {/* SVG Plot Viewport */}
      <div className="w-full overflow-hidden">
        {pointCount < 2 ? (
          <div
            className="w-full flex items-center justify-center text-xs text-[#64748B] border border-dashed border-[#1E2633] rounded-lg"
            style={{ height: `${height}px` }}
          >
            {emptyMessage}
          </div>
        ) : (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${viewWidth} ${viewHeight}`}
            className="w-full h-auto block cursor-crosshair select-none"
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoverIndex(null)}
            role="img"
            aria-label={title}
          >
            <defs>
              {series
                .filter((s) => s.fillArea)
                .map((s) => (
                  <linearGradient key={`grad-${s.id}`} id={`grad-${s.id}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={s.color} stopOpacity="0.22" />
                    <stop offset="100%" stopColor={s.color} stopOpacity="0.0" />
                  </linearGradient>
                ))}
            </defs>

            {/* Horizontal grid lines + Y axis ticks */}
            {yTicks.map((tick, idx) => {
              const y = yForValue(tick);
              return (
                <g key={`ytick-${idx}`}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={padLeft + plotW}
                    y2={y}
                    stroke="#1E2633"
                    strokeWidth="1"
                  />
                  <text
                    x={padLeft + plotW + 8}
                    y={y + 4}
                    fill="#64748B"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {Number.isInteger(tick) ? tick : tick.toFixed(1)}
                    {yUnit}
                  </text>
                </g>
              );
            })}

            {/* Reference threshold line (e.g. throttle limit) */}
            {referenceLine && referenceLine.value >= domainMin && referenceLine.value <= domainMax && (
              <g>
                <line
                  x1={padLeft}
                  y1={yForValue(referenceLine.value)}
                  x2={padLeft + plotW}
                  y2={yForValue(referenceLine.value)}
                  stroke={referenceLine.color}
                  strokeWidth="1.25"
                  strokeDasharray="4 4"
                  opacity="0.8"
                />
              </g>
            )}

            {/* Series area fills */}
            {series.map((s) => {
              if (!s.fillArea || s.values.length < 2) return null;
              const pts = s.values.map((v, i) => `${xForIndex(i).toFixed(1)},${yForValue(v).toFixed(1)}`);
              const areaPath = `M ${xForIndex(0).toFixed(1)},${(padTop + plotH).toFixed(1)} L ${pts.join(' L ')} L ${xForIndex(s.values.length - 1).toFixed(1)},${(padTop + plotH).toFixed(1)} Z`;
              return <path key={`area-${s.id}`} d={areaPath} fill={`url(#grad-${s.id})`} />;
            })}

            {/* Series polylines */}
            {series.map((s) => {
              if (s.values.length < 2) return null;
              const pts = s.values
                .map((v, i) => `${xForIndex(i).toFixed(1)},${yForValue(v).toFixed(1)}`)
                .join(' ');
              return (
                <polyline
                  key={`line-${s.id}`}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={s.strokeWidth ?? 1.8}
                  strokeDasharray={s.dashed ? '4 3' : undefined}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={pts}
                />
              );
            })}

            {/* X-axis labels */}
            {xTickIndices.map((idx) => (
              <text
                key={`xtick-${idx}`}
                x={xForIndex(idx)}
                y={viewHeight - 6}
                textAnchor={idx === 0 ? 'start' : idx === pointCount - 1 ? 'end' : 'middle'}
                fill="#64748B"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
              >
                {labels[idx] || ''}
              </text>
            ))}

            {/* Hover vertical crosshair and focus markers */}
            {hoverIndex !== null && hoverIndex < pointCount && (
              <g>
                <line
                  x1={xForIndex(hoverIndex)}
                  y1={padTop}
                  x2={xForIndex(hoverIndex)}
                  y2={padTop + plotH}
                  stroke="#475569"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                {series.map((s) => {
                  const val = s.values[hoverIndex];
                  if (val === undefined) return null;
                  return (
                    <circle
                      key={`dot-${s.id}`}
                      cx={xForIndex(hoverIndex)}
                      cy={yForValue(val)}
                      r="3.5"
                      fill="#0B0E14"
                      stroke={s.color}
                      strokeWidth="2"
                    />
                  );
                })}
              </g>
            )}
          </svg>
        )}
      </div>
    </section>
  );
};
