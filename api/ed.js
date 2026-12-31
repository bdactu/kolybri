const API_BASE = "https://api.ecoledirecte.com/v3";
const API_VERSION = "4.104.6";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:159.0) Gecko/20100101 Firefox/159.0";

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}

function getCookieHeaders(headers) {
  if (typeof headers.getSetCookie === "function") {
    return headers.getSetCookie();
  }

  const value = headers.get("set-cookie");
  return value ? [value] : [];
}

function extractCookies(headers) {
  return getCookieHeaders(headers)
    .map(value => value.split(";")[0])
    .filter(Boolean)
    .join("; ");
}

function extractGtk(cookieHeader) {
  const match = cookieHeader.match(/(?:^|;\s*)GTK=([^;]+)/i);
  return match ? match[1] : "";
}

async function postEd(path, data, session = {}, options = {}) {
  const url = `${API_BASE}${path}`;

  const headers = {
    "Accept": "application/json, text/plain, */*",
    "Content-Type": "application/x-www-form-urlencoded",
    "User-Agent": USER_AGENT,
    "Origin": "https://www.ecoledirecte.com",
    "Referer": "https://www.ecoledirecte.com/"
  };

  if (session.token) headers["X-Token"] = session.token;
  if (session.gtk) headers["X-GTK"] = session.gtk;
  if (session.cookieHeader) headers["Cookie"] = session.cookieHeader;

  const body = new URLSearchParams({
    data: JSON.stringify(data ?? {})
  });

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: body.toString()
  });

  const text = await response.text();

  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("ÉcoleDirecte a renvoyé une réponse qui n'est pas du JSON.");
  }

  if (!response.ok) {
    throw new Error(`Erreur HTTP ÉcoleDirecte : ${response.status}`);
  }

  return json;
}

async function getGtk() {
  const response = await fetch(
    `${API_BASE}/login.awp?gtk=1&v=${API_VERSION}`,
    {
      method: "GET",
      headers: {
        "User-Agent": USER_AGENT,
        "Accept": "application/json, text/plain, */*"
      }
    }
  );

  if (!response.ok) {
    throw new Error("Impossible de récupérer le GTK auprès d'ÉcoleDirecte.");
  }

  const cookieHeader = extractCookies(response.headers);
  const gtk = extractGtk(cookieHeader);

  if (!gtk) {
    throw new Error("Le cookie GTK n'a pas été trouvé dans la réponse.");
  }

  return { gtk, cookieHeader };
}

function checkEdResult(result) {
  if (!result || typeof result.code !== "number") {
    throw new Error("Réponse ÉcoleDirecte incomplète.");
  }

  if (result.code !== 200) {
    const messages = {
      250: "ÉcoleDirecte demande une vérification de sécurité.",
      505: "Identifiant ou mot de passe incorrect.",
      517: "La version de l'API n'est pas acceptée.",
      520: "Le jeton de connexion est invalide.",
      521: "La session a expiré.",
      525: "Le jeton de connexion a expiré.",
      535: "Le service ÉcoleDirecte est indisponible pour cet établissement."
    };

    throw new Error(messages[result.code] || result.message || `Erreur ÉcoleDirecte (${result.code}).`);
  }

  return result;
}

async function login(username, password) {
  if (!username || !password) {
    throw new Error("Saisis ton identifiant et ton mot de passe.");
  }

  const gtkData = await getGtk();

  const session = {
    gtk: gtkData.gtk,
    cookieHeader: gtkData.cookieHeader,
    token: ""
  };

  const result = await postEd(
    `/login.awp?verbe=post&v=${API_VERSION}`,
    {
      identifiant: username,
      motdepasse: password,
      isReLogin: false,
      uuid: "",
      sesouvenirdemoi: false
    },
    session
  );

  if (result.code === 250) {
    session.token = result.token || "";

    const qcm = await postEd(
      `/connexion/doubleauth.awp?verbe=get&v=${API_VERSION}`,
      {},
      session
    );

    if (qcm.code !== 200 || !qcm.data) {
      throw new Error(qcm.message || "Impossible de récupérer la question de sécurité.");
    }

    session.pendingToken = qcm.token || session.token;

    return {
      needsChallenge: true,
      question: qcm.data.question || "",
      propositions: qcm.data.propositions || [],
      session
    };
  }

  checkEdResult(result);

  if (!result.token || !result.data?.accounts) {
    throw new Error("La connexion n'a pas renvoyé de session utilisable.");
  }

  session.token = result.token;

  return {
    needsChallenge: false,
    accounts: result.data.accounts,
    session
  };
}

