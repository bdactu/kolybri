const pages = {
  home: "Accueil",
  grades: "Notes",
  homeworks: "Devoirs",
  timetable: "Emploi du temps",
  messages: "Messagerie",
  settings: "Paramètres"
};

const pageButtons = document.querySelectorAll("[data-page]");
const pageName = document.getElementById("pageName");

function showPage(name) {
  if (!pages[name]) return;

  document.querySelectorAll(".page").forEach(page => {
    page.classList.toggle("active", page.id === `page-${name}`);
  });

  pageButtons.forEach(button => {
    button.classList.toggle("active", button.dataset.page === name);
  });

  pageName.textContent = pages[name];
  document.title = `${pages[name]} — Kolybri Web`;

  closeMenu();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

pageButtons.forEach(button => {
  button.addEventListener("click", () => showPage(button.dataset.page));
});

document.querySelectorAll("[data-goto]").forEach(button => {
  button.addEventListener("click", () => showPage(button.dataset.goto));
});

// Thème clair / sombre
function toggleTheme() {
  document.body.classList.toggle("dark");
  const dark = document.body.classList.contains("dark");
  document.getElementById("themeButton").textContent = dark ? "☀" : "☾";
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

document.getElementById("themeButton").addEventListener("click", toggleTheme);
document.getElementById("themeButton2").addEventListener("click", toggleTheme);

// Date du jour
const now = new Date();
const dateOptions = { weekday: "long", day: "numeric", month: "long", year: "numeric" };
document.getElementById("todayDate").textContent =
  now.toLocaleDateString("fr-FR", dateOptions);

document.getElementById("todayLabel").textContent =
  now.toLocaleDateString("fr-FR", { weekday: "long" }).toUpperCase();

// Menu mobile
const sidebar = document.getElementById("sidebar");
const overlay = document.getElementById("overlay");

function openMenu() {
  sidebar.classList.add("open");
  overlay.classList.add("show");
}

function closeMenu() {
  sidebar.classList.remove("open");
  overlay.classList.remove("show");
}

document.getElementById("menuButton").addEventListener("click", openMenu);
overlay.addEventListener("click", closeMenu);

document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeMenu();
});
