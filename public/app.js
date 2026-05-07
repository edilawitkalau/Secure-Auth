const state = {
  token: "",
  user: null,
  sessions: [],
  logs: []
};

const el = id => document.getElementById(id);
const authView = el("authView");
const appView = el("appView");
const toast = el("toast");

function notify(message) {
  toast.textContent = message;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2200);
}

function formatTime(value) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(new Date(value));
}

function addTrace(method, endpoint, status, payload) {
  console.info(`[SecureAuth API] ${method} ${endpoint} -> ${status}`, payload);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

async function api(endpoint, options = {}) {
  const method = options.method || "GET";
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (state.token && options.auth !== false) headers["X-Session-Token"] = state.token;
  const response = await fetch(endpoint, { ...options, headers });
  const data = await response.json();
  addTrace(method, endpoint, response.status, data);
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

function showAuthenticated(isAuthenticated) {
  document.body.classList.toggle("auth-mode", !isAuthenticated);
  authView.classList.toggle("hidden", isAuthenticated);
  appView.classList.toggle("hidden", !isAuthenticated);
  document.querySelector(".logout").classList.toggle("hidden", !isAuthenticated);
  document.querySelectorAll(".nav-item[data-view]").forEach(button => {
    button.classList.toggle("active", button.dataset.view === "dashboard");
  });
}

function updateIdentity(user) {
  state.user = user;
  const initial = user.fullName?.charAt(0).toUpperCase() || "U";
  el("avatar").textContent = initial;
  el("profileIcon").textContent = initial;
  el("profileName").textContent = user.fullName;
  el("profileEmail").textContent = user.email;
  el("profileFullName").value = user.fullName;
  el("profileEmailInput").value = user.email;
  el("profilePhone").value = user.phone || "";
  el("twoFactorToggle").checked = user.twoFactor;
  el("securityScore").textContent = user.securityScore >= 90 ? "Excellent" : "Good";
}

function renderSessions() {
  const active = state.sessions.filter(session => session.active);
  el("activeSessionCount").textContent = active.length;
  el("sessionsTable").innerHTML = state.sessions.map(session => `
    <tr>
      <td>${escapeHtml(session.device)}</td>
      <td>${escapeHtml(session.location)}</td>
      <td>${formatTime(session.lastActive)}</td>
      <td><span class="badge ${session.active ? "success" : "failed"}">${session.active ? "Active" : "Closed"}</span></td>
    </tr>
  `).join("");
}

function renderLogs() {
  const query = el("searchInput").value.trim().toLowerCase();
  const visible = state.logs.filter(logItem => !query || Object.values(logItem).join(" ").toLowerCase().includes(query));
  el("auditTable").innerHTML = visible.map(logItem => `
    <tr>
      <td>${formatTime(logItem.timestamp)}</td>
      <td>${escapeHtml(logItem.eventType)}</td>
      <td>${escapeHtml(logItem.userId)}</td>
      <td>${escapeHtml(logItem.ip)}</td>
      <td><span class="badge ${logItem.status === "Success" ? "success" : "failed"}">${logItem.status}</span></td>
      <td>${escapeHtml(logItem.message)}</td>
    </tr>
  `).join("");

  el("recentActivity").innerHTML = state.logs.slice(0, 5).map(logItem => `
    <div class="activity-row">
      <strong>${escapeHtml(logItem.message)}</strong>
      <span>${formatTime(logItem.timestamp)}</span>
    </div>
  `).join("");

  const login = state.logs.find(logItem => logItem.eventType === "login" && logItem.status === "Success");
  if (login) el("lastLogin").textContent = formatTime(login.timestamp);
}

async function loadMe() {
  const data = await api("/api/me");
  updateIdentity(data.user);
  state.sessions = data.sessions;
  renderSessions();
}

async function loadAudit() {
  const data = await api("/api/audit-logs");
  state.logs = data.logs;
  renderLogs();
}

async function refreshAll() {
  await loadMe();
  await loadAudit();
}

function switchView(name) {
  if (!state.token) {
    showAuthenticated(false);
    notify("Please login first");
    return;
  }

  authView.classList.add("hidden");
  appView.classList.remove("hidden");
  document.querySelectorAll(".nav-item[data-view]").forEach(button => {
    button.classList.toggle("active", button.dataset.view === name);
  });
  document.querySelectorAll(".view").forEach(view => view.classList.remove("active-view"));
  el(`${name}View`).classList.add("active-view");
}

async function boot() {
  try {
    await api("/api/health", { auth: false });
    el("apiStatus").textContent = "API online";
    el("apiStatus").classList.add("online");
  } catch {
    el("apiStatus").textContent = "API offline";
  }

  localStorage.removeItem("secureauth_token");
  showAuthenticated(false);
}

el("loginForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  try {
    const data = await api("/api/login", {
      method: "POST",
      auth: false,
      body: JSON.stringify(Object.fromEntries(form))
    });
    state.token = data.token;
    showAuthenticated(true);
    switchView("dashboard");
    updateIdentity(data.user);
    state.sessions = [data.session];
    renderSessions();
    await loadAudit();
    notify("Logged in through Auth API");
  } catch (error) {
    notify(error.message);
  }
});

el("registerForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const values = Object.fromEntries(form);
  values.twoFactor = form.get("twoFactor") === "on";
  try {
    const data = await api("/api/register", {
      method: "POST",
      auth: false,
      body: JSON.stringify(values)
    });
    notify(`Created ${data.user.email}. Login with the new account.`);
    el("loginTab").click();
    el("loginForm").identifier.value = data.user.username;
  } catch (error) {
    notify(error.message);
  }
});

el("profileForm").addEventListener("submit", async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const values = Object.fromEntries(form);
  values.twoFactor = el("twoFactorToggle").checked;
  try {
    const data = await api("/api/profile", {
      method: "PUT",
      body: JSON.stringify(values)
    });
    updateIdentity(data.user);
    await loadAudit();
    notify("Profile saved to JSON storage");
  } catch (error) {
    notify(error.message);
  }
});

el("twoFactorToggle").addEventListener("change", () => {
  el("profileForm").requestSubmit();
});

el("logoutBtn").addEventListener("click", async () => {
  try {
    await api("/api/logout", { method: "POST" });
  } catch {}
  localStorage.removeItem("secureauth_token");
  state.token = "";
  state.user = null;
  showAuthenticated(false);
  notify("Logged out");
});

el("simulateDeniedBtn").addEventListener("click", async () => {
  const saved = state.token;
  state.token = "";
  try {
    await api("/api/audit-logs");
  } catch (error) {
    notify(error.message);
  } finally {
    state.token = saved;
    if (state.token) loadAudit();
  }
});

el("refreshBtn").addEventListener("click", () => refreshAll().catch(error => notify(error.message)));
el("detailsBtn").addEventListener("click", () => switchView("profile"));
el("sessionReload").addEventListener("click", () => loadMe().catch(error => notify(error.message)));
el("loadAuditBtn").addEventListener("click", () => loadAudit().catch(error => notify(error.message)));
el("searchInput").addEventListener("input", renderLogs);

document.querySelectorAll(".nav-item[data-view], [data-view-jump]").forEach(button => {
  button.addEventListener("click", () => switchView(button.dataset.view || button.dataset.viewJump));
});

el("loginTab").addEventListener("click", () => {
  el("loginForm").classList.remove("hidden");
  el("registerForm").classList.add("hidden");
});

el("registerTab").addEventListener("click", () => {
  el("registerForm").classList.remove("hidden");
  el("loginForm").classList.add("hidden");
});

boot();
