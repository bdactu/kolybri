
const $ = id => document.getElementById(id);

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

/* =========================================
   COMMUNICATION AVEC LE SERVEUR
========================================= */

async function api(action, payload = {}) {
  let response;

  try {
    response = await fetch("/api/ed", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify({
        action,
        ...payload
      }),
      signal: AbortSignal.timeout(30000)
    });
  } catch (error) {
    if (
      error.name === "TimeoutError" ||
      error.name === "AbortError"
    ) {
      throw new Error(
        "La connexion prend trop de temps. Réessaie."
      );
    }

    throw new Error(
      "Impossible de joindre le serveur Kolybri. Vérifie ta connexion Internet."
    );
  }

  let result;

  try {
    result = await response.json();
  } catch {
    throw new Error(
      "Le serveur Kolybri a renvoyé une réponse illisible."
    );
  }

  if (!response.ok || result.ok === false) {
    throw new Error(
      result.message ||
      `Erreur du serveur (${response.status}).`
    );
  }

  return result;
}

/* =========================================
   OUTILS D'AFFICHAGE
========================================= */

function setStatus(element, message, type = "") {
  if (!element) return;

  element.textContent = message || "";
  element.className =
    "status-message" + (type ? ` ${type}` : "");
}

function showAuthPanel(name) {
  [
    "loginPanel",
    "challengePanel",
    "accountPanel"
  ].forEach(id => {
    const panel = $(id);
    if (panel) panel.hidden = id !== name;
  });

  setStatus($("authStatus"), "");
}

function showError(message) {
  setStatus($("authStatus"), message, "error");
}

function decodeBase64(value) {
  try {
    const bytes = Uint8Array.from(
      atob(value),
      character => character.charCodeAt(0)
    );

    return new TextDecoder().decode(bytes);
  } catch {
    return value || "";
  }
}

function escapeHTML(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    character => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[character]
  );
}

function formatDate(value) {
  if (!value) return "Date non précisée";

  const date = new Date(
    `${String(value).slice(0, 10)}T12:00:00`
  );

  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleDateString("fr-FR", {
        day: "numeric",
        month: "long",
        year: "numeric"
      });
}

function accountName(account) {
  return [
    account?.prenom,
    account?.nom
  ].filter(Boolean).join(" ") ||
    account?.identifiant ||
    "Mon compte";
}

function responseData(result) {
  return result?.data ?? {};
}

/* =========================================
   SÉLECTION DU PROFIL
========================================= */

function showAccountPicker(accounts) {
  currentAccounts = Array.isArray(accounts)
    ? accounts
    : [];

  const select = $("accountSelect");
  select.innerHTML = "";

  currentAccounts.forEach((account, index) => {
    const option = document.createElement("option");

    option.value = String(index);
    option.textContent =
      `${accountName(account)} — ${
        account.nomEtablissement || "ÉcoleDirecte"
      }`;

    select.appendChild(option);
  });

  if (!currentAccounts.length) {
    showError(
      "Aucun profil n'a été renvoyé par ÉcoleDirecte."
    );
    return;
  }

  showAuthPanel("accountPanel");
}

/* =========================================
   OUVERTURE DE L'APPLICATION
========================================= */

function openApp(account) {
  currentAccount = account;

  const name = accountName(account);
  const initial =
    name.charAt(0).toUpperCase() || "K";

  $("profileName").textContent = name;

  $("profileClass").textContent =
    account.profile?.classe?.libelle ||
    account.nomEtablissement ||
    "ÉcoleDirecte";

  $("welcomeName").textContent =
    account.prenom || name;

  $("avatar").textContent = initial;
  $("miniAvatar").textContent = initial;

  $("settingsAccount").textContent =
    `${name} · ${
      account.nomEtablissement || "ÉcoleDirecte"
    }`;

  $("authView").hidden = true;
  $("appView").hidden = false;

  $("todayDate").textContent =
    new Date().toLocaleDateString("fr-FR", {
      weekday: "long",
      day: "numeric",
      month: "long"
    });

  $("timetableDate").value =
    new Date().toISOString().slice(0, 10);

  loadDashboard();
}

/* =========================================
   CONNEXION
========================================= */

