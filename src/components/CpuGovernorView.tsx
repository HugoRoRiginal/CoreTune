import React, { useEffect, useMemo, useState } from 'react';
import { Lock, SlidersHorizontal, Zap } from 'lucide-react';
import type { GovernorProfile, KernelGovernor, TelemetrySnapshot } from '../types/telemetry';

interface CpuGovernorViewProps {
  snapshot: TelemetrySnapshot;
  busyAction: string | null;
  onSelectProfile: (profile: GovernorProfile) => void;
  onApplyGovernor: (payload: {
    governor?: KernelGovernor;
    coreIds?: number[];
    minFreqMhz?: number;
    maxFreqMhz?: number;
  }) => void;
  onGoToRoot: () => void;
}

const GOVERNOR_DETAILS: Record<
  KernelGovernor,
  { title: string; summary: string; profileLabel: string }
> = {
  schedutil: {
    title: 'schedutil (Equilibrado)',
    summary: 'Escala a frequência diretamente a partir da fila do escalonador do kernel com ótima eficiência.',
    profileLabel: 'Equilibrado',
  },
  performance: {
    title: 'performance (Máximo)',
    summary: 'Fixa os núcleos na frequência máxima permitida para latência mínima em jogos e cargas pesadas.',
    profileLabel: 'Performance',
  },
  powersave: {
    title: 'powersave (Economia)',
    summary: 'Mantém os núcleos próximos da frequência mínima para prolongar a autonomia e reduzir calor.',
    profileLabel: 'Economia',
  },
  ondemand: {
    title: 'ondemand (Dinâmico)',
    summary: 'Sobe rapidamente para a frequência máxima sob carga intensa e desce gradualmente em repouso.',
    profileLabel: 'Equilibrado',
  },
  conservative: {
    title: 'conservative (Suave)',
    summary: 'Ajusta a frequência em degraus progressivos, evitando picos abruptos de consumo de bateria.',
    profileLabel: 'Equilibrado',
  },
  interactive: {
    title: 'interactive (Responsivo)',
    summary: 'Otimizado para resposta rápida ao toque e transições curtas de interface em dispositivos móveis.',
    profileLabel: 'Equilibrado',
  },
};

