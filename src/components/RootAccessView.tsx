import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, ShieldCheck, ShieldOff, Terminal } from 'lucide-react';
import type { KernelGovernor, TelemetrySnapshot } from '../types/telemetry';

interface RootAccessViewProps {
  snapshot: TelemetrySnapshot;
  busyAction: string | null;
  onRequestRoot: (mode: 'system' | 'sandbox') => void;
  onRevokeRoot: () => void;
}

export const RootAccessView: React.FC<RootAccessViewProps> = ({
  snapshot,
  busyAction,
  onRequestRoot,
  onRevokeRoot,
}) => {
  const [scriptGov, setScriptGov] = useState<KernelGovernor>(snapshot.activeGovernor);
  const [scriptText, setScriptText] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/script?governor=${encodeURIComponent(scriptGov)}`)
      .then((r) => r.text())
      .then((text) => {
        if (active) setScriptText(text);
      })
      .catch(() => {
        if (active) setScriptText('# Erro ao gerar script.');
      });
    return () => {
      active = false;
    };
  }, [scriptGov, snapshot.throttleLimitC]);

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(scriptText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  const { root } = snapshot;

  return (
    <div className="flex flex-col gap-6">
      {/* Root Authorization & Host Diagnostics */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-6 bg-[#121721] border border-[#1E2633] rounded-xl p-6 flex flex-col justify-between gap-6">
          <div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {root.granted ? (
                  <ShieldCheck className="w-5 h-5 text-[#10B981]" />
                ) : (
                  <ShieldOff className="w-5 h-5 text-[#F59E0B]" />
                )}
                <h2 className="text-base font-semibold text-[#F1F5F9]">
                  Gestor de Acesso Root (Superuser)
                </h2>
              </div>
              <span
                className={`text-xs font-mono font-semibold ${
                  root.granted ? 'text-[#10B981]' : 'text-[#F59E0B]'
                }`}
              >
                {root.mode === 'system-root'
                  ? 'Root Nativo (UID 0)'
                  : root.mode === 'su-binary'
                    ? 'Root via su'
                    : root.mode === 'sandbox-root'
                      ? 'Root Bancada Ativo'
                      : 'Não Autorizado'}
              </span>
            </div>

            <p className="text-xs text-[#94A3B8] mt-2 leading-relaxed">
              Alterar <span className="font-mono text-[#CBD5E1]">scaling_governor</span> e limites de frequência requer escrita direta em <span className="font-mono text-[#CBD5E1]">/sys/devices/system/cpu/</span> como UID 0 (Magisk, KernelSU, Termux + su ou Linux root). Em ambientes sem sysfs gravável, utilize o Modo Bancada para testar perfis e gráficos ao vivo e exporte o script <span className="font-mono">.sh</span> para executar no seu dispositivo.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-[#1E2633]">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => onRequestRoot('system')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#38BDF8] text-[#0B0E14] hover:bg-[#7DD3FC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Verificar Root do Sistema (su)
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => onRequestRoot('sandbox')}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-[#334155] bg-[#0B0E14] text-[#F1F5F9] hover:border-[#475569] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Autorizar Modo Bancada
            </button>

            {root.granted && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={onRevokeRoot}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#EF4444]/40 text-[#EF4444] hover:bg-[#EF4444]/10 transition-colors whitespace-nowrap shrink-0 ml-auto cursor-pointer"
              >
                Revogar Root
              </button>
            )}
          </div>
        </section>

        {/* System Capability Matrix */}
        <section className="xl:col-span-6 bg-[#121721] border border-[#1E2633] rounded-xl p-6">
          <h3 className="text-sm font-semibold text-[#F1F5F9] mb-4">
            Diagnóstico do Ambiente e Kernel
          </h3>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-xs">
            <div className="flex items-center justify-between py-1.5 border-b border-[#1E2633]">
              <dt className="text-[#94A3B8]">UID do Processo</dt>
              <dd className="font-mono tabular-nums text-[#F1F5F9]">
                {root.uid !== null ? root.uid : 'N/D'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-[#1E2633]">
              <dt className="text-[#94A3B8]">Binário su</dt>
              <dd className={`font-mono ${root.suAvailable ? 'text-[#10B981]' : 'text-[#94A3B8]'}`}>
                {root.suAvailable ? 'Detetado' : 'Indisponível'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-[#1E2633]">
              <dt className="text-[#94A3B8]">sysfs cpufreq</dt>
              <dd
                className={`font-mono ${
                  root.sysfsCpufreqWritable
                    ? 'text-[#10B981]'
                    : root.sysfsCpufreqPresent
                      ? 'text-[#F59E0B]'
                      : 'text-[#94A3B8]'
                }`}
              >
                {root.sysfsCpufreqWritable
                  ? 'Gravável'
                  : root.sysfsCpufreqPresent
                    ? 'Só leitura'
                    : 'Ausente'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-[#1E2633]">
              <dt className="text-[#94A3B8]">Sensores Térmicos</dt>
              <dd
                className={`font-mono ${root.sysfsThermalPresent ? 'text-[#10B981]' : 'text-[#94A3B8]'}`}
              >
                {root.sysfsThermalPresent ? 'sysfs ativo' : 'Modelo dinâmico'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-[#1E2633]">
              <dt className="text-[#94A3B8]">Kernel Linux</dt>
              <dd className="font-mono text-[#F1F5F9] truncate max-w-[160px]" title={root.kernelRelease}>
                {root.kernelRelease}
              </dd>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-[#1E2633]">
              <dt className="text-[#94A3B8]">Arquitetura</dt>
              <dd className="font-mono text-[#F1F5F9]">
                {root.arch} · {root.totalCores} cores
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Exportable Root Shell Script for Android / Linux */}
      <section className="bg-[#121721] border border-[#1E2633] rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-[#38BDF8]" />
            <div>
              <h3 className="text-sm font-semibold text-[#F1F5F9]">
                Script Root Executável (.sh para Magisk / Termux / ADB)
              </h3>
              <p className="text-xs text-[#94A3B8]">
                Aplique o governador diretamente no seu Android com root ou servidor Linux via <span className="font-mono">su -c sh coretune-root.sh</span>.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Selecionar governador para script"
              value={scriptGov}
              onChange={(e) => setScriptGov(e.target.value as KernelGovernor)}
              className="px-3 py-1.5 text-xs font-mono bg-[#0B0E14] border border-[#1E2633] rounded-lg text-[#F1F5F9] focus:outline-none focus:border-[#38BDF8]"
            >
              {snapshot.availableGovernors.map((gov) => (
                <option key={gov} value={gov}>
                  {gov}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleCopyScript}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#1E2633] bg-[#0B0E14] text-[#F1F5F9] hover:border-[#334155] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#10B981]" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copiado' : 'Copiar'}
            </button>

            <a
              href={`/api/script?governor=${encodeURIComponent(scriptGov)}`}
              download="coretune-root.sh"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#38BDF8] text-[#0B0E14] hover:bg-[#7DD3FC] transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Transferir .sh
            </a>
          </div>
        </div>

        <pre className="p-4 rounded-lg bg-[#0B0E14] border border-[#1E2633] text-xs font-mono text-[#CBD5E1] overflow-x-auto leading-relaxed max-h-64">
          {scriptText || '# A gerar script...'}
        </pre>
      </section>

      {/* Root Command Audit Log */}
      <section className="bg-[#121721] border border-[#1E2633] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#1E2633] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#F1F5F9]">Registo de Operações Root</h3>
          <span className="text-xs font-mono tabular-nums text-[#64748B]">
            {snapshot.auditLog.length} registos
          </span>
        </div>

        {snapshot.auditLog.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#64748B]">
            Nenhuma operação privilegiada registada nesta sessão. Autorize o acesso root e altere um governador para auditar as escritas em sysfs.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1E2633] text-xs text-[#64748B]">
                  <th className="py-2.5 px-6 font-medium">Hora</th>
                  <th className="py-2.5 px-4 font-medium">Comando / Escrita</th>
                  <th className="py-2.5 px-4 font-medium">Modo</th>
                  <th className="py-2.5 px-4 font-medium">Resultado</th>
                  <th className="py-2.5 px-6 font-medium">Detalhe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2633] text-xs">
                {snapshot.auditLog.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#171E2C]/50">
                    <td className="py-2.5 px-6 font-mono tabular-nums text-[#64748B] whitespace-nowrap">
                      {entry.timestamp}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#F1F5F9] max-w-xs truncate" title={entry.command}>
                      {entry.command}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#94A3B8] whitespace-nowrap">
                      {entry.executionMode}
                    </td>
                    <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                      <span
                        className={
                          entry.status === 'ok'
                            ? 'text-[#10B981]'
                            : entry.status === 'denied'
                              ? 'text-[#F59E0B]'
                              : 'text-[#EF4444]'
                        }
                      >
                        {entry.status === 'ok' ? 'Aplicado' : entry.status === 'denied' ? 'Bloqueado' : 'Erro'}
                      </span>
                    </td>
                    <td className="py-2.5 px-6 text-[#94A3B8]">{entry.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