$("loginForm").addEventListener(
  "submit",
  async event => {
    event.preventDefault();

    const username = $("username").value.trim();
    const password = $("password").value;

    if (!username || !password) {
      showError(
        "Saisis ton identifiant et ton mot de passe."
      );
      return;
    }

    pendingUsername = username;

    const button = $("loginForm").querySelector(
      'button[type="submit"]'
    );

    button.disabled = true;
    button.textContent = "Connexion…";

    setStatus(
      $("authStatus"),
      "Connexion à ÉcoleDirecte…"
    );

    try {
      const result = await api("login", {
        username,
        password
      });

      $("password").value = "";

      if (result.needsChallenge) {
        $("securityQuestion").textContent =
          decodeBase64(result.question);

        const select = $("securityAnswer");

        select.innerHTML =
          '<option value="">Choisissez une réponse</option>';

        (result.propositions || []).forEach(
          encoded => {
            const option =
              document.createElement("option");

            option.value = encoded;
            option.textContent =
              decodeBase64(encoded);

            select.appendChild(option);
          }
        );

        $("challengePassword").value = "";

        showAuthPanel("challengePanel");

        setStatus(
          $("authStatus"),
          "Vérification supplémentaire demandée.",
          "success"
        );
      } else {
        showAccountPicker(result.accounts);

        setStatus(
          $("authStatus"),
          "Connexion réussie. Choisis ton profil.",
          "success"
        );
      }
    } catch (error) {
      showError(error.message);
    } finally {
      button.disabled = false;
      button.textContent = "Se connecter";
    }
  }
);

/* =========================================
   VÉRIFICATION DE SÉCURITÉ
========================================= */

$("challengeForm").addEventListener(
  "submit",
  async event => {
    event.preventDefault();

    const answer = $("securityAnswer").value;
    const password = $("challengePassword").value;

    if (!answer || !password) {
      showError(
        "Complète la réponse et le mot de passe."
      );
      return;
    }

    const button =
      $("challengeForm").querySelector(
        'button[type="submit"]'
      );

    button.disabled = true;
    button.textContent = "Vérification…";

    try {
      const result = await api("challenge", {
        username: pendingUsername,
        password,
        answer
      });

      $("challengePassword").value = "";

      showAccountPicker(result.accounts);

      setStatus(
        $("authStatus"),
        "Vérification réussie. Choisis ton profil.",
        "success"
      );
    } catch (error) {
      showError(error.message);
    } finally {
      button.disabled = false;
      button.textContent =
        "Valider la vérification";
    }
  }
);

/* =========================================
   RETOUR À LA CONNEXION
========================================= */

$("backToLogin").addEventListener(
  "click",
  async () => {
    try {
      await api("logout");
    } catch {
      // La session sera réinitialisée au prochain login.
    }

    pendingUsername = "";
    $("challengePassword").value = "";
    $("securityAnswer").value = "";

    showAuthPanel("loginPanel");
  }
);

/* =========================================
   SÉLECTION DU COMPTE
========================================= */

$("accountForm").addEventListener(
  "submit",
  async event => {
    event.preventDefault();

    const index = Number(
      $("accountSelect").value
    );

    const account = currentAccounts[index];

    if (!account) {
      showError(
        "Sélectionne un profil valide."
      );
      return;
    }

    const button =
      $("accountForm").querySelector("button");

    button.disabled = true;
    button.textContent = "Ouverture…";

    try {
      await api("select", {
        accountId: account.id
      });

      openApp(account);
    } catch (error) {
      showError(error.message);
    } finally {
      button.disabled = false;
      button.textContent = "Ouvrir mon espace";
    }
  }
);

/* =========================================
   NAVIGATION
========================================= */

function showPage(name) {
  if (!pages[name]) return;

  document.querySelectorAll(".page").forEach(
    page => {
      page.classList.toggle(
        "active",
        page.id === `page-${name}`
      );
    }
  );

  document.querySelectorAll("[data-page]").forEach(
    button => {
      button.classList.toggle(
        "active",
        button.dataset.page === name
      );
    }
  );

  $("pageName").textContent = pages[name];

  document.title =
    `${pages[name]} — Kolybri Web`;

  closeMenu();

  if (name === "grades" && !currentGrades) {
    loadGrades();
  }

  if (name === "homeworks" && !currentHomeworks) {
    loadHomeworks();
  }

  if (name === "timetable" && !currentTimetable) {
    loadTimetable();
  }
}

document.querySelectorAll("[data-page]").forEach(
  button => {
    button.addEventListener("click", () => {
      showPage(button.dataset.page);
    });
  }
);

document.querySelectorAll("[data-goto]").forEach(
  button => {
    button.addEventListener("click", () => {
      showPage(button.dataset.goto);
    });
  }
);