export const CpuGovernorView: React.FC<CpuGovernorViewProps> = ({
  snapshot,
  busyAction,
  onSelectProfile,
  onApplyGovernor,
  onGoToRoot,
}) => {
  const [scope, setScope] = useState<'all' | 'Eficiência' | 'Desempenho' | 'Prime'>('all');

  const targetCores = useMemo(() => {
    if (scope === 'all') return snapshot.cores;
    return snapshot.cores.filter((c) => c.cluster === scope);
  }, [snapshot.cores, scope]);

  const clustersAvailable = useMemo(() => {
    const set = new Set(snapshot.cores.map((c) => c.cluster));
    return Array.from(set);
  }, [snapshot.cores]);

  const hwBounds = useMemo(() => {
    const list = targetCores.length > 0 ? targetCores : snapshot.cores;
    const min = Math.min(...list.map((c) => c.hwMinFreqMhz));
    const max = Math.max(...list.map((c) => c.hwMaxFreqMhz));
    const curMin = Math.min(...list.map((c) => c.minFreqMhz));
    const curMax = Math.max(...list.map((c) => c.maxFreqMhz));
    return { min, max, curMin, curMax };
  }, [targetCores, snapshot.cores]);

  const [draftMin, setDraftMin] = useState(hwBounds.curMin);
  const [draftMax, setDraftMax] = useState(hwBounds.curMax);

  useEffect(() => {
    setDraftMin(hwBounds.curMin);
    setDraftMax(hwBounds.curMax);
  }, [scope, hwBounds.curMin, hwBounds.curMax]);

  const targetCoreIds = targetCores.map((c) => c.id);

  const handleApplyFreqLimits = () => {
    onApplyGovernor({
      coreIds: scope === 'all' ? undefined : targetCoreIds,
      minFreqMhz: draftMin,
      maxFreqMhz: draftMax,
    });
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Root gate notice if not yet authorized */}
      {!snapshot.root.granted && (
        <div className="bg-[#121721] border border-[#F59E0B]/40 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Lock className="w-4 h-4 text-[#F59E0B] shrink-0" />
            <p className="text-sm text-[#E2E8F0]">
              Os parâmetros de escrita em <span className="font-mono text-xs text-[#F59E0B]">/sys/devices/system/cpu/</span> exigem privilégios root ativos.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToRoot}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#F59E0B] text-[#0B0E14] hover:bg-[#FBBF24] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Autorizar Acesso Root
          </button>
        </div>
      )}

      {/* Primary Profile Switcher: Balance <-> Performance */}
      <section className="bg-[#121721] border border-[#1E2633] rounded-xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#F1F5F9]">
              Perfil Rápido de Governador
            </h2>
            <p className="text-sm text-[#94A3B8] mt-1">
              Alterne todos os núcleos entre Equilibrado (schedutil), Performance ou Economia com um clique.
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums text-[#94A3B8]">
            Ativo: <strong className="text-[#F1F5F9]">{snapshot.activeGovernor}</strong> ·{' '}
            {snapshot.cores.length} núcleos
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-5">
          {(
            [
              {
                id: 'balanced' as const,
                title: 'Equilibrado',
                gov: 'schedutil',
                desc: 'Escalonamento adaptativo para uso diário, mantendo temperaturas amenas e boa bateria.',
                accent: '#38BDF8',
              },
              {
                id: 'performance' as const,
                title: 'Performance',
                gov: 'performance',
                desc: 'Frequência máxima contínua em todos os núcleos. Ideal para jogos e cargas exigentes.',
                accent: '#F59E0B',
              },
              {
                id: 'powersave' as const,
                title: 'Economia',
                gov: 'powersave',
                desc: 'Frequência mínima prioritária para máxima autonomia de bateria e menor aquecimento.',
                accent: '#10B981',
              },
            ]
          ).map((card) => {
            const isSelected = snapshot.activeProfile === card.id;
            return (
              <button
                key={card.id}
                type="button"
                disabled={busyAction !== null}
                onClick={() => onSelectProfile(card.id)}
                className={`text-left p-4 rounded-lg border transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#171E2C] border-[#38BDF8]'
                    : 'bg-[#0B0E14] border-[#1E2633] hover:border-[#334155]'
                }`}
                style={isSelected ? { borderColor: card.accent } : undefined}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[#F1F5F9]">{card.title}</span>
                  <span
                    className="text-xs font-mono"
                    style={{ color: isSelected ? card.accent : '#64748B' }}
                  >
                    {isSelected ? 'Ativo' : card.gov}
                  </span>
                </div>
                <p className="text-xs text-[#94A3B8] mt-2 leading-relaxed">{card.desc}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Granular Kernel Governor & Frequency Limits */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-7 bg-[#121721] border border-[#1E2633] rounded-xl p-6 flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#F1F5F9]">Governadores do Kernel</h3>
              <p className="text-xs text-[#94A3B8] mt-0.5">
                Selecione o escopo e aplique qualquer governador disponível em <span className="font-mono">scaling_available_governors</span>.
              </p>
            </div>

            <div className="inline-flex items-center p-1 bg-[#0B0E14] border border-[#1E2633] rounded-lg">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  scope === 'all' ? 'bg-[#1E2633] text-[#F1F5F9]' : 'text-[#64748B] hover:text-[#CBD5E1]'
                }`}
              >
                Todos
              </button>
              {clustersAvailable.map((cluster) => (
                <button
                  key={cluster}
                  type="button"
                  onClick={() => setScope(cluster)}
                  className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    scope === cluster
                      ? 'bg-[#1E2633] text-[#F1F5F9]'
                      : 'text-[#64748B] hover:text-[#CBD5E1]'
                  }`}
                >
                  {cluster}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {snapshot.availableGovernors.map((gov) => {
              const info = GOVERNOR_DETAILS[gov];
              const isAllActive = targetCores.every((c) => c.governor === gov);
              return (
                <button
                  key={gov}
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    onApplyGovernor({
                      governor: gov,
                      coreIds: scope === 'all' ? undefined : targetCoreIds,
                    })
                  }
                  className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                    isAllActive
                      ? 'bg-[#171E2C] border-[#38BDF8]/70'
                      : 'bg-[#0B0E14] border-[#1E2633] hover:border-[#334155]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-semibold text-[#F1F5F9]">
                      {info.title}
                    </span>
                    <span className="text-[11px] text-[#64748B]">
                      {isAllActive ? 'Selecionado' : info.profileLabel}
                    </span>
                  </div>
                  <p className="text-xs text-[#94A3B8] mt-1.5 leading-relaxed">{info.summary}</p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Frequency Bounds Calibration */}
        <section className="xl:col-span-5 bg-[#121721] border border-[#1E2633] rounded-xl p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#38BDF8]" />
              <h3 className="text-sm font-semibold text-[#F1F5F9]">
                Limites de Frequência ({scope === 'all' ? 'Todos os núcleos' : `Cluster ${scope}`})
              </h3>
            </div>
            <p className="text-xs text-[#94A3B8] mt-1">
              Ajuste <span className="font-mono">scaling_min_freq</span> e <span className="font-mono">scaling_max_freq</span> para limitar o teto térmico ou evitar quedas de FPS.
            </p>

            <div className="mt-6 flex flex-col gap-5">
              <div>
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="text-[#94A3B8]">Frequência Mínima</span>
                  <span className="font-mono tabular-nums font-semibold text-[#F1F5F9]">
                    {draftMin} MHz
                  </span>
                </div>
                <input
                  type="range"
                  min={hwBounds.min}
                  max={hwBounds.max}
                  step={50}
                  value={draftMin}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setDraftMin(Math.min(next, draftMax));
                  }}
                  className="w-full precision-slider"
                />
                <div className="flex justify-between text-[11px] font-mono tabular-nums text-[#64748B] mt-1">
                  <span>{hwBounds.min} MHz</span>
                  <span>{hwBounds.max} MHz</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="text-[#94A3B8]">Frequência Máxima</span>
                  <span className="font-mono tabular-nums font-semibold text-[#F1F5F9]">
                    {draftMax} MHz
                  </span>
                </div>
                <input
                  type="range"
                  min={hwBounds.min}
                  max={hwBounds.max}
                  step={50}
                  value={draftMax}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setDraftMax(Math.max(next, draftMin));
                  }}
                  className="w-full precision-slider"
                />
                <div className="flex justify-between text-[11px] font-mono tabular-nums text-[#64748B] mt-1">
                  <span>{hwBounds.min} MHz</span>
                  <span>{hwBounds.max} MHz</span>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-[#1E2633] flex items-center justify-between gap-3">
            <span className="text-xs font-mono tabular-nums text-[#64748B]">
              Faixa: {draftMin} – {draftMax} MHz
            </span>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleApplyFreqLimits}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#38BDF8] text-[#0B0E14] hover:bg-[#7DD3FC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" />
              Aplicar Frequências
            </button>
          </div>
        </section>
      </div>

      {/* Per-Core High-Density Telemetry Table */}
      <section className="bg-[#121721] border border-[#1E2633] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#1E2633] flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#F1F5F9]">Estado Detalhado por Núcleo</h3>
          <span className="text-xs text-[#64748B] font-mono">
            {snapshot.root.cpuModel}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1E2633] text-xs text-[#64748B]">
                <th className="py-3 px-6 font-medium">Núcleo</th>
                <th className="py-3 px-4 font-medium">Cluster</th>
                <th className="py-3 px-4 font-medium">Governador</th>
                <th className="py-3 px-4 font-medium text-right">Frequência Atual</th>
                <th className="py-3 px-4 font-medium text-right">Limites (MHz)</th>
                <th className="py-3 px-4 font-medium text-right">Carga</th>
                <th className="py-3 px-6 font-medium text-right">Temperatura</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2633] text-xs">
              {snapshot.cores.map((core) => {
                const freqPct = Math.max(
                  4,
                  Math.min(100, (core.curFreqMhz / Math.max(1, core.hwMaxFreqMhz)) * 100)
                );
                return (
                  <tr key={core.id} className="hover:bg-[#171E2C]/60 transition-colors">
                    <td className="py-3 px-6 font-mono font-medium text-[#F1F5F9]">
                      CPU {core.id}
                    </td>
                    <td className="py-3 px-4 text-[#94A3B8]">{core.cluster}</td>
                    <td className="py-3 px-4 font-mono">
                      <span
                        className={
                          core.governor === 'performance'
                            ? 'text-[#F59E0B]'
                            : core.governor === 'powersave'
                              ? 'text-[#10B981]'
                              : 'text-[#38BDF8]'
                        }
                      >
                        {core.governor}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      <div className="flex items-center justify-end gap-3">
                        <div className="w-20 h-1.5 bg-[#0B0E14] rounded-xs overflow-hidden hidden sm:block">
                          <div
                            className="h-full rounded-xs"
                            style={{
                              width: `${freqPct}%`,
                              backgroundColor:
                                core.governor === 'performance' ? '#F59E0B' : '#38BDF8',
                            }}
                          />
                        </div>
                        <span className="text-[#F1F5F9] font-semibold w-18">
                          {core.curFreqMhz} MHz
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#94A3B8]">
                      {core.minFreqMhz} – {core.maxFreqMhz}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#CBD5E1]">
                      {core.loadPercent.toFixed(0)}%
                    </td>
                    <td className="py-3 px-6 text-right font-mono tabular-nums font-medium">
                      <span
                        className={
                          core.tempC >= snapshot.throttleLimitC
                            ? 'text-[#EF4444]'
                            : core.tempC >= 68
                              ? 'text-[#F59E0B]'
                              : 'text-[#CBD5E1]'
                        }
                      >
                        {core.tempC.toFixed(1)} °C
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
