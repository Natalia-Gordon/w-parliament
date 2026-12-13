/**
 * Contact form backend shared by the פרלמנט נשים and ש.י.ן websites (Google Apps Script Web App).
 *
 * Deploy this script from the Google account parlament.nashim@gmail.com so every
 * message is sent from that Gmail account. See README.md in this folder.
 *
 * Which website a message came from is taken from the hostname that Google verified for the
 * reCAPTCHA token (it cannot be faked by a visitor) and selects the entry in SITES below:
 * the site name / URL used in the e-mails. All sites share the same recipients list.
 *
 * Script Properties (Project Settings -> Script properties). Nothing secret is kept in the repo:
 *   RECIPIENTS          Comma separated list of e-mail addresses that receive the messages
 *                       (the same list for every site). Defaults to the account that owns the script.
 *   RECAPTCHA_SITE_KEY  reCAPTCHA Enterprise site key (public; the same value as RECAPTCHA_SITE_KEY on the sites).
 *   RECAPTCHA_API_KEY   Google Cloud API key restricted to the "reCAPTCHA Enterprise API" (used to verify tokens).
 *   RECAPTCHA_SECRET    Only for classic (non-Enterprise) keys: the secret key. Ignored when the two above are set.
 *   When none of the reCAPTCHA properties is set, the reCAPTCHA check is skipped (the default site is used).
 */

/**
 * Supported websites, keyed by hostname (without "www."). To add a site: add an entry here and add
 * the domain to the reCAPTCHA key.
 */
const WOMEN_PARLIAMENT = {
  name: 'פרלמנט נשים',
  url: 'https://womenparliament.org',
};
const SHIN = {
  name: 'ש.י.ן - לשוויון ייצוג נשים',
  url: 'https://shin.org.il',
};
const SITES = {
  'womenparliament.org': WOMEN_PARLIAMENT,
  'shin.org.il': SHIN,
  // Cloud Run address of the SHIN site (used for tests before/besides the shin.org.il domain).
  'shin-1056654439816.us-central1.run.app': SHIN,
};
/** Shown by the health check (GET) so you can tell which code the Web App URL is serving. */
const SCRIPT_VERSION = '2026-12-13-multi-site';
/** Used for local development (localhost), for tests from the editor and when reCAPTCHA is not configured. */
const DEFAULT_SITE = WOMEN_PARLIAMENT;
/** Google Cloud project that owns the reCAPTCHA Enterprise key. */
const RECAPTCHA_PROJECT_ID = 'shin-512818';
const RECAPTCHA_ACTION = 'contact';
const RECAPTCHA_MIN_SCORE = 0.5;
/** One submission per sender address per this many seconds. */
const SENDER_COOLDOWN_SECONDS = 60;
/** Max auto-replies per hour (limits abuse of the confirmation e-mail). */
const MAX_AUTOREPLIES_PER_HOUR = 30;

const LIMITS = { name: 120, email: 200, phone: 40, subject: 200, message: 5000 };
const EMAIL_RE = /^[^\s@<>",;:]+@[^\s@<>",;:]+\.[^\s@<>",;:]+$/;
const PHONE_RE = /^[\d\s+()-]*$/;

/** Health check (open the Web App URL in a browser). */
function doGet() {
  const props = PropertiesService.getScriptProperties();
  const recaptcha = !!(props.getProperty('RECAPTCHA_API_KEY') && props.getProperty('RECAPTCHA_SITE_KEY')) || !!props.getProperty('RECAPTCHA_SECRET');
  return json_({ ok: true, service: 'contact-form', version: SCRIPT_VERSION, sites: Object.keys(SITES), recaptcha: recaptcha });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const data = parse_(e);
    if (data.website) return json_({ ok: true }); // honeypot: pretend success

    const input = validate_(data);
    const hostname = verifyRecaptcha_(data.recaptchaToken);
    const site = resolveSite_(hostname);
    checkRateLimit_(input.email);

    lock.waitLock(10000);
    sendToRecipients_(input, site);
    sendAutoReply_(input, site);
    return json_({ ok: true });
  } catch (err) {
    if (err instanceof UserError) return json_({ ok: false, error: err.code });
    console.error(err && err.stack ? err.stack : String(err));
    return json_({ ok: false, error: 'server_error' });
  } finally {
    try {
      lock.releaseLock();
    } catch (ignored) {
      /* lock was not acquired */
    }
  }
}

/** Run once from the editor to grant the Gmail / external request permissions. */
function authorize() {
  UrlFetchApp.fetch(WOMEN_PARLIAMENT.url, { muteHttpExceptions: true });
  console.log('Recipients: ' + getRecipients_().join(', '));
  console.log('Authorized. Remaining daily mail quota: ' + MailApp.getRemainingDailyQuota());
}

