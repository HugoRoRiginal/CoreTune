import React, { useEffect, useState } from 'react';
import { BatteryCharging, Flame, ShieldAlert } from 'lucide-react';
import type { TelemetrySnapshot } from '../types/telemetry';

interface ThermalBatteryViewProps {
  snapshot: TelemetrySnapshot;
  busyAction: string | null;
  onSetThrottleLimit: (tempC: number) => void;
  onToggleSimCharge: () => void;
}

function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h <= 0) return `${m} min`;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export const ThermalBatteryView: React.FC<ThermalBatteryViewProps> = ({
  snapshot,
  busyAction,
  onSetThrottleLimit,
  onToggleSimCharge,
}) => {
  const [draftThrottle, setDraftThrottle] = useState(snapshot.throttleLimitC);

  useEffect(() => {
    setDraftThrottle(snapshot.throttleLimitC);
  }, [snapshot.throttleLimitC]);

  const { battery } = snapshot;

  return (
    <div className="flex flex-col gap-6">
      {/* Battery Detailed Instrumentation */}
      <section className="bg-[#121721] border border-[#1E2633] rounded-xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#1E2633]">
          <div>
            <h2 className="text-base font-semibold text-[#F1F5F9]">Telemetria da Bateria</h2>
            <p className="text-xs text-[#94A3B8] mt-1">
              Leitura de tensão, corrente, potência instantânea, temperatura da célula e autonomia estimada.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs font-mono text-[#64748B]">
              Fonte: {battery.source === 'sysfs' ? '/sys/class/power_supply' : 'Modelo Térmico-Elétrico'}
            </span>
            {battery.source === 'model' && (
              <button
                type="button"
                onClick={onToggleSimCharge}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#1E2633] bg-[#0B0E14] text-[#F1F5F9] hover:border-[#334155] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BatteryCharging className="w-3.5 h-3.5 text-[#10B981]" />
                {battery.status === 'A carregar' ? 'Simular Desligar Carregador' : 'Simular Carregador'}
              </button>
            )}
          </div>
        </div>

        {/* Battery Core Metrics Grid */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-5 pt-5">
          <div>
            <div className="text-xs text-[#94A3B8]">Nível de Carga</div>
            <div className="mt-1.5 flex items-baseline gap-1">
              <span className="text-2xl font-mono font-semibold tabular-nums text-[#10B981]">
                {battery.levelPercent.toFixed(1)}
              </span>
              <span className="text-xs font-mono text-[#64748B]">%</span>
            </div>
            <div className="text-xs text-[#64748B] mt-1">{battery.status}</div>
          </div>

          <div>
            <div className="text-xs text-[#94A3B8]">Temperatura</div>
            <div className="mt-1.5 flex items-baseline gap-1">
              <span
                className={`text-2xl font-mono font-semibold tabular-nums ${
                  battery.tempC >= 42
                    ? 'text-[#EF4444]'
                    : battery.tempC >= 37
                      ? 'text-[#F59E0B]'
                      : 'text-[#F1F5F9]'
                }`}
              >
                {battery.tempC.toFixed(1)}
              </span>
              <span className="text-xs font-mono text-[#64748B]">°C</span>
            </div>
            <div className="text-xs text-[#64748B] mt-1">Saúde: {battery.health}</div>
          </div>

          <div>
            <div className="text-xs text-[#94A3B8]">Potência</div>
            <div className="mt-1.5 flex items-baseline gap-1">
              <span className="text-2xl font-mono font-semibold tabular-nums text-[#38BDF8]">
                {battery.powerWatts.toFixed(2)}
              </span>
              <span className="text-xs font-mono text-[#64748B]">W</span>
            </div>
            <div className="text-xs text-[#64748B] mt-1">Consumo atual</div>
          </div>

          <div>
            <div className="text-xs text-[#94A3B8]">Corrente</div>
            <div className="mt-1.5 flex items-baseline gap-1">
              <span className="text-2xl font-mono font-semibold tabular-nums text-[#F1F5F9]">
                {battery.currentMa}
              </span>
              <span className="text-xs font-mono text-[#64748B]">mA</span>
            </div>
            <div className="text-xs text-[#64748B] mt-1">
              {battery.status === 'A carregar' ? 'Entrada' : 'Descarga'}
            </div>
          </div>

          <div>
            <div className="text-xs text-[#94A3B8]">Tensão</div>
            <div className="mt-1.5 flex items-baseline gap-1">
              <span className="text-2xl font-mono font-semibold tabular-nums text-[#F1F5F9]">
                {(battery.voltageMv / 1000).toFixed(2)}
              </span>
              <span className="text-xs font-mono text-[#64748B]">V</span>
            </div>
            <div className="text-xs text-[#64748B] font-mono tabular-nums mt-1">
              {battery.voltageMv} mV
            </div>
          </div>

          <div>
            <div className="text-xs text-[#94A3B8]">
              {battery.status === 'A carregar' ? 'Até 100%' : 'Autonomia'}
            </div>
            <div className="mt-1.5 flex items-baseline gap-1">
              <span className="text-2xl font-mono font-semibold tabular-nums text-[#F1F5F9]">
                {formatMinutes(battery.estimatedMinutes)}
              </span>
            </div>
            <div className="text-xs text-[#64748B] font-mono tabular-nums mt-1">
              {battery.capacityMah} mAh · {battery.cycleCount} ciclos
            </div>
          </div>
        </div>

        {/* Battery Charge Bar */}
        <div className="mt-6">
          <div className="flex items-center justify-between text-xs text-[#94A3B8] mb-2">
            <span>
              Tecnologia {battery.technology} · Capacidade nominal {battery.capacityMah} mAh
            </span>
            <span className="font-mono tabular-nums text-[#F1F5F9]">
              {battery.levelPercent.toFixed(1)}%
            </span>
          </div>
          <div className="w-full h-2.5 bg-[#0B0E14] rounded-sm overflow-hidden border border-[#1E2633]">
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${Math.max(2, Math.min(100, battery.levelPercent))}%`,
                backgroundColor:
                  battery.levelPercent <= 20
                    ? '#EF4444'
                    : battery.status === 'A carregar'
                      ? '#38BDF8'
                      : '#10B981',
              }}
            />
          </div>
        </div>
      </section>

      {/* Thermal Zones & Throttle Limit */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-8 bg-[#121721] border border-[#1E2633] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#1E2633] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-[#F59E0B]" />
              <h3 className="text-sm font-semibold text-[#F1F5F9]">
                Zonas Térmicas da CPU e Sistema
              </h3>
            </div>
            <span className="text-xs font-mono text-[#64748B]">
              {snapshot.thermalZones.length} sensores ativos
            </span>
          </div>

          <div className="divide-y divide-[#1E2633]">
            {snapshot.thermalZones.map((zone) => {
              const pct = Math.max(5, Math.min(100, (zone.tempC / Math.max(45, zone.tripPointC)) * 100));
              const isHot = zone.tempC >= zone.tripPointC;
              const isWarm = zone.tempC >= zone.tripPointC - 12;
              return (
                <div
                  key={zone.id}
                  className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-[#171E2C]/50 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#F1F5F9]">{zone.name}</div>
                    <div className="text-xs font-mono text-[#64748B] truncate mt-0.5">
                      {zone.path}
                    </div>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <div className="w-32 h-1.5 bg-[#0B0E14] rounded-xs overflow-hidden hidden sm:block">
                      <div
                        className="h-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: isHot ? '#EF4444' : isWarm ? '#F59E0B' : '#38BDF8',
                        }}
                      />
                    </div>
                    <div className="text-right w-28">
                      <span
                        className={`text-sm font-mono font-semibold tabular-nums ${
                          isHot ? 'text-[#EF4444]' : isWarm ? 'text-[#F59E0B]' : 'text-[#F1F5F9]'
                        }`}
                      >
                        {zone.tempC.toFixed(1)} °C
                      </span>
                      <div className="text-[11px] font-mono tabular-nums text-[#64748B]">
                        Trip {zone.tripPointC} °C
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Thermal Throttling Protection Control */}
        <section className="xl:col-span-4 bg-[#121721] border border-[#1E2633] rounded-xl p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#EF4444]" />
              <h3 className="text-sm font-semibold text-[#F1F5F9]">
                Proteção Térmica (Throttling)
              </h3>
            </div>
            <p className="text-xs text-[#94A3B8] mt-1.5 leading-relaxed">
              Define a temperatura máxima em que o controlador reduz automaticamente as frequências da CPU para proteger o silício e a bateria.
            </p>

            <div className="mt-6">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="text-[#94A3B8]">Limite de Corte Térmico</span>
                <span className="text-lg font-mono font-semibold tabular-nums text-[#F1F5F9]">
                  {draftThrottle} °C
                </span>
              </div>
              <input
                type="range"
                min={60}
                max={100}
                step={1}
                value={draftThrottle}
                onChange={(e) => setDraftThrottle(Number(e.target.value))}
                className="w-full precision-slider"
              />
              <div className="flex justify-between text-[11px] font-mono tabular-nums text-[#64748B] mt-1.5">
                <span>60 °C (Frio)</span>
                <span>85 °C (Padrão)</span>
                <span>100 °C (Máx)</span>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-[#1E2633] text-xs text-[#94A3B8] flex items-center justify-between">
              <span>Estado atual</span>
              <span
                className={`font-medium ${
                  snapshot.isThrottling ? 'text-[#EF4444]' : 'text-[#10B981]'
                }`}
              >
                {snapshot.isThrottling ? 'Estrangulamento ativo' : 'Térmico nominal'}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={busyAction !== null || draftThrottle === snapshot.throttleLimitC}
            onClick={() => onSetThrottleLimit(draftThrottle)}
            className="w-full py-2.5 px-4 text-xs font-semibold rounded-lg bg-[#1E2633] text-[#F1F5F9] hover:bg-[#293445] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            Guardar Limite Térmico ({draftThrottle} °C)
          </button>
        </section>
      </div>
    </div>
  );
};
