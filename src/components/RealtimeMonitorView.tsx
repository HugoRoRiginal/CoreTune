import React, { useMemo, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import type { GovernorProfile, HistorySample, TelemetrySnapshot } from '../types/telemetry';
import { TelemetryLineChart, type ChartSeries } from './TelemetryLineChart';

interface RealtimeMonitorViewProps {
  snapshot: TelemetrySnapshot;
  history: HistorySample[];
  isPaused: boolean;
  onTogglePause: () => void;
  pollIntervalMs: number;
  onChangePollInterval: (ms: number) => void;
  windowSize: number;
  onChangeWindowSize: (samples: number) => void;
  onClearHistory: () => void;
  onSelectProfile: (profile: GovernorProfile) => void;
  busyAction: string | null;
}

const CORE_PALETTE = [
  '#38BDF8',
  '#818CF8',
  '#34D399',
  '#FBBF24',
  '#F472B6',
  '#FB923C',
  '#2DD4BF',
  '#F87171',
];

export const RealtimeMonitorView: React.FC<RealtimeMonitorViewProps> = ({
  snapshot,
  history,
  isPaused,
  onTogglePause,
  pollIntervalMs,
  onChangePollInterval,
  windowSize,
  onChangeWindowSize,
  onClearHistory,
  onSelectProfile,
  busyAction,
}) => {
  const [batteryMetric, setBatteryMetric] = useState<'watts' | 'ma' | 'level'>('watts');
  const [freqViewMode, setFreqViewMode] = useState<'all-cores' | 'summary'>('all-cores');
  const [showBatteryTempOnThermal, setShowBatteryTempOnThermal] = useState(true);
  const [hiddenCores, setHiddenCores] = useState<number[]>([]);

  const visibleSamples = useMemo(() => {
    return history.slice(-windowSize);
  }, [history, windowSize]);

  const labels = useMemo(() => visibleSamples.map((s) => s.label), [visibleSamples]);

  const thermalSeries = useMemo<ChartSeries[]>(() => {
    const list: ChartSeries[] = [
      {
        id: 'cpu-pkg',
        label: 'CPU Pacote',
        color: '#F59E0B',
        values: visibleSamples.map((s) => s.cpuPackageTempC),
        unit: '°C',
        decimals: 1,
        fillArea: true,
        strokeWidth: 2,
      },
      {
        id: 'cpu-peak',
        label: 'Núcleo Pico',
        color: '#EF4444',
        values: visibleSamples.map((s) => s.cpuPeakTempC),
        unit: '°C',
        decimals: 1,
        dashed: true,
        strokeWidth: 1.5,
      },
    ];

    if (showBatteryTempOnThermal) {
      list.push({
        id: 'bat-temp',
        label: 'Bateria',
        color: '#10B981',
        values: visibleSamples.map((s) => s.batteryTempC),
        unit: '°C',
        decimals: 1,
        strokeWidth: 1.5,
      });
    }
    return list;
  }, [visibleSamples, showBatteryTempOnThermal]);

  const batterySeries = useMemo<ChartSeries[]>(() => {
    if (batteryMetric === 'ma') {
      return [
        {
          id: 'bat-ma',
          label: 'Corrente Instantânea',
          color: '#38BDF8',
          values: visibleSamples.map((s) => s.batteryCurrentMa),
          unit: 'mA',
          decimals: 0,
          fillArea: true,
          strokeWidth: 2,
        },
      ];
    }
    if (batteryMetric === 'level') {
      return [
        {
          id: 'bat-level',
          label: 'Carga da Bateria',
          color: '#10B981',
          values: visibleSamples.map((s) => s.batteryLevelPercent),
          unit: '%',
          decimals: 1,
          fillArea: true,
          strokeWidth: 2,
        },
      ];
    }
    return [
      {
        id: 'bat-watts',
        label: 'Consumo Energético',
        color: '#38BDF8',
        values: visibleSamples.map((s) => s.batteryPowerWatts),
        unit: 'W',
        decimals: 2,
        fillArea: true,
        strokeWidth: 2,
      },
    ];
  }, [visibleSamples, batteryMetric]);

  const frequencySeries = useMemo<ChartSeries[]>(() => {
    if (freqViewMode === 'summary') {
      return [
        {
          id: 'avg-freq',
          label: 'Média dos Núcleos',
          color: '#38BDF8',
          values: visibleSamples.map((s) => s.avgFreqMhz),
          unit: 'MHz',
          decimals: 0,
          fillArea: true,
          strokeWidth: 2,
        },
        {
          id: 'max-core-freq',
          label: 'Núcleo Mais Rápido',
          color: '#F59E0B',
          values: visibleSamples.map((s) =>
            s.coreFreqsMhz.length > 0 ? Math.max(...s.coreFreqsMhz) : s.avgFreqMhz
          ),
          unit: 'MHz',
          decimals: 0,
          dashed: true,
          strokeWidth: 1.5,
        },
      ];
    }

    return snapshot.cores
      .filter((core) => !hiddenCores.includes(core.id))
      .map((core) => ({
        id: `core-${core.id}`,
        label: `CPU ${core.id}`,
        color: CORE_PALETTE[core.id % CORE_PALETTE.length],
        values: visibleSamples.map((s) => s.coreFreqsMhz[core.id] ?? core.curFreqMhz),
        unit: 'MHz',
        decimals: 0,
        strokeWidth: 1.6,
      }));
  }, [visibleSamples, freqViewMode, snapshot.cores, hiddenCores]);

  const toggleCoreLine = (coreId: number) => {
    setHiddenCores((prev) =>
      prev.includes(coreId) ? prev.filter((id) => id !== coreId) : [...prev, coreId]
    );
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Control Strip: Quick Governor Switch + Sampling & Window Controls */}
      <div className="bg-[#121721] border border-[#1E2633] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-medium text-[#94A3B8]">Governador ao vivo</span>
          <div className="inline-flex items-center p-1 bg-[#0B0E14] border border-[#1E2633] rounded-lg">
            {(
              [
                { id: 'powersave', label: 'Economia' },
                { id: 'balanced', label: 'Equilibrado' },
                { id: 'performance', label: 'Performance' },
              ] as const
            ).map((item) => {
              const active = snapshot.activeProfile === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => onSelectProfile(item.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? item.id === 'performance'
                        ? 'bg-[#F59E0B] text-[#0B0E14]'
                        : item.id === 'powersave'
                          ? 'bg-[#10B981] text-[#0B0E14]'
                          : 'bg-[#38BDF8] text-[#0B0E14]'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          {!snapshot.root.granted && (
            <span className="text-xs text-[#F59E0B]">
              Autorize o acesso root para alternar o perfil
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Polling Interval */}
          <div className="inline-flex items-center p-1 bg-[#0B0E14] border border-[#1E2633] rounded-lg">
            {[
              { ms: 1000, label: '1s' },
              { ms: 2000, label: '2s' },
              { ms: 5000, label: '5s' },
            ].map((opt) => (
              <button
                key={opt.ms}
                type="button"
                onClick={() => onChangePollInterval(opt.ms)}
                className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  pollIntervalMs === opt.ms
                    ? 'bg-[#1E2633] text-[#F1F5F9]'
                    : 'text-[#64748B] hover:text-[#CBD5E1]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Window Duration */}
          <div className="inline-flex items-center p-1 bg-[#0B0E14] border border-[#1E2633] rounded-lg">
            {[
              { count: 60, label: '60s' },
              { count: 180, label: '3m' },
              { count: 300, label: '5m' },
            ].map((opt) => (
              <button
                key={opt.count}
                type="button"
                onClick={() => onChangeWindowSize(opt.count)}
                className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  windowSize === opt.count
                    ? 'bg-[#1E2633] text-[#F1F5F9]'
                    : 'text-[#64748B] hover:text-[#CBD5E1]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onTogglePause}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#1E2633] bg-[#0B0E14] text-[#F1F5F9] hover:border-[#334155] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPaused ? <Play className="w-3.5 h-3.5 text-[#10B981]" /> : <Pause className="w-3.5 h-3.5 text-[#F59E0B]" />}
            {isPaused ? 'Retomar' : 'Pausar'}
          </button>

          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#1E2633] bg-[#0B0E14] text-[#94A3B8] hover:text-[#F1F5F9] hover:border-[#334155] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Limpar
          </button>
        </div>
      </div>

      {/* Live Numeric Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#121721] border border-[#1E2633] rounded-xl p-4">
          <div className="text-xs text-[#94A3B8]">Temperatura CPU (Pacote)</div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span
              className={`text-2xl font-mono font-semibold tabular-nums ${
                snapshot.cpuPackageTempC >= snapshot.throttleLimitC
                  ? 'text-[#EF4444]'
                  : snapshot.cpuPackageTempC >= 68
                    ? 'text-[#F59E0B]'
                    : 'text-[#F1F5F9]'
              }`}
            >
              {snapshot.cpuPackageTempC.toFixed(1)}
            </span>
            <span className="text-xs font-mono text-[#64748B]">°C</span>
          </div>
          <div className="mt-1 text-xs text-[#64748B] font-mono tabular-nums">
            Pico {snapshot.cpuPeakTempC.toFixed(1)} °C · Limite {snapshot.throttleLimitC} °C
          </div>
        </div>

        <div className="bg-[#121721] border border-[#1E2633] rounded-xl p-4">
          <div className="text-xs text-[#94A3B8]">Consumo de Bateria</div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-mono font-semibold tabular-nums text-[#38BDF8]">
              {snapshot.battery.powerWatts.toFixed(2)}
            </span>
            <span className="text-xs font-mono text-[#64748B]">W</span>
          </div>
          <div className="mt-1 text-xs text-[#64748B] font-mono tabular-nums">
            {snapshot.battery.currentMa} mA · {snapshot.battery.voltageMv} mV
          </div>
        </div>

        <div className="bg-[#121721] border border-[#1E2633] rounded-xl p-4">
          <div className="text-xs text-[#94A3B8]">Frequência Média dos Núcleos</div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-mono font-semibold tabular-nums text-[#F1F5F9]">
              {snapshot.avgFreqMhz}
            </span>
            <span className="text-xs font-mono text-[#64748B]">MHz</span>
          </div>
          <div className="mt-1 text-xs text-[#64748B] font-mono tabular-nums">
            Carga {snapshot.cpuAvgLoadPercent.toFixed(0)}% · {snapshot.activeGovernor}
          </div>
        </div>

        <div className="bg-[#121721] border border-[#1E2633] rounded-xl p-4">
          <div className="text-xs text-[#94A3B8]">Bateria & Estado Térmico</div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-mono font-semibold tabular-nums text-[#10B981]">
              {snapshot.battery.levelPercent.toFixed(0)}
            </span>
            <span className="text-xs font-mono text-[#64748B]">%</span>
          </div>
          <div className="mt-1 text-xs text-[#64748B] font-mono tabular-nums">
            {snapshot.battery.tempC.toFixed(1)} °C · {snapshot.battery.status}
          </div>
        </div>
      </div>

      {/* Chart 1: CPU Temperature over Time (Primary Full-Width Anchor) */}
      <TelemetryLineChart
        title="Temperatura da CPU ao longo do tempo"
        subtitle="Evolução térmica do pacote CPU, núcleo mais quente e célula de bateria face ao limite de estrangulamento."
        labels={labels}
        series={thermalSeries}
        height={240}
        yMin={20}
        yMax={Math.max(95, snapshot.throttleLimitC + 10)}
        yUnit="°C"
        referenceLine={{
          value: snapshot.throttleLimitC,
          label: 'Limite térmico',
          color: '#EF4444',
        }}
        headerRight={
          <button
            type="button"
            onClick={() => setShowBatteryTempOnThermal((v) => !v)}
            className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showBatteryTempOnThermal
                ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]'
                : 'border-[#1E2633] bg-[#0B0E14] text-[#94A3B8]'
            }`}
          >
            {showBatteryTempOnThermal ? 'Ocultar temp. bateria' : 'Mostrar temp. bateria'}
          </button>
        }
      />

      {/* Chart 2 & Chart 3: Battery Consumption + Core Frequencies */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <TelemetryLineChart
          title="Consumo de Bateria"
          subtitle="Monitorize a potência instantânea (W), corrente elétrica (mA) ou variação do nível de carga (%)."
          labels={labels}
          series={batterySeries}
          height={230}
          yMin={batteryMetric === 'level' ? 0 : 0}
          yMax={batteryMetric === 'level' ? 100 : undefined}
          yUnit={batteryMetric === 'watts' ? 'W' : batteryMetric === 'ma' ? 'mA' : '%'}
          headerRight={
            <div className="inline-flex items-center p-0.5 bg-[#0B0E14] border border-[#1E2633] rounded-md">
              {(
                [
                  { id: 'watts', label: 'Potência (W)' },
                  { id: 'ma', label: 'Corrente (mA)' },
                  { id: 'level', label: 'Carga (%)' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setBatteryMetric(tab.id)}
                  className={`px-2 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    batteryMetric === tab.id
                      ? 'bg-[#1E2633] text-[#F1F5F9]'
                      : 'text-[#64748B] hover:text-[#CBD5E1]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          }
        />

        <div className="flex flex-col gap-3">
          <TelemetryLineChart
            title="Frequência dos Núcleos"
            subtitle="Variação da frequência de relógio (MHz) por núcleo individual ou agregado global."
            labels={labels}
            series={frequencySeries}
            height={230}
            yMin={0}
            yUnit=" MHz"
            headerRight={
              <div className="inline-flex items-center p-0.5 bg-[#0B0E14] border border-[#1E2633] rounded-md">
                <button
                  type="button"
                  onClick={() => setFreqViewMode('all-cores')}
                  className={`px-2 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    freqViewMode === 'all-cores'
                      ? 'bg-[#1E2633] text-[#F1F5F9]'
                      : 'text-[#64748B] hover:text-[#CBD5E1]'
                  }`}
                >
                  Por núcleo
                </button>
                <button
                  type="button"
                  onClick={() => setFreqViewMode('summary')}
                  className={`px-2 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    freqViewMode === 'summary'
                      ? 'bg-[#1E2633] text-[#F1F5F9]'
                      : 'text-[#64748B] hover:text-[#CBD5E1]'
                  }`}
                >
                  Média e Pico
                </button>
              </div>
            }
          />

          {/* Interactive Core Filter Bar when viewing per-core series */}
          {freqViewMode === 'all-cores' && (
            <div className="bg-[#121721] border border-[#1E2633] rounded-xl px-4 py-3 flex flex-wrap items-center gap-2">
              <span className="text-xs text-[#64748B] mr-1">Filtrar núcleos:</span>
              {snapshot.cores.map((core) => {
                const visible = !hiddenCores.includes(core.id);
                const color = CORE_PALETTE[core.id % CORE_PALETTE.length];
                return (
                  <button
                    key={core.id}
                    type="button"
                    onClick={() => toggleCoreLine(core.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono tabular-nums rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      visible
                        ? 'bg-[#0B0E14] border-[#334155] text-[#F1F5F9]'
                        : 'bg-transparent border-[#1E2633] text-[#475569]'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: visible ? color : '#334155' }}
                    />
                    CPU {core.id}
                  </button>
                );
              })}
              {hiddenCores.length > 0 && (
                <button
                  type="button"
                  onClick={() => setHiddenCores([])}
                  className="text-xs text-[#38BDF8] hover:underline ml-auto whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Mostrar todos
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
