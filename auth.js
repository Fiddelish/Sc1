(function () {
  "use strict";

  if (document.getElementById("sc1-auth-dialog")) return;

  var authConfig = (window.SC1_CONFIG && window.SC1_CONFIG.auth) || {};
  var supabaseUrl = String(authConfig.supabaseUrl || "").trim();
  var supabaseKey = String(authConfig.supabasePublishableKey || authConfig.supabaseAnonKey || "").trim();
  var captchaProvider = String(authConfig.captchaProvider || "hcaptcha").trim().toLowerCase();
  var hcaptchaSiteKey = String(authConfig.hcaptchaSiteKey || "").trim();
  var turnstileSiteKey = String(authConfig.turnstileSiteKey || "").trim();
  var captchaSiteKey = captchaProvider === "turnstile" ? turnstileSiteKey : hcaptchaSiteKey;
  var supabaseClient = null;
  var captchaPromise = null;
  var closeTimer = 0;
  var accountReturnFocus = null;
  var activeTab = "login";
  var pendingProtectedView = null;
  var pendingViewNavigation = null;
  var completingAuthFlow = false;
  var ppvAccessAllowed = false;
  var adminPreviewMode = "live";
  var ppvAvailability = "empty";
  var currentSession = null;
  var billingLoadPromise = null;
  var billingLoadUserId = null;
  var ppvMediaLoadPromise = null;
  var captchaTokens = { login: "", register: "" };
  var captchaWidgets = { login: null, register: null };

  function validSupabaseUrl(value) {
    try {
      var url = new URL(value);
      return (url.protocol === "https:" && url.hostname) ||
        (url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1"));
    } catch (_) {
      return false;
    }
  }

  if (window.supabase && typeof window.supabase.createClient === "function" && validSupabaseUrl(supabaseUrl) && supabaseKey) {
    try {
      supabaseClient = window.supabase.createClient(supabaseUrl, supabaseKey, {
        auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true },
      });
    } catch (_) {
      supabaseClient = null;
    }
  }

  var dialog = document.createElement("dialog");
  dialog.id = "sc1-auth-dialog";
  dialog.className = "sc1-auth-dialog";
  dialog.setAttribute("aria-labelledby", "sc1-auth-title");
  dialog.setAttribute("aria-describedby", "sc1-auth-copy");
  dialog.innerHTML = '<div class="sc1-auth-inner">' +
    '<button class="sc1-auth-close" type="button" aria-label="Close account popup"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 5 14 14M19 5 5 19"/></svg></button>' +
    '<header class="sc1-auth-heading"><p class="sc1-auth-eyebrow">Super Clean One</p><h2 class="sc1-auth-title" id="sc1-auth-title">Account access</h2><p class="sc1-auth-copy" id="sc1-auth-copy">Sign in or create an account to continue.</p></header>' +
    '<div class="sc1-auth-tabs" role="tablist" aria-label="Account access options">' +
      '<button class="sc1-auth-tab" id="sc1-auth-tab-login" type="button" role="tab" aria-controls="sc1-auth-panel-login" aria-selected="true" tabindex="0">Login</button>' +
      '<button class="sc1-auth-tab" id="sc1-auth-tab-register" type="button" role="tab" aria-controls="sc1-auth-panel-register" aria-selected="false" tabindex="-1">Register</button>' +
    '</div>' +
    '<p class="sc1-auth-status" data-auth-global-status role="status" aria-live="polite"></p>' +
    '<form class="sc1-auth-form" id="sc1-auth-panel-login" data-auth-form="login" role="tabpanel" aria-labelledby="sc1-auth-tab-login" novalidate>' +
      '<label class="sc1-auth-field" for="sc1-auth-login-email"><span>Email</span><input id="sc1-auth-login-email" name="email" type="email" inputmode="email" autocomplete="username" maxlength="254" required /></label>' +
      '<label class="sc1-auth-field" for="sc1-auth-login-password"><span>Password</span><input id="sc1-auth-login-password" name="password" type="password" autocomplete="current-password" required /></label>' +
      '<div class="sc1-auth-captcha"><span class="sc1-auth-captcha-label">Security check</span><div class="sc1-auth-captcha-slot" data-auth-captcha="login" aria-label="Login anti-bot verification"></div></div>' +
      '<button class="sc1-auth-submit" type="submit">Login</button>' +
      '<p class="sc1-auth-status" data-auth-status="login" role="status" aria-live="polite"></p>' +
    '</form>' +
    '<form class="sc1-auth-form" id="sc1-auth-panel-register" data-auth-form="register" role="tabpanel" aria-labelledby="sc1-auth-tab-register" hidden novalidate>' +
      '<label class="sc1-auth-field" for="sc1-auth-register-username"><span>Username</span><input id="sc1-auth-register-username" name="username" type="text" autocomplete="username" minlength="3" maxlength="24" pattern="[A-Za-z0-9_.-]{3,24}" required /></label>' +
      '<label class="sc1-auth-field" for="sc1-auth-register-email"><span>Email</span><input id="sc1-auth-register-email" name="email" type="email" inputmode="email" autocomplete="email" maxlength="254" required /></label>' +
      '<label class="sc1-auth-field" for="sc1-auth-register-password"><span>Password</span><input id="sc1-auth-register-password" name="password" type="password" autocomplete="new-password" minlength="8" required /></label>' +
      '<label class="sc1-auth-field" for="sc1-auth-register-confirm"><span>Re-enter password</span><input id="sc1-auth-register-confirm" name="confirmPassword" type="password" autocomplete="new-password" minlength="8" required /></label>' +
      '<div class="sc1-auth-captcha"><span class="sc1-auth-captcha-label">Anti-bot verification</span><div class="sc1-auth-captcha-slot" data-auth-captcha="register" aria-label="Registration anti-bot verification"></div></div>' +
      '<button class="sc1-auth-submit" type="submit">Register</button>' +
      '<p class="sc1-auth-status" data-auth-status="register" role="status" aria-live="polite"></p>' +
    '</form>' +
    '<section class="sc1-auth-account" data-auth-account hidden>' +
      '<div class="sc1-auth-account-identity"><span>Signed in as</span><strong data-auth-account-email></strong></div>' +
      '<section class="sc1-auth-billing-section" aria-labelledby="sc1-auth-purchases-title"><header><h3 id="sc1-auth-purchases-title">PPV access</h3><span class="sc1-auth-section-mark" aria-hidden="true"></span></header><div class="sc1-auth-billing-list" data-account-purchases aria-live="polite"><p>Loading purchases…</p></div></section>' +
      '<section class="sc1-auth-admin" data-auth-admin hidden aria-labelledby="sc1-auth-admin-title"><header><div><p>Admin only</p><h3 id="sc1-auth-admin-title">PPV preview</h3></div><span class="sc1-auth-section-mark" aria-hidden="true"></span></header><p class="sc1-auth-admin-copy">Preview the paid and unpaid layouts. This does not create payment access or unlock protected media.</p><div class="sc1-auth-admin-switch" role="group" aria-label="PPV preview state"><button type="button" data-admin-ppv-preview="unpaid">Unpaid</button><button type="button" data-admin-ppv-preview="paid">Paid</button><button type="button" data-admin-ppv-preview="live" aria-pressed="true">Real access</button></div></section>' +
      '<p class="sc1-auth-billing-message" data-account-billing-message role="status" aria-live="polite"></p>' +
      '<div class="sc1-auth-account-actions"><button class="sc1-auth-secondary" type="button" data-auth-billing-refresh>Refresh access</button></div>' +
      '<button class="sc1-auth-signout" type="button" data-auth-signout>Sign out</button>' +
      '<p class="sc1-auth-status" data-auth-status="account" role="status" aria-live="polite"></p>' +
    '</section>' +
  '</div>';
  document.body.appendChild(dialog);

  var closeButton = dialog.querySelector(".sc1-auth-close");
  var tabs = Array.from(dialog.querySelectorAll('[role="tab"]'));
  var tabList = dialog.querySelector('[role="tablist"]');
  var globalStatus = dialog.querySelector("[data-auth-global-status]");
  var accountTitle = dialog.querySelector("#sc1-auth-title");
  var accountCopy = dialog.querySelector("#sc1-auth-copy");
  var loginForm = dialog.querySelector('[data-auth-form="login"]');
  var registerForm = dialog.querySelector('[data-auth-form="register"]');
  var accountPanel = dialog.querySelector("[data-auth-account]");
  var accountEmail = dialog.querySelector("[data-auth-account-email]");
  var signOutButton = dialog.querySelector("[data-auth-signout]");
  var purchaseList = dialog.querySelector("[data-account-purchases]");
  var billingMessage = dialog.querySelector("[data-account-billing-message]");
  var refreshBillingButton = dialog.querySelector("[data-auth-billing-refresh]");
  var adminPanel = dialog.querySelector("[data-auth-admin]");
  var adminPreviewButtons = Array.from(dialog.querySelectorAll("[data-admin-ppv-preview]"));
  var previewControls = adminPreviewButtons[0].parentElement;
  [["upcoming", "Upcoming"], ["empty", "No events"]].forEach(function (option) {
    var button = document.createElement("button");
    button.type = "button";
    button.dataset.adminPpvPreview = option[0];
    button.textContent = option[1];
    previewControls.appendChild(button);
    adminPreviewButtons.push(button);
  });
  var loginTrigger = document.querySelector("[data-auth-trigger]");
  var loginTriggerLabel = loginTrigger && loginTrigger.querySelector("[data-auth-trigger-label]");

  function setStatus(element, message, kind) {
    if (!element) return;
    element.textContent = message || "";
    if (kind) element.setAttribute("data-kind", kind);
    else element.removeAttribute("data-kind");
  }

  function statusFor(formName) {
    return dialog.querySelector('[data-auth-status="' + formName + '"]');
  }

  function reportSetupError() {
    setStatus(globalStatus, "Account access is not configured yet. Please try again later.", "error");
  }

  function applyPpvAccess(allowed, signedIn) {
    ppvAccessAllowed = Boolean(allowed);
    if (adminPreviewMode !== "live" && isAdminSession(currentSession)) {
      renderAdminPreview(adminPreviewMode);
      return;
    }
    var hasAccount = typeof signedIn === "boolean" ? signedIn : Boolean(currentSession && currentSession.user);
    var showEvent = ppvAvailability === "available";
    document.querySelectorAll("[data-ppv-empty]").forEach(function (element) {
      element.hidden = ppvAvailability !== "empty";
    });
    document.querySelectorAll("[data-ppv-upcoming]").forEach(function (element) { element.hidden = true; });
    document.querySelectorAll("[data-ppv-availability-error]").forEach(function (element) {
      element.hidden = ppvAvailability !== "error";
    });
    document.querySelectorAll('[data-auth-required-view="gallery"]').forEach(function (element) {
      element.hidden = !showEvent || !hasAccount || !ppvAccessAllowed;
    });
    document.querySelectorAll('[data-ppv-locked="gallery"]').forEach(function (element) {
      element.hidden = !showEvent || hasAccount;
    });
    document.querySelectorAll('[data-ppv-paywall="gallery"]').forEach(function (element) {
      element.hidden = !showEvent || !hasAccount || ppvAccessAllowed;
    });
    document.body.dataset.ppvAuthState = ppvAccessAllowed ? "authorized" : (hasAccount ? "paywall" : "locked");
    var video = document.querySelector("[data-ppv-video]");
    var placeholder = document.querySelector("[data-ppv-media-placeholder]");
    if (showEvent && hasAccount && ppvAccessAllowed) {
      loadPpvMedia();
    } else if (video) {
      try { video.pause(); } catch (_) { /* The player may not have started. */ }
      video.removeAttribute("src");
      video.load();
      video.hidden = true;
      if (placeholder) placeholder.hidden = false;
    }
  }

  async function checkPpvAvailability() {
    if (!document.querySelector("[data-ppv-empty]")) return;
    try {
      if (!supabaseClient) throw new Error("Supabase is unavailable");
      var result = await supabaseClient.functions.invoke("get-ppv-status", { body: {} });
      if (result.error || typeof result.data?.available !== "boolean") throw result.error || new Error("Invalid availability response");
      ppvAvailability = result.data.available ? "available" : "empty";
    } catch (_) {
      ppvAvailability = "empty";
    }
    applyPpvAccess(ppvAccessAllowed);
  }

  function isAdminSession(session) {
    var metadata = session && session.user && session.user.app_metadata;
    return Boolean(metadata && (metadata.role === "admin" || metadata.user_role === "admin"));
  }

  function renderAdminPreview(mode) {
    var isAdmin = isAdminSession(currentSession);
    var labels = { paid: "Paid", unpaid: "Unpaid", upcoming: "Upcoming", empty: "No events" };
    adminPreviewMode = isAdmin && Object.hasOwn(labels, mode) ? mode : "live";
    document.body.dataset.ppvAdminPreview = adminPreviewMode;
    document.querySelectorAll("[data-ppv-admin-preview-badge]").forEach(function (badge) {
      badge.hidden = adminPreviewMode === "live";
      badge.textContent = "Admin preview · " + (labels[adminPreviewMode] || "");
    });
    adminPreviewButtons.forEach(function (button) {
      button.setAttribute("aria-pressed", button.getAttribute("data-admin-ppv-preview") === adminPreviewMode ? "true" : "false");
    });
    if (adminPreviewMode === "live") {
      applyPpvAccess(ppvAccessAllowed, Boolean(currentSession && currentSession.user));
      return;
    }
    var previewPaid = adminPreviewMode === "paid";
    document.querySelectorAll('[data-auth-required-view="gallery"]').forEach(function (element) { element.hidden = !previewPaid; });
    document.querySelectorAll('[data-ppv-locked="gallery"]').forEach(function (element) { element.hidden = true; });
    document.querySelectorAll('[data-ppv-paywall="gallery"]').forEach(function (element) { element.hidden = adminPreviewMode !== "unpaid"; });
    document.querySelectorAll("[data-ppv-empty]").forEach(function (element) { element.hidden = adminPreviewMode !== "empty"; });
    document.querySelectorAll("[data-ppv-upcoming]").forEach(function (element) { element.hidden = adminPreviewMode !== "upcoming"; });
    document.querySelectorAll("[data-ppv-availability-error]").forEach(function (element) { element.hidden = true; });
    document.body.dataset.ppvAuthState = previewPaid ? "authorized" : "paywall";
    var video = document.querySelector("[data-ppv-video]");
    var placeholder = document.querySelector("[data-ppv-media-placeholder]");
    if (video) {
      try { video.pause(); } catch (_) { /* The player may not have started. */ }
      video.removeAttribute("src");
      video.load();
      video.hidden = true;
    }
    if (placeholder) placeholder.hidden = false;
  }

  async function loadPpvMedia() {
    var video = document.querySelector("[data-ppv-video]");
    var placeholder = document.querySelector("[data-ppv-media-placeholder]");
    if (!ppvAccessAllowed || !video || !supabaseClient || ppvMediaLoadPromise || video.getAttribute("src")) return;
    ppvMediaLoadPromise = (async function () {
      try {
        var result = await supabaseClient.functions.invoke("get-ppv-media-url", { body: {} });
        if (result.error || !result.data || !result.data.url) {
          if (placeholder) placeholder.setAttribute("data-media-state", "pending");
          return;
        }
        if (!ppvAccessAllowed || ppvAvailability !== "available" || adminPreviewMode !== "live" || !video.isConnected) return;
        video.src = result.data.url;
        video.hidden = false;
        if (placeholder) placeholder.hidden = true;
        video.load();
      } catch (_) {
        if (placeholder) placeholder.setAttribute("data-media-state", "pending");
      } finally {
        ppvMediaLoadPromise = null;
      }
    }());
    return ppvMediaLoadPromise;
  }

  function makeBillingEntry(title, detail) {
    var entry = document.createElement("article");
    entry.className = "sc1-auth-billing-entry";
    var heading = document.createElement("strong");
    heading.textContent = title;
    var copy = document.createElement("span");
    copy.textContent = detail;
    entry.append(heading, copy);
    return entry;
  }

  function clearElement(element) {
    while (element && element.firstChild) element.removeChild(element.firstChild);
  }

  function formatBillingDate(value) {
    if (!value) return "";
    var date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }

  function renderBillingRows(purchases) {
    clearElement(purchaseList);
    var eventSlug = String((window.SC1_CONFIG && window.SC1_CONFIG.billing && window.SC1_CONFIG.billing.ppvEventSlug) || "sc1-upcoming-ppv");
    var validPurchases = (purchases || []).filter(function (item) {
      return item.status === "active" && (!item.access_ends_at || new Date(item.access_ends_at).getTime() > Date.now());
    });
    var currentPurchase = validPurchases.find(function (item) { return item.event_slug === eventSlug; });
    var hasCurrentPurchase = Boolean(currentPurchase);

    document.querySelectorAll("[data-ppv-purchased-date]").forEach(function (element) {
      element.textContent = currentPurchase && formatBillingDate(currentPurchase.paid_at) || "Confirmed purchase";
    });
    document.querySelectorAll("[data-ppv-access-until]").forEach(function (element) {
      element.textContent = currentPurchase && formatBillingDate(currentPurchase.access_ends_at) || "7 days after purchase";
    });

    if (validPurchases.length) {
      validPurchases.forEach(function (item) {
        var name = String(item.event_slug || "PPV event").replace(/[-_]/g, " ").replace(/\b\w/g, function (letter) { return letter.toUpperCase(); });
        purchaseList.appendChild(makeBillingEntry(name, "Purchased " + (formatBillingDate(item.paid_at) || "successfully") + (item.access_ends_at ? " · Access until " + formatBillingDate(item.access_ends_at) : " · Access available")));
      });
    } else {
      purchaseList.appendChild(makeBillingEntry("No PPV purchases", "Your event access will appear here after payment is confirmed."));
    }

    applyPpvAccess(hasCurrentPurchase, true);
  }

  async function refreshAccountBilling() {
    if (!supabaseClient || !currentSession || !currentSession.user) return;
    var requestedUserId = currentSession.user.id;
    if (billingLoadPromise) {
      if (billingLoadUserId === requestedUserId) return billingLoadPromise;
      return billingLoadPromise.then(function () { return refreshAccountBilling(); });
    }
    setStatus(billingMessage, "Loading your billing details…", "");
    refreshBillingButton.disabled = true;
    billingLoadUserId = requestedUserId;
    billingLoadPromise = (async function () {
      try {
        var userId = requestedUserId;
        var result = await supabaseClient.from("sc1_ppv_entitlements").select("event_slug,status,paid_at,access_ends_at").eq("user_id", userId).order("paid_at", { ascending: false });
        if (!currentSession || !currentSession.user || currentSession.user.id !== userId) return;
        if (result.error) {
          clearElement(purchaseList);
          purchaseList.appendChild(makeBillingEntry("PPV access not connected", "Paid access will appear here after the billing setup is completed."));
          setStatus(billingMessage, "Stripe billing setup is not complete yet.", "");
          applyPpvAccess(false, true);
          return;
        }
        renderBillingRows(result.data || []);
        setStatus(billingMessage, "", "");
      } catch (_) {
        setStatus(billingMessage, "Could not load billing details. Try refreshing.", "error");
        applyPpvAccess(false, true);
      } finally {
        if (billingLoadUserId === requestedUserId) {
          refreshBillingButton.disabled = false;
          billingLoadUserId = null;
        }
        billingLoadPromise = null;
        if (currentSession && currentSession.user && currentSession.user.id !== requestedUserId) refreshAccountBilling();
      }
    }());
    return billingLoadPromise;
  }

  async function refreshPpvAccess() {
    if (!supabaseClient || !currentSession || !currentSession.user) {
      applyPpvAccess(false, false);
      return false;
    }
    await refreshAccountBilling();
    return ppvAccessAllowed;
  }

  async function verifySignedInUser() {
    if (!supabaseClient) {
      applyPpvAccess(false, false);
      return false;
    }
    try {
      var result = await supabaseClient.auth.getUser();
      var valid = Boolean(!result.error && result.data && result.data.user);
      currentSession = valid ? { user: result.data.user } : null;
      await refreshPpvAccess();
      return valid;
    } catch (_) {
      currentSession = null;
      applyPpvAccess(false, false);
      return false;
    }
  }

  async function openProtectedView(viewName, onAuthorized, onDenied) {
    if (viewName !== "gallery") {
      if (typeof onAuthorized === "function") onAuthorized();
      return true;
    }

    pendingProtectedView = viewName;
    pendingViewNavigation = typeof onAuthorized === "function" ? onAuthorized : null;
    var valid = await verifySignedInUser();
    if (valid) {
      var continueToView = pendingViewNavigation;
      pendingProtectedView = null;
      pendingViewNavigation = null;
      if (continueToView) continueToView();
      return true;
    }

    if (typeof onDenied === "function") onDenied();
    openDialog();
    return false;
  }

  function resetCaptcha(formName) {
    captchaTokens[formName] = "";
    var api = captchaProvider === "turnstile" ? window.turnstile : window.hcaptcha;
    if (captchaWidgets[formName] !== null && api && typeof api.reset === "function") {
      try { api.reset(captchaWidgets[formName]); } catch (_) { /* The widget may already have expired. */ }
    }
  }

  function renderCaptcha(formName) {
    var api = captchaProvider === "turnstile" ? window.turnstile : window.hcaptcha;
    if (!captchaSiteKey || !api || typeof api.render !== "function" || captchaWidgets[formName] !== null) return;
    var mount = dialog.querySelector('[data-auth-captcha="' + formName + '"]');
    if (!mount) return;
    try {
      captchaWidgets[formName] = api.render(mount, {
        sitekey: captchaSiteKey,
        theme: "dark",
        callback: function (token) {
          captchaTokens[formName] = String(token || "");
          setStatus(statusFor(formName), "", "");
        },
        "expired-callback": function () {
          captchaTokens[formName] = "";
          setStatus(statusFor(formName), "Security check expired. Please complete it again.", "error");
        },
        "error-callback": function () {
          captchaTokens[formName] = "";
          setStatus(statusFor(formName), "Security check could not load. Please try again.", "error");
        },
      });
    } catch (_) {
      setStatus(statusFor(formName), "Security check could not load. Please try again.", "error");
    }
  }

  function loadCaptcha() {
    var api = captchaProvider === "turnstile" ? window.turnstile : window.hcaptcha;
    if (api && typeof api.render === "function") return Promise.resolve();
    if (captchaPromise) return captchaPromise;

    captchaPromise = new Promise(function (resolve, reject) {
      var selector = 'script[data-sc1-captcha="' + captchaProvider + '"]';
      var script = document.querySelector(selector);
      var created = !script;
      if (!script) {
        script = document.createElement("script");
        if (captchaProvider === "turnstile") {
          script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        } else {
          script.src = "https://js.hcaptcha.com/1/api.js?render=explicit&recaptchacompat=off";
        }
        script.async = true;
        script.defer = true;
        script.setAttribute("data-sc1-captcha", captchaProvider);
      }
      var timeout = window.setTimeout(function () { reject(new Error("CAPTCHA script load timeout")); }, 12000);
      script.addEventListener("load", function () {
        window.clearTimeout(timeout);
        var loadedApi = captchaProvider === "turnstile" ? window.turnstile : window.hcaptcha;
        if (loadedApi && typeof loadedApi.render === "function") resolve();
        else reject(new Error("CAPTCHA provider is unavailable"));
      }, { once: true });
      script.addEventListener("error", function () {
        window.clearTimeout(timeout);
        reject(new Error("CAPTCHA provider failed to load"));
      }, { once: true });
      if (created) document.head.appendChild(script);
    }).catch(function (error) {
      captchaPromise = null;
      throw error;
    });
    return captchaPromise;
  }

  function ensureCaptcha(formName) {
    if (!captchaSiteKey) {
      setStatus(statusFor(formName), "Anti-bot verification is not configured yet.", "error");
      return;
    }
    loadCaptcha().then(function () {
      if (dialog.open && activeTab === formName) renderCaptcha(formName);
    }).catch(function () {
      setStatus(statusFor(formName), "Security check could not load. Please try again later.", "error");
    });
  }

  function updateAccount(session) {
    var previousUserId = currentSession && currentSession.user ? currentSession.user.id : null;
    var signedIn = Boolean(session && session.user);
    currentSession = signedIn ? session : null;
    var user = signedIn ? session.user : null;
    var metadata = user && user.user_metadata || {};
    var username = String(metadata.username || metadata.full_name || metadata.name || "").trim();
    if (!username && user && user.email) username = String(user.email).split("@")[0];
    if (loginTriggerLabel) loginTriggerLabel.textContent = signedIn ? (username ? "Hello, " + username : "Hello") : "Log in";
    if (loginTrigger) {
      loginTrigger.dataset.authenticated = signedIn ? "true" : "false";
      loginTrigger.setAttribute("aria-label", signedIn ? "Open account for " + (username || "signed-in user") : "Log in or register");
    }
    tabList.hidden = signedIn;
    loginForm.hidden = signedIn || activeTab !== "login";
    registerForm.hidden = signedIn || activeTab !== "register";
    accountPanel.hidden = !signedIn;
    adminPanel.hidden = !signedIn || !isAdminSession(session);
    if (signedIn) {
      accountTitle.textContent = "Your account";
      accountCopy.textContent = "View your PPV event access.";
      accountEmail.textContent = session.user.email || "Signed-in account";
      if (previousUserId !== session.user.id) {
        clearElement(purchaseList);
        purchaseList.appendChild(makeBillingEntry("Loading PPV access", ""));
        setStatus(billingMessage, "", "");
        applyPpvAccess(false, true);
      }
      refreshAccountBilling();
      if (!isAdminSession(session)) renderAdminPreview("live");
    } else {
      accountTitle.textContent = "Account access";
      accountCopy.textContent = "Sign in or create an account to continue.";
      clearElement(purchaseList);
      setStatus(billingMessage, "", "");
      applyPpvAccess(false, false);
      renderAdminPreview("live");
    }
  }

  function setActiveTab(tabName, focusTab) {
    activeTab = tabName === "register" ? "register" : "login";
    tabs.forEach(function (tab) {
      var selected = tab.id === "sc1-auth-tab-" + activeTab;
      tab.setAttribute("aria-selected", selected ? "true" : "false");
      tab.setAttribute("tabindex", selected ? "0" : "-1");
      if (selected && focusTab) tab.focus();
    });
    var signedIn = Boolean(currentSession && currentSession.user);
    loginForm.hidden = signedIn || activeTab !== "login";
    registerForm.hidden = signedIn || activeTab !== "register";
    if (dialog.open) ensureCaptcha(activeTab);
  }

  function openDialog() {
    if (dialog.open || typeof dialog.showModal !== "function") return;
    window.clearTimeout(closeTimer);
    var activeElement = document.activeElement;
    accountReturnFocus = activeElement && activeElement !== document.body && !dialog.contains(activeElement) ? activeElement : loginTrigger;
    setStatus(globalStatus, "", "");
    setStatus(statusFor("login"), "", "");
    setStatus(statusFor("register"), "", "");
    setActiveTab("login", false);
    dialog.showModal();
    if (loginTrigger) loginTrigger.setAttribute("aria-expanded", "true");
    if (currentSession && currentSession.user) {
      refreshAccountBilling();
    } else {
      ensureCaptcha("login");
    }
    window.setTimeout(function () {
      var focusTarget = currentSession && currentSession.user ? signOutButton : document.getElementById("sc1-auth-login-email");
      if (dialog.open && focusTarget) focusTarget.focus({ preventScroll: true });
    }, 0);
    if (!supabaseClient) reportSetupError();
  }

  function closeDialog() {
    if (!dialog.open) return;
    window.clearTimeout(closeTimer);
    dialog.close();
  }

  function closeAfterSuccess(message) {
    setStatus(globalStatus, message, "success");
    closeTimer = window.setTimeout(function () {
      var continueToView = pendingViewNavigation;
      completingAuthFlow = true;
      closeDialog();
      completingAuthFlow = false;
      pendingProtectedView = null;
      pendingViewNavigation = null;
      if (continueToView) continueToView();
    }, 950);
  }

  function captchaError(error) {
    var code = String((error && (error.code || error.name || error.message)) || "").toLowerCase();
    return code.indexOf("captcha") !== -1 || code.indexOf("turnstile") !== -1 || code.indexOf("hcaptcha") !== -1;
  }

  function registrationError(error) {
    if (captchaError(error)) return "CAPTCHA verification failed. Please complete the security check again.";
    var code = String(error && error.code || "").toLowerCase();
    if (code.indexOf("weak_password") !== -1 || code.indexOf("password") !== -1) return "Choose a stronger password and try again.";
    if (code.indexOf("email_address_invalid") !== -1) return "Enter a valid email address.";
    return "Registration could not be completed. Check your details and try again.";
  }

  async function submitLogin(event) {
    event.preventDefault();
    setStatus(globalStatus, "", "");
    setStatus(statusFor("login"), "", "");
    if (!loginForm.reportValidity()) return;
    if (!supabaseClient) { reportSetupError(); return; }
    if (!captchaTokens.login) {
      setStatus(statusFor("login"), "Please complete the security check.", "error");
      ensureCaptcha("login");
      return;
    }

    var button = loginForm.querySelector('[type="submit"]');
    var email = loginForm.elements.email.value.trim().toLowerCase();
    var password = loginForm.elements.password.value;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    try {
      var result = await supabaseClient.auth.signInWithPassword({
        email: email,
        password: password,
        options: { captchaToken: captchaTokens.login },
      });
      if (result.error) {
        setStatus(statusFor("login"), captchaError(result.error)
          ? "CAPTCHA verification failed. Please complete the security check again."
          : "Username or password is wrong.", "error");
      } else if (result.data && result.data.session) {
        updateAccount(result.data && result.data.session);
        closeAfterSuccess("Login successful");
      } else {
        setStatus(statusFor("login"), "Username or password is wrong.", "error");
      }
    } catch (_) {
      setStatus(statusFor("login"), "Username or password is wrong.", "error");
    } finally {
      resetCaptcha("login");
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }

  async function submitRegistration(event) {
    event.preventDefault();
    setStatus(globalStatus, "", "");
    setStatus(statusFor("register"), "", "");
    if (!registerForm.reportValidity()) return;

    var usernameInput = registerForm.elements.username;
    var username = usernameInput.value.trim();
    var email = registerForm.elements.email.value.trim().toLowerCase();
    var password = registerForm.elements.password.value;
    var confirmPassword = registerForm.elements.confirmPassword.value;
    if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(username)) {
      setStatus(statusFor("register"), "Username must be 3–24 characters using letters, numbers, dots, underscores or hyphens.", "error");
      usernameInput.focus();
      return;
    }
    if (password.length < 8) {
      setStatus(statusFor("register"), "Password must be at least 8 characters.", "error");
      registerForm.elements.password.focus();
      return;
    }
    if (password !== confirmPassword) {
      setStatus(statusFor("register"), "Passwords do not match.", "error");
      registerForm.elements.confirmPassword.focus();
      return;
    }
    if (!supabaseClient) { reportSetupError(); return; }
    if (!captchaSiteKey || !captchaTokens.register) {
      setStatus(statusFor("register"), "Please complete the anti-bot verification before registering.", "error");
      ensureCaptcha("register");
      return;
    }

    var button = registerForm.querySelector('[type="submit"]');
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    try {
      var result = await supabaseClient.auth.signUp({
        email: email,
        password: password,
        options: {
          data: { username: username },
          captchaToken: captchaTokens.register,
          emailRedirectTo: new URL("index.html#" + (pendingProtectedView || "home"), window.location.href).href,
        },
      });
      if (result.error) {
        setStatus(statusFor("register"), registrationError(result.error), "error");
      } else if (result.data && result.data.session) {
        updateAccount(result.data.session);
        closeAfterSuccess("Registration successful. You are now logged in.");
      } else {
        registerForm.reset();
        setStatus(statusFor("register"), "Registration successful. Check your email to confirm your account, then log in.", "success");
      }
    } catch (error) {
      setStatus(statusFor("register"), registrationError(error), "error");
    } finally {
      resetCaptcha("register");
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }

  loginForm.addEventListener("submit", submitLogin);
  registerForm.addEventListener("submit", submitRegistration);
  signOutButton.addEventListener("click", async function () {
    if (!supabaseClient) { reportSetupError(); return; }
    signOutButton.disabled = true;
    signOutButton.setAttribute("aria-busy", "true");
    setStatus(statusFor("account"), "", "");
    try {
      var result = await supabaseClient.auth.signOut();
      if (result.error) {
        setStatus(statusFor("account"), "Could not sign out. Please try again.", "error");
      } else {
        updateAccount(null);
        closeAfterSuccess("You have been signed out.");
      }
    } catch (_) {
      setStatus(statusFor("account"), "Could not sign out. Please try again.", "error");
    } finally {
      signOutButton.disabled = false;
      signOutButton.removeAttribute("aria-busy");
    }
  });
  refreshBillingButton.addEventListener("click", refreshAccountBilling);
  adminPreviewButtons.forEach(function (button) {
    button.addEventListener("click", function () {
      renderAdminPreview(button.getAttribute("data-admin-ppv-preview"));
    });
  });
  tabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      setActiveTab(tab.id === "sc1-auth-tab-register" ? "register" : "login", false);
    });
  });
  tabList.addEventListener("keydown", function (event) {
    var currentIndex = tabs.indexOf(document.activeElement);
    var nextIndex = currentIndex;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex + tabs.length - 1) % tabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    else return;
    event.preventDefault();
    setActiveTab(tabs[nextIndex].id === "sc1-auth-tab-register" ? "register" : "login", true);
  });
  closeButton.addEventListener("click", closeDialog);
  dialog.addEventListener("cancel", function (event) {
    event.preventDefault();
    closeDialog();
  });
  dialog.addEventListener("click", function (event) {
    if (event.target !== dialog) return;
    var bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closeDialog();
  });
  dialog.addEventListener("close", function () {
    window.clearTimeout(closeTimer);
    if (loginTrigger) loginTrigger.setAttribute("aria-expanded", "false");
    ["login", "register"].forEach(function (formName) { resetCaptcha(formName); });
    dialog.querySelectorAll('input[type="password"]').forEach(function (input) { input.value = ""; });
    if (accountReturnFocus && document.contains(accountReturnFocus)) accountReturnFocus.focus({ preventScroll: true });
    if (!completingAuthFlow) {
      pendingProtectedView = null;
      pendingViewNavigation = null;
    }
  });
  window.addEventListener("sc1:auth-open", openDialog);
  document.addEventListener("click", function (event) {
    var buyPpv = event.target && event.target.closest ? event.target.closest("[data-ppv-buy]") : null;
    if (buyPpv) {
      event.preventDefault();
      if (adminPreviewMode !== "live") {
        setStatus(document.querySelector('[data-ppv-paywall="gallery"] [data-ppv-message]'), "Checkout is disabled in admin preview.", "");
        return;
      }
      startPpvCheckout(buyPpv, "ppv");
      return;
    }
    var refreshPpv = event.target && event.target.closest ? event.target.closest("[data-ppv-refresh]") : null;
    if (refreshPpv) {
      event.preventDefault();
      setStatus(document.querySelector("[data-ppv-message]"), "Checking your payment…", "");
      refreshPpvAccess().then(function (allowed) {
        setStatus(document.querySelector("[data-ppv-message]"), allowed ? "Your PPV access is active." : "Access has not updated yet. Try again in a moment.", allowed ? "success" : "");
      });
      return;
    }
    var ppvLogin = event.target && event.target.closest ? event.target.closest("[data-ppv-login]") : null;
    if (!ppvLogin) return;
    event.preventDefault();
    var navigateToPpv = function () {
      if (window.SC1_NAVIGATE_PROTECTED) window.SC1_NAVIGATE_PROTECTED("gallery");
      else if (window.location.pathname.split("/").pop().toLowerCase() === "gallery.html") refreshPpvAccess();
      else window.location.assign("index.html#gallery");
    };
    openProtectedView("gallery", navigateToPpv);
  });

  async function startPpvCheckout(button, kind) {
    if (!supabaseClient) { reportSetupError(); return; }
    var auth = await supabaseClient.auth.getUser();
    if (auth.error || !auth.data || !auth.data.user) {
      openDialog();
      return;
    }
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    setStatus(document.querySelector("[data-ppv-message]"), "Opening secure Stripe checkout…", "");
    try {
      var result = await supabaseClient.functions.invoke("create-checkout-session", { body: { kind: kind } });
      if (result.error || !result.data || !result.data.url) {
        var detail = result.data && result.data.error;
        throw new Error(typeof detail === "string" ? detail : "Stripe checkout is not ready yet.");
      }
      window.location.assign(result.data.url);
    } catch (error) {
      var message = error && error.message && error.message !== "Billing portal unavailable"
        ? error.message
        : "Stripe checkout is not available yet. Billing setup is still required.";
      setStatus(document.querySelector("[data-ppv-message]"), message, "error");
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }

  applyPpvAccess(false, false);
  checkPpvAvailability();
  window.addEventListener("sc1:view-change", checkPpvAvailability);

  window.SC1_AUTH = {
    openProtectedView: openProtectedView,
    verifySignedInUser: verifySignedInUser,
    applyPpvAccess: applyPpvAccess,
    refreshPpvAccess: refreshPpvAccess,
  };

  if (supabaseClient) {
    supabaseClient.auth.getSession().then(function (result) {
      updateAccount(result.data && result.data.session);
    }).catch(function () { updateAccount(null); });
    supabaseClient.auth.onAuthStateChange(function (event, session) {
      updateAccount(session);
      if (event === "SIGNED_OUT") applyPpvAccess(false, false);
      else if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") refreshPpvAccess();
    });
  } else {
    updateAccount(null);
  }

  var checkoutState = new URLSearchParams(window.location.search).get("checkout");
  if (checkoutState === "ppv-success") {
    window.setTimeout(function () {
      refreshPpvAccess().then(function (allowed) {
        var message = document.querySelector("[data-ppv-message]");
        if (!message) return;
        setStatus(message, allowed ? "Payment confirmed. Your PPV access is active." : "Payment received. Access is being confirmed; use Refresh access in a moment.", "success");
      });
    }, 600);
  } else if (checkoutState === "ppv-cancelled") {
    window.setTimeout(function () { setStatus(document.querySelector("[data-ppv-message]"), "Checkout was cancelled. No payment was taken.", ""); }, 0);
  }
}());
