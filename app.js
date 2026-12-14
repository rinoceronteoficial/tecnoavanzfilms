/* Masajes CDMX · lógica de la app (módulo ES)
   Ajustes en firebase-config.js. Si ahí no hay datos de Firebase, la app corre en MODO DEMOSTRACIÓN
   (nada se guarda de verdad) para que puedas probar toda la pantalla. */

const FB = window.MCDMX_FIREBASE || {};
const SITE = Object.assign({ OWNER_WA: "525512342274", HUB_VIDEO: "", HUB_POSTER: "" }, window.MCDMX_SITE || {});
const LIVE = !!(FB.apiKey && !/PEGA/i.test(FB.apiKey) && FB.projectId);

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const waLink = (n, msg) => "https://wa.me/" + n + "?text=" + encodeURIComponent(msg);
const tsMs = v => (v && v.toMillis ? v.toMillis() : (v || 0));

const ZONAS = ["Álvaro Obregón","Azcapotzalco","Benito Juárez","Coyoacán","Cuajimalpa","Cuauhtémoc","Gustavo A. Madero","Iztacalco","Iztapalapa","Magdalena Contreras","Miguel Hidalgo","Milpa Alta","Tláhuac","Tlalpan","Venustiano Carranza","Xochimilco"];

const ERRORES = {
  "auth/email-already-in-use": "Ese correo ya tiene una cuenta. Usa \"Entrar\".",
  "auth/invalid-email": "El correo no es válido.",
  "auth/weak-password": "La contraseña es muy corta (mínimo 6 caracteres).",
  "auth/invalid-credential": "Correo o contraseña incorrectos.",
  "auth/wrong-password": "Correo o contraseña incorrectos.",
  "auth/user-not-found": "Correo o contraseña incorrectos.",
  "auth/too-many-requests": "Demasiados intentos. Espera unos minutos.",
  "auth/network-request-failed": "Sin conexión. Revisa tu internet.",
  "permission-denied": "Sin permiso para esta acción. Si eres administrador, revisa que tu cuenta esté dada de alta como admin.",
  "storage/unauthorized": "Sin permiso para subir la foto. Revisa las reglas de Storage."
};
const errMsg = e => ERRORES[e && e.code] || (e && e.code && String(e.code).startsWith("auth/") ? "No se pudo completar. Revisa tus datos." : (e && e.message) || "Ocurrió un error. Intenta de nuevo.");

function applyT3() {
  $$("h1,h2,h3,.card b,.p-name").forEach(e => { e.classList.add("t3"); e.dataset.text = e.textContent; });
}

/* ---------- WhatsApp: solo 10 dígitos, se guarda con 52 ---------- */
function normWa(v) {
  const d = (v || "").replace(/\D/g, "");
  if (d.length === 10) return "52" + d;
  if (d.length === 12 && d.startsWith("52")) return d;
  if (d.length === 13 && d.startsWith("521")) return "52" + d.slice(3);
  return null;
}
const peso = n => "$" + Number(n).toLocaleString("es-MX");
const menuItems = p => (p.menu || (p.servicios || []).join("\n")).split("\n").map(x => x.trim()).filter(Boolean);
const serviciosDe = p => [[p.servicio1Nombre, p.servicio1Desc], [p.servicio2Nombre, p.servicio2Desc]].filter(x => x[0]);
const showWa = n => { const d = (n || "").replace(/\D/g, "").slice(-10); return d.replace(/(\d{2})(\d{4})(\d{4})/, "$1 $2 $3"); };

/* ---------- Fotos: se reducen antes de subir (rápido y barato) ---------- */
async function resizeImage(file, max) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  c.getContext("2d").drawImage(bmp, 0, 0, w, h);
  return await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error("No se pudo procesar la foto.")), "image/jpeg", 0.85));
}

/* =====================================================================
   BACKEND DE DEMOSTRACIÓN (en memoria, sin Firebase)
   ===================================================================== */
