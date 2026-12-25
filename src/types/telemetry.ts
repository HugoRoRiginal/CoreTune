export type GovernorProfile = 'balanced' | 'performance' | 'powersave';

export type KernelGovernor =
  | 'schedutil'
  | 'performance'
  | 'powersave'
  | 'ondemand'
  | 'conservative'
  | 'interactive';

export type RootAccessMode = 'unverified' | 'system-root' | 'su-binary' | 'sandbox-root';

export interface CoreTelemetry {
  id: number;
  cluster: 'Eficiência' | 'Desempenho' | 'Prime';
  online: boolean;
  governor: KernelGovernor;
  curFreqMhz: number;
  minFreqMhz: number;
  maxFreqMhz: number;
  hwMinFreqMhz: number;
  hwMaxFreqMhz: number;
  loadPercent: number;
  tempC: number;
  sysfsPath: string;
}

export interface ThermalZone {
  id: string;
  name: string;
  type: string;
  tempC: number;
  tripPointC: number;
  source: 'sysfs' | 'model';
  path: string;
}

export interface BatteryTelemetry {
  present: boolean;
  levelPercent: number;
  status: 'A carregar' | 'A descarregar' | 'Completa' | 'Em espera';
  tempC: number;
  voltageMv: number;
  currentMa: number;
  powerWatts: number;
  health: 'Boa' | 'Aquecida' | 'Atenção';
  technology: string;
  cycleCount: number;
  capacityMah: number;
  estimatedMinutes: number;
  source: 'sysfs' | 'model';
}

export interface RootStatusInfo {
  granted: boolean;
  mode: RootAccessMode;
  uid: number | null;
  suAvailable: boolean;
  sysfsCpufreqWritable: boolean;
  sysfsCpufreqPresent: boolean;
  sysfsThermalPresent: boolean;
  sysfsBatteryPresent: boolean;
  kernelRelease: string;
  arch: string;
  hostname: string;
  cpuModel: string;
  totalCores: number;
}

export interface RootAuditEntry {
  id: string;
  timestamp: string;
  command: string;
  targetPath: string;
  status: 'ok' | 'denied' | 'error';
  executionMode: 'sysfs-real' | 'su-exec' | 'bancada';
  detail: string;
}

export interface HistorySample {
  timestamp: number;
  label: string;
  cpuPackageTempC: number;
  cpuPeakTempC: number;
  batteryTempC: number;
  batteryPowerWatts: number;
  batteryCurrentMa: number;
  batteryLevelPercent: number;
  avgFreqMhz: number;
  coreFreqsMhz: number[];
  cpuLoadPercent: number;
  governor: KernelGovernor;
  profile: GovernorProfile;
}

export interface TelemetrySnapshot {
  timestamp: number;
  uptimeSeconds: number;
  activeProfile: GovernorProfile;
  activeGovernor: KernelGovernor;
  availableGovernors: KernelGovernor[];
  throttleLimitC: number;
  isThrottling: boolean;
  cpuPackageTempC: number;
  cpuPeakTempC: number;
  cpuAvgLoadPercent: number;
  avgFreqMhz: number;
  cores: CoreTelemetry[];
  thermalZones: ThermalZone[];
  battery: BatteryTelemetry;
  root: RootStatusInfo;
  auditLog: RootAuditEntry[];
}