/* =========================================
   TABLEAU DE BORD
========================================= */

async function loadDashboard() {
  await Promise.all([
    loadGrades(),
    loadHomeworks(),
    loadTimetable()
  ]);

  updateDashboard();
}

/* =========================================
   NOTES
========================================= */

async function loadGrades() {
  $("gradesTable").innerHTML =
    '<tr><td colspan="4">Chargement…</td></tr>';

  try {
    const result = await api("grades");

    currentGrades = responseData(result);

    renderGrades();
    updateDashboard();
  } catch (error) {
    $("gradesTable").innerHTML =
      `<tr><td colspan="4">${
        escapeHTML(error.message)
      }</td></tr>`;

    $("homeGradeList").textContent =
      error.message;
  }
}

function renderGrades() {
  const data = currentGrades || {};
  const periods = data.periodes || [];

  const select = $("periodSelect");
  const previous = select.value;

  select.innerHTML = "";

  periods.forEach(period => {
    const option =
      document.createElement("option");

    option.value =
      period.idPeriode || period.codePeriode;

    option.textContent =
      period.periode || option.value;

    select.appendChild(option);
  });

  if (
    previous &&
    [...select.options].some(
      option => option.value === previous
    )
  ) {
    select.value = previous;
  }

  const selected = periods.find(
    period =>
      String(
        period.idPeriode || period.codePeriode
      ) === select.value
  ) || periods[0];

  const average =
    selected?.ensembleMatieres?.moyenneGenerale;

  $("generalAverage").textContent =
    average !== undefined &&
    average !== null &&
    average !== ""
      ? `${average}/20`
      : "—";

  $("averageCircle").textContent =
    average !== undefined &&
    average !== null &&
    average !== ""
      ? `${Math.round(
          Number(
            String(average).replace(",", ".")
          ) * 5
        )}%`
      : "—";

  $("averageCaption").textContent =
    selected?.periode ||
    "Moyenne non communiquée";

  const selectedCode =
    selected?.codePeriode ||
    selected?.idPeriode;

  const notes = (data.notes || []).filter(
    note =>
      !selected ||
      String(note.codePeriode) ===
        String(selectedCode)
  );

  $("gradesTable").innerHTML = notes.length
    ? notes.map(note => `
        <tr>
          <td>${escapeHTML(
            note.libelleMatiere ||
            note.codeMatiere ||
            "Matière"
          )}</td>

          <td>${escapeHTML(
            note.devoir ||
            note.typeDevoir ||
            "Évaluation"
          )}</td>

          <td>${escapeHTML(
            formatDate(note.date)
          )}</td>

          <td class="mark">
            ${escapeHTML(note.valeur ?? "—")}/${
              escapeHTML(note.noteSur ?? "20")
            }
          </td>
        </tr>
      `).join("")
    : '<tr><td colspan="4">Aucune note disponible.</td></tr>';

  const subjects =
    selected?.ensembleMatieres?.disciplines || [];

  $("homeGradeList").innerHTML = subjects.length
    ? subjects.slice(0, 5).map(item => `
        <div class="data-row">
          <span class="data-dot"></span>
          <div>
            <b>${escapeHTML(item.discipline)}</b>
            <small>Moyenne de la matière</small>
          </div>
          <span class="data-value">
            ${escapeHTML(item.moyenne ?? "—")}
          </span>
        </div>
      `).join("")
    : "Aucune moyenne par matière disponible.";
}

$("periodSelect").addEventListener(
  "change",
  renderGrades
);

$("refreshGrades").addEventListener(
  "click",
  loadGrades
);

/* =========================================
   DEVOIRS
========================================= */

function flattenHomeworks(data) {
  if (Array.isArray(data)) return data;

  const list = [];

  Object.entries(data || {}).forEach(
    ([date, items]) => {
      if (Array.isArray(items)) {
        items.forEach(item => {
          list.push({
            ...item,
            dateDevoir: date
          });
        });
      }
    }
  );

  return list;
}

async function loadHomeworks() {
  $("homeworkList").textContent =
    "Chargement…";

  try {
    const result = await api("homeworks");

    currentHomeworks = responseData(result);

    renderHomeworks();
    updateDashboard();
  } catch (error) {
    $("homeworkList").textContent =
      error.message;

    $("homeHomeworkList").textContent =
      error.message;
  }
}