function demoBackend() {
  const users = new Map(), profiles = new Map(), subs = [];
  let cur = null;
  const emit = () => subs.forEach(f => f(cur));
  return {
    live: false,
    onAuth(cb) { subs.push(cb); cb(cur); },
    async isAdmin() { return !!cur && cur.email === "admin@demo.com"; },
    async signUp(email, pass) {
      if (users.has(email)) throw { code: "auth/email-already-in-use" };
      if (pass.length < 6) throw { code: "auth/weak-password" };
      const u = { uid: "u" + (users.size + 1), email, pass }; users.set(email, u);
      cur = { uid: u.uid, email }; emit();
    },
    async signIn(email, pass) {
      const u = users.get(email); if (!u || u.pass !== pass) throw { code: "auth/invalid-credential" };
      cur = { uid: u.uid, email }; emit();
    },
    async signOut() { cur = null; emit(); },
    async resetPassword() {},
    async listApproved() { return [...profiles.values()].filter(p => p.status === "aprobado"); },
    async getProfile(uid) { return profiles.get(uid) || null; },
    async saveProfile(uid, data, asAdmin) {
      const old = profiles.get(uid), now = Date.now();
      profiles.set(uid, old
        ? { ...old, ...data, updatedAt: now, status: asAdmin ? old.status : "pendiente" }
        : { ...data, uid, email: cur.email, status: "pendiente", destacado: false, createdAt: now, updatedAt: now });
    },
    async uploadImage(uid, kind, blob) { return URL.createObjectURL(blob); },
    async adminList() { return [...profiles.values()]; },
    async adminSetStatus(uid, s) { const p = profiles.get(uid); if (p) p.status = s; },
    async adminSetFeatured(uid, v) { const p = profiles.get(uid); if (p) p.destacado = v; },
    async adminDelete(uid) { profiles.delete(uid); }
  };
}

/* =====================================================================
   BACKEND REAL: Firebase (Authentication + Firestore + Storage)
   ===================================================================== */
async function firebaseBackend() {
  const base = "https://www.gstatic.com/firebasejs/10.14.1/";
  const [{ initializeApp }, A, F, S] = await Promise.all([
    import(base + "firebase-app.js"), import(base + "firebase-auth.js"),
    import(base + "firebase-firestore.js"), import(base + "firebase-storage.js")
  ]);
  const app = initializeApp(FB), auth = A.getAuth(app), db = F.getFirestore(app), st = S.getStorage(app);
  auth.languageCode = "es";
  const col = () => F.collection(db, "perfiles");
  const docOf = uid => F.doc(db, "perfiles", uid);
  const data = d => ({ ...d.data(), uid: d.id });
  return {
    live: true,
    onAuth(cb) { A.onAuthStateChanged(auth, u => cb(u ? { uid: u.uid, email: u.email } : null)); },
    async isAdmin(uid) { try { return (await F.getDoc(F.doc(db, "admins", uid))).exists(); } catch (e) { return false; } },
    async signUp(email, pass) { await A.createUserWithEmailAndPassword(auth, email, pass); },
    async signIn(email, pass) { await A.signInWithEmailAndPassword(auth, email, pass); },
    async signOut() { await A.signOut(auth); },
    async resetPassword(email) { await A.sendPasswordResetEmail(auth, email); },
    async listApproved() {
      const snap = await F.getDocs(F.query(col(), F.where("status", "==", "aprobado")));
      return snap.docs.map(data);
    },
    async getProfile(uid) { const s = await F.getDoc(docOf(uid)); return s.exists() ? data(s) : null; },
    async saveProfile(uid, d, asAdmin) {
      const ref = docOf(uid), snap = await F.getDoc(ref), now = F.serverTimestamp();
      if (!snap.exists()) {
        await F.setDoc(ref, { ...d, uid, email: auth.currentUser.email, aceptoTerminos: true, status: "pendiente", destacado: false, createdAt: now, updatedAt: now });
      } else if (asAdmin) {
        await F.updateDoc(ref, { ...d, updatedAt: now });
      } else {
        await F.updateDoc(ref, { ...d, status: "pendiente", updatedAt: now });
      }
    },
    async uploadImage(uid, kind, blob) {
      const r = S.ref(st, `perfiles/${uid}/${kind}-${Date.now()}.jpg`);
      await S.uploadBytes(r, blob, { contentType: "image/jpeg" });
      return await S.getDownloadURL(r);
    },
    async adminList() { return (await F.getDocs(col())).docs.map(data); },
    async adminSetStatus(uid, s) { await F.updateDoc(docOf(uid), { status: s, updatedAt: F.serverTimestamp() }); },
    async adminSetFeatured(uid, v) { await F.updateDoc(docOf(uid), { destacado: !!v }); },
    async adminDelete(uid) {
      const p = await this.getProfile(uid);
      await F.deleteDoc(docOf(uid));
      for (const u of [p && p.foto, p && p.fotoCuerpo]) { if (u) { try { await S.deleteObject(S.ref(st, u)); } catch (e) {} } }
    }
  };
}

/* =====================================================================
   INTERFAZ
   ===================================================================== */
let be, me = null, admin = false, adminFilter = "pendiente";
let authResolve; const authReady = new Promise(r => authResolve = r);

