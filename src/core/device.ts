import { Platform } from 'react-native';

import { sdkVersion } from '../version';

/**
 * What the SDK knows about the device and app, sent as contact attributes (shown under
 * "Device and app" in the inbox) and as `platform` / `app_version` for help articles,
 * in-app messages and changelog targeting.
 */
export interface DeviceContext {
  /** `ios` or `android`: the server's targeting reads these, never "react-native". */
  platform: 'ios' | 'android';
  /** The marketing version (`CFBundleShortVersionString` / `versionName`), e.g. `4.2.1`. */
  appVersion?: string;
  build?: string;
  /** iOS's system version (`17.4.1`), Android's release (`14`). */
  osVersion?: string;
  /** Android's API level (e.g. `34`); undefined on iOS. */
  osApiLevel?: number;
  deviceModel?: string;
  /** A BCP 47 tag, e.g. `en-GB`. */
  locale?: string;
  /** The iOS bundle id or Android package name: finds the app's store page. */
  bundleId?: string;
}

/**
 * What React Native can't read without a native module: pass it to `Agent44.configure`
 * from expo-application / expo-device or react-native-device-info (see the README).
 */
export interface Agent44AppInfo {
  appVersion?: string | null;
  build?: string | null;
  bundleId?: string | null;
  deviceModel?: string | null;
  osVersion?: string | null;
  locale?: string | null;
}

/** Attribute names the dashboard already labels. */
export function deviceAttributes(device: DeviceContext): Record<string, string> {
  const out: Record<string, string> = { platform: device.platform };
  if (device.appVersion !== undefined) out.app_version = device.appVersion;
  if (device.build !== undefined) out.build = device.build;
  if (device.osVersion !== undefined) out.os_version = device.osVersion;
  if (device.deviceModel !== undefined) out.device_model = device.deviceModel;
  if (device.locale !== undefined) out.locale = device.locale;
  out.sdk = 'react-native';
  out.sdk_version = sdkVersion;
  return out;
}

/** Query parameters for targeted content. */
export function targeting(device: DeviceContext): { platform: string; app_version: string | undefined } {
  return { platform: device.platform, app_version: device.appVersion };
}

const present = (value: string | null | undefined): string | undefined => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

/** Reads the running device, plus what the app passed in `appInfo`. Never throws. */
export function loadDeviceContext(appInfo: Agent44AppInfo = {}): DeviceContext {
  const platform: 'ios' | 'android' = Platform.OS === 'ios' ? 'ios' : 'android';
  let osVersion: string | undefined;
  let osApiLevel: number | undefined;
  let deviceModel: string | undefined;
  try {
    const constants = (Platform as unknown as { constants?: Record<string, unknown> }).constants ?? {};
    if (platform === 'ios') {
      osVersion = typeof Platform.Version === 'string' ? Platform.Version : undefined;
    } else {
      osApiLevel = typeof Platform.Version === 'number' ? Platform.Version : undefined;
      osVersion = typeof constants.Release === 'string' ? constants.Release : undefined;
      const manufacturer = typeof constants.Manufacturer === 'string' ? constants.Manufacturer : '';
      const model = typeof constants.Model === 'string' ? constants.Model : '';
      deviceModel = present(`${manufacturer} ${model}`);
    }
  } catch {
    // left out
  }
  return {
    platform,
    appVersion: present(appInfo.appVersion),
    build: present(appInfo.build),
    osVersion: present(appInfo.osVersion) ?? osVersion,
    osApiLevel,
    deviceModel: present(appInfo.deviceModel) ?? deviceModel,
    locale: present(appInfo.locale) ?? deviceLocale(),
    bundleId: present(appInfo.bundleId),
  };
}

function deviceLocale(): string | undefined {
  try {
    return present(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    return undefined;
  }
}

/**
 * Compares app versions the way the server does: numeric parts left to right, missing
 * parts are 0 (`4.2` == `4.2.0`). Anything after the numbers is ignored.
 */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => (/^\d+(\.\d+){0,3}/.exec(v.trim())?.[0] ?? '0').split('.').map((p) => parseInt(p, 10) || 0);
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < 4; i++) {
    const l = x[i] ?? 0;
    const r = y[i] ?? 0;
    if (l !== r) return l < r ? -1 : 1;
  }
  return 0;
}