function renderHomeworks() {
  const list = flattenHomeworks(
    currentHomeworks
  );

  const makeRow = item => `
    <div class="data-row">
      <span class="data-dot"></span>

      <div>
        <b>${escapeHTML(
          item.matiere ||
          item.codeMatiere ||
          "Devoir"
        )}</b>

        <small>${escapeHTML(
          formatDate(
            item.dateDevoir || item.donneLe
          )
        )}</small>
      </div>

      <span class="data-value">
        ${item.effectue ? "Effectué" : "À faire"}
      </span>
    </div>
  `;

  $("homeworkList").innerHTML = list.length
    ? list.map(makeRow).join("")
    : "Aucun devoir communiqué.";

  $("homeHomeworkList").innerHTML = list.length
    ? list.slice(0, 4).map(makeRow).join("")
    : "Aucun devoir communiqué.";
}

$("refreshHomeworks").addEventListener(
  "click",
  loadHomeworks
);

/* =========================================
   EMPLOI DU TEMPS
========================================= */

async function loadTimetable() {
  const date =
    $("timetableDate").value ||
    new Date().toISOString().slice(0, 10);

  $("timetableList").textContent =
    "Chargement…";

  try {
    const result = await api("timetable", {
      date
    });

    currentTimetable = responseData(result);

    renderTimetable();
    updateDashboard();
  } catch (error) {
    $("timetableList").textContent =
      error.message;
  }
}

function renderTimetable() {
  const items = Array.isArray(currentTimetable)
    ? currentTimetable
    : [];

  const sorted = [...items].sort(
    (a, b) =>
      String(a.start_date || "").localeCompare(
        String(b.start_date || "")
      )
  );

  $("timetableList").innerHTML = sorted.length
    ? sorted.map(item => {
        const start = String(
          item.start_date || ""
        ).slice(11, 16);

        const end = String(
          item.end_date || ""
        ).slice(11, 16);

        return `
          <div class="schedule-row">
            <time>${escapeHTML(start || "—")}</time>

            <div class="lesson">
              <b>${escapeHTML(
                item.matiere ||
                item.text ||
                "Cours"
              )}</b>

              <small>${escapeHTML([
                end ? `Fin ${end}` : "",
                item.salle || "",
                item.prof || ""
              ].filter(Boolean).join(" · "))}</small>
            </div>
          </div>
        `;
      }).join("")
    : "Aucun cours communiqué pour cette date.";
}

$("refreshTimetable").addEventListener(
  "click",
  loadTimetable
);

/* =========================================
   ACTUALISATION DU TABLEAU DE BORD
========================================= */

function updateDashboard() {
  const period =
    currentGrades?.periodes?.[0];

  const average =
    period?.ensembleMatieres?.moyenneGenerale;

  $("homeAverage").textContent =
    average !== undefined &&
    average !== null &&
    average !== ""
      ? `${average}/20`
      : "—";

  const homeworkList = flattenHomeworks(
    currentHomeworks
  );

  $("homeworkCount").textContent =
    currentHomeworks
      ? homeworkList.filter(
          item => !item.effectue
        ).length
      : "—";

  const courses = Array.isArray(currentTimetable)
    ? currentTimetable
    : [];

  $("courseCount").textContent =
    currentTimetable
      ? courses.length
      : "—";
}

/* =========================================
   THÈME
========================================= */

function toggleTheme() {
  document.body.classList.toggle("dark");

  const symbol =
    document.body.classList.contains("dark")
      ? "☀"
      : "☾";

  $("themeButton").textContent = symbol;
  $("themeButton2").textContent = symbol;
}

$("themeButton").addEventListener(
  "click",
  toggleTheme
);

$("themeButton2").addEventListener(
  "click",
  toggleTheme
);

/* =========================================
   DÉCONNEXION
========================================= */

async function logout() {
  try {
    await api("logout");
  } catch {
    // Réinitialisation locale même si le serveur est indisponible.
  }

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
  $("securityAnswer").value = "";

  showAuthPanel("loginPanel");

  setStatus(
    $("authStatus"),
    "Vous êtes déconnecté.",
    "success"
  );
}

$("logoutButton").addEventListener(
  "click",
  logout
);

$("settingsLogout").addEventListener(
  "click",
  logout
);

/* =========================================
   MENU LATÉRAL
========================================= */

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

$("menuButton").addEventListener(
  "click",
  openMenu
);

overlay.addEventListener(
  "click",
  closeMenu
);

document.addEventListener(
  "keydown",
  event => {
    if (event.key === "Escape") {
      closeMenu();
    }
  }
);