async function validateChallenge(username, password, answer, session) {
  if (!username || !password || !answer) {
    throw new Error("Il manque une information pour la vérification.");
  }

  if (!session?.gtk || !session?.pendingToken) {
    throw new Error("La session de vérification a expiré. Recommence la connexion.");
  }

  const challengeSession = {
    ...session,
    token: session.pendingToken
  };

  const verification = await postEd(
    `/connexion/doubleauth.awp?verbe=post&v=${API_VERSION}`,
    { choix: answer },
    challengeSession
  );

  checkEdResult(verification);

  const cn = verification.data?.cn;
  const cv = verification.data?.cv;

  if (!cn || !cv) {
    throw new Error("La réponse de sécurité n'a pas été validée par ÉcoleDirecte.");
  }

  const finalLogin = await postEd(
    `/login.awp?verbe=post&v=${API_VERSION}`,
    {
      identifiant: username,
      motdepasse: password,
      isReLogin: false,
      uuid: "",
      sesouvenirdemoi: false,
      fa: [{ cn, cv }]
    },
    {
      ...session,
      token: session.pendingToken
    }
  );

  checkEdResult(finalLogin);

  if (!finalLogin.token || !finalLogin.data?.accounts) {
    throw new Error("La connexion après vérification n'a pas abouti.");
  }

  return {
    accounts: finalLogin.data.accounts,
    session: {
      gtk: session.gtk,
      cookieHeader: session.cookieHeader,
      token: finalLogin.token
    }
  };
}

async function getAccountData(action, accountId, session, date) {
  if (!session?.token) {
    throw new Error("Aucune session active. Reconnecte-toi.");
  }

  if (!accountId) {
    throw new Error("Aucun compte ÉcoleDirecte n'a été sélectionné.");
  }

  let path;
  let data = {};

  if (action === "grades") {
    path = `/eleves/${encodeURIComponent(accountId)}/notes.awp?verbe=get&v=${API_VERSION}`;
    data = { anneeScolaire: "" };
  } else if (action === "homeworks") {
    path = `/Eleves/${encodeURIComponent(accountId)}/cahierdetexte.awp?verbe=get&v=${API_VERSION}`;
  } else if (action === "timetable") {
    const selectedDate = /^\d{4}-\d{2}-\d{2}$/.test(date || "")
      ? date
      : new Date().toISOString().slice(0, 10);

    path = `/E/${encodeURIComponent(accountId)}/emploidutemps.awp?verbe=get&v=${API_VERSION}`;
    data = {
      dateDebut: selectedDate,
      dateFin: selectedDate,
      avecTrous: false
    };
  } else {
    throw new Error("Cette fonction n'est pas encore disponible.");
  }

  const result = await postEd(path, data, session);

  checkEdResult(result);

  const updatedSession = {
    ...session,
    token: result.token || session.token
  };

  return {
    data: result.data,
    session: updatedSession
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return send(res, 405, {
      ok: false,
      message: "Méthode non autorisée."
    });
  }

  try {
    const body = req.body || {};
    const action = body.action;

    if (action === "login") {
      const result = await login(body.username, body.password);
      return send(res, 200, { ok: true, ...result });
    }

    if (action === "challenge") {
      const result = await validateChallenge(
        body.username,
        body.password,
        body.answer,
        body.session
      );
      return send(res, 200, { ok: true, ...result });
    }

    if (action === "select") {
      if (!body.session?.token || !body.accountId) {
        throw new Error("Session ou compte manquant.");
      }
      return send(res, 200, { ok: true });
    }

    if (action === "grades" || action === "homeworks" || action === "timetable") {
      const result = await getAccountData(
        action,
        body.accountId,
        body.session,
        body.date
      );

      return send(res, 200, { ok: true, ...result });
    }

    if (action === "logout") {
      return send(res, 200, { ok: true });
    }

    return send(res, 400, {
      ok: false,
      message: "Action inconnue."
    });
  } catch (error) {
    return send(res, 400, {
      ok: false,
      message: error.message || "Erreur serveur."
    });
  }
}
