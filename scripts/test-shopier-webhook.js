#!/usr/bin/env node
/**
 * Local / Development Shopier OSB Webhook Verification Script
 *
 * IMPORTANT:
 * - For local development and testing ONLY.
 * - Strictly blocked when NODE_ENV=production (both here and on the server).
 * - Never mints real tokens in production.
 *
 * Usage:
 *   SHOPIER_OSB_USERNAME=test_user SHOPIER_OSB_KEY=test_key node scripts/test-shopier-webhook.js
 */

import crypto from 'node:crypto';
import assert from 'node:assert/strict';

if (process.env.NODE_ENV === 'production') {
  console.error('[BLOCKED] test-shopier-webhook.js cannot be executed in production.');
  process.exit(1);
}

const API_BASE_URL = (process.env.API_BASE_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
const OSB_USERNAME = process.env.SHOPIER_OSB_USERNAME || '';
const OSB_KEY = process.env.SHOPIER_OSB_KEY || '';

if (!OSB_USERNAME || !OSB_KEY) {
  console.error(
    'Please set SHOPIER_OSB_USERNAME and SHOPIER_OSB_KEY environment variables matching your local server.'
  );
  process.exit(1);
}

function buildOsbFormBody(payloadObj, keyOverride) {
  const resBase64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64');
  const hash = crypto
    .createHmac('sha256', keyOverride ?? OSB_KEY)
    .update(`${resBase64}${OSB_USERNAME}`, 'utf8')
    .digest('hex');

  const form = new URLSearchParams();
  form.set('res', resBase64);
  form.set('hash', hash);
  return form.toString();
}

async function apiJson(path, options = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const json = await res.json();
  return { status: res.status, json };
}

async function sendWebhook(payloadObj, keyOverride) {
  const body = buildOsbFormBody(payloadObj, keyOverride);
  const res = await fetch(`${API_BASE_URL}/api/payment/shopier-webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'x-mock-webhook': 'true',
    },
    body,
  });
  const text = await res.text();
  return { status: res.status, text };
}

async function main() {
  const suffix = crypto.randomBytes(4).toString('hex');
  const email = `shopier_test_${suffix}@example.com`;
  const username = `shopier_${suffix}`;

  console.log(`1. Registering test user (${email})...`);
  const reg = await apiJson('/api/auth/register', {
    method: 'POST',
    body: { username, email, password: 'TestPassword123!' },
  });
  assert.equal(reg.status, 201, `Register failed: ${JSON.stringify(reg.json)}`);
  const token = reg.json.token;

  console.log('2. Creating pending +25 Token order...');
  const orderRes = await apiJson('/api/payment/create-order', {
    method: 'POST',
    token,
    body: { package_size: 25 },
  });
  assert.equal(orderRes.status, 201, `Create order failed: ${JSON.stringify(orderRes.json)}`);
  const orderRef = orderRes.json.order_ref;
  console.log(`   Created order_ref: ${orderRef}`);

  console.log('3. Testing INVALID Shopier OSB signature (expect 401)...');
  const invalidSig = await sendWebhook(
    {
      orderid: `TEST-INV-${suffix}`,
      email,
      price: 250,
      currency: 0,
      customernote: `Sipariş kodu: ${orderRef}`,
      istest: 1,
    },
    'wrong-secret-key'
  );
  assert.equal(invalidSig.status, 401, `Expected 401, got ${invalidSig.status}`);

  let bal = await apiJson('/api/tokens/balance', { token });
  assert.equal(bal.json.balance, 10, 'Balance must remain 10 after invalid signature');

  console.log('4. Testing FAILED payment notification (expect no token credit)...');
  const failOrderRes = await apiJson('/api/payment/create-order', {
    method: 'POST',
    token,
    body: { package_size: 10 },
  });
  assert.equal(failOrderRes.status, 201);
  const failedPayment = await sendWebhook({
    orderid: `TEST-FAIL-${suffix}`,
    email,
    price: 100,
    currency: 0,
    status: 'failed',
    customernote: failOrderRes.json.order_ref,
    istest: 1,
  });
  assert.equal(failedPayment.status, 200);
  bal = await apiJson('/api/tokens/balance', { token });
  assert.equal(bal.json.balance, 10, 'Balance must remain 10 after failed payment');

  console.log('5. Testing VALID Shopier OSB payment notification (expect 200 "success" & +25 tokens)...');
  const validOrderId = `TEST-OK-${suffix}`;
  const validRes = await sendWebhook({
    orderid: validOrderId,
    email,
    price: 250,
    currency: 0,
    customernote: `Köy okulu bağışı ${orderRef}`,
    istest: 1,
  });
  assert.equal(validRes.status, 200);
  assert.equal(validRes.text, 'success');

  bal = await apiJson('/api/tokens/balance', { token });
  assert.equal(bal.json.balance, 35, 'Balance must increase from 10 to 35');
  assert.equal(bal.json.ledger_sum, 35, 'Ledger sum must equal balance');

  console.log('6. Testing DUPLICATE replay of same shopier_order_id (expect idempotent 200 "success", no extra tokens)...');
  const dupRes = await sendWebhook({
    orderid: validOrderId,
    email,
    price: 250,
    currency: 0,
    customernote: `Köy okulu bağışı ${orderRef}`,
    istest: 1,
  });
  assert.equal(dupRes.status, 200);
  assert.equal(dupRes.text, 'success');

  bal = await apiJson('/api/tokens/balance', { token });
  assert.equal(bal.json.balance, 35, 'Balance must still be 35 after duplicate replay');

  console.log('\nAll Shopier OSB local webhook checks PASSED!');
}

main().catch((err) => {
  console.error('Webhook test failed:', err);
  process.exit(1);
});
