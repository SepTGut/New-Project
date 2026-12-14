#!/usr/bin/env node
/**
 * verify-gas-webhooks.mjs — Zero-dependency Phase 1 GAS Webhook smoke verifier.
 *
 * Usage:
 *   # Self-test canonical JSON & HMAC signing logic offline:
 *   node app/scripts/verify-gas-webhooks.mjs --self-test
 *
 *   # Verify deployed Opname and/or WPL Web App /exec URLs:
 *   node app/scripts/verify-gas-webhooks.mjs --env app/infra/.env
 *
 *   # Or via environment variables directly (PowerShell / Bash):
 *   OPNAME_GAS_EXEC_URL=... OPNAME_WEBHOOK_SECRET=... \
 *   WPL_GAS_EXEC_URL=... WPL_WEBHOOK_SECRET=... \
 *   node app/scripts/verify-gas-webhooks.mjs
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Deterministic JSON serialization with recursively sorted object keys
 * matching `webhookCanonicalJson_()` in both Opname and WPL `Webhook.gs`.
 */
export function canonicalJson(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value);
  if (Array.isArray(value)) {
    const items = value.map((elem) => {
      if (elem === undefined || typeof elem === 'function' || typeof elem === 'symbol') {
        return 'null';
      }
      return canonicalJson(elem);
    });
    return `[${items.join(',')}]`;
  }

  const keys = Object.keys(value).sort();
  const parts = [];
  for (const key of keys) {
    const v = value[key];
    if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
    parts.push(`${JSON.stringify(key)}:${canonicalJson(v)}`);
  }
  return `{${parts.join(',')}}`;
}

/**
 * Builds a signed JSON POST payload matching the GAS V1 contract.
 */
export function buildSignedRequest(action, payload, secret, opts = {}) {
  const ts = opts.ts ?? Math.floor(Date.now() / 1000);
  const nonce = opts.nonce ?? crypto.randomBytes(16).toString('hex');
  const cleanPayload = payload && typeof payload === 'object' ? payload : {};
  const signingInput = `${ts}.${nonce}.${action}.${canonicalJson(cleanPayload)}`;
  const sig = opts.sig ?? crypto
    .createHmac('sha256', secret)
    .update(signingInput, 'utf8')
    .digest('hex');

  return {
    v: opts.v ?? 1,
    action,
    auth: { ts, nonce, sig },
    payload: cleanPayload
  };
}

function loadEnvFile(filePath) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) {
    throw new Error(`Env file not found: ${abs}`);
  }
  const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

async function fetchJson(url, init = {}, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Crucial: GAS Web App responds with 302 Found to script.googleusercontent.com;
    // follow redirects without attaching restricted Authorization headers.
    const res = await fetch(url, {
      ...init,
      redirect: 'follow',
      signal: controller.signal
    });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`Non-JSON response (HTTP ${res.status}): ${text.slice(0, 300)}`);
    }
    return { status: res.status, json };
  } finally {
    clearTimeout(timer);
  }
}

async function postGas(url, secret, action, payload = {}, opts = {}) {
  const body = buildSignedRequest(action, payload, secret, opts);
  return fetchJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body)
  });
}

function assertCheck(name, cond, detail = '') {
  if (!cond) {
    throw new Error(`FAILED: ${name}${detail ? ` -> ${detail}` : ''}`);
  }
  console.log(`  [OK] ${name}`);
}

function runSelfTest() {
  console.log('== Self-Test: canonicalJson & HMAC Signing ==');
  const a = canonicalJson({ b: 2, a: 1, nested: { z: true, a: [3, undefined, 1] }, skip: undefined });
  const b = canonicalJson({ nested: { a: [3, null, 1], z: true }, a: 1, b: 2 });
  assertCheck('canonicalJson key-order invariance', a === b && a === '{"a":1,"b":2,"nested":{"a":[3,null,1],"z":true}}', a);

  const secret = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const req1 = buildSignedRequest('opname.health', { y: 2, x: 1 }, secret, {
    ts: 1796985600,
    nonce: 'fixed_nonce_0123456789'
  });
  const req2 = buildSignedRequest('opname.health', { x: 1, y: 2 }, secret, {
    ts: 1796985600,
    nonce: 'fixed_nonce_0123456789'
  });
  assertCheck('HMAC deterministic across key order', req1.auth.sig === req2.auth.sig && /^[0-9a-f]{64}$/.test(req1.auth.sig));
  console.log('Self-test PASSED.');
}

