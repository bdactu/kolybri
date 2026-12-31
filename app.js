const $ = id => document.getElementById(id);

let apiSession = null;
let currentAccounts = [];
let currentAccount = null;
let currentGrades = null;
let currentHomeworks = null;
let currentTimetable = null;
let pendingUsername = "";

const pages = {
  home: "Accueil",
  grades: "Notes",
  homeworks: "Devoirs",
  timetable: "Emploi du temps",
  messages: "Messagerie",
  settings: "Paramètres"
};

async function api(action, payload = {}) {
  const response = await fetch("/api/ed", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({
      action,
      ...payload,
      session: payload.session || apiSession,
      accountId: payload.accountId || currentAccount?.id
    })
  });

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("Réponse serveur illisible.");
  }

  if (!response.ok || result.ok === false) {
    throw new Error(result.message || "Une erreur est survenue.");
  }

  if (result.session) apiSession = result.session;
  return result;
}

function setStatus(element, message, type = "") {
  element.textContent = message || "";
  element.className = "status-message" + (type ? ` ${type}` : "");
}

function showAuthPanel(name) {
  ["loginPanel", "challengePanel", "accountPanel"].forEach(id => {
    $(id).hidden = id !== name;
  });
  setStatus($("authStatus"), "");
}

function showError(message) {
  setStatus($("authStatus"), message, "error");
}

function decodeBase64(value) {
  try {
    const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return value || "";
  }
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[c]);
}

function formatDate(value) {
  if (!value) return "Date non précisée";
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

function accountName(account) {
  return [account?.prenom, account?.nom].filter(Boolean).join(" ") ||
    account?.identifiant || "Mon compte";
}

function showAccountPicker(accounts) {
  currentAccounts = accounts || [];
  const select = $("accountSelect");
  select.innerHTML = "";

  currentAccounts.forEach((account, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent =
      `${accountName(account)} — ${account.nomEtablissement || "ÉcoleDirecte"}`;
    select.appendChild(option);
  });

  if (!currentAccounts.length) {
    showError("Aucun profil n'a été renvoyé par ÉcoleDirecte.");
    return;
  }

  showAuthPanel("accountPanel");
}

function openApp(account) {
  currentAccount = account;
  const name = accountName(account);
  const initial = name.charAt(0).toUpperCase() || "K";

  $("profileName").textContent = name;
  $("profileClass").textContent =
    account.profile?.classe?.libelle || account.nomEtablissement || "ÉcoleDirecte";
  $("welcomeName").textContent = account.prenom || name;
  $("avatar").textContent = initial;
  $("miniAvatar").textContent = initial;
  $("settingsAccount").textContent =
    `${name} · ${account.nomEtablissement || "ÉcoleDirecte"}`;

  $("authView").hidden = true;
  $("appView").hidden = false;

  $("todayDate").textContent = new Date().toLocaleDateString("fr-FR", {
    weekday: "long", day: "numeric", month: "long"
  });
  $("timetableDate").value = new Date().toISOString().slice(0, 10);

  loadDashboard();
}

$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();

  const username = $("username").value.trim();
  const password = $("password").value;
  pendingUsername = username;

  const button = $("loginForm").querySelector("button");
  button.disabled = true;
  button.textContent = "Connexion…";
  setStatus($("authStatus"), "Connexion à ÉcoleDirecte…");

  try {
    const result = await api("login", { username, password });

    if (result.needsChallenge) {
      $("securityQuestion").textContent = decodeBase64(result.question);
      const select = $("securityAnswer");
      select.innerHTML = '<option value="">Choisissez une réponse</option>';

      (result.propositions || []).forEach(encoded => {
        const option = document.createElement("option");
        option.value = encoded;
        option.textContent = decodeBase64(encoded);
        select.appendChild(option);
      });

      $("challengePassword").value = "";
      showAuthPanel("challengePanel");
      setStatus($("authStatus"), "Vérification supplémentaire demandée.", "success");
    } else {
      showAccountPicker(result.accounts);
      setStatus($("authStatus"), "Connexion réussie. Choisissez votre profil.", "success");
    }
  } catch (error) {
    showError(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Se connecter";
  }
});

