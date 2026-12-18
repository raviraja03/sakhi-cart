import { EVENT_BY_CODE, LIMITS } from './catalog.js';

/**
 * Template wording is plain text with {{variable}} placeholders. Rendering substitutes values as text: no markup is
 * interpreted anywhere, and the e-mail's HTML part is built from the rendered text with every character escaped, so
 * neither template authors nor customer-supplied values (names, notes) can inject HTML.
 */
const PLACEHOLDER = /\{\{\s*([a-zA-Z][a-zA-Z0-9]*)\s*\}\}/g;

/** Placeholder names in order of appearance (repeats kept once). */
export function placeholders(text) {
  const seen = [];
  for (const m of String(text ?? '').matchAll(PLACEHOLDER)) if (!seen.includes(m[1])) seen.push(m[1]);
  return seen;
}

export function render(text, vars) {
  if (text == null) return null;
  return String(text).replace(PLACEHOLDER, (_, name) => (vars[name] == null ? '' : String(vars[name]))).replace(/[ \t]+\n/g, '\n').trim();
}

/** Problems with a template's wording, by field ({} when it is fine). */
export function checkTemplate({ event, channel, subject, body, providerTemplateId }) {
  const problems = {};
  const def = EVENT_BY_CODE.get(event);
  if (!def) return { event: 'Unknown event.' };
  if (!def.allowed.includes(channel)) problems.channel = `This event cannot be sent by ${channel.toLowerCase().replace('_', '-')}.`;
  const known = Object.keys(def.variables);
  for (const [field, text] of [['subject', subject], ['body', body]]) {
    const unknown = placeholders(text).filter((p) => !known.includes(p));
    if (unknown.length) problems[field] = `Unknown variable${unknown.length > 1 ? 's' : ''}: ${unknown.map((u) => `{{${u}}}`).join(', ')}. Available: ${known.map((k) => `{{${k}}}`).join(', ')}.`;
    else if (/<\s*[a-z!/]/i.test(text ?? '')) problems[field] = 'Write plain text; HTML is not used in messages.';
  }
  const limit = LIMITS[channel];
  if (limit) {
    if (subject && limit.subject && subject.length > limit.subject) problems.subject = `At most ${limit.subject} characters.`;
    // Measured with sample values, as the person will receive it.
    const sample = render(body, def.variables) ?? '';
    if (sample.length > limit.body) problems.body = `Too long for ${channel.toLowerCase().replace('_', '-')}: ${sample.length} characters with sample values (limit ${limit.body}).`;
  }
  if (channel === 'EMAIL' && !subject?.trim()) problems.subject = 'An e-mail needs a subject.';
  if (event === 'auth.otp' && !placeholders(body).includes('code')) problems.body = 'A one-time code message must include {{code}}.';
  if (providerTemplateId && !/^[A-Za-z0-9_.:-]{1,100}$/.test(providerTemplateId)) problems.providerTemplateId = 'Letters, digits, dots, dashes, colons and underscores only.';
  return problems;
}

const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const linkify = (escaped) => escaped.replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, (url) => `<a href="${url}" style="color:#b0186b">${url}</a>`);

/** A simple, readable HTML e-mail from rendered plain text (paragraphs on blank lines, links clickable). */
export function emailHtml(subject, text) {
  const paragraphs = String(text).split(/\n\s*\n/).map((p) => `<p style="margin:0 0 16px">${linkify(escapeHtml(p)).replace(/\n/g, '<br>')}</p>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(subject ?? '')}</title></head>`
    + '<body style="margin:0;background:#faf6f0;font-family:Arial,Helvetica,sans-serif;color:#3d2b1f;line-height:1.5">'
    + '<div style="max-width:560px;margin:0 auto;padding:24px"><div style="font-size:20px;font-weight:bold;color:#b0186b;margin-bottom:16px">Sakhi Cart</div>'
    + `<div style="background:#ffffff;border-radius:8px;padding:24px">${paragraphs}</div>`
    + '<p style="font-size:12px;color:#7a6a5d;margin-top:16px">You are receiving this because of your account or order with Sakhi Cart. You can choose which updates you get in your account settings.</p>'
    + '</div></body></html>';
}