async function verifyTarget(label, url, secret, checks) {
  console.log(`\n== Verifying ${label} (${url}) ==`);
  if (!secret || secret.length < 32) {
    throw new Error(`${label} secret must be at least 32 characters.`);
  }

  // 1. GET ping
  const getRes = await fetchJson(url, { method: 'GET' });
  assertCheck(`${label} GET ping status=${checks.expectedService}`, getRes.json?.service === checks.expectedService && getRes.json?.status === 'ready', JSON.stringify(getRes.json));

  // 2. Reject invalid HMAC signature
  const badSig = await postGas(url, secret, checks.healthAction, {}, { sig: '0'.repeat(64) });
  assertCheck(`${label} rejects invalid HMAC -> SIGNATURE_INVALID`, badSig.json?.ok === false && badSig.json?.error?.code === 'SIGNATURE_INVALID', JSON.stringify(badSig.json));

  // 3. Reject forbidden setup action
  const forbidden = await postGas(url, secret, checks.forbiddenAction, {});
  assertCheck(`${label} forbids ${checks.forbiddenAction} -> ACTION_FORBIDDEN`, forbidden.json?.ok === false && forbidden.json?.error?.code === 'ACTION_FORBIDDEN', JSON.stringify(forbidden.json));

  // 4. Positive read-only checks
  for (const item of checks.positiveCalls) {
    const res = await postGas(url, secret, item.action, item.payload || {});
    assertCheck(`${label} ${item.action} returns ok=true`, res.json?.ok === true && res.json?.meta?.service === checks.metaService, JSON.stringify(res.json));
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) {
    runSelfTest();
    return;
  }

  const envIdx = args.indexOf('--env');
  if (envIdx !== -1 && args[envIdx + 1]) {
    loadEnvFile(args[envIdx + 1]);
  }

  const opnUrl = process.env.OPNAME_GAS_EXEC_URL || '';
  const opnSecret = process.env.OPNAME_WEBHOOK_SECRET || '';
  const wplUrl = process.env.WPL_GAS_EXEC_URL || '';
  const wplSecret = process.env.WPL_WEBHOOK_SECRET || '';

  if (!opnUrl && !wplUrl) {
    console.log('No live URLs supplied. Running --self-test instead (pass --env <file> or set OPNAME_GAS_EXEC_URL / WPL_GAS_EXEC_URL).');
    runSelfTest();
    return;
  }

  let verifiedCount = 0;
  if (opnUrl) {
    await verifyTarget('Opname GAS', opnUrl, opnSecret, {
      expectedService: 'opname-webhook',
      metaService: 'opname',
      healthAction: 'opname.health',
      forbiddenAction: 'opnameSetup',
      positiveCalls: [
        { action: 'opname.health' },
        { action: 'opname.search', payload: { query: '', limit: 5 } },
        { action: 'opname.logs', payload: { limit: 5 } }
      ]
    });
    verifiedCount++;
  }

  if (wplUrl) {
    await verifyTarget('WPL GAS', wplUrl, wplSecret, {
      expectedService: 'wpl-webhook',
      metaService: 'wpl',
      healthAction: 'wpl.health',
      forbiddenAction: 'wplSetup',
      positiveCalls: [
        { action: 'wpl.health' },
        { action: 'wpl.bootstrap' },
        { action: 'wpl.operators.list' }
      ]
    });
    verifiedCount++;
  }

  console.log(`\nAll ${verifiedCount} live GAS webhook endpoint(s) verified cleanly!`);
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isEntrypoint) {
  main().catch((err) => {
    console.error(`\n[ERROR] ${err.message}`);
    process.exit(1);
  });
}
