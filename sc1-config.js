window.SC1_CONFIG = {
  backendBaseUrl: "http://localhost:4000",
  fightManagerUrl: "http://localhost:5173",
  sc1LocalUrl: "http://127.0.0.1:8081",
  // These are public browser values. Never put a Supabase service-role key or
  // an hCaptcha or Turnstile secret in this file.
  auth: {
    supabaseUrl: "https://dvylnuacfgkqtagvrzei.supabase.co",
    supabasePublishableKey: "sb_publishable_L6ZvAP_16fHnMZ6Z0VJ4dQ_lugcqDkw",
    captchaProvider: "hcaptcha",
    hcaptchaSiteKey: "042e63fe-5bb0-431a-8de4-cd10159e5920",
    turnstileSiteKey: "",
  },
  billing: {
    ppvEventSlug: "sc1-upcoming-ppv",
  },
  liveStreamEmbedUrl: "https://player.kick.com/sc1simon",
  liveStreamIsActive: false,
  liveStreamOfflineLogoUrl: "/sc1logo.jpg",
  shopify: {
    domain: "your-store.myshopify.com",
    storefrontAccessToken: "YOUR_STOREFRONT_ACCESS_TOKEN",
    productHandle: "all",
    productsLimit: 8,
  },
};
