const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const pages = ['index', 'apply', 'athletes', 'gallery', 'webshop', 'fighter'];
const navigation = fs.readFileSync(path.join(root, 'navigation.js'), 'utf8');
const auth = fs.readFileSync(path.join(root, 'auth.js'), 'utf8');
const gallery = fs.readFileSync(path.join(root, 'gallery.html'), 'utf8');
const signupValidation = fs.readFileSync(path.join(root, 'supabase/migrations/202611160001_sc1_signup_validation.sql'), 'utf8');

test('every page loads the shared Supabase auth integration after its shared navigation', () => {
  for (const page of pages) {
    const html = fs.readFileSync(path.join(root, `${page}.html`), 'utf8');
    assert.match(html, /id="sc1-navigation"/, page);
    assert.match(html, /navigation\.css\?v=/, page);
    assert.match(html, /https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@2/, page);
    assert.match(html, /auth\.js\?v=/, page);
    assert.ok(html.indexOf('src="navigation.js') < html.indexOf('src="auth.js'), `${page}: navigation mounts before auth`);
    assert.ok(html.indexOf('src="sc1-config.js') < html.indexOf('src="auth.js'), `${page}: public config loads before auth`);
  }
});

test('the shared header places an accessible login and account greeting beside cart controls', () => {
  assert.match(navigation, /class="sc1-header-auth" type="button" data-auth-trigger/);
  assert.match(navigation, /data-auth-trigger-label>Log in<\/span>/);
  assert.match(navigation, /class="sc1-header-divider"/);
  assert.doesNotMatch(navigation, /sc1-menu-auth-entry|sc1-menu-login/);
  assert.match(navigation, /sc1:auth-open/);
  assert.match(auth, /"Hello, " \+ username/);
});

test('auth uses hosted password auth, mandatory CAPTCHA tokens, and the required generic login error', () => {
  assert.match(auth, /signInWithPassword\(/);
  assert.match(auth, /auth\.signUp\(/);
  assert.match(auth, /auth\.signOut\(/);
  assert.match(auth, /captchaToken: captchaTokens\.login/);
  assert.match(auth, /captchaToken: captchaTokens\.register/);
  assert.match(auth, /Username or password is wrong\./);
  assert.match(auth, /Passwords do not match\./);
  assert.match(auth, /Registration successful\. Check your email to confirm your account, then log in\./);
  assert.match(auth, /event\.preventDefault\(\)/);
  assert.match(auth, /api\.reset\(captchaWidgets\[formName\]\)/);
  assert.match(auth, /aria-live="polite"/);
  assert.doesNotMatch(auth, /service_role|service-role/i);
});

test('PPV availability keeps the empty state for signed-in accounts and protects signed-out visitors', () => {
  assert.match(auth, /\[data-ppv-empty\][\s\S]{0,160}element\.hidden = ppvAvailability !== "empty" \|\| !hasAccount/);
  assert.match(auth, /\[data-ppv-locked="gallery"\][\s\S]{0,120}element\.hidden = hasAccount/);
  assert.match(gallery, /id="ppv-empty-title">No event is currently available</);
});

test('public configuration uses the SC1 project and exposes only its publishable key', () => {
  const config = fs.readFileSync(path.join(root, 'sc1-config.js'), 'utf8');
  assert.match(config, /supabaseUrl: "https:\/\/dvylnuacfgkqtagvrzei\.supabase\.co"/);
  assert.match(config, /supabasePublishableKey: "sb_publishable_[A-Za-z0-9_-]+"/);
  assert.match(config, /captchaProvider: "hcaptcha"/);
  assert.match(config, /hcaptchaSiteKey: "042e63fe-5bb0-431a-8de4-cd10159e5920"/);
  assert.doesNotMatch(config, /(?:service_role|hcaptchaSecret|secretKey)\s*:/i);
});

test('Supabase server hook validates registration metadata without dynamic SQL', () => {
  assert.match(signupValidation, /before_user_created\(event jsonb\)/);
  assert.match(signupValidation, /signup_provider is distinct from 'email'/);
  assert.match(signupValidation, /signup_username !~ '\^\[A-Za-z0-9_\.\-\]\{3,24\}\$'/);
  assert.match(signupValidation, /grant execute on function[\s\S]+to supabase_auth_admin/);
  assert.match(signupValidation, /revoke all on function[\s\S]+from public, anon, authenticated/);
  assert.doesNotMatch(signupValidation, /execute\s+format|\bdynamic\b/i);
});