function profileCard(p) {
  const card = el("article", "profile");
  const full = el("div", "full");
  if (p.fotoCuerpo) { const fi = el("img"); fi.src = p.fotoCuerpo; fi.alt = "Foto de " + p.nombre; fi.loading = "lazy"; full.append(fi); }
  else full.textContent = "Foto de cuerpo completo";
  card.append(full);
  const head = el("div", "p-head");
  const av = el("div", "avatar");
  if (p.foto) { const im = el("img"); im.src = p.foto; im.alt = p.nombre; im.loading = "lazy"; av.append(im); }
  else av.textContent = (p.nombre || "?").trim().charAt(0).toUpperCase();
  const info = el("div");
  info.append(el("p", "p-name", p.nombre), el("p", "p-meta", [p.edad ? p.edad + " años" : "", p.zona].filter(Boolean).join(" · ")));
  head.append(av, info); card.append(head);
  const dat = el("div", "datos");
  const row = (k, v) => { const r = el("div", "dato"); r.append(el("span", null, k), el("b", null, v)); dat.append(r); };
  if (p.colonia) row("Consultorio", p.colonia);
  row("A domicilio", p.domicilio ? "Sí" : "No");
  if (typeof p.masUbicaciones === "boolean") row("Más ubicaciones en CDMX", p.masUbicaciones ? "Sí" : "No");
  if (p.precioClasico) row("Masaje clásico", peso(p.precioClasico));
  if (p.precioMinimo) row("Precio mínimo", "desde " + peso(p.precioMinimo));
  card.append(dat);
  const srv = serviciosDe(p);
  if (srv.length) {
    card.append(el("p", "svc-t", "Servicios"));
    srv.forEach(([n, d]) => { const r = el("div", "srv"); r.append(el("b", null, n)); if (d) r.append(el("p", null, d)); card.append(r); });
  }
  const a = el("a", "wa", "Escribir por WhatsApp");
  a.href = waLink(p.whatsapp, "Hola, vi tu perfil en Masajes CDMX y me gustaría información.");
  a.target = "_blank"; a.rel = "noopener";
  card.append(a);
  const botones = [[p.web, "Sitio web", "🌐"], [p.menuDigital, "Menú digital", "📋"]].filter(([u]) => u && /^https:\/\//.test(u));
  if (botones.length) {
    const duo = el("div", "duo" + (botones.length === 1 ? " uno" : ""));
    botones.forEach(([u, t, i]) => {
      const w = el("a", "wa2"); w.href = u; w.target = "_blank"; w.rel = "noopener noreferrer";
      w.append(el("span", null, i), document.createTextNode(" " + t)); duo.append(w);
    });
    card.append(duo);
  }
  card.append(adBlock());
  return card;
}

async function loadCatalog() {
  const box = $("#list");
  box.replaceChildren(el("div", "empty", "Cargando masajistas…"));
  let items;
  try { items = await be.listApproved(); }
  catch (e) { box.replaceChildren(el("div", "empty", "No se pudo cargar el catálogo. Revisa tu conexión e intenta de nuevo.")); return; }
  items.sort((a, b) => (b.destacado ? 1 : 0) - (a.destacado ? 1 : 0) || tsMs(b.updatedAt) - tsMs(a.updatedAt));
  box.replaceChildren();
  if (!items.length) {
    const e = el("div", "empty", "Aún no hay masajistas publicados. ");
    const a = el("a", null, "Sé el primero en unirte"); a.href = "#cuenta"; e.append(a);
    box.append(e); return;
  }
  const feat = items.filter(p => p.destacado), rest = items.filter(p => !p.destacado);
  if (feat.length) { box.append(el("h3", null, "Perfil principal")); feat.forEach(p => box.append(profileCard(p))); }
  if (rest.length) { box.append(el("h3", null, "Otros masajistas")); rest.forEach(p => box.append(profileCard(p))); }
  applyT3();
}

/* ---------- Cuenta: entrar / crear cuenta ---------- */
function authPanel() {
  const w = document.createElement("div");
  w.innerHTML = `
    <p class="sub">Haz crecer tu clientela con un perfil propio en la app y en la web. Los clientes te escriben directo a tu WhatsApp.</p>
    <ul class="perks">
      <li><b>Perfil propio:</b> tus fotos, tus servicios y tu estilo en un solo lugar.</li>
      <li><b>Contacto directo:</b> el botón de tu perfil abre tu WhatsApp.</li>
      <li><b>Revisión previa:</b> tu perfil aparece cuando lo aprobamos.</li>
      <li><b>Solo hombres:</b> plataforma para masajistas hombres que atienden a clientes hombres.</li>
    </ul>
    <div class="chips" role="group" aria-label="Entrar o crear cuenta">
      <button class="chip" type="button" data-tab="up" aria-pressed="true">Crear cuenta</button>
      <button class="chip" type="button" data-tab="in" aria-pressed="false">Entrar</button>
    </div>
    <form class="form" id="fUp" novalidate>
      <label>Correo<input type="email" name="email" autocomplete="email" required></label>
      <label>Contraseña (mínimo 6 caracteres)<input type="password" name="pass" autocomplete="new-password" required></label>
      <label class="check"><input type="checkbox" name="terms"><span>Soy hombre mayor de 18 años y masajista independiente. Las fotos que subo son mías. Acepto que mi nombre, fotos y WhatsApp se publiquen cuando mi perfil sea aprobado, que Masajes CDMX no se hace responsable de los acuerdos ni pagos entre usuarios, y la <a href="privacidad.html" target="_blank" rel="noopener">política de privacidad</a>.</span></label>
      <button class="wa" type="submit">Crear cuenta</button>
    </form>
    <form class="form" id="fIn" hidden novalidate>
      <label>Correo<input type="email" name="email" autocomplete="email" required></label>
      <label>Contraseña<input type="password" name="pass" autocomplete="current-password" required></label>
      <button class="wa" type="submit">Entrar</button>
      <button class="chip" type="button" id="bForgot">Olvidé mi contraseña</button>
    </form>
    <p class="msg" id="authMsg" role="alert"></p>`;
  w.append(adBlock());
  const msg = $("#authMsg", w), fUp = $("#fUp", w), fIn = $("#fIn", w);
  const say = (t, ok) => { msg.textContent = t; msg.className = "msg" + (ok ? " ok" : ""); };
  $$("[data-tab]", w).forEach(b => b.addEventListener("click", () => {
    $$("[data-tab]", w).forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    fUp.hidden = b.dataset.tab !== "up"; fIn.hidden = b.dataset.tab !== "in"; say("");
  }));
  const busy = (f, on, label) => { const b = $("button[type=submit]", f); b.disabled = on; b.textContent = on ? "Un momento…" : label; };
  fUp.addEventListener("submit", async ev => {
    ev.preventDefault(); say("");
    const email = fUp.elements.email.value.trim(), pass = fUp.elements.pass.value;
    if (!email || !pass) return say("Escribe tu correo y una contraseña.");
    if (!fUp.elements.terms.checked) return say("Para continuar, marca la casilla de aceptación.");
    busy(fUp, true); try { await be.signUp(email, pass); } catch (e) { say(errMsg(e)); } busy(fUp, false, "Crear cuenta");
  });
  fIn.addEventListener("submit", async ev => {
    ev.preventDefault(); say("");
    const email = fIn.elements.email.value.trim(), pass = fIn.elements.pass.value;
    if (!email || !pass) return say("Escribe tu correo y tu contraseña.");
    busy(fIn, true); try { await be.signIn(email, pass); } catch (e) { say(errMsg(e)); } busy(fIn, false, "Entrar");
  });
  $("#bForgot", w).addEventListener("click", async () => {
    const email = fIn.elements.email.value.trim(); if (!email) return say("Escribe tu correo arriba y vuelve a tocar el botón.");
    try { await be.resetPassword(email); say("Si ese correo tiene cuenta, te enviamos un enlace para cambiar la contraseña.", true); } catch (e) { say(errMsg(e)); }
  });
  return w;
}

/* ---------- Formulario de perfil (masajista o admin) ---------- */
function profileForm(uid, prof, opts = {}) {
  const f = document.createElement("form"); f.className = "form"; f.noValidate = true;
  f.innerHTML = `
    <label>Nombre profesional<input type="text" name="nombre" maxlength="60" autocomplete="off"></label>
    <label>Edad<input type="number" name="edad" inputmode="numeric" min="18" max="90" placeholder="Ejemplo: 32"></label>
    <label>WhatsApp (10 dígitos)<input type="tel" name="whatsapp" inputmode="numeric" placeholder="55 1234 5678"></label>
    <label>Alcaldía de tu consultorio<select name="zona"><option value="">Elige…</option>${ZONAS.map(z => `<option>${z}</option>`).join("")}</select></label>
    <label>Colonia de tu consultorio<input type="text" name="colonia" maxlength="60"></label>
    <label>¿Das servicio a domicilio?<select name="domicilio"><option value="">Elige…</option><option value="si">Sí</option><option value="no">No</option></select></label>
    <label>Precio del masaje clásico (pesos)<input type="number" name="precioClasico" inputmode="numeric" min="0" max="99999" placeholder="Ejemplo: 600"></label>
    <label>Precio mínimo, desde (pesos)<input type="number" name="precioMinimo" inputmode="numeric" min="0" max="99999" placeholder="Ejemplo: 400"></label>
    <p class="form-t">Tus servicios (máximo dos tipos de masaje)</p>
    <label>Servicio 1: nombre<input type="text" name="s1n" maxlength="40" placeholder="Masaje relajante"></label>
    <label>Servicio 1: descripción corta<textarea name="s1d" maxlength="160" rows="2" placeholder="En pocas palabras: en qué consiste y para quién es."></textarea></label>
    <label>Servicio 2: nombre (opcional)<input type="text" name="s2n" maxlength="40" placeholder="Masaje deportivo"></label>
    <label>Servicio 2: descripción corta<textarea name="s2d" maxlength="160" rows="2" placeholder="En pocas palabras: en qué consiste y para quién es."></textarea></label>
    <label>¿Tienes más ubicaciones en CDMX?<select name="masUbicaciones"><option value="">Elige…</option><option value="si">Sí</option><option value="no">No</option></select></label>
    <div class="identidad">
      <p class="id-t"><span>TU IDENTIDAD PROFESIONAL</span></p>
      <label>Tu página web (opcional)<input type="url" name="web" inputmode="url" maxlength="200" placeholder="https://tupagina.com"></label>
      <label>Mi menú digital (opcional)<input type="url" name="menuDigital" inputmode="url" maxlength="200" placeholder="https://tumenu.com"></label>
    </div>
    <div class="up round"><img alt="" data-prev="foto" hidden><label>Foto de perfil (tu rostro)<input type="file" name="foto" accept="image/*"></label></div>
    <div class="up"><img alt="" data-prev="fotoCuerpo" hidden><label>Foto de cuerpo completo (vertical)<input type="file" name="fotoCuerpo" accept="image/*"></label></div>
    <button class="wa" type="submit"></button>
    <p class="msg" role="alert"></p>`;
  const E = f.elements, msg = $(".msg", f), btn = $("button[type=submit]", f);
  const label = opts.admin ? "Guardar cambios" : "Guardar y enviar a revisión";
  btn.textContent = label;
  if (prof) {
    E.nombre.value = prof.nombre || ""; E.whatsapp.value = showWa(prof.whatsapp); E.zona.value = prof.zona || "";
    E.colonia.value = prof.colonia || "";
    E.s1n.value = prof.servicio1Nombre || ""; E.s1d.value = prof.servicio1Desc || ""; E.s2n.value = prof.servicio2Nombre || ""; E.s2d.value = prof.servicio2Desc || "";
    E.edad.value = prof.edad || ""; E.domicilio.value = prof.domicilio === true ? "si" : prof.domicilio === false ? "no" : "";
    E.precioClasico.value = prof.precioClasico || ""; E.precioMinimo.value = prof.precioMinimo || ""; E.web.value = prof.web || ""; E.menuDigital.value = prof.menuDigital || "";
    E.masUbicaciones.value = prof.masUbicaciones === true ? "si" : prof.masUbicaciones === false ? "no" : "";
  }
  const setPrev = (k, url) => { const im = $(`img[data-prev=${k}]`, f); if (url) { im.src = url; im.hidden = false; } };
  if (prof) { setPrev("foto", prof.foto); setPrev("fotoCuerpo", prof.fotoCuerpo); }
  ["foto", "fotoCuerpo"].forEach(k => E[k].addEventListener("change", () => { const fl = E[k].files[0]; if (fl) setPrev(k, URL.createObjectURL(fl)); }));
  const say = (t, ok) => { msg.textContent = t; msg.className = "msg" + (ok ? " ok" : ""); };

  f.addEventListener("submit", async ev => {
    ev.preventDefault(); say("");
    const nombre = E.nombre.value.trim(), whatsapp = normWa(E.whatsapp.value), zona = E.zona.value, colonia = E.colonia.value.trim();
    const s1n = E.s1n.value.trim(), s1d = E.s1d.value.trim(), s2n = E.s2n.value.trim(), s2d = E.s2d.value.trim();
    const edad = parseInt(E.edad.value, 10), precioClasico = parseInt(E.precioClasico.value, 10), precioMinimo = parseInt(E.precioMinimo.value, 10);
    const normUrl = v => {
      v = v.trim(); if (!v) return "";
      if (/^http:\/\//i.test(v)) v = v.replace(/^http:\/\//i, "https://");
      else if (!/^https:\/\//i.test(v)) v = "https://" + v;
      return (/^https:\/\/[^\s\/]+\.[^\s\/]+\S*$/i.test(v) && v.length <= 200) ? v : null;
    };
    const web = normUrl(E.web.value), menuDigital = normUrl(E.menuDigital.value);
    if (web === null) return say("El enlace de tu página web no es válido.");
    if (menuDigital === null) return say("El enlace de tu menú digital no es válido.");
    if (nombre.length < 2) return say("Escribe tu nombre profesional.");
    if (!(edad >= 18 && edad <= 90)) return say("Escribe tu edad (debes ser mayor de 18 años).");
    if (!E.domicilio.value) return say("Indica si das servicio a domicilio.");
    if (!E.masUbicaciones.value) return say("Indica si tienes más ubicaciones en CDMX.");
    if (!(precioClasico > 0)) return say("Escribe el precio de tu masaje clásico.");
    if (!(precioMinimo > 0)) return say("Escribe tu precio mínimo.");
    if (!whatsapp) return say("Escribe tu WhatsApp con 10 dígitos (ejemplo: 55 1234 5678).");
    if (!zona) return say("Elige la alcaldía de tu consultorio.");
    if (colonia.length < 2) return say("Escribe la colonia de tu consultorio.");
    if (s1n.length < 2 || s1d.length < 5) return say("Escribe tu servicio 1: nombre y una descripción corta.");
    if ((s2n || s2d) && (s2n.length < 2 || s2d.length < 5)) return say("Si agregas el servicio 2, escribe su nombre y su descripción, o déjalo vacío.");
    const f1 = E.foto.files[0], f2 = E.fotoCuerpo.files[0];
    if (!(prof && prof.foto) && !f1) return say("Falta tu foto de perfil.");
    if (!(prof && prof.fotoCuerpo) && !f2) return say("Falta tu foto de cuerpo completo.");
    btn.disabled = true; btn.textContent = "Guardando…";
    try {
      let foto = prof ? prof.foto : "", cuerpo = prof ? prof.fotoCuerpo : "";
      if (f1) foto = await be.uploadImage(uid, "foto", await resizeImage(f1, 800));
      if (f2) cuerpo = await be.uploadImage(uid, "cuerpo", await resizeImage(f2, 1400));
      await be.saveProfile(uid, { nombre, edad, whatsapp, zona, colonia, domicilio: E.domicilio.value === "si", precioClasico, precioMinimo, servicio1Nombre: s1n, servicio1Desc: s1d, servicio2Nombre: s2n, servicio2Desc: s2d, web, menuDigital, masUbicaciones: E.masUbicaciones.value === "si", foto, fotoCuerpo: cuerpo }, !!opts.admin);
      say(opts.admin ? "Cambios guardados." : "Listo. Tu perfil quedó en revisión.", true);
      if (opts.onSaved) await opts.onSaved();
    } catch (e) { say(errMsg(e)); }
    btn.disabled = false; btn.textContent = label;
  });
  return f;
}

const ESTADOS = {
  pendiente: ["Tu perfil está en revisión. Aparecerá en el catálogo cuando lo aprobemos.", "En revisión"],
  aprobado: ["Tu perfil está publicado. Si lo editas, volverá a revisión antes de verse.", "Publicado"],
  rechazado: ["Tu perfil fue rechazado. Corrige tus datos o fotos y vuelve a guardarlo.", "Rechazado"],
  bloqueado: ["Tu cuenta está bloqueada. Escríbenos por WhatsApp para aclararlo.", "Bloqueado"]
};

async function renderCuenta() {
  const body = $("#cuentaBody"); body.replaceChildren();
  if (!me) { body.append(authPanel()); return; }
  const who = el("div", "who"); who.append(el("span", null, me.email));
  const out = el("button", "chip", "Salir"); out.type = "button";
  out.addEventListener("click", () => be.signOut());
  who.append(out); body.append(who);
  if (admin) {
    const a = el("a", "wa", "Abrir panel de administrador"); a.href = "#admin"; a.style.margin = "12px 0";
    body.append(a);
  }
  let prof = null;
  try { prof = await be.getProfile(me.uid); } catch (e) { body.append(el("p", "msg", errMsg(e))); return; }
  if (prof) {
    const info = ESTADOS[prof.status] || ESTADOS.pendiente;
    const box = el("div", "status " + prof.status); box.append(el("b", null, info[1] + ". "), document.createTextNode(info[0]));
    body.append(box);
    if (prof.status === "bloqueado") return;
  } else {
    body.append(el("p", "sub", "Completa tu perfil. Lo revisaremos y, si todo está bien, aparecerá en el catálogo."));
  }
  body.append(profileForm(me.uid, prof, { onSaved: renderCuenta }));
  body.append(adBlock(prof && prof.nombre));
}

/* ---------- Anuncios: contrata tu página web, app y menú digital ---------- */
function adBlock(nombre) {
  const box = el("div", "ads");
  [["CONTRATA TU PÁGINA WEB AQUÍ", "mi página web"], ["CONTRATA TU APP AQUÍ", "mi app"], ["CONTRATA TU MENÚ DIGITAL AQUÍ", "mi menú digital"]].forEach(([t, k], i) => {
    const a = el("a", "ad"); a.style.setProperty("--i", i);
    a.href = waLink(SITE.OWNER_WA, "Hola Miguel, " + (nombre ? "soy " + nombre + ", " : "") + "vi Masajes CDMX y quiero contratar " + k + ".");
    a.target = "_blank"; a.rel = "noopener";
    a.append(el("span", "ad-t", t), el("span", "ad-go", "›"));
    box.append(a);
  });
  return box;
}

/* ---------- Panel de administrador ---------- */
async function renderAdmin() {
  const body = $("#adminBody"); body.replaceChildren();
  if (!me) { const e = el("div", "empty", "Entra con tu cuenta de administrador. "); const a = el("a", null, "Ir a entrar"); a.href = "#cuenta"; e.append(a); body.append(e); return; }
  if (!admin) { body.append(el("div", "empty", "Esta sección es solo para administradores.")); return; }
  let all; try { all = await be.adminList(); } catch (e) { body.append(el("p", "msg", errMsg(e))); return; }
  all.sort((a, b) => tsMs(b.updatedAt) - tsMs(a.updatedAt));
  const cnt = s => all.filter(p => p.status === s).length;
  const chips = el("div", "chips");
  [["pendiente", "Pendientes"], ["aprobado", "Aprobados"], ["rechazado", "Rechazados"], ["bloqueado", "Bloqueados"], ["todos", "Todos"]].forEach(([k, t]) => {
    const c = el("button", "chip", t + " (" + (k === "todos" ? all.length : cnt(k)) + ")"); c.type = "button";
    c.setAttribute("aria-pressed", String(adminFilter === k));
    c.addEventListener("click", () => { adminFilter = k; renderAdmin(); });
    chips.append(c);
  });
  body.append(chips);
  const list = all.filter(p => adminFilter === "todos" || p.status === adminFilter);
  if (!list.length) body.append(el("div", "empty", "No hay perfiles en esta lista."));
  list.forEach(p => body.append(adminCard(p)));
}

function adminCard(p) {
  const c = el("article", "profile");
  const head = el("div", "p-head");
  const av = el("div", "avatar");
  if (p.foto) { const im = el("img"); im.src = p.foto; im.alt = ""; av.append(im); } else av.textContent = (p.nombre || "?").charAt(0).toUpperCase();
  const info = el("div");
  info.append(el("p", "a-name", p.nombre || "(sin nombre)"), el("p", "p-meta", (p.email || "") + (p.edad ? " · " + p.edad + " años" : "")), el("p", "p-meta", "WhatsApp " + showWa(p.whatsapp) + " · " + [p.colonia, p.zona].filter(Boolean).join(" · ")));
  head.append(av, info); c.append(head);
  c.append(el("span", "pill " + p.status, p.status + (p.destacado ? " · destacado" : "")));
  if (p.fotoCuerpo) { const full = el("div", "full small"); const im = el("img"); im.src = p.fotoCuerpo; im.alt = ""; full.append(im); c.append(full); }
  serviciosDe(p).forEach(([n, d]) => c.append(el("p", "p-meta", "Servicio: " + n + (d ? " — " + d : ""))));
  c.append(el("p", "p-meta", "Domicilio: " + (p.domicilio ? "Sí" : "No") + " · Clásico: " + (p.precioClasico ? peso(p.precioClasico) : "—") + " · Mínimo: " + (p.precioMinimo ? peso(p.precioMinimo) : "—")));
  if (typeof p.masUbicaciones === "boolean") c.append(el("p", "p-meta", "Más ubicaciones en CDMX: " + (p.masUbicaciones ? "Sí" : "No")));
  if (p.web) c.append(el("p", "p-meta", "Web: " + p.web));
  if (p.menuDigital) c.append(el("p", "p-meta", "Menú digital: " + p.menuDigital));
  const acts = el("div", "acts");
  const act = (txt, cls, fn) => { const b = el("button", cls || "", txt); b.type = "button"; b.addEventListener("click", async () => { b.disabled = true; try { await fn(); await renderAdmin(); } catch (e) { alert(errMsg(e)); b.disabled = false; } }); acts.append(b); };
  if (p.status !== "aprobado") act("Aprobar", "ok", () => be.adminSetStatus(p.uid, "aprobado"));
  if (p.status !== "rechazado") act("Rechazar", "bad", () => be.adminSetStatus(p.uid, "rechazado"));
  if (p.status !== "bloqueado") act("Bloquear", "bad", () => be.adminSetStatus(p.uid, "bloqueado"));
  else act("Desbloquear", "ok", () => be.adminSetStatus(p.uid, "pendiente"));
  act(p.destacado ? "Quitar destacado" : "Destacar", "", () => be.adminSetFeatured(p.uid, !p.destacado));
  const ed = el("button", "", "Editar"); ed.type = "button";
  const holder = el("div"); holder.hidden = true;
  ed.addEventListener("click", () => {
    if (!holder.hidden) { holder.hidden = true; holder.replaceChildren(); return; }
    holder.hidden = false; holder.append(profileForm(p.uid, p, { admin: true, onSaved: renderAdmin }));
  });
  acts.append(ed);
  act("Eliminar", "bad", async () => { if (!confirm("¿Eliminar este perfil de forma permanente?")) throw { message: "Cancelado" }; await be.adminDelete(p.uid); });
  c.append(acts, holder);
  return c;
}

/* ---------- Navegación ---------- */
function show(name) {
  $$(".view").forEach(v => v.classList.toggle("on", v.id === "v-" + name));
  window.scrollTo(0, 0);
}
async function route() {
  let name = location.hash.replace("#", "").split("?")[0] || "hub";
  if (name === "unete") name = "cuenta";
  if (!["hub", "catalogo", "cuenta", "admin"].includes(name)) name = "hub";
  show(name);
  if (name === "catalogo") await loadCatalog();
  if (name === "cuenta" || name === "admin") { await authReady; if (name === "cuenta") await renderCuenta(); else await renderAdmin(); }
}
document.addEventListener("click", e => {
  const t = e.target.closest("[data-go]"); if (!t) return;
  const g = t.dataset.go;
  if (g === "hub") { if (location.hash) location.hash = ""; else route(); } else location.hash = g;
});
addEventListener("hashchange", route);

/* ---------- Arranque ---------- */
async function start() {
  if (!LIVE) $("#demoBar").hidden = false;
  try { be = LIVE ? await firebaseBackend() : demoBackend(); }
  catch (e) { console.error(e); be = demoBackend(); $("#demoBar").hidden = false; $("#demoBar").textContent = "No se pudo conectar con Firebase. Revisa firebase-config.js. (Modo demostración)"; }
  be.onAuth(async u => {
    me = u; admin = u ? await be.isAdmin(u.uid) : false;
    authResolve();
    const cur = location.hash.replace("#", "").split("?")[0];
    if (cur === "cuenta" || cur === "unete" || cur === "admin") route();
  });
  applyT3(); route();
}

/* Ticker de frases */
(function () {
  const t = $("#tick"); if (!t || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const L = ["Masaje terapéutico profesional", "Escríbele directo por WhatsApp", "Instala la app, sin tienda", "Bienestar de alto nivel en CDMX"]; let i = 0;
  setInterval(() => { t.classList.add("out"); setTimeout(() => { i = (i + 1) % L.length; t.textContent = L[i]; t.classList.remove("out"); }, 450); }, 3400);
})();
/* Video de la pantalla principal */
(function () {
  if (!SITE.HUB_VIDEO) return;
  const v = document.createElement("video"); v.src = SITE.HUB_VIDEO; v.controls = true; v.playsInline = true; v.preload = "metadata";
  if (SITE.HUB_POSTER) v.poster = SITE.HUB_POSTER; $("#hubVideo").replaceChildren(v);
})();
/* PWA: service worker + botón "Instalar app" */
if ("serviceWorker" in navigator) { addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {})); }
let dip; const ib = $("#install");
addEventListener("beforeinstallprompt", e => { e.preventDefault(); dip = e; ib.style.display = "inline-block"; });
ib.addEventListener("click", async () => { if (!dip) return; dip.prompt(); await dip.userChoice; dip = null; ib.style.display = "none"; });

start();
