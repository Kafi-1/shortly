import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

// Firebase web config is public by design. Security comes from firestore.rules (locked) + the Worker.
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDB0OtyLFSNMXXxZuK9kGXQl5we4X_1mmI",
  authDomain: "shortlyurlshorter.firebaseapp.com",
  projectId: "shortlyurlshorter",
  storageBucket: "shortlyurlshorter.firebasestorage.app",
  messagingSenderId: "41233961367",
  appId: "1:41233961367:web:e6f18b7abf788a247d74d2",
  measurementId: "G-YTFK1WYP50"
};
const DOMAIN = "shlys.cyou";                       // short links are served by the Cloudflare Worker on this domain
const TURNSTILE_SITE_KEY = "0x4AAAAAAGnR1HNCsgrw2682";
const BASE = "https://" + DOMAIN + "/";

let auth, fbReady = false;
try {
  if (!FIREBASE_CONFIG.projectId || !FIREBASE_CONFIG.apiKey) throw new Error("config");
  const fbApp = initializeApp(FIREBASE_CONFIG); auth = getAuth(fbApp); fbReady = true;
} catch (e) { console.error("Firebase config missing. Fill script.js", e); }

const $ = id => document.getElementById(id);
const HOST = DOMAIN;
const MAX_URL = 2000;
const BLOCKED_EXT = ["css","js","mjs","html","htm","json","md","rules","ico","png","jpg","jpeg","gif","svg","xml","map","txt"];
const RESERVED = ["index","style","script","config","api","favicon","robots","sitemap","admin","login","signup","www","terms"];
const RECENT_KEY = "shortly_recent_v1";
const longUrl = $("longUrl"), customToggle = $("customToggle"), customPanel = $("customPanel"), authModal = $("authModal");
const loggedIn = () => !!(fbReady && auth.currentUser);
let pendingCustom = false;

$("year").textContent = new Date().getFullYear();
document.querySelectorAll(".js-domain").forEach(el => el.textContent = HOST);

/* ---------- helpers ---------- */
let toastTimer;
function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 1800); }
function showError(message) { $("formError").textContent = message; $("formError").classList.remove("hidden"); }
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
  try {
    const t = document.createElement("textarea");
    t.value = text; t.setAttribute("readonly", ""); t.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.appendChild(t); t.select(); t.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy"); t.remove(); return ok;
  } catch (e) { return false; }
}
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
function randomCode(n = 8) {
  const b = new Uint8Array(n); crypto.getRandomValues(b);
  return Array.from(b, x => ALPHABET[x % ALPHABET.length]).join("");
}

/* ---------- url box ---------- */
longUrl.addEventListener("input", () => {
  const n = longUrl.value.length;
  $("charCount").textContent = n + " / " + MAX_URL;
  $("charCount").classList.toggle("over", n > MAX_URL);
});
$("pasteBtn").addEventListener("click", async () => {
  $("formError").classList.add("hidden");
  try {
    const text = (await navigator.clipboard.readText()).trim();
    if (!text) return showError("Clipboard is empty. Copy a link first.");
    longUrl.value = text; longUrl.dispatchEvent(new Event("input")); longUrl.focus();
  } catch (e) { longUrl.focus(); showError("Paste is blocked by the browser. Long-press the box and choose Paste."); }
});

/* ---------- custom panel ---------- */
function parseCustom() {
  let name = $("customSlug").value.trim().toLowerCase().replace(/\s+/g, "-");
  const choice = document.querySelector('input[name="extension"]:checked').value;
  let ext = choice === "other" ? $("customExt").value.trim().toLowerCase() : choice;
  if (ext && ext[0] !== ".") ext = "." + ext;
  const m = name.match(/\.[a-z0-9]{1,6}$/);   // ending typed straight into the name box
  if (m) { ext = m[0]; name = name.slice(0, -ext.length); }
  return { name, ext, choice };
}
function updatePreview() { const c = parseCustom(); $("preview").textContent = HOST + "/" + (c.name || "your-name") + c.ext; }
$("customSlug").addEventListener("input", updatePreview);
$("customExt").addEventListener("input", updatePreview);
document.querySelectorAll('input[name="extension"]').forEach(r => r.addEventListener("change", () => {
  const other = document.querySelector('input[name="extension"]:checked').value === "other";
  $("customExt").classList.toggle("hidden", !other);
  if (other) $("customExt").focus();
  updatePreview();
}));
updatePreview();
customToggle.addEventListener("change", () => {
  if (customToggle.checked && !loggedIn()) { customToggle.checked = false; pendingCustom = true; openAuth("login"); return; }
  customPanel.classList.toggle("hidden", !customToggle.checked);
});

