import React, { useMemo } from 'react';
import { ArrowRight, Battery, Cpu, Flame, ShieldCheck, ShieldOff } from 'lucide-react';
import type { GovernorProfile, HistorySample, TelemetrySnapshot } from '../types/telemetry';
import { TelemetryLineChart } from './TelemetryLineChart';

interface OverviewViewProps {
  snapshot: TelemetrySnapshot;
  history: HistorySample[];
  busyAction: string | null;
  onSelectProfile: (profile: GovernorProfile) => void;
  onRequestRoot: (mode: 'system' | 'sandbox') => void;
  onNavigate: (tab: 'overview' | 'realtime' | 'cpu' | 'thermal' | 'root') => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  snapshot,
  history,
  busyAction,
  onSelectProfile,
  onRequestRoot,
  onNavigate,
}) => {
  const recent = useMemo(() => history.slice(-60), [history]);
  const labels = useMemo(() => recent.map((s) => s.label), [recent]);

  const cpuTempSeries = useMemo(
    () => [
      {
        id: 'overview-cpu-temp',
        label: 'CPU Pacote',
        color: '#F59E0B',
        values: recent.map((s) => s.cpuPackageTempC),
        unit: '°C',
        decimals: 1,
        fillArea: true,
        strokeWidth: 2,
      },
      {
        id: 'overview-bat-temp',
        label: 'Bateria',
        color: '#10B981',
        values: recent.map((s) => s.batteryTempC),
        unit: '°C',
        decimals: 1,
        strokeWidth: 1.5,
      },
    ],
    [recent]
  );

  const isPerf = snapshot.activeProfile === 'performance';
  const isBal = snapshot.activeProfile === 'balanced';

  return (
    <div className="flex flex-col gap-6">
      {/* Primary Focal Anchor: Balance <-> Performance Governor Switcher */}
      <section className="bg-[#121721] border border-[#1E2633] rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="max-w-xl">
            <div className="text-xs font-mono text-[#94A3B8]">
              Governador Linux · {snapshot.root.cpuModel}
            </div>
            <h1 className="text-2xl font-semibold text-[#F1F5F9] tracking-tight mt-1.5 text-balance">
              Controlo de Governador e Telemetria Root
            </h1>
            <p className="text-sm text-[#94A3B8] mt-2 leading-relaxed">
              Alterne instantaneamente entre <strong className="text-[#F1F5F9] font-medium">Equilibrado (schedutil)</strong> e{' '}
              <strong className="text-[#F1F5F9] font-medium">Performance</strong> para ajustar o comportamento dos núcleos e acompanhe o impacto térmico e energético em tempo real.
            </p>
          </div>

          <div className="flex flex-col items-start lg:items-end gap-3 shrink-0">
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
                    className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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

            {!snapshot.root.granted ? (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="text-[#F59E0B]">Acesso root pendente</span>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => onRequestRoot('sandbox')}
                  className="text-[#38BDF8] hover:underline font-medium whitespace-nowrap cursor-pointer"
                >
                  Autorizar Root (Bancada)
                </button>
                <span aria-hidden="true" className="text-[#334155]">
                  ·
                </span>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => onRequestRoot('system')}
                  className="text-[#CBD5E1] hover:underline whitespace-nowrap cursor-pointer"
                >
                  Testar su do sistema
                </button>
              </div>
            ) : (
              <div className="text-xs font-mono text-[#94A3B8]">
                Ativo: <span className={isPerf ? 'text-[#F59E0B]' : isBal ? 'text-[#38BDF8]' : 'text-[#10B981]'}>{snapshot.activeGovernor}</span> ·{' '}
                {snapshot.root.mode === 'system-root'
                  ? 'Escrita direta sysfs (UID 0)'
                  : snapshot.root.mode === 'su-binary'
                    ? 'Execução via su'
                    : 'Sessão Root Bancada'}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 4-Column Hardware KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('thermal')}
          className="text-left bg-[#121721] border border-[#1E2633] hover:border-[#334155] rounded-xl p-5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-[#94A3B8]">
            <span>Temperatura CPU</span>
            <Flame className="w-4 h-4 text-[#F59E0B]" />
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span
              className={`text-3xl font-mono font-semibold tabular-nums ${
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
          <div className="mt-2 text-xs text-[#64748B] font-mono tabular-nums">
            Pico {snapshot.cpuPeakTempC.toFixed(1)} °C · Corte {snapshot.throttleLimitC} °C
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('thermal')}
          className="text-left bg-[#121721] border border-[#1E2633] hover:border-[#334155] rounded-xl p-5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-[#94A3B8]">
            <span>Bateria</span>
            <Battery className="w-4 h-4 text-[#10B981]" />
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="text-3xl font-mono font-semibold tabular-nums text-[#10B981]">
              {snapshot.battery.levelPercent.toFixed(0)}
            </span>
            <span className="text-xs font-mono text-[#64748B]">%</span>
            <span className="text-xs font-mono tabular-nums text-[#94A3B8] ml-auto">
              {snapshot.battery.tempC.toFixed(1)} °C
            </span>
          </div>
          <div className="mt-2 text-xs text-[#64748B] font-mono tabular-nums">
            {snapshot.battery.powerWatts.toFixed(2)} W · {snapshot.battery.status}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('cpu')}
          className="text-left bg-[#121721] border border-[#1E2633] hover:border-[#334155] rounded-xl p-5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-[#94A3B8]">
            <span>Frequência Média</span>
            <Cpu className="w-4 h-4 text-[#38BDF8]" />
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="text-3xl font-mono font-semibold tabular-nums text-[#F1F5F9]">
              {snapshot.avgFreqMhz}
            </span>
            <span className="text-xs font-mono text-[#64748B]">MHz</span>
          </div>
          <div className="mt-2 text-xs text-[#64748B] font-mono tabular-nums">
            Carga {snapshot.cpuAvgLoadPercent.toFixed(0)}% · {snapshot.cores.length} núcleos
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('root')}
          className="text-left bg-[#121721] border border-[#1E2633] hover:border-[#334155] rounded-xl p-5 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-[#94A3B8]">
            <span>Acesso Root</span>
            {snapshot.root.granted ? (
              <ShieldCheck className="w-4 h-4 text-[#10B981]" />
            ) : (
              <ShieldOff className="w-4 h-4 text-[#F59E0B]" />
            )}
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span
              className={`text-xl font-semibold ${
                snapshot.root.granted ? 'text-[#10B981]' : 'text-[#F59E0B]'
              }`}
            >
              {snapshot.root.granted ? 'Autorizado' : 'Bloqueado'}
            </span>
          </div>
          <div className="mt-2 text-xs text-[#64748B] font-mono truncate">
            {snapshot.root.mode === 'system-root'
              ? 'UID 0 · sysfs nativo'
              : snapshot.root.mode === 'su-binary'
                ? 'su · sysfs privilegiado'
                : snapshot.root.mode === 'sandbox-root'
                  ? 'Modo Bancada + Scripts .sh'
                  : 'Clique para autorizar'}
          </div>
        </button>
      </div>

      {/* Live Preview Chart + Core Clocks Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <div className="xl:col-span-7 flex flex-col">
          <TelemetryLineChart
            title="Tendência Térmica (Últimos 60s)"
            subtitle="Acompanhe em tempo real a variação de temperatura da CPU e da bateria."
            labels={labels}
            series={cpuTempSeries}
            height={230}
            yMin={20}
            yMax={Math.max(95, snapshot.throttleLimitC + 5)}
            yUnit="°C"
            referenceLine={{
              value: snapshot.throttleLimitC,
              label: 'Corte',
              color: '#EF4444',
            }}
            headerRight={
              <button
                type="button"
                onClick={() => onNavigate('realtime')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#38BDF8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Ver gráficos completos
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            }
          />
        </div>

        <section className="xl:col-span-5 bg-[#121721] border border-[#1E2633] rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[#F1F5F9]">Relógio por Núcleo</h3>
              <p className="text-xs text-[#94A3B8] mt-0.5">
                Frequência instantânea e temperatura por núcleo
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('cpu')}
              className="text-xs text-[#38BDF8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Configurar
            </button>
          </div>

          <div className="flex flex-col gap-3">
            {snapshot.cores.map((core) => {
              const pct = Math.max(
                5,
                Math.min(100, (core.curFreqMhz / Math.max(1, core.hwMaxFreqMhz)) * 100)
              );
              return (
                <div key={core.id} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="text-[#CBD5E1]">
                      CPU {core.id}{' '}
                      <span className="text-[#64748B] font-sans">· {core.cluster}</span>
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="text-[#F1F5F9] font-medium">{core.curFreqMhz} MHz</span>
                      <span className="text-[#94A3B8] w-12 text-right">
                        {core.tempC.toFixed(1)}°C
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-1.5 bg-[#0B0E14] rounded-xs overflow-hidden">
                    <div
                      className="h-full transition-all duration-200"
                      style={{
                        width: `${pct}%`,
                        backgroundColor:
                          core.governor === 'performance'
                            ? '#F59E0B'
                            : core.governor === 'powersave'
                              ? '#10B981'
                              : '#38BDF8',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
