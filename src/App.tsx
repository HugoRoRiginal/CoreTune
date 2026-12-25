import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Battery,
  Cpu,
  LayoutDashboard,
  Menu,
  Shield,
  X,
  Zap,
} from 'lucide-react';
import type {
  GovernorProfile,
  HistorySample,
  KernelGovernor,
  TelemetrySnapshot,
} from './types/telemetry';
import { OverviewView } from './components/OverviewView';
import { RealtimeMonitorView } from './components/RealtimeMonitorView';
import { CpuGovernorView } from './components/CpuGovernorView';
import { ThermalBatteryView } from './components/ThermalBatteryView';
import { RootAccessView } from './components/RootAccessView';

type TabId = 'overview' | 'realtime' | 'cpu' | 'thermal' | 'root';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Painel Geral', icon: LayoutDashboard },
  { id: 'realtime', label: 'Tempo Real', icon: Activity },
  { id: 'cpu', label: 'CPU e Governador', icon: Cpu },
  { id: 'thermal', label: 'Térmica e Bateria', icon: Battery },
  { id: 'root', label: 'Acesso Root', icon: Shield },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [snapshot, setSnapshot] = useState<TelemetrySnapshot | null>(null);
  const [history, setHistory] = useState<HistorySample[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isPaused, setIsPaused] = useState(false);
  const [pollIntervalMs, setPollIntervalMs] = useState(1000);
  const [windowSize, setWindowSize] = useState(60);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
    showRootShortcut?: boolean;
  } | null>(null);

  const showFeedback = useCallback(
    (type: 'success' | 'error' | 'info', text: string, showRootShortcut = false) => {
      setFeedback({ type, text, showRootShortcut });
    },
    []
  );

  const fetchAll = useCallback(async () => {
    try {
      const [telRes, histRes] = await Promise.all([
        fetch('/api/telemetry'),
        fetch('/api/history?limit=300'),
      ]);
      if (!telRes.ok || !histRes.ok) {
        throw new Error('Falha ao ler telemetria do servidor.');
      }
      const telData = (await telRes.json()) as TelemetrySnapshot;
      const histData = (await histRes.json()) as { samples: HistorySample[] };
      setSnapshot(telData);
      setHistory(histData.samples || []);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Erro de ligação à telemetria.');
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  useEffect(() => {
    if (isPaused) return;
    const timer = window.setInterval(() => {
      fetchAll();
    }, pollIntervalMs);
    return () => window.clearInterval(timer);
  }, [isPaused, pollIntervalMs, fetchAll]);

  const handleRequestRoot = async (mode: 'system' | 'sandbox') => {
    setBusyAction('root');
    try {
      const res = await fetch('/api/root/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json();
      if (data.snapshot) setSnapshot(data.snapshot);
      if (data.granted) {
        showFeedback('success', data.message);
      } else {
        showFeedback('error', data.message, true);
      }
    } catch {
      showFeedback('error', 'Não foi possível comunicar com o serviço root.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevokeRoot = async () => {
    setBusyAction('revoke');
    try {
      const res = await fetch('/api/root/revoke', { method: 'POST' });
      const data = await res.json();
      if (data.snapshot) setSnapshot(data.snapshot);
      showFeedback('info', 'Acesso root revogado. Escritas em sysfs bloqueadas.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSelectProfile = async (profile: GovernorProfile) => {
    setBusyAction(`profile-${profile}`);
    try {
      const res = await fetch('/api/governor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile }),
      });
      const data = await res.json();
      if (data.snapshot) setSnapshot(data.snapshot);
      if (!res.ok) {
        showFeedback('error', data.error || 'Acesso root necessário.', true);
        return;
      }
      const label =
        profile === 'performance'
          ? 'Performance'
          : profile === 'powersave'
            ? 'Economia (powersave)'
            : 'Equilibrado (schedutil)';
      showFeedback('success', `Governador alterado para ${label}.`);
      fetchAll();
    } catch {
      showFeedback('error', 'Falha ao aplicar perfil de governador.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleApplyGovernor = async (payload: {
    governor?: KernelGovernor;
    coreIds?: number[];
    minFreqMhz?: number;
    maxFreqMhz?: number;
  }) => {
    setBusyAction('governor');
    try {
      const res = await fetch('/api/governor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.snapshot) setSnapshot(data.snapshot);
      if (!res.ok) {
        showFeedback('error', data.error || 'Acesso root necessário.', true);
        return;
      }
      showFeedback(
        'success',
        payload.governor
          ? `Governador "${payload.governor}" aplicado com sucesso.`
          : 'Limites de frequência aplicados com sucesso.'
      );
      fetchAll();
    } catch {
      showFeedback('error', 'Erro ao gravar parâmetros do governador.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSetThrottleLimit = async (throttleLimitC: number) => {
    setBusyAction('throttle');
    try {
      const res = await fetch('/api/thermal/limit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ throttleLimitC }),
      });
      const data = await res.json();
      if (data.snapshot) setSnapshot(data.snapshot);
      if (!res.ok) {
        showFeedback('error', data.error || 'Não foi possível ajustar o limite térmico.', true);
        return;
      }
      showFeedback('success', `Limite de proteção térmica definido para ${throttleLimitC} °C.`);
    } catch {
      showFeedback('error', 'Erro ao atualizar proteção térmica.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleSimCharge = async () => {
    try {
      const res = await fetch('/api/battery/toggle-charge', { method: 'POST' });
      const data = await res.json();
      if (data.snapshot) setSnapshot(data.snapshot);
    } catch {
      // ignore
    }
  };

  const handleClearHistory = async () => {
    try {
      const res = await fetch('/api/history/clear', { method: 'POST' });
      const data = await res.json();
      setHistory(data.samples || []);
      showFeedback('info', 'Histórico de gráficos reiniciado.');
    } catch {
      // ignore
    }
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];
  const isPerformance = snapshot?.activeProfile === 'performance';

  return (
    <div className="min-h-screen bg-[#0B0E14] text-[#F1F5F9] flex">
      {/* Desktop Fixed Sidebar (248px) */}
      <aside className="hidden lg:flex lg:flex-col w-[248px] shrink-0 border-r border-[#1E2633] bg-[#0D1118] sticky top-0 h-screen">
        <div className="h-16 px-6 flex items-center border-b border-[#1E2633]">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="text-lg font-bold tracking-tight text-[#F1F5F9] whitespace-nowrap shrink-0 cursor-pointer"
          >
            CoreTune
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 flex flex-col gap-1" aria-label="Navegação principal">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#171E2C] text-[#F1F5F9]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#121721]'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#38BDF8]' : 'text-[#64748B]'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-5 border-t border-[#1E2633] text-xs flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[#64748B]">Privilégio</span>
            <span
              className={`font-mono font-medium ${
                snapshot?.root.granted ? 'text-[#10B981]' : 'text-[#F59E0B]'
              }`}
            >
              {snapshot?.root.granted ? 'Root Ativo' : 'Sem Root'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#64748B]">Governador</span>
            <span className="font-mono text-[#CBD5E1]">
              {snapshot?.activeGovernor ?? '—'}
            </span>
          </div>
          <div className="text-[11px] font-mono text-[#475569] truncate mt-1">
            {snapshot ? `Linux ${snapshot.root.kernelRelease}` : 'A carregar kernel...'}
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/65"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-64 max-w-[80vw] bg-[#0D1118] border-r border-[#1E2633] h-full flex flex-col">
            <div className="h-14 px-5 flex items-center justify-between border-b border-[#1E2633]">
              <span className="text-base font-bold text-[#F1F5F9]">CoreTune</span>
              <button
                type="button"
                aria-label="Fechar menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="p-3 flex flex-col gap-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active ? 'bg-[#171E2C] text-[#F1F5F9]' : 'text-[#94A3B8]'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${active ? 'text-[#38BDF8]' : 'text-[#64748B]'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
        <header className="h-16 px-5 lg:px-8 border-b border-[#1E2633] bg-[#0B0E14]/95 backdrop-blur-xs sticky top-0 z-30 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Abrir navegação"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#64748B] hidden sm:inline whitespace-nowrap">CoreTune</span>
              <span aria-hidden="true" className="text-[#334155] hidden sm:inline">
                /
              </span>
              <span className="font-semibold text-[#F1F5F9] truncate">{activeNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              disabled={!snapshot || busyAction !== null}
              onClick={() => handleSelectProfile(isPerformance ? 'balanced' : 'performance')}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isPerformance
                  ? 'bg-[#38BDF8] text-[#0B0E14] hover:bg-[#7DD3FC]'
                  : 'bg-[#F59E0B] text-[#0B0E14] hover:bg-[#FBBF24]'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              {isPerformance ? 'Voltar a Equilibrado' : 'Ativar Performance'}
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 px-5 lg:px-8 py-6 max-w-[1440px] w-full mx-auto flex flex-col gap-5">
          {/* Action Feedback Banner */}
          {feedback && (
            <div
              role="status"
              className={`rounded-xl px-4 py-3 border text-xs flex flex-wrap items-center justify-between gap-3 ${
                feedback.type === 'success'
                  ? 'bg-[#10B981]/10 border-[#10B981]/35 text-[#A7F3D0]'
                  : feedback.type === 'error'
                    ? 'bg-[#EF4444]/10 border-[#EF4444]/35 text-[#FECACA]'
                    : 'bg-[#38BDF8]/10 border-[#38BDF8]/35 text-[#BAE6FD]'
              }`}
            >
              <span>{feedback.text}</span>
              <div className="flex items-center gap-3 shrink-0">
                {feedback.showRootShortcut && !snapshot?.root.granted && (
                  <button
                    type="button"
                    onClick={() => handleRequestRoot('sandbox')}
                    className="font-semibold underline text-[#F1F5F9] whitespace-nowrap cursor-pointer"
                  >
                    Autorizar Root Bancada agora
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  className="text-[#94A3B8] hover:text-[#F1F5F9] whitespace-nowrap cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            </div>
          )}

          {/* Error or Initial Skeleton State */}
          {loadError && !snapshot ? (
            <div className="bg-[#121721] border border-[#EF4444]/40 rounded-xl p-8 text-center">
              <p className="text-sm text-[#FECACA]">{loadError}</p>
              <button
                type="button"
                onClick={fetchAll}
                className="mt-4 px-4 py-2 text-xs font-semibold rounded-lg bg-[#1E2633] text-[#F1F5F9] hover:bg-[#2A3446] cursor-pointer"
              >
                Tentar novamente
              </button>
            </div>
          ) : !snapshot ? (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-28 rounded-xl bg-[#121721] border border-[#1E2633]"
                />
              ))}
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  snapshot={snapshot}
                  history={history}
                  busyAction={busyAction}
                  onSelectProfile={handleSelectProfile}
                  onRequestRoot={handleRequestRoot}
                  onNavigate={setActiveTab}
                />
              )}

              {activeTab === 'realtime' && (
                <RealtimeMonitorView
                  snapshot={snapshot}
                  history={history}
                  isPaused={isPaused}
                  onTogglePause={() => setIsPaused((p) => !p)}
                  pollIntervalMs={pollIntervalMs}
                  onChangePollInterval={setPollIntervalMs}
                  windowSize={windowSize}
                  onChangeWindowSize={setWindowSize}
                  onClearHistory={handleClearHistory}
                  onSelectProfile={handleSelectProfile}
                  busyAction={busyAction}
                />
              )}

              {activeTab === 'cpu' && (
                <CpuGovernorView
                  snapshot={snapshot}
                  busyAction={busyAction}
                  onSelectProfile={handleSelectProfile}
                  onApplyGovernor={handleApplyGovernor}
                  onGoToRoot={() => setActiveTab('root')}
                />
              )}

              {activeTab === 'thermal' && (
                <ThermalBatteryView
                  snapshot={snapshot}
                  busyAction={busyAction}
                  onSetThrottleLimit={handleSetThrottleLimit}
                  onToggleSimCharge={handleToggleSimCharge}
                />
              )}

              {activeTab === 'root' && (
                <RootAccessView
                  snapshot={snapshot}
                  busyAction={busyAction}
                  onRequestRoot={handleRequestRoot}
                  onRevokeRoot={handleRevokeRoot}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