/* ---------- recent links (this device only) ---------- */
function loadRecent() {
  try { const a = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); return Array.isArray(a) ? a.filter(x => x && typeof x.short === "string" && typeof x.url === "string") : []; }
  catch (e) { return []; }
}
function saveRecent(a) { try { localStorage.setItem(RECENT_KEY, JSON.stringify(a.slice(0, 10))); } catch (e) {} }
function addRecent(short, url) { const a = loadRecent().filter(x => x.short !== short); a.unshift({ short, url, t: Date.now() }); saveRecent(a); renderRecent(); }
function renderRecent() {
  const a = loadRecent(), ul = $("recentList");
  $("recentBox").classList.toggle("hidden", !a.length);
  ul.textContent = "";
  a.forEach(item => {
    const li = document.createElement("li");
    const main = document.createElement("div"); main.className = "r-main";
    const link = document.createElement("a"); link.className = "r-short"; link.href = item.short; link.target = "_blank"; link.rel = "noopener"; link.textContent = item.short.replace(/^https?:\/\//, "");
    const orig = document.createElement("span"); orig.className = "r-url"; orig.textContent = item.url;
    main.append(link, orig);
    const copy = document.createElement("button"); copy.type = "button"; copy.className = "r-btn"; copy.textContent = "Copy";
    copy.addEventListener("click", async () => toast((await copyText(item.short)) ? "Copied!" : "Copy failed"));
    const del = document.createElement("button"); del.type = "button"; del.className = "r-btn"; del.setAttribute("aria-label", "Remove"); del.textContent = "\u00d7";
    del.addEventListener("click", () => { saveRecent(loadRecent().filter(x => x.short !== item.short)); renderRecent(); });
    li.append(main, copy, del); ul.appendChild(li);
  });
}
$("clearRecent").addEventListener("click", () => { saveRecent([]); renderRecent(); });
renderRecent();

/* ---------- shorten ---------- */
$("shortenForm").addEventListener("submit", async event => {
  event.preventDefault();
  $("formError").classList.add("hidden"); $("resultBox").classList.add("hidden");
  if (!fbReady) return showError("Site is not configured yet. Fill script.js with your Firebase config.");
  let original = longUrl.value.trim();
  if (!original) return showError("Please paste your destination URL.");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(original)) original = "https://" + original;
  let parsed;
  try { parsed = new URL(original); } catch { return showError("Enter a valid URL, like https://example.com"); }
  if (!["http:", "https:"].includes(parsed.protocol)) return showError("Only HTTP and HTTPS URLs are supported.");
  if (parsed.hostname === DOMAIN || parsed.hostname === "www." + DOMAIN || parsed.host === location.host) return showError("You cannot shorten a link to this site.");
  if (parsed.href.length > MAX_URL) return showError("Your original URL must be " + MAX_URL + " characters or fewer.");
  longUrl.value = original; longUrl.dispatchEvent(new Event("input"));

  const custom = customToggle.checked;
  if (custom && !loggedIn()) { pendingCustom = true; return openAuth("login"); }
  const btn = $("submitBtn"), label = btn.querySelector("span"); btn.disabled = true; label.textContent = "Working\u2026";
  try {
    let code = "";
    if (custom) {
      const c = parseCustom();
      if (c.choice === "other" && !c.ext) return showError("Type your custom ending, for example .mkv");
      if (c.ext && !/^\.[a-z0-9]{1,6}$/.test(c.ext)) return showError("Ending must be 1-6 letters or numbers, like .mkv");
      if (c.ext && BLOCKED_EXT.indexOf(c.ext.slice(1)) !== -1) return showError("The ending " + c.ext + " is not allowed.");
      if (!/^[a-z0-9_-]{3,40}$/.test(c.name)) return showError("Name must be 3-40 characters: letters, numbers, - or _.");
      if (RESERVED.indexOf(c.name) !== -1) return showError("That name is reserved.");
      code = c.name + c.ext;
    }
    const turnstileToken = turnstileTokenValue || (window.turnstile && turnstileWidgetId !== null
      ? window.turnstile.getResponse(turnstileWidgetId)
      : "");
    if (!turnstileToken) return showError("Please complete the Cloudflare verification, then try again.");
    const idToken = loggedIn() ? await auth.currentUser.getIdToken() : "";
    const res = await fetch(BASE + "api/shorten", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: parsed.href, code, idToken, turnstile: turnstileToken }) });
    if (window.turnstile && turnstileWidgetId !== null) window.turnstile.reset(turnstileWidgetId);
    turnstileTokenValue = "";
    let data = {}; try { data = await res.json(); } catch (e) {}
    if (!res.ok) {
      const codes = Array.isArray(data.codes) && data.codes.length
        ? " (" + data.codes.join(", ") + ")"
        : "";
      return showError((data.error || "Something went wrong.") + codes);
    }
    const short = BASE + data.code;
    $("resultLink").textContent = short.replace(/^https?:\/\//, ""); $("resultLink").href = short; $("openBtn").href = short;
    $("resultBox").dataset.short = short;
    $("shareBtn").classList.toggle("hidden", !navigator.share);
    $("copyBtn").textContent = "Copy link";
    $("resultBox").classList.remove("hidden");
    $("resultBox").scrollIntoView({ behavior: "smooth", block: "nearest" });
    addRecent(short, parsed.href);
  } catch (err) {
    console.error(err);
    showError("Something went wrong. Check your connection and try again.");
  } finally { btn.disabled = false; label.textContent = "Generate short link"; }
});
$("copyBtn").addEventListener("click", async () => {
  const ok = await copyText($("resultBox").dataset.short || "");
  if (ok) { $("copyBtn").textContent = "Copied!"; toast("Link copied"); setTimeout(() => $("copyBtn").textContent = "Copy link", 1600); }
  else showError("Copy failed. Long-press the link and copy it manually.");
});
$("shareBtn").addEventListener("click", async () => { try { await navigator.share({ title: "Shortly link", url: $("resultBox").dataset.short }); } catch (e) {} });
$("newBtn").addEventListener("click", () => {
  $("resultBox").classList.add("hidden"); longUrl.value = ""; longUrl.dispatchEvent(new Event("input")); longUrl.focus();
});

