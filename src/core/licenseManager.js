'use strict';

const os = require('os');
const https = require('https');

const OFFLINE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Default HTTPS JSON POST helper using Node built-in `https`.
 * @param {string} urlStr
 * @param {object} body
 * @returns {Promise<{ status: number, data: any }>}
 */
function defaultPostJson(urlStr, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const payload = JSON.stringify(body);
    const req = https.request({
      hostname: url.hostname,
      port: url.port || 443,
      path: url.pathname + url.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        'User-Agent': 'jsonl-stream-studio/0.1.0'
      },
      timeout: 10000
    }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        try {
          const parsed = raw ? JSON.parse(raw) : {};
          resolve({ status: res.statusCode || 0, data: parsed });
        } catch {
          resolve({ status: res.statusCode || 0, data: { detail: raw } });
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('License server request timed out')));
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

/**
 * Manages Polar.sh license activation, validation, and offline grace caching.
 */
class LicenseManager {
  /**
   * @param {{
   *   organizationId: string,
   *   apiBaseUrl?: string,
   *   storage: { getSecret: (k: string) => Promise<string|undefined>, setSecret: (k: string, v: string) => Promise<void>, deleteSecret: (k: string) => Promise<void>, getState: (k: string) => any, setState: (k: string, v: any) => Promise<void> },
   *   postJson?: (url: string, body: object) => Promise<{ status: number, data: any }>,
   *   nowFn?: () => number
   * }} deps
   */
  constructor(deps) {
    this.organizationId = deps.organizationId;
    this.apiBaseUrl = (deps.apiBaseUrl || 'https://api.polar.sh').replace(/\/$/, '');
    this.storage = deps.storage;
    this.postJson = deps.postJson || defaultPostJson;
    this.nowFn = deps.nowFn || (() => Date.now());
  }

  get isConfigured() {
    return Boolean(this.organizationId && !this.organizationId.startsWith('REPLACE_'));
  }

  /**
   * Checks cached entitlement and refreshes remotely when stale (> 24h) if online.
   * @returns {Promise<{ active: boolean, mode: 'pro'|'free', reason: string, displayKey?: string, expiresAt?: string|null, offlineGrace?: boolean }>}
   */
  async getStatus() {
    const cached = this.storage.getState('licenseMeta');
    const key = await this.storage.getSecret('polarLicenseKey');

    if (!key || !cached) {
      return { active: false, mode: 'free', reason: 'No license activated' };
    }

    if (cached.expiresAt && Date.parse(cached.expiresAt) <= this.nowFn()) {
      return { active: false, mode: 'free', reason: 'License expired', displayKey: cached.displayKey, expiresAt: cached.expiresAt };
    }

    const ageMs = this.nowFn() - (cached.lastValidatedAtMs || 0);
    const needsRefresh = ageMs > 24 * 60 * 60 * 1000;

    if (needsRefresh && this.isConfigured) {
      const refreshed = await this.validateStored(key, cached.activationId);
      if (refreshed.networkError && ageMs <= OFFLINE_GRACE_MS) {
        return {
          active: true,
          mode: 'pro',
          reason: 'Active (offline grace)',
          displayKey: cached.displayKey,
          expiresAt: cached.expiresAt,
          offlineGrace: true
        };
      }
      return refreshed;
    }

    if (cached.status === 'granted') {
      return {
        active: true,
        mode: 'pro',
        reason: 'Active',
        displayKey: cached.displayKey,
        expiresAt: cached.expiresAt || null
      };
    }

    return { active: false, mode: 'free', reason: `License status: ${cached.status}` };
  }

