import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { env } from '../../src/config/env.js';
import { MessagingError } from '../../src/integrations/messaging/index.js';
import { msg91Provider } from '../../src/integrations/messaging/msg91.js';
import { whatsappProvider } from '../../src/integrations/messaging/whatsapp.js';
import { EVENTS, LIMITS } from '../../src/modules/notifications/catalog.js';
import { consentDecision } from '../../src/modules/notifications/consent.service.js';
import { checkTemplate, emailHtml, placeholders, render } from '../../src/modules/notifications/render.js';
import { maskRecipient } from '../../src/modules/notifications/admin.service.js';
import { backoffMinutes } from '../../src/modules/notifications/worker.js';
import { RESOLVED_EVENTS } from '../../src/modules/notifications/resolvers.js';

describe('notifications: wording', () => {
  it('renders placeholders as text, keeps their order, and leaves unknown values empty', () => {
    assert.deepEqual(placeholders('Hi {{name}}, order {{ orderNumber }} for {{name}}'), ['name', 'orderNumber']);
    assert.equal(render('Hi {{name}}, order {{orderNumber}}.', { name: 'Asha', orderNumber: 'SC1' }), 'Hi Asha, order SC1.');
    assert.equal(render('Hi {{name}}{{missing}}!', { name: 'Asha' }), 'Hi Asha!');
    assert.equal(render(null, {}), null);
  });

  it('accepts only the event\'s variables, plain text, sensible lengths, and an OTP with its code', () => {
    const ok = { event: 'order.confirmed', channel: 'EMAIL', subject: 'Order {{orderNumber}}', body: 'Hello {{name}}, {{amount}}.' };
    assert.deepEqual(checkTemplate(ok), {});
    assert.match(checkTemplate({ ...ok, body: 'Hi {{nmae}}' }).body, /Unknown variable: \{\{nmae\}\}.*\{\{name\}\}/);
    assert.match(checkTemplate({ ...ok, body: '<b>Hi</b> {{name}}' }).body, /plain text/);
    assert.match(checkTemplate({ ...ok, subject: '' }).subject, /needs a subject/);
    assert.match(checkTemplate({ ...ok, channel: 'SMS', body: 'x'.repeat(LIMITS.SMS.body + 1) }).body, /Too long for sms/);
    assert.match(checkTemplate({ event: 'auth.otp', channel: 'SMS', body: 'Your code is ready.' }).body, /\{\{code\}\}/);
    assert.match(checkTemplate({ event: 'enquiry.received', channel: 'SMS', body: 'Hi' }).channel, /cannot be sent by sms/);
    assert.match(checkTemplate({ ...ok, providerTemplateId: 'bad id with spaces' }).providerTemplateId, /Letters, digits/);
    assert.equal(checkTemplate({ ...ok, event: 'nope' }).event, 'Unknown event.');
  });

  it('builds e-mail HTML with every character escaped and links clickable', () => {
    const html = emailHtml('Hi <there>', 'Hello <script>alert(1)</script> & "you"\n\nTrack: https://sakhicart.example/account/orders/1.');
    assert.ok(!html.includes('<script>'));
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &quot;you&quot;/);
    assert.match(html, /<a href="https:\/\/sakhicart.example\/account\/orders\/1"/, 'the trailing full stop is not part of the link');
    assert.match(html, /<title>Hi &lt;there&gt;<\/title>/);
  });

  it('ships built-in wording that passes its own checks, for every event and channel', () => {
    for (const e of EVENTS) {
      assert.ok(e.channels.every((c) => e.allowed.includes(c)), `${e.code}: default channels must be allowed`);
      for (const [channel, t] of Object.entries(e.templates)) {
        assert.ok(e.allowed.includes(channel), `${e.code}: ${channel} template for a channel it cannot use`);
        assert.deepEqual(checkTemplate({ event: e.code, channel, subject: t.subject ?? null, body: t.body }), {}, `${e.code} ${channel}`);
      }
      for (const c of e.channels) assert.ok(e.templates[c], `${e.code}: switched on for ${c} without wording`);
    }
  });

  it('knows who receives every event (the sign-in code is sent directly)', () => {
    assert.deepEqual(EVENTS.map((e) => e.code).filter((c) => c !== 'auth.otp').sort(), [...RESOLVED_EVENTS].sort());
  });
});

