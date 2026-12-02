import type { DeviceContext } from '../core/device';
import type { Agent44Http } from '../core/http';
import type { Json } from '../core/json';

/**
 * Push tokens for the current user (`/v1/push/devices`). The app's public key decides the
 * push service: APNs for an iOS app's key (the raw device token, lowercase hex), Firebase
 * Cloud Messaging for an Android app's (the FCM registration token).
 */
export class DevicesApi {
  constructor(
    private readonly http: Agent44Http,
    private readonly device: () => DeviceContext,
  ) {}

  /** Registers (or moves) `token` to the current user. `environment` is iOS only: `sandbox` or `production`. */
  async register(token: string, options: { environment?: string; enabled?: boolean } = {}): Promise<void> {
    const device = this.device();
    const body: Json = { token };
    if (options.environment !== undefined) body.environment = options.environment;
    if (device.appVersion !== undefined) body.app_version = device.appVersion;
    if (device.locale !== undefined) body.locale = device.locale;
    // Where the device's clock is, so a campaign sent "at 9:00 in each person's time zone"
    // reaches it at its 9:00: the IANA zone when the engine knows it, and minutes east of UTC.
    const zone = deviceTimeZone();
    if (zone !== undefined) body.timezone = zone;
    body.utc_offset_minutes = 0 - new Date().getTimezoneOffset();
    body.enabled = options.enabled ?? true;
    await this.http.postJson('/v1/push/devices', { body });
  }

  /** Removes `token` (on sign-out, before the user id is cleared). The token goes in the body, not the path. */
  unregister(token: string): Promise<void> {
    return this.http.delete('/v1/push/devices', { body: { token } });
  }
}

/** The device's IANA time zone (`Australia/Sydney`), or undefined where the engine has no Intl. */
export function deviceTimeZone(): string | undefined {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === 'string' && zone.includes('/') ? zone : undefined;
  } catch {
    return undefined;
  }
}