  /**
   * Activates a Polar.sh license key on this machine and caches the activation_id.
   * @param {string} rawKey
   * @param {string} [deviceLabel]
   */
  async activate(rawKey, deviceLabel) {
    const key = (rawKey || '').trim();
    if (!key) {
      return { active: false, mode: 'free', reason: 'License key cannot be empty' };
    }
    if (!this.isConfigured) {
      return {
        active: false,
        mode: 'free',
        reason: 'Polar organization ID is not configured yet in polarConfig.js'
      };
    }

    const label = deviceLabel || `${os.hostname()} (${os.platform()})`;
    let res;
    try {
      res = await this.postJson(`${this.apiBaseUrl}/v1/customer-portal/license-keys/activate`, {
        key,
        organization_id: this.organizationId,
        label,
        meta: { app: 'jsonl-stream-studio' }
      });
    } catch (err) {
      return {
        active: false,
        mode: 'free',
        reason: `Network error contacting Polar: ${err instanceof Error ? err.message : String(err)}`
      };
    }

    if (res.status < 200 || res.status >= 300) {
      const msg = (res.data && (res.data.detail || res.data.error || res.data.message)) || `HTTP ${res.status}`;
      return { active: false, mode: 'free', reason: `Activation failed: ${msg}` };
    }

    const lk = res.data.license_key || {};
    if (lk.status !== 'granted') {
      return { active: false, mode: 'free', reason: `License is not active (${lk.status || 'unknown'})` };
    }

    if (lk.expires_at && Date.parse(lk.expires_at) <= this.nowFn()) {
      return { active: false, mode: 'free', reason: 'License has expired' };
    }

    const meta = {
      activationId: res.data.id || null,
      displayKey: lk.display_key || `****-${key.slice(-4)}`,
      status: lk.status,
      expiresAt: lk.expires_at || null,
      lastValidatedAtMs: this.nowFn()
    };

    await this.storage.setSecret('polarLicenseKey', key);
    await this.storage.setState('licenseMeta', meta);

    return {
      active: true,
      mode: 'pro',
      reason: 'Pro activated',
      displayKey: meta.displayKey,
      expiresAt: meta.expiresAt
    };
  }

  /**
   * Validates an already-activated license key against Polar.sh.
   * @param {string} key
   * @param {string|null} activationId
   */
  async validateStored(key, activationId) {
    let res;
    try {
      const body = { key, organization_id: this.organizationId };
      if (activationId) body.activation_id = activationId;
      res = await this.postJson(`${this.apiBaseUrl}/v1/customer-portal/license-keys/validate`, body);
    } catch (err) {
      return {
        active: false,
        mode: 'free',
        networkError: true,
        reason: `Offline: ${err instanceof Error ? err.message : String(err)}`
      };
    }

    if (res.status < 200 || res.status >= 300) {
      await this.storage.setState('licenseMeta', {
        activationId,
        displayKey: `****-${key.slice(-4)}`,
        status: 'revoked',
        expiresAt: null,
        lastValidatedAtMs: this.nowFn()
      });
      return { active: false, mode: 'free', reason: 'License is invalid or revoked' };
    }

    const lk = res.data.license_key || res.data || {};
    const status = lk.status || 'granted';
    const expiresAt = lk.expires_at || null;
    const expired = Boolean(expiresAt && Date.parse(expiresAt) <= this.nowFn());
    const valid = status === 'granted' && !expired;

    await this.storage.setState('licenseMeta', {
      activationId,
      displayKey: lk.display_key || `****-${key.slice(-4)}`,
      status: expired ? 'expired' : status,
      expiresAt,
      lastValidatedAtMs: this.nowFn()
    });

    return {
      active: valid,
      mode: valid ? 'pro' : 'free',
      reason: valid ? 'Active' : (expired ? 'License expired' : `License ${status}`),
      displayKey: lk.display_key || `****-${key.slice(-4)}`,
      expiresAt
    };
  }

  /**
   * Clears stored local license state.
   */
  async clear() {
    await this.storage.deleteSecret('polarLicenseKey');
    await this.storage.setState('licenseMeta', undefined);
  }
}

module.exports = {
  LicenseManager,
  OFFLINE_GRACE_MS
};
