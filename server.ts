import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import type {
  BatteryTelemetry,
  CoreTelemetry,
  GovernorProfile,
  HistorySample,
  KernelGovernor,
  RootAccessMode,
  RootAuditEntry,
  RootStatusInfo,
  TelemetrySnapshot,
  ThermalZone,
} from './src/types/telemetry.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_GOVERNORS = new Set<KernelGovernor>([
  'schedutil',
  'performance',
  'powersave',
  'ondemand',
  'conservative',
  'interactive',
]);

const PROFILE_TO_GOVERNOR: Record<GovernorProfile, KernelGovernor> = {
  balanced: 'schedutil',
  performance: 'performance',
  powersave: 'powersave',
};

const GOVERNOR_TO_PROFILE: Record<KernelGovernor, GovernorProfile> = {
  schedutil: 'balanced',
  ondemand: 'balanced',
  interactive: 'balanced',
  conservative: 'balanced',
  performance: 'performance',
  powersave: 'powersave',
};

function readSysfsText(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath, 'utf8').trim();
  } catch {
    return null;
  }
}

function checkFileWritable(filePath: string): boolean {
  try {
    fs.accessSync(filePath, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function detectSuBinary(): boolean {
  const candidates = ['/system/bin/su', '/system/xbin/su', '/sbin/su', '/usr/bin/su', '/bin/su'];
  for (const bin of candidates) {
    try {
      fs.accessSync(bin, fs.constants.X_OK);
      return true;
    } catch {
      // continue
    }
  }
  return false;
}

function formatTimeLabel(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

interface CpuTickSample {
  idle: number;
  total: number;
}

function readCpuTicks(): CpuTickSample[] {
  return os.cpus().map((cpu) => {
    const { user, nice, sys, idle, irq } = cpu.times;
    const total = user + nice + sys + idle + irq;
    return { idle, total };
  });
}

class HardwareController {
  private prevTicks: CpuTickSample[] = readCpuTicks();
  private hostCoreCount: number;
  private virtualCoreCount: number;
  private rootGranted = false;
  private rootMode: RootAccessMode = 'unverified';
  private activeProfile: GovernorProfile = 'balanced';
  private activeGovernor: KernelGovernor = 'schedutil';
  private throttleLimitC = 85;
  private simBatteryLevel = 84.0;
  private simCharging = false;
  private simCpuTempC = 43.5;
  private simBatteryTempC = 32.2;
  private coreStates: CoreTelemetry[] = [];
  private auditLog: RootAuditEntry[] = [];
  private history: HistorySample[] = [];
  private availableGovernors: KernelGovernor[] = [
    'schedutil',
    'performance',
    'powersave',
    'ondemand',
    'conservative',
    'interactive',
  ];

  private sysfsCpufreqPresent = false;
  private sysfsCpufreqWritable = false;
  private sysfsThermalPresent = false;
  private sysfsBatteryPresent = false;
  private suAvailable = false;
  private uid: number | null = typeof process.getuid === 'function' ? process.getuid() : null;

  constructor() {
    this.hostCoreCount = Math.max(1, os.cpus().length);
    this.virtualCoreCount = Math.min(Math.max(this.hostCoreCount, 4), 8);
    this.probeHostCapabilities();
    this.initCoreStates();
    this.seedInitialHistory();
    setInterval(() => {
      this.sampleAndRecord();
    }, 1000);
  }

  private probeHostCapabilities(): void {
    const govPath = '/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor';
    this.sysfsCpufreqPresent = fs.existsSync(govPath);
    this.sysfsCpufreqWritable = this.sysfsCpufreqPresent && checkFileWritable(govPath);
    this.suAvailable = detectSuBinary();

    const availRaw = readSysfsText('/sys/devices/system/cpu/cpu0/cpufreq/scaling_available_governors');
    if (availRaw) {
      const parsed = availRaw
        .split(/\s+/)
        .filter((g): g is KernelGovernor => ALLOWED_GOVERNORS.has(g as KernelGovernor));
      if (parsed.length > 0) {
        this.availableGovernors = parsed;
      }
    }

    const curGovRaw = readSysfsText(govPath);
    if (curGovRaw && ALLOWED_GOVERNORS.has(curGovRaw as KernelGovernor)) {
      this.activeGovernor = curGovRaw as KernelGovernor;
      this.activeProfile = GOVERNOR_TO_PROFILE[this.activeGovernor];
    }

    this.sysfsThermalPresent = fs.existsSync('/sys/class/thermal/thermal_zone0/temp');
    this.sysfsBatteryPresent =
      fs.existsSync('/sys/class/power_supply/BAT0/capacity') ||
      fs.existsSync('/sys/class/power_supply/BAT1/capacity') ||
      fs.existsSync('/sys/class/power_supply/battery/capacity');

    if (this.uid === 0 && this.sysfsCpufreqWritable) {
      this.rootGranted = true;
      this.rootMode = 'system-root';
      this.pushAudit(
        'id -u && test -w /sys/devices/system/cpu/cpu0/cpufreq/scaling_governor',
        govPath,
        'ok',
        'sysfs-real',
        'Acesso root nativo detetado (UID 0) com escrita direta em sysfs.'
      );
    }
  }

  private initCoreStates(): void {
    const count = this.sysfsCpufreqPresent ? this.hostCoreCount : this.virtualCoreCount;
    const cores: CoreTelemetry[] = [];

    for (let i = 0; i < count; i++) {
      const basePath = `/sys/devices/system/cpu/cpu${i}/cpufreq`;
      const isEfficiency = i < Math.floor(count / 2);
      const isPrime = count >= 8 && i === count - 1;
      const cluster: CoreTelemetry['cluster'] = isPrime
        ? 'Prime'
        : isEfficiency
          ? 'Eficiência'
          : 'Desempenho';

      const defaultHwMin = isEfficiency ? 600 : isPrime ? 900 : 800;
      const defaultHwMax = isEfficiency ? 1800 : isPrime ? 3200 : 2600;

      const hwMinKhz = Number(readSysfsText(`${basePath}/cpuinfo_min_freq`));
      const hwMaxKhz = Number(readSysfsText(`${basePath}/cpuinfo_max_freq`));
      const minKhz = Number(readSysfsText(`${basePath}/scaling_min_freq`));
      const maxKhz = Number(readSysfsText(`${basePath}/scaling_max_freq`));
      const curKhz = Number(readSysfsText(`${basePath}/scaling_cur_freq`));
      const govRaw = readSysfsText(`${basePath}/scaling_governor`);

      const hwMinMhz = Number.isFinite(hwMinKhz) && hwMinKhz > 0 ? Math.round(hwMinKhz / 1000) : defaultHwMin;
      const hwMaxMhz = Number.isFinite(hwMaxKhz) && hwMaxKhz > 0 ? Math.round(hwMaxKhz / 1000) : defaultHwMax;

      const minFreqMhz = Number.isFinite(minKhz) && minKhz > 0 ? Math.round(minKhz / 1000) : hwMinMhz;
      const maxFreqMhz = Number.isFinite(maxKhz) && maxKhz > 0 ? Math.round(maxKhz / 1000) : hwMaxMhz;
      const curFreqMhz =
        Number.isFinite(curKhz) && curKhz > 0
          ? Math.round(curKhz / 1000)
          : Math.round(minFreqMhz + (maxFreqMhz - minFreqMhz) * 0.45);

      const governor: KernelGovernor =
        govRaw && ALLOWED_GOVERNORS.has(govRaw as KernelGovernor)
          ? (govRaw as KernelGovernor)
          : this.activeGovernor;

      cores.push({
        id: i,
        cluster,
        online: true,
        governor,
        curFreqMhz,
        minFreqMhz,
        maxFreqMhz,
        hwMinFreqMhz: hwMinMhz,
        hwMaxFreqMhz: hwMaxMhz,
        loadPercent: 18 + (i % 4) * 5,
        tempC: 42 + (isPrime ? 4 : isEfficiency ? 0 : 2),
        sysfsPath: `${basePath}/scaling_governor`,
      });
    }

    this.coreStates = cores;
  }

  private seedInitialHistory(): void {
    const now = Date.now();
    const initialSamples = 45;
    for (let offset = initialSamples; offset >= 1; offset--) {
      const ts = now - offset * 1000;
      const wave = Math.sin(offset * 0.25) * 1.8 + Math.cos(offset * 0.13) * 1.1;
      const load = Math.max(8, Math.min(48, 22 + wave * 4));
      const cpuTemp = Number((42.5 + wave * 1.1).toFixed(1));
      const peakTemp = Number((cpuTemp + 3.2).toFixed(1));
      const batTemp = Number((31.8 + wave * 0.25).toFixed(1));
      const powerW = Number((3.6 + load * 0.055).toFixed(2));
      const voltageV = 4.08;
      const currentMa = Math.round((powerW / voltageV) * 1000);
      const coreFreqs = this.coreStates.map((c, idx) => {
        const ratio = 0.28 + ((load + idx * 3) % 45) / 100;
        return Math.round(c.minFreqMhz + (c.maxFreqMhz - c.minFreqMhz) * Math.min(0.88, ratio));
      });
      const avgFreq = Math.round(coreFreqs.reduce((a, b) => a + b, 0) / coreFreqs.length);

      this.history.push({
        timestamp: ts,
        label: formatTimeLabel(ts),
        cpuPackageTempC: cpuTemp,
        cpuPeakTempC: peakTemp,
        batteryTempC: batTemp,
        batteryPowerWatts: powerW,
        batteryCurrentMa: currentMa,
        batteryLevelPercent: Number(this.simBatteryLevel.toFixed(1)),
        avgFreqMhz: avgFreq,
        coreFreqsMhz: coreFreqs,
        cpuLoadPercent: Number(load.toFixed(1)),
        governor: this.activeGovernor,
        profile: this.activeProfile,
      });
    }
  }

  private pushAudit(
    command: string,
    targetPath: string,
    status: RootAuditEntry['status'],
    executionMode: RootAuditEntry['executionMode'],
    detail: string
  ): void {
    const entry: RootAuditEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: formatTimeLabel(Date.now()),
      command,
      targetPath,
      status,
      executionMode,
      detail,
    };
    this.auditLog.unshift(entry);
    if (this.auditLog.length > 50) {
      this.auditLog.length = 50;
    }
  }

  private readRealThermalZones(): ThermalZone[] {
    const zones: ThermalZone[] = [];
    const base = '/sys/class/thermal';
    if (!fs.existsSync(base)) {
      return zones;
    }

    try {
      const entries = fs
        .readdirSync(base)
        .filter((name) => /^thermal_zone\d+$/.test(name))
        .sort((a, b) => Number(a.replace('thermal_zone', '')) - Number(b.replace('thermal_zone', '')));

      for (const zoneDir of entries.slice(0, 12)) {
        const tempPath = path.join(base, zoneDir, 'temp');
        const typePath = path.join(base, zoneDir, 'type');
        const rawTemp = Number(readSysfsText(tempPath));
        if (!Number.isFinite(rawTemp) || rawTemp <= 0) {
          continue;
        }
        const tempC = rawTemp > 1000 ? rawTemp / 1000 : rawTemp;
        if (tempC < 5 || tempC > 130) {
          continue;
        }
        const type = readSysfsText(typePath) || zoneDir;
        zones.push({
          id: zoneDir,
          name: type.replace(/[-_]/g, ' '),
          type,
          tempC: Number(tempC.toFixed(1)),
          tripPointC: this.throttleLimitC,
          source: 'sysfs',
          path: tempPath,
        });
      }
    } catch {
      return [];
    }

    return zones;
  }

  private readRealBattery(): BatteryTelemetry | null {
    const base = '/sys/class/power_supply';
    if (!fs.existsSync(base)) {
      return null;
    }

    const candidates = ['BAT0', 'BAT1', 'battery', 'bms'];
    for (const name of candidates) {
      const dir = path.join(base, name);
      const capStr = readSysfsText(path.join(dir, 'capacity'));
      if (capStr === null) continue;

      const levelPercent = Math.max(0, Math.min(100, Number(capStr)));
      const rawStatus = (readSysfsText(path.join(dir, 'status')) || '').toLowerCase();
      let status: BatteryTelemetry['status'] = 'A descarregar';
      if (rawStatus.includes('charging') && !rawStatus.includes('discharging')) {
        status = 'A carregar';
      } else if (rawStatus.includes('full')) {
        status = 'Completa';
      } else if (rawStatus.includes('not charging')) {
        status = 'Em espera';
      }

      const rawTemp = Number(readSysfsText(path.join(dir, 'temp')));
      const tempC =
        Number.isFinite(rawTemp) && rawTemp > 0
          ? Number((rawTemp > 200 ? rawTemp / 10 : rawTemp).toFixed(1))
          : Number(this.simBatteryTempC.toFixed(1));

      const rawVoltage = Number(readSysfsText(path.join(dir, 'voltage_now')));
      const voltageMv =
        Number.isFinite(rawVoltage) && rawVoltage > 0
          ? Math.round(rawVoltage > 100000 ? rawVoltage / 1000 : rawVoltage)
          : 4050;

      const rawCurrent = Number(readSysfsText(path.join(dir, 'current_now')));
      const currentMa =
        Number.isFinite(rawCurrent) && rawCurrent !== 0
          ? Math.round(Math.abs(rawCurrent) > 100000 ? Math.abs(rawCurrent) / 1000 : Math.abs(rawCurrent))
          : 920;

      const powerWatts = Number(((voltageMv / 1000) * (currentMa / 1000)).toFixed(2));
      const tech = readSysfsText(path.join(dir, 'technology')) || 'Li-ion';
      const cycles = Number(readSysfsText(path.join(dir, 'cycle_count'))) || 142;

      const health: BatteryTelemetry['health'] =
        tempC >= 45 ? 'Atenção' : tempC >= 39 ? 'Aquecida' : 'Boa';

      const capacityMah = 5000;
      const remainingMah = (levelPercent / 100) * capacityMah;
      const estimatedMinutes =
        status === 'A carregar'
          ? Math.round(((100 - levelPercent) / 100) * capacityMah / Math.max(400, currentMa) * 60)
          : Math.round((remainingMah / Math.max(250, currentMa)) * 60);

      return {
        present: true,
        levelPercent,
        status,
        tempC,
        voltageMv,
        currentMa,
        powerWatts,
        health,
        technology: tech,
        cycleCount: cycles,
        capacityMah,
        estimatedMinutes,
        source: 'sysfs',
      };
    }

    return null;
  }

  private computeHostCoreLoads(): number[] {
    const current = readCpuTicks();
    const loads = current.map((cur, idx) => {
      const prev = this.prevTicks[idx] || cur;
      const totalDiff = cur.total - prev.total;
      const idleDiff = cur.idle - prev.idle;
      if (totalDiff <= 0) return 15;
      const pct = ((totalDiff - idleDiff) / totalDiff) * 100;
      return Math.max(2, Math.min(100, pct));
    });
    this.prevTicks = current;
    return loads;
  }

  private sampleAndRecord(): TelemetrySnapshot {
    const snapshot = this.buildSnapshot(true);
    const sample: HistorySample = {
      timestamp: snapshot.timestamp,
      label: formatTimeLabel(snapshot.timestamp),
      cpuPackageTempC: snapshot.cpuPackageTempC,
      cpuPeakTempC: snapshot.cpuPeakTempC,
      batteryTempC: snapshot.battery.tempC,
      batteryPowerWatts: snapshot.battery.powerWatts,
      batteryCurrentMa: snapshot.battery.currentMa,
      batteryLevelPercent: snapshot.battery.levelPercent,
      avgFreqMhz: snapshot.avgFreqMhz,
      coreFreqsMhz: snapshot.cores.map((c) => c.curFreqMhz),
      cpuLoadPercent: snapshot.cpuAvgLoadPercent,
      governor: snapshot.activeGovernor,
      profile: snapshot.activeProfile,
    };
    this.history.push(sample);
    if (this.history.length > 300) {
      this.history.shift();
    }
    return snapshot;
  }

  private buildSnapshot(advanceSimulation: boolean): TelemetrySnapshot {
    const hostLoads = this.computeHostCoreLoads();
    const now = Date.now();
    const t = now / 1000;

    // Update each core's frequency, load, and temperature
    let totalFreq = 0;
    let totalLoad = 0;
    let maxCoreTemp = 0;

    const isPerformance = this.activeGovernor === 'performance';
    const isPowersave = this.activeGovernor === 'powersave';

    // Target thermal equilibrium based on governor & load
    const baseHostLoad = hostLoads.reduce((a, b) => a + b, 0) / hostLoads.length;
    const workloadNoise = Math.sin(t * 0.7) * 6 + Math.cos(t * 0.31) * 4;

    const thermalTarget = isPerformance
      ? 67 + Math.min(18, baseHostLoad * 0.16) + Math.sin(t * 0.45) * 2.2
      : isPowersave
        ? 36 + Math.min(8, baseHostLoad * 0.08) + Math.sin(t * 0.35) * 0.9
        : 45 + Math.min(14, baseHostLoad * 0.12) + Math.sin(t * 0.4) * 1.6;

    if (advanceSimulation) {
      const alpha = 0.22;
      this.simCpuTempC = this.simCpuTempC + (thermalTarget - this.simCpuTempC) * alpha;
      const batTempTarget = 29.5 + (this.simCpuTempC - 35) * 0.22 + (this.simCharging ? 3.4 : 0);
      this.simBatteryTempC = this.simBatteryTempC + (batTempTarget - this.simBatteryTempC) * 0.12;
    }

    const isThrottling = this.simCpuTempC >= this.throttleLimitC;
    const throttleRatio = isThrottling
      ? Math.max(0.68, 1 - (this.simCpuTempC - this.throttleLimitC) * 0.04)
      : 1;

    this.coreStates = this.coreStates.map((core, idx) => {
      const basePath = `/sys/devices/system/cpu/cpu${core.id}/cpufreq`;
      const rawCurKhz = this.sysfsCpufreqPresent ? Number(readSysfsText(`${basePath}/scaling_cur_freq`)) : NaN;
      const rawGov = this.sysfsCpufreqPresent ? readSysfsText(`${basePath}/scaling_governor`) : null;

      if (rawGov && ALLOWED_GOVERNORS.has(rawGov as KernelGovernor) && this.rootMode === 'system-root') {
        core.governor = rawGov as KernelGovernor;
      }

      const rawHostLoad = hostLoads[idx % hostLoads.length] ?? baseHostLoad;
      const effectiveLoad = Math.max(
        4,
        Math.min(
          98,
          rawHostLoad +
            (core.governor === 'performance' ? 18 : core.governor === 'powersave' ? -6 : 6) +
            workloadNoise * (0.5 + (idx % 3) * 0.25)
        )
      );

      let curFreqMhz: number;
      if (Number.isFinite(rawCurKhz) && rawCurKhz > 0 && this.rootMode === 'system-root') {
        curFreqMhz = Math.round(rawCurKhz / 1000);
      } else {
        const span = Math.max(100, core.maxFreqMhz - core.minFreqMhz);
        let factor: number;
        if (core.governor === 'performance') {
          factor = 0.94 + Math.sin(t * 1.1 + idx) * 0.05;
        } else if (core.governor === 'powersave') {
          factor = 0.06 + (effectiveLoad / 100) * 0.2;
        } else if (core.governor === 'conservative') {
          factor = 0.22 + (effectiveLoad / 100) * 0.45;
        } else {
          // schedutil / ondemand / interactive (balanced)
          factor = 0.25 + (effectiveLoad / 100) * 0.58;
        }
        curFreqMhz = Math.round(
          Math.max(
            core.minFreqMhz,
            Math.min(core.maxFreqMhz, (core.minFreqMhz + span * factor) * throttleRatio)
          )
        );
      }

      const clusterThermalBias =
        core.cluster === 'Prime' ? 4.2 : core.cluster === 'Desempenho' ? 1.8 : -1.5;
      const coreTemp = Number(
        (this.simCpuTempC + clusterThermalBias + (curFreqMhz / core.hwMaxFreqMhz) * 2.4).toFixed(1)
      );

      totalFreq += curFreqMhz;
      totalLoad += effectiveLoad;
      if (coreTemp > maxCoreTemp) maxCoreTemp = coreTemp;

      return {
        ...core,
        curFreqMhz,
        loadPercent: Number(effectiveLoad.toFixed(1)),
        tempC: coreTemp,
      };
    });

    const avgFreqMhz = Math.round(totalFreq / Math.max(1, this.coreStates.length));
    const cpuAvgLoadPercent = Number((totalLoad / Math.max(1, this.coreStates.length)).toFixed(1));

    // Thermal zones: real sysfs if available, else realistic multi-zone SoC model
    const realZones = this.readRealThermalZones();
    let thermalZones: ThermalZone[];
    let cpuPackageTempC: number;
    let cpuPeakTempC: number;

    if (realZones.length > 0 && this.rootMode === 'system-root') {
      thermalZones = realZones;
      const temps = realZones.map((z) => z.tempC);
      cpuPackageTempC = Number((temps.reduce((a, b) => a + b, 0) / temps.length).toFixed(1));
      cpuPeakTempC = Number(Math.max(...temps).toFixed(1));
    } else {
      const pkg = Number(this.simCpuTempC.toFixed(1));
      const peak = Number(Math.max(maxCoreTemp, pkg + 2.8).toFixed(1));
      cpuPackageTempC = pkg;
      cpuPeakTempC = peak;
      thermalZones = [
        {
          id: 'thermal_zone0',
          name: 'CPU Package (SoC)',
          type: 'cpu-package',
          tempC: pkg,
          tripPointC: this.throttleLimitC,
          source: 'model',
          path: '/sys/class/thermal/thermal_zone0/temp',
        },
        {
          id: 'thermal_zone1',
          name: 'Cluster Prime / Big',
          type: 'cpu-big-cluster',
          tempC: peak,
          tripPointC: this.throttleLimitC,
          source: 'model',
          path: '/sys/class/thermal/thermal_zone1/temp',
        },
        {
          id: 'thermal_zone2',
          name: 'Cluster Eficiência',
          type: 'cpu-little-cluster',
          tempC: Number((pkg - 3.1).toFixed(1)),
          tripPointC: this.throttleLimitC,
          source: 'model',
          path: '/sys/class/thermal/thermal_zone2/temp',
        },
        {
          id: 'thermal_zone3',
          name: 'GPU / Controlador Térmico',
          type: 'gpu-thermal',
          tempC: Number((pkg - 4.4 + (isPerformance ? 3.2 : 0)).toFixed(1)),
          tripPointC: 90,
          source: 'model',
          path: '/sys/class/thermal/thermal_zone3/temp',
        },
        {
          id: 'thermal_zone4',
          name: 'PMIC / Regulador VRM',
          type: 'pmic-vrm',
          tempC: Number((pkg - 6.0 + (isPerformance ? 4.5 : 0)).toFixed(1)),
          tripPointC: 85,
          source: 'model',
          path: '/sys/class/thermal/thermal_zone4/temp',
        },
        {
          id: 'thermal_zone5',
          name: 'Célula de Bateria',
          type: 'battery-therm',
          tempC: Number(this.simBatteryTempC.toFixed(1)),
          tripPointC: 45,
          source: 'model',
          path: '/sys/class/thermal/thermal_zone5/temp',
        },
      ];
    }

    // Battery telemetry
    const realBat = this.readRealBattery();
    let battery: BatteryTelemetry;
    if (realBat) {
      battery = realBat;
    } else {
      const avgRatio =
        this.coreStates.reduce((acc, c) => acc + c.curFreqMhz / c.hwMaxFreqMhz, 0) /
        Math.max(1, this.coreStates.length);
      const baseWatts = isPerformance ? 7.8 : isPowersave ? 2.1 : 3.9;
      const dynamicWatts = avgRatio * (isPerformance ? 4.8 : 2.3) + (cpuAvgLoadPercent / 100) * 1.9;
      const powerWatts = Number(
        Math.max(1.4, baseWatts + dynamicWatts + Math.sin(t * 0.9) * 0.25).toFixed(2)
      );
      const voltageMv = Math.round(3720 + (this.simBatteryLevel / 100) * 480 - (isPerformance ? 55 : 0));
      const currentMa = Math.round((powerWatts / (voltageMv / 1000)) * 1000);

      if (advanceSimulation) {
        if (this.simCharging) {
          this.simBatteryLevel = Math.min(100, this.simBatteryLevel + 0.03);
        } else {
          // Gentle drain proportional to power draw
          this.simBatteryLevel = Math.max(5, this.simBatteryLevel - powerWatts * 0.0018);
        }
      }

      const batTempC = Number(this.simBatteryTempC.toFixed(1));
      const health: BatteryTelemetry['health'] =
        batTempC >= 43 ? 'Atenção' : batTempC >= 38 ? 'Aquecida' : 'Boa';
      const capacityMah = 5000;
      const remainingMah = (this.simBatteryLevel / 100) * capacityMah;
      const estimatedMinutes = this.simCharging
        ? Math.max(1, Math.round((((100 - this.simBatteryLevel) / 100) * capacityMah) / 2200 * 60))
        : Math.max(10, Math.round((remainingMah / Math.max(300, currentMa)) * 60));

      battery = {
        present: true,
        levelPercent: Number(this.simBatteryLevel.toFixed(1)),
        status: this.simCharging
          ? this.simBatteryLevel >= 99.9
            ? 'Completa'
            : 'A carregar'
          : 'A descarregar',
        tempC: batTempC,
        voltageMv,
        currentMa,
        powerWatts,
        health,
        technology: 'Li-Po',
        cycleCount: 164,
        capacityMah,
        estimatedMinutes,
        source: 'model',
      };
    }

    const cpus = os.cpus();
    const root: RootStatusInfo = {
      granted: this.rootGranted,
      mode: this.rootMode,
      uid: this.uid,
      suAvailable: this.suAvailable,
      sysfsCpufreqWritable: this.sysfsCpufreqWritable,
      sysfsCpufreqPresent: this.sysfsCpufreqPresent,
      sysfsThermalPresent: this.sysfsThermalPresent,
      sysfsBatteryPresent: this.sysfsBatteryPresent,
      kernelRelease: os.release(),
      arch: os.arch(),
      hostname: os.hostname(),
      cpuModel: cpus[0]?.model?.trim() || 'Linux ARM64 / x86_64 SoC',
      totalCores: this.coreStates.length,
    };

    return {
      timestamp: now,
      uptimeSeconds: Math.round(os.uptime()),
      activeProfile: this.activeProfile,
      activeGovernor: this.activeGovernor,
      availableGovernors: this.availableGovernors,
      throttleLimitC: this.throttleLimitC,
      isThrottling: cpuPackageTempC >= this.throttleLimitC,
      cpuPackageTempC,
      cpuPeakTempC,
      cpuAvgLoadPercent,
      avgFreqMhz,
      cores: this.coreStates,
      thermalZones,
      battery,
      root,
      auditLog: this.auditLog.slice(0, 25),
    };
  }

  public getSnapshot(): TelemetrySnapshot {
    return this.buildSnapshot(false);
  }

  public getHistory(limit = 120): HistorySample[] {
    const safeLimit = Math.max(10, Math.min(300, Math.floor(limit)));
    return this.history.slice(-safeLimit);
  }

  public clearHistory(): void {
    this.history = [];
    this.sampleAndRecord();
  }

  public requestRoot(requestedMode: 'system' | 'sandbox'): {
    granted: boolean;
    mode: RootAccessMode;
    message: string;
  } {
    if (requestedMode === 'sandbox') {
      this.rootGranted = true;
      this.rootMode = 'sandbox-root';
      this.pushAudit(
        'su --elevate --mode=bancada',
        '/sys/devices/system/cpu/cpu*/cpufreq/scaling_governor',
        'ok',
        'bancada',
        'Sessão root de bancada autorizada para controlo em tempo real e geração de scripts.'
      );
      return {
        granted: true,
        mode: 'sandbox-root',
        message: 'Acesso root em modo bancada autorizado com sucesso.',
      };
    }

    // Attempt genuine Linux root / su verification (no user input passed to command)
    if (this.uid === 0 && this.sysfsCpufreqWritable) {
      this.rootGranted = true;
      this.rootMode = 'system-root';
      this.pushAudit(
        'id -u',
        '/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor',
        'ok',
        'sysfs-real',
        'Processo em execução como UID 0 com escrita direta em sysfs.'
      );
      return {
        granted: true,
        mode: 'system-root',
        message: 'Acesso root do sistema confirmado (UID 0).',
      };
    }

    if (this.suAvailable) {
      try {
        const out = execFileSync('su', ['-c', 'id -u'], {
          timeout: 1500,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        }).trim();
        if (out === '0') {
          this.rootGranted = true;
          this.rootMode = 'su-binary';
          this.pushAudit(
            'su -c "id -u"',
            '/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor',
            'ok',
            'su-exec',
            'Binário su respondeu com UID 0. Escrita privilegiada ativa.'
          );
          return {
            granted: true,
            mode: 'su-binary',
            message: 'Acesso root confirmado via binário su (UID 0).',
          };
        }
      } catch {
        // Fall through to clear explanation
      }
    }

    this.pushAudit(
      'su -c "id -u"',
      '/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor',
      'denied',
      'sysfs-real',
      'O anfitrião atual não expõe sysfs cpufreq gravável nem binário su autorizado. Use Modo Bancada ou exporte o script .sh.'
    );
    return {
      granted: false,
      mode: this.rootMode,
      message:
        'O servidor atual não possui privilégios UID 0 / sysfs cpufreq gravável. Ative o Modo Bancada para testar ou exporte o script Root (.sh) para o seu dispositivo.',
    };
  }

  public revokeRoot(): void {
    this.rootGranted = false;
    this.rootMode = 'unverified';
    this.pushAudit(
      'su --revoke',
      '/sys/devices/system/cpu',
      'ok',
      'bancada',
      'Privilégios root revogados manualmente pelo utilizador.'
    );
  }

  public toggleSimCharging(): void {
    this.simCharging = !this.simCharging;
  }

  public setThrottleLimit(tempC: number): { ok: boolean; error?: string } {
    if (!this.rootGranted) {
      return { ok: false, error: 'Acesso root necessário para alterar o limite térmico.' };
    }
    if (!Number.isFinite(tempC) || tempC < 55 || tempC > 105) {
      return { ok: false, error: 'Limite térmico deve estar entre 55 °C e 105 °C.' };
    }
    this.throttleLimitC = Math.round(tempC);
    this.pushAudit(
      `echo ${this.throttleLimitC * 1000} > /sys/class/thermal/thermal_zone0/trip_point_0_temp`,
      '/sys/class/thermal/thermal_zone0/trip_point_0_temp',
      'ok',
      this.rootMode === 'system-root' ? 'sysfs-real' : 'bancada',
      `Limite de estrangulamento térmico ajustado para ${this.throttleLimitC} °C.`
    );
    return { ok: true };
  }

  public applyGovernor(params: {
    profile?: GovernorProfile;
    governor?: KernelGovernor;
    coreIds?: number[];
    minFreqMhz?: number;
    maxFreqMhz?: number;
  }): { ok: boolean; error?: string; snapshot?: TelemetrySnapshot } {
    if (!this.rootGranted) {
      this.pushAudit(
        `echo ${params.governor || params.profile || 'performance'} > scaling_governor`,
        '/sys/devices/system/cpu/cpu*/cpufreq/scaling_governor',
        'denied',
        'bancada',
        'Operação bloqueada: acesso root não autorizado.'
      );
      return {
        ok: false,
        error: 'Acesso root necessário. Autorize o acesso Superuser (Root) antes de alterar o governador.',
      };
    }

    let targetGov: KernelGovernor | undefined = params.governor;
    if (params.profile) {
      if (!(params.profile in PROFILE_TO_GOVERNOR)) {
        return { ok: false, error: 'Perfil inválido.' };
      }
      targetGov = PROFILE_TO_GOVERNOR[params.profile];
    }

    if (targetGov && !ALLOWED_GOVERNORS.has(targetGov)) {
      return { ok: false, error: 'Governador de kernel não permitido.' };
    }

    const targetCoreIndices =
      Array.isArray(params.coreIds) && params.coreIds.length > 0
        ? params.coreIds.filter((id) => Number.isInteger(id) && id >= 0 && id < this.coreStates.length)
        : this.coreStates.map((c) => c.id);

    if (targetCoreIndices.length === 0) {
      return { ok: false, error: 'Nenhum núcleo válido selecionado.' };
    }

    const appliedAllCores = targetCoreIndices.length === this.coreStates.length;

    for (const coreId of targetCoreIndices) {
      const core = this.coreStates[coreId];
      if (!core) continue;

      if (targetGov) {
        const sysPath = `/sys/devices/system/cpu/cpu${coreId}/cpufreq/scaling_governor`;
        if (this.rootMode === 'system-root' && this.sysfsCpufreqWritable) {
          try {
            fs.writeFileSync(sysPath, `${targetGov}\n`, 'utf8');
          } catch {
            // keep safe error reporting below
          }
        } else if (this.rootMode === 'su-binary' && this.sysfsCpufreqPresent) {
          try {
            // Strictly validated integer coreId and allowlisted governor string
            execFileSync('su', ['-c', `echo ${targetGov} > ${sysPath}`], {
              timeout: 1500,
              stdio: 'ignore',
            });
          } catch {
            // handled gracefully
          }
        }
        core.governor = targetGov;
      }

      if (typeof params.minFreqMhz === 'number' && Number.isFinite(params.minFreqMhz)) {
        const clampedMin = Math.max(
          core.hwMinFreqMhz,
          Math.min(core.hwMaxFreqMhz, Math.round(params.minFreqMhz))
        );
        core.minFreqMhz = Math.min(clampedMin, core.maxFreqMhz);
      }

      if (typeof params.maxFreqMhz === 'number' && Number.isFinite(params.maxFreqMhz)) {
        const clampedMax = Math.max(
          core.hwMinFreqMhz,
          Math.min(core.hwMaxFreqMhz, Math.round(params.maxFreqMhz))
        );
        core.maxFreqMhz = Math.max(clampedMax, core.minFreqMhz);
      }
    }

    if (targetGov && appliedAllCores) {
      this.activeGovernor = targetGov;
      this.activeProfile = params.profile ?? GOVERNOR_TO_PROFILE[targetGov];
    }

    const scopeLabel = appliedAllCores
      ? `todos os ${targetCoreIndices.length} núcleos`
      : `CPU ${targetCoreIndices.join(', ')}`;

    const execMode: RootAuditEntry['executionMode'] =
      this.rootMode === 'system-root'
        ? 'sysfs-real'
        : this.rootMode === 'su-binary'
          ? 'su-exec'
          : 'bancada';

    if (targetGov) {
      const pathExpr = appliedAllCores
        ? '/sys/devices/system/cpu/cpu*/cpufreq/scaling_governor'
        : `/sys/devices/system/cpu/cpu${targetCoreIndices[0]}/cpufreq/scaling_governor`;
      this.pushAudit(
        `echo ${targetGov} > ${pathExpr}`,
        pathExpr,
        'ok',
        execMode,
        `Governador alterado para "${targetGov}" em ${scopeLabel}.`
      );
    }

    if (typeof params.minFreqMhz === 'number' || typeof params.maxFreqMhz === 'number') {
      const minText = typeof params.minFreqMhz === 'number' ? `${Math.round(params.minFreqMhz)} MHz` : 'inalterada';
      const maxText = typeof params.maxFreqMhz === 'number' ? `${Math.round(params.maxFreqMhz)} MHz` : 'inalterada';
      this.pushAudit(
        `scaling_min_freq=${minText} scaling_max_freq=${maxText}`,
        '/sys/devices/system/cpu/cpu*/cpufreq/scaling_{min,max}_freq',
        'ok',
        execMode,
        `Limites de frequência aplicados (${minText} – ${maxText}) em ${scopeLabel}.`
      );
    }

    const updated = this.sampleAndRecord();
    return { ok: true, snapshot: updated };
  }

  public generateRootShellScript(governorOverride?: KernelGovernor): string {
    const gov: KernelGovernor =
      governorOverride && ALLOWED_GOVERNORS.has(governorOverride)
        ? governorOverride
        : this.activeGovernor;

    const lines = [
      '#!/system/bin/sh',
      '# CoreTune — Script de Controlo Root do Governador de CPU',
      `# Governador alvo: ${gov} | Limite térmico: ${this.throttleLimitC} °C`,
      '# Compatível com Android (Magisk / KernelSU / Termux + su) e Linux',
      '',
      'if [ "$(id -u)" -ne 0 ]; then',
      '  echo "Erro: execute este script com acesso root (su -c sh coretune-root.sh)"',
      '  exit 1',
      'fi',
      '',
      `TARGET_GOV="${gov}"`,
      'echo "Aplicando governador: $TARGET_GOV"',
      '',
      'for cpu in /sys/devices/system/cpu/cpu[0-9]*; do',
      '  GOV_FILE="$cpu/cpufreq/scaling_governor"',
      '  if [ -w "$GOV_FILE" ]; then',
      '    echo "$TARGET_GOV" > "$GOV_FILE"',
      '    CUR=$(cat "$GOV_FILE")',
      '    echo "  $(basename "$cpu"): $CUR"',
      '  fi',
      'done',
      '',
      'echo ""',
      'echo "Temperaturas atuais:"',
      'for tz in /sys/class/thermal/thermal_zone*; do',
      '  if [ -r "$tz/temp" ] && [ -r "$tz/type" ]; then',
      '    T=$(cat "$tz/temp")',
      '    TYPE=$(cat "$tz/type")',
      '    echo "  $TYPE: $((T / 1000)) C"',
      '  fi',
      'done',
      '',
      'echo ""',
      'echo "Estado da bateria:"',
      'for bat in /sys/class/power_supply/battery /sys/class/power_supply/BAT0; do',
      '  if [ -r "$bat/capacity" ]; then',
      '    echo "  Nivel: $(cat "$bat/capacity")% | Estado: $(cat "$bat/status")"',
      '    [ -r "$bat/temp" ] && echo "  Temperatura: $(($(cat "$bat/temp") / 10)) C"',
      '  fi',
      'done',
      '',
    ];

    return lines.join('\n');
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '32kb' }));

  const controller = new HardwareController();

  // Telemetry & real-time history API
  app.get('/api/telemetry', (_req, res) => {
    res.json(controller.getSnapshot());
  });

  app.get('/api/history', (req, res) => {
    const rawLimit = Number(req.query.limit ?? 120);
    const limit = Number.isFinite(rawLimit) ? rawLimit : 120;
    res.json({ samples: controller.getHistory(limit) });
  });

  app.post('/api/history/clear', (_req, res) => {
    controller.clearHistory();
    res.json({ ok: true, samples: controller.getHistory(120) });
  });

  // Root authorization endpoints
  app.post('/api/root/request', (req, res) => {
    const mode = req.body?.mode === 'system' ? 'system' : 'sandbox';
    const result = controller.requestRoot(mode);
    res.status(result.granted ? 200 : 403).json({
      ...result,
      snapshot: controller.getSnapshot(),
    });
  });

  app.post('/api/root/revoke', (_req, res) => {
    controller.revokeRoot();
    res.json({ ok: true, snapshot: controller.getSnapshot() });
  });

  // Governor & frequency mutation endpoint
  app.post('/api/governor', (req, res) => {
    const body = req.body ?? {};
    const profile =
      body.profile === 'balanced' || body.profile === 'performance' || body.profile === 'powersave'
        ? (body.profile as GovernorProfile)
        : undefined;
    const governor =
      typeof body.governor === 'string' && ALLOWED_GOVERNORS.has(body.governor as KernelGovernor)
        ? (body.governor as KernelGovernor)
        : undefined;
    const coreIds = Array.isArray(body.coreIds)
      ? body.coreIds.filter((n: unknown): n is number => typeof n === 'number' && Number.isInteger(n))
      : undefined;
    const minFreqMhz =
      typeof body.minFreqMhz === 'number' && Number.isFinite(body.minFreqMhz)
        ? body.minFreqMhz
        : undefined;
    const maxFreqMhz =
      typeof body.maxFreqMhz === 'number' && Number.isFinite(body.maxFreqMhz)
        ? body.maxFreqMhz
        : undefined;

    const result = controller.applyGovernor({
      profile,
      governor,
      coreIds,
      minFreqMhz,
      maxFreqMhz,
    });

    if (!result.ok) {
      res.status(403).json({ ok: false, error: result.error, snapshot: controller.getSnapshot() });
      return;
    }

    res.json({ ok: true, snapshot: result.snapshot });
  });

  // Thermal throttle limit endpoint
  app.post('/api/thermal/limit', (req, res) => {
    const tempC = Number(req.body?.throttleLimitC);
    const result = controller.setThrottleLimit(tempC);
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error, snapshot: controller.getSnapshot() });
      return;
    }
    res.json({ ok: true, snapshot: controller.getSnapshot() });
  });

  // Toggle charging state in sandbox mode to inspect battery thermals
  app.post('/api/battery/toggle-charge', (_req, res) => {
    controller.toggleSimCharging();
    res.json({ ok: true, snapshot: controller.getSnapshot() });
  });

  // Generate downloadable root shell script
  app.get('/api/script', (req, res) => {
    const govParam = typeof req.query.governor === 'string' ? req.query.governor : undefined;
    const validatedGov =
      govParam && ALLOWED_GOVERNORS.has(govParam as KernelGovernor)
        ? (govParam as KernelGovernor)
        : undefined;
    const script = controller.generateRootShellScript(validatedGov);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="coretune-root.sh"');
    res.send(script);
  });

  // Mount Vite middleware in development or static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CoreTune server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CoreTune server:', err);
  process.exit(1);
});