/* ---------- navigation ---------- */
$("mobileMenuBtn").addEventListener("click", () => {
  const nav = $("mobileNav"), opening = nav.classList.contains("hidden");
  nav.classList.toggle("hidden", !opening);
  $("mobileMenuBtn").setAttribute("aria-expanded", String(opening));
});
$("mobileNav").querySelectorAll("a").forEach(a => a.addEventListener("click", () => {
  $("mobileNav").classList.add("hidden"); $("mobileMenuBtn").setAttribute("aria-expanded", "false");
}));

/* ---------- profile menu ---------- */
function closeProfile() { $("profileMenu").classList.add("hidden"); $("profileBtn").setAttribute("aria-expanded", "false"); }
$("profileBtn").addEventListener("click", e => {
  e.stopPropagation();
  const open = $("profileMenu").classList.toggle("hidden") === false;
  $("profileBtn").setAttribute("aria-expanded", String(open));
});
$("pmRecent").addEventListener("click", closeProfile);
document.addEventListener("click", e => { if (!$("userBox").contains(e.target)) closeProfile(); });
$("logoutBtn").addEventListener("click", () => { closeProfile(); if (fbReady) signOut(auth); toast("Logged out"); });

/* ---------- auth ---------- */
const authErrors = {
  "auth/email-already-in-use": "An account with this email already exists. Try logging in.",
  "auth/invalid-credential": "Incorrect email or password.",
  "auth/invalid-login-credentials": "Incorrect email or password.",
  "auth/wrong-password": "Incorrect email or password.",
  "auth/user-not-found": "Incorrect email or password.",
  "auth/missing-password": "Enter your password.",
  "auth/missing-email": "Enter your email address.",
  "auth/weak-password": "Password must be at least 6 characters.",
  "auth/invalid-email": "Enter a valid email address.",
  "auth/user-disabled": "This account has been disabled.",
  "auth/too-many-requests": "Too many attempts. Try again later.",
  "auth/operation-not-allowed": "Email/Password sign-in is not enabled in Firebase Authentication.",
  "auth/unauthorized-domain": "This domain is not in Firebase Authorized domains.",
  "auth/network-request-failed": "Network error. Check your connection.",
  "auth/invalid-api-key": "Firebase config is wrong. Check script.js."
};
const showAuthError = m => { $("authInfo").classList.add("hidden"); $("authError").textContent = m; $("authError").classList.remove("hidden"); };
const showAuthInfo = m => { $("authError").classList.add("hidden"); $("authInfo").textContent = m; $("authInfo").classList.remove("hidden"); };
function openAuth(mode = "login") {
  const signup = mode === "signup";
  authModal.dataset.mode = mode;
  $("authTitle").textContent = signup ? "Create your Shortly account." : "Make your links yours.";
  $("authDescription").textContent = signup ? "Free account. Unlocks custom names and file-style endings." : "Sign in to create custom short links and use file-style endings.";
  $("authSubmit").innerHTML = signup ? "Create account <span>→</span>" : "Continue <span>→</span>";
  $("switchAuth").textContent = signup ? "Already have an account? Log in" : "Need an account? Create one";
  $("forgotBtn").classList.toggle("hidden", signup);
  $("password").autocomplete = signup ? "new-password" : "current-password";
  $("authError").classList.add("hidden"); $("authInfo").classList.add("hidden");
  $("mobileNav").classList.add("hidden");
  authModal.classList.remove("hidden");
  setTimeout(() => $("email").focus(), 50);
}
function closeAuth() { authModal.classList.add("hidden"); pendingCustom = false; }
$("loginBtn").addEventListener("click", () => openAuth("login"));
$("signupBtn").addEventListener("click", () => openAuth("signup"));
$("featureSignup").addEventListener("click", e => { e.preventDefault(); openAuth("signup"); });
$("mobileLoginBtn").addEventListener("click", () => { $("mobileNav").classList.add("hidden"); if (loggedIn()) { if (fbReady) signOut(auth); toast("Logged out"); } else openAuth("login"); });
$("closeModal").addEventListener("click", closeAuth);
authModal.addEventListener("click", e => { if (e.target === authModal) closeAuth(); });
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (!authModal.classList.contains("hidden")) closeAuth();
  closeProfile();
});
$("switchAuth").addEventListener("click", () => openAuth(authModal.dataset.mode === "signup" ? "login" : "signup"));
$("togglePw").addEventListener("click", () => {
  const p = $("password"), show = p.type === "password";
  p.type = show ? "text" : "password"; $("togglePw").textContent = show ? "Hide" : "Show";
});
$("authForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!fbReady) return showAuthError("Site is not configured yet. Fill script.js with your Firebase config.");
  const signup = authModal.dataset.mode === "signup";
  const fn = signup ? createUserWithEmailAndPassword : signInWithEmailAndPassword;
  const b = $("authSubmit"); b.disabled = true; $("authError").classList.add("hidden"); $("authInfo").classList.add("hidden");
  try {
    await fn(auth, $("email").value.trim(), $("password").value);
    authModal.classList.add("hidden"); $("authForm").reset();
    $("password").type = "password"; $("togglePw").textContent = "Show";
    toast(signup ? "Account created" : "Logged in");
  } catch (err) { console.error(err); showAuthError(authErrors[err.code] || ("Could not sign in. " + (err.code || "Try again."))); }
  finally { b.disabled = false; }
});
$("forgotBtn").addEventListener("click", async () => {
  if (!fbReady) return showAuthError("Site is not configured yet.");
  const email = $("email").value.trim();
  if (!email) return showAuthError("Type your email above, then tap Forgot password.");
  try { await sendPasswordResetEmail(auth, email); showAuthInfo("Reset email sent. Check your inbox and spam folder."); }
  catch (err) { showAuthError(authErrors[err.code] || "Could not send reset email. Try again."); }
});
function renderAuth() {
  const on = loggedIn();
  $("loginBtn").classList.toggle("hidden", on); $("signupBtn").classList.toggle("hidden", on);
  $("userBox").classList.toggle("hidden", !on);
  $("mobileLoginBtn").textContent = on ? "Log out" : "Log in";
  if (on) {
    const em = auth.currentUser.email || "";
    $("userEmail").textContent = em; $("userAvatar").textContent = $("userAvatarLg").textContent = (em[0] || "U").toUpperCase();
    if (pendingCustom) { pendingCustom = false; customToggle.checked = true; customPanel.classList.remove("hidden"); }
  } else { closeProfile(); customToggle.checked = false; customPanel.classList.add("hidden"); }
}
if (fbReady) onAuthStateChanged(auth, renderAuth);

/* ---------- Turnstile ---------- */
let turnstileWidgetId = null;
let turnstileTokenValue = "";

window.onTurnstileLoad = () => {
  if (!window.turnstile || turnstileWidgetId !== null) return;
  turnstileWidgetId = window.turnstile.render("#turnstileBox", {
    sitekey: TURNSTILE_SITE_KEY,
    callback: token => { turnstileTokenValue = token || ""; },
    "expired-callback": () => { turnstileTokenValue = ""; },
    "error-callback": () => { turnstileTokenValue = ""; }
  });
};

const ts = document.createElement("script");
ts.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTurnstileLoad&render=explicit";
ts.async = true;
ts.defer = true;
document.head.appendChild(ts);