describe('notifications: consent rules', () => {
  const none = { EMAIL: null, SMS: null, WHATSAPP: null };
  const decide = (over) => consentDecision({ channel: 'EMAIL', essential: false, choices: none, contact: false, ...over });

  it('sends account e-mail and SMS unless the person opted out, and essential messages even then', () => {
    assert.equal(decide({}).allowed, true);
    assert.deepEqual(decide({ choices: { ...none, EMAIL: 'WITHDRAWN' } }), { allowed: false, reason: 'OPTED_OUT' });
    assert.equal(decide({ choices: { ...none, EMAIL: 'WITHDRAWN' }, essential: true }).allowed, true);
    assert.deepEqual(decide({ channel: 'SMS', choices: { ...none, SMS: 'WITHDRAWN' } }), { allowed: false, reason: 'OPTED_OUT' });
  });

  it('needs an explicit opt-in for WhatsApp, essential or not, and never sends it to a contact', () => {
    assert.deepEqual(decide({ channel: 'WHATSAPP' }), { allowed: false, reason: 'NO_CONSENT' });
    assert.deepEqual(decide({ channel: 'WHATSAPP', essential: true }), { allowed: false, reason: 'NO_CONSENT' });
    assert.equal(decide({ channel: 'WHATSAPP', choices: { ...none, WHATSAPP: 'GRANTED' } }).allowed, true);
    assert.equal(decide({ channel: 'WHATSAPP', contact: true, choices: null }).allowed, false);
  });

  it('lets a contact (guest, enquirer) be answered on the address they gave, and the inbox always', () => {
    assert.equal(decide({ contact: true, choices: null }).allowed, true);
    assert.equal(decide({ channel: 'SMS', contact: true, choices: null }).allowed, true);
    assert.equal(decide({ channel: 'IN_APP', choices: { ...none, EMAIL: 'WITHDRAWN' } }).allowed, true);
  });
});

describe('notifications: delivery helpers', () => {
  it('backs off 1, 5, 30 minutes, then two hours', () => {
    assert.deepEqual([1, 2, 3, 4, 5, 9].map(backoffMinutes), [1, 5, 30, 120, 120, 120]);
  });

  it('masks recipients in the staff log', () => {
    assert.equal(maskRecipient('EMAIL', 'asha.verma@example.in'), 'as***@example.in');
    assert.equal(maskRecipient('SMS', '+919876543210'), '+91******3210');
    assert.equal(maskRecipient('SMS', null), null);
  });
});

describe('notifications: provider adapters', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = realFetch; });
  const answer = (status, body) => async (url, init) => {
    answer.calls.push({ url, init: { ...init, body: JSON.parse(init.body) } });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  answer.calls = [];
  const config = { ...env.messaging, msg91: { authKey: 'auth-key-123456', senderId: 'SAKHIC', apiBase: 'https://msg91.test/api/v5' }, meta: { token: 'meta-token-1234567890', phoneNumberId: '123456789', apiBase: 'https://graph.test/v21.0' } };

  it('MSG91: sends the DLT template id, sender and named variables; classifies failures', async () => {
    answer.calls = [];
    globalThis.fetch = answer(200, { type: 'success', request_id: 'req-1' });
    const sms = msg91Provider(config);
    const r = await sms.send({ to: '+919876543210', providerTemplateId: '64ab12', variables: { orderNumber: 'SC1', amount: '₹10.00' } });
    assert.equal(r.messageId, 'req-1');
    const { url, init } = answer.calls[0];
    assert.equal(url, 'https://msg91.test/api/v5/flow');
    assert.equal(init.headers.authkey, 'auth-key-123456');
    assert.deepEqual(init.body, { template_id: '64ab12', sender: 'SAKHIC', short_url: '0', recipients: [{ mobiles: '919876543210', orderNumber: 'SC1', amount: '₹10.00' }] });

    await assert.rejects(sms.send({ to: '+919876543210', providerTemplateId: null, variables: {} }), (e) => e instanceof MessagingError && !e.retryable && e.code === 'NO_PROVIDER_TEMPLATE');
    globalThis.fetch = answer(400, { type: 'error', message: 'Invalid template' });
    await assert.rejects(sms.send({ to: '+91', providerTemplateId: 'x', variables: {} }), (e) => !e.retryable && /Invalid template/.test(e.message));
    globalThis.fetch = answer(503, { type: 'error', message: 'busy' });
    await assert.rejects(sms.send({ to: '+91', providerTemplateId: 'x', variables: {} }), (e) => e.retryable);
    globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
    await assert.rejects(sms.send({ to: '+91', providerTemplateId: 'x', variables: {} }), (e) => e.retryable && e.code === 'NETWORK');
  });

  it('WhatsApp: sends the approved template with its values in order; rate limits are retried', async () => {
    answer.calls = [];
    globalThis.fetch = answer(200, { messages: [{ id: 'wamid.1' }] });
    const wa = whatsappProvider(config);
    const r = await wa.send({ to: '+919876543210', providerTemplateId: 'order_confirmed_v1', orderedValues: ['Asha', 'SC1'], locale: 'en' });
    assert.equal(r.messageId, 'wamid.1');
    const { url, init } = answer.calls[0];
    assert.equal(url, 'https://graph.test/v21.0/123456789/messages');
    assert.equal(init.headers.authorization, 'Bearer meta-token-1234567890');
    assert.deepEqual(init.body.template, { name: 'order_confirmed_v1', language: { code: 'en' }, components: [{ type: 'body', parameters: [{ type: 'text', text: 'Asha' }, { type: 'text', text: 'SC1' }] }] });
    assert.equal(init.body.to, '919876543210');
    globalThis.fetch = answer(429, { error: { message: 'Too many', code: 4 } });
    await assert.rejects(wa.send({ to: '+91', providerTemplateId: 'x' }), (e) => e.retryable && e.status === 429);
    globalThis.fetch = answer(400, { error: { message: 'Recipient not on WhatsApp', code: 131026 } });
    await assert.rejects(wa.send({ to: '+91', providerTemplateId: 'x' }), (e) => !e.retryable);
  });
});