/** Run from the editor to send a test message as the פרלמנט נשים site. */
function testSend() {
  sendTest_(WOMEN_PARLIAMENT);
}

/** Run from the editor to send a test message as the shin.org.il site. */
function testSendShin() {
  sendTest_(SHIN);
}

function sendTest_(site) {
  const input = {
    name: 'בדיקה',
    email: Session.getEffectiveUser().getEmail(),
    phone: '',
    subject: 'הודעת בדיקה מטופס יצירת הקשר',
    message: 'זוהי הודעת בדיקה.\nאם קיבלת אותה, הטופס מוגדר נכון.',
  };
  sendToRecipients_(input, site);
  sendAutoReply_(input, site);
}

// ---------------------------------------------------------------------------

function UserError(code) {
  this.code = code;
}
UserError.prototype = Object.create(Error.prototype);

function parse_(e) {
  try {
    const raw = e && e.postData && e.postData.contents;
    const data = JSON.parse(raw || '{}');
    if (!data || typeof data !== 'object') throw new Error('bad');
    return data;
  } catch (err) {
    throw new UserError('bad_request');
  }
}

function clean_(value, max) {
  // Strip control characters (blocks header injection) and trim.
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, max);
}

function oneLine_(value) {
  return value.replace(/[\r\n\t]+/g, ' ');
}

function validate_(data) {
  const input = {
    name: oneLine_(clean_(data.name, LIMITS.name)),
    email: oneLine_(clean_(data.email, LIMITS.email)),
    phone: oneLine_(clean_(data.phone, LIMITS.phone)),
    subject: oneLine_(clean_(data.subject, LIMITS.subject)),
    message: clean_(data.message, LIMITS.message),
  };
  if (!input.name || !input.subject) throw new UserError('invalid');
  if (!EMAIL_RE.test(input.email)) throw new UserError('invalid');
  if (!PHONE_RE.test(input.phone)) throw new UserError('invalid');
  return input;
}

/** Verifies the reCAPTCHA token and returns the hostname Google saw it on ('' when not verified). */
function verifyRecaptcha_(token) {
  const props = PropertiesService.getScriptProperties();
  const apiKey = props.getProperty('RECAPTCHA_API_KEY');
  const siteKey = props.getProperty('RECAPTCHA_SITE_KEY');
  const secret = props.getProperty('RECAPTCHA_SECRET');
  if (!(apiKey && siteKey) && !secret) return ''; // reCAPTCHA not configured
  if (!token || typeof token !== 'string') throw new UserError('captcha');

  if (apiKey && siteKey) {
    return verifyRecaptchaEnterprise_(token, siteKey, apiKey);
  }
  return verifyRecaptchaClassic_(token, secret);
}

/** Maps a verified hostname to its SITES entry ("www." is ignored). Unknown hostnames are rejected. */
function resolveSite_(hostname) {
  const host = String(hostname || '')
    .toLowerCase()
    .replace(/^www\./, '');
  if (!host || host === 'localhost') return DEFAULT_SITE;
  if (SITES[host]) return SITES[host];
  throw new UserError('captcha');
}

/** reCAPTCHA Enterprise (keys created in Google Cloud): create an assessment for the token. */
function verifyRecaptchaEnterprise_(token, siteKey, apiKey) {
  const url =
    'https://recaptchaenterprise.googleapis.com/v1/projects/' +
    encodeURIComponent(RECAPTCHA_PROJECT_ID) +
    '/assessments?key=' +
    encodeURIComponent(apiKey);
  const response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ event: { token: token, siteKey: siteKey, expectedAction: RECAPTCHA_ACTION } }),
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() !== 200) {
    // Misconfiguration (bad API key, API disabled...) - not the visitor's fault
    throw new Error('reCAPTCHA Enterprise API ' + response.getResponseCode() + ': ' + response.getContentText());
  }
  const result = JSON.parse(response.getContentText() || '{}');
  const props = result.tokenProperties || {};
  const score = result.riskAnalysis && typeof result.riskAnalysis.score === 'number' ? result.riskAnalysis.score : 1;
  const actionOk = props.action === RECAPTCHA_ACTION;
  if (!props.valid || !actionOk || score < RECAPTCHA_MIN_SCORE) throw new UserError('captcha');
  return props.hostname || '';
}

/** Classic reCAPTCHA (v2 / v3 with a secret key). */
function verifyRecaptchaClassic_(token, secret) {
  const response = UrlFetchApp.fetch('https://www.google.com/recaptcha/api/siteverify', {
    method: 'post',
    payload: { secret: secret, response: token },
    muteHttpExceptions: true,
  });
  const result = JSON.parse(response.getContentText() || '{}');
  const actionOk = !result.action || result.action === RECAPTCHA_ACTION;
  const scoreOk = typeof result.score !== 'number' || result.score >= RECAPTCHA_MIN_SCORE;
  if (!result.success || !actionOk || !scoreOk) throw new UserError('captcha');
  return result.hostname || '';
}