$("challengeForm").addEventListener("submit", async event => {
  event.preventDefault();

  const answer = $("securityAnswer").value;
  const password = $("challengePassword").value;

  if (!answer || !password) {
    showError("Complétez la réponse et le mot de passe.");
    return;
  }

  const button = $("challengeForm").querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = "Vérification…";

  try {
    const result = await api("challenge", {
      username: pendingUsername,
      password,
      answer
    });

    showAccountPicker(result.accounts);
    setStatus($("authStatus"), "Vérification réussie. Choisissez votre profil.", "success");
  } catch (error) {
    showError(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Valider la vérification";
  }
});

$("backToLogin").addEventListener("click", () => {
  apiSession = null;
  showAuthPanel("loginPanel");
});

$("accountForm").addEventListener("submit", async event => {
  event.preventDefault();

  const account = currentAccounts[Number($("accountSelect").value)];
  if (!account) return;

  const button = $("accountForm").querySelector("button");
  button.disabled = true;
  button.textContent = "Ouverture…";

  try {
    await api("select", { accountId: account.id });
    openApp(account);
  } catch (error) {
    showError(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Ouvrir mon espace";
  }
});

function showPage(name) {
  if (!pages[name]) return;

  document.querySelectorAll(".page").forEach(page => {
    page.classList.toggle("active", page.id === `page-${name}`);
  });

  document.querySelectorAll("[data-page]").forEach(button => {
    button.classList.toggle("active", button.dataset.page === name);
  });

  $("pageName").textContent = pages[name];
  document.title = `${pages[name]} — Kolybri Web`;
  closeMenu();

  if (name === "grades" && !currentGrades) loadGrades();
  if (name === "homeworks" && !currentHomeworks) loadHomeworks();
  if (name === "timetable" && !currentTimetable) loadTimetable();
}

document.querySelectorAll("[data-page]").forEach(button => {
  button.addEventListener("click", () => showPage(button.dataset.page));
});

document.querySelectorAll("[data-goto]").forEach(button => {
  button.addEventListener("click", () => showPage(button.dataset.goto));
});

function responseData(result) {
  return result?.data ?? {};
}

async function loadDashboard() {
  await Promise.allSettled([loadGrades(), loadHomeworks(), loadTimetable()]);
  updateDashboard();
}

async function loadGrades() {
  $("gradesTable").innerHTML = '<tr><td colspan="4">Chargement…</td></tr>';

  try {
    const result = await api("grades");
    currentGrades = responseData(result);
    renderGrades();
    updateDashboard();
  } catch (error) {
    $("gradesTable").innerHTML =
      `<tr><td colspan="4">${escapeHTML(error.message)}</td></tr>`;
    $("homeGradeList").textContent = error.message;
  }
}

function renderGrades() {
  const data = currentGrades || {};
  const periods = data.periodes || [];
  const select = $("periodSelect");
  const previous = select.value;

  select.innerHTML = "";
  periods.forEach(period => {
    const option = document.createElement("option");
    option.value = period.idPeriode || period.codePeriode;
    option.textContent = period.periode || option.value;
    select.appendChild(option);
  });

  if (previous && [...select.options].some(o => o.value === previous)) {
    select.value = previous;
  }

  const selected = periods.find(p =>
    (p.idPeriode || p.codePeriode) === select.value
  ) || periods[0];

  const average = selected?.ensembleMatieres?.moyenneGenerale;
  $("generalAverage").textContent = average ? `${average}/20` : "—";
  $("averageCircle").textContent = average
    ? `${Math.round(Number(String(average).replace(",", ".")) * 5)}%`
    : "—";
  $("averageCaption").textContent = selected?.periode || "Moyenne non communiquée";

  const notes = (data.notes || []).filter(note =>
    !selected || note.codePeriode === (selected.codePeriode || selected.idPeriode)
  );

  $("gradesTable").innerHTML = notes.length ? notes.map(note => `
    <tr>
      <td>${escapeHTML(note.libelleMatiere || note.codeMatiere || "Matière")}</td>
      <td>${escapeHTML(note.devoir || note.typeDevoir || "Évaluation")}</td>
      <td>${escapeHTML(formatDate(note.date))}</td>
      <td class="mark">${escapeHTML(note.valeur ?? "—")}/${escapeHTML(note.noteSur ?? "20")}</td>
    </tr>
  `).join("") : '<tr><td colspan="4">Aucune note disponible.</td></tr>';

  const subjects = selected?.ensembleMatieres?.disciplines || [];
  $("homeGradeList").innerHTML = subjects.length ? subjects.slice(0, 5).map(item => `
    <div class="data-row">
      <span class="data-dot"></span>
      <div><b>${escapeHTML(item.discipline)}</b><small>Moyenne de la matière</small></div>
      <span class="data-value">${escapeHTML(item.moyenne ?? "—")}</span>
    </div>
  `).join("") : "Aucune moyenne par matière disponible.";
}

$("periodSelect").addEventListener("change", renderGrades);
$("refreshGrades").addEventListener("click", loadGrades);

function flattenHomeworks(data) {
  if (Array.isArray(data)) return data;
  const list = [];
  Object.entries(data || {}).forEach(([date, items]) => {
    if (Array.isArray(items)) {
      items.forEach(item => list.push({ ...item, dateDevoir: date }));
    }
  });
  return list;
}

async function loadHomeworks() {
  $("homeworkList").textContent = "Chargement…";

  try {
    const result = await api("homeworks");
    currentHomeworks = responseData(result);
    renderHomeworks();
    updateDashboard();
  } catch (error) {
    $("homeworkList").textContent = error.message;
    $("homeHomeworkList").textContent = error.message;
  }
}

function renderHomeworks() {
  const list = flattenHomeworks(currentHomeworks);

  const makeRow = item => `
    <div class="data-row">
      <span class="data-dot"></span>
      <div>
        <b>${escapeHTML(item.matiere || item.codeMatiere || "Devoir")}</b>
        <small>${escapeHTML(formatDate(item.dateDevoir || item.donneLe))}</small>
      </div>
      <span class="data-value">${item.effectue ? "Effectué" : "À faire"}</span>
    </div>`;

  $("homeworkList").innerHTML = list.length
    ? list.map(makeRow).join("")
    : "Aucun devoir communiqué.";
  $("homeHomeworkList").innerHTML = list.length
    ? list.slice(0, 4).map(makeRow).join("")
    : "Aucun devoir communiqué.";
}

$("refreshHomeworks").addEventListener("click", loadHomeworks);

async function loadTimetable() {
  const date = $("timetableDate").value || new Date().toISOString().slice(0, 10);
  $("timetableList").textContent = "Chargement…";

  try {
    const result = await api("timetable", { date });
    currentTimetable = responseData(result);
    renderTimetable();
    updateDashboard();
  } catch (error) {
    $("timetableList").textContent = error.message;
  }
}

function renderTimetable() {
  const items = Array.isArray(currentTimetable) ? currentTimetable : [];
  const sorted = [...items].sort((a, b) =>
    String(a.start_date || "").localeCompare(String(b.start_date || ""))
  );

  $("timetableList").innerHTML = sorted.length ? sorted.map(item => {
    const start = String(item.start_date || "").slice(11, 16);
    const end = String(item.end_date || "").slice(11, 16);

    return `
      <div class="schedule-row">
        <time>${escapeHTML(start || "—")}</time>
        <div class="lesson">
          <b>${escapeHTML(item.matiere || item.text || "Cours")}</b>
          <small>${escapeHTML([
            end ? `Fin ${end}` : "",
            item.salle || "",
            item.prof || ""
          ].filter(Boolean).join(" · "))}</small>
        </div>
      </div>`;
  }).join("") : "Aucun cours communiqué pour cette date.";
}

$("refreshTimetable").addEventListener("click", loadTimetable);

function updateDashboard() {
  const period = currentGrades?.periodes?.[0];
  const average = period?.ensembleMatieres?.moyenneGenerale;
  $("homeAverage").textContent = average ? `${average}/20` : "—";

  const homeworkList = flattenHomeworks(currentHomeworks);
  $("homeworkCount").textContent = currentHomeworks
    ? homeworkList.filter(item => !item.effectue).length
    : "—";

  const courses = Array.isArray(currentTimetable) ? currentTimetable : [];
  $("courseCount").textContent = currentTimetable ? courses.length : "—";
}

$("refreshTimetable").addEventListener("click", loadTimetable);

function toggleTheme() {
  document.body.classList.toggle("dark");
  $("themeButton").textContent =
    document.body.classList.contains("dark") ? "☀" : "☾";
}

$("themeButton").addEventListener("click", toggleTheme);
$("themeButton2").addEventListener("click", toggleTheme);

async function logout() {
  try {
    await api("logout");
  } catch {
    // La session est de toute façon supprimée de la mémoire ci-dessous.
  }

  apiSession = null;
  currentAccounts = [];
  currentAccount = null;
  currentGrades = null;
  currentHomeworks = null;
  currentTimetable = null;
  pendingUsername = "";

  $("appView").hidden = true;
  $("authView").hidden = false;
  $("password").value = "";
  $("challengePassword").value = "";
  $("username").value = "";
  showAuthPanel("loginPanel");
  setStatus($("authStatus"), "Vous êtes déconnecté.", "success");
}

$("logoutButton").addEventListener("click", logout);
$("settingsLogout").addEventListener("click", logout);

const sidebar = $("sidebar");
const overlay = $("overlay");

function openMenu() {
  sidebar.classList.add("open");
  overlay.classList.add("show");
}
function closeMenu() {
  sidebar.classList.remove("open");
  overlay.classList.remove("show");
}

$("menuButton").addEventListener("click", openMenu);
overlay.addEventListener("click", closeMenu);
document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeMenu();
});