function checkRateLimit_(email) {
  const cache = CacheService.getScriptCache();
  const key = 'sender:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, email.toLowerCase()));
  if (cache.get(key)) throw new UserError('rate_limited');
  cache.put(key, '1', SENDER_COOLDOWN_SECONDS);
}

/** Recipients (the same list for every site): RECIPIENTS, else the account that owns the script. */
function getRecipients_() {
  const raw = PropertiesService.getScriptProperties().getProperty('RECIPIENTS') || '';
  const list = raw
    .split(/[,;\s]+/)
    .map(function (s) {
      return s.trim();
    })
    .filter(function (s) {
      return EMAIL_RE.test(s);
    });
  return list.length ? list : [Session.getEffectiveUser().getEmail()];
}

function esc_(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sendToRecipients_(input, site) {
  const recipients = getRecipients_();
  const subject = site.name + ': ' + input.subject;
  const received = Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'dd/MM/yyyy HH:mm');

  const text = [
    'התקבלה פניה חדשה מטופס יצירת הקשר באתר ' + site.name,
    '',
    'שם: ' + input.name,
    'דואר אלקטרוני: ' + input.email,
    'טלפון: ' + (input.phone || '-'),
    'נושא: ' + input.subject,
    'התקבל: ' + received,
    '',
    input.message || '(ללא תוכן)',
    '',
    'ניתן להשיב ישירות להודעה זו - התשובה תישלח אל ' + input.email,
  ].join('\n');

  const html =
    '<div dir="rtl" style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#222">' +
    '<h2 style="margin:0 0 12px">פניה חדשה מטופס יצירת הקשר</h2>' +
    '<table style="border-collapse:collapse">' +
    row_('שם', esc_(input.name)) +
    row_('דואר אלקטרוני', '<a href="mailto:' + esc_(input.email) + '">' + esc_(input.email) + '</a>') +
    row_('טלפון', esc_(input.phone || '-')) +
    row_('נושא', esc_(input.subject)) +
    row_('התקבל', esc_(received)) +
    '</table>' +
    '<div style="margin-top:16px;padding:12px 16px;background:#f5f5f5;border-radius:6px;white-space:pre-wrap">' +
    esc_(input.message || '(ללא תוכן)') +
    '</div>' +
    '<p style="color:#666;font-size:13px">ניתן להשיב ישירות להודעה זו - התשובה תישלח אל ' +
    esc_(input.email) +
    '.</p></div>';

  MailApp.sendEmail({
    to: recipients.join(','),
    subject: subject,
    body: text,
    htmlBody: html,
    replyTo: input.email,
    name: site.name + ' - טופס יצירת קשר',
  });
}

function row_(label, valueHtml) {
  return (
    '<tr><td style="padding:4px 0 4px 16px;font-weight:bold;vertical-align:top">' +
    label +
    ':</td><td style="padding:4px 0">' +
    valueHtml +
    '</td></tr>'
  );
}

function sendAutoReply_(input, site) {
  const cache = CacheService.getScriptCache();
  const hourKey = 'autoreplies:' + Utilities.formatDate(new Date(), 'UTC', 'yyyyMMddHH');
  const count = Number(cache.get(hourKey) || 0);
  if (count >= MAX_AUTOREPLIES_PER_HOUR) return;
  cache.put(hourKey, String(count + 1), 3600);

  const recipients = getRecipients_();
  const subject = 'קיבלנו את פנייתך - ' + site.name;
  const text = [
    'שלום ' + input.name + ',',
    '',
    'תודה שפנית אלינו. הודעתך התקבלה ונחזור אלייך בהקדם.',
    '',
    'הנושא שלך: ' + input.subject,
    '',
    'זהו מייל אוטומטי, ניתן להשיב אליו ונקבל את תגובתך.',
    '',
    site.name,
    site.url,
  ].join('\n');

  const html =
    '<div dir="rtl" style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.7;color:#222">' +
    '<p>שלום ' +
    esc_(input.name) +
    ',</p>' +
    '<p>תודה שפנית אלינו. הודעתך התקבלה ונחזור אלייך בהקדם.</p>' +
    '<p><strong>הנושא שלך:</strong> ' +
    esc_(input.subject) +
    '</p>' +
    '<p style="color:#666;font-size:13px">זהו מייל אוטומטי, ניתן להשיב אליו ונקבל את תגובתך.</p>' +
    '<p>' +
    esc_(site.name) +
    '<br><a href="' +
    esc_(site.url) +
    '">' +
    esc_(site.url) +
    '</a></p></div>';

  MailApp.sendEmail({
    to: input.email,
    subject: subject,
    body: text,
    htmlBody: html,
    replyTo: recipients[0],
    name: site.name,
  });
}

function json_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}
