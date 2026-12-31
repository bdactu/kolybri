
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes
} from "node:crypto";

const API_BASE = "https://api.ecoledirecte.com/v3";
const API_VERSION = "4.104.6";

const COOKIE_NAME = "kolybri_session";
const COOKIE_MAX_AGE = 60 * 60 * 4;

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:159.0) Gecko/20100101 Firefox/159.0";

/* =========================================
   SESSION KOLYBRI
========================================= */

function encryptionKey() {
  const secret = process.env.KOLYBRI_SESSION_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error("Configuration de session manquante.");
  }

  return createHash("sha256").update(secret).digest();
}

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, private");
  res.end(JSON.stringify(data));
}

function saveSession(res, session) {
  const iv = randomBytes(12);

  const cipher = createCipheriv(
    "aes-256-gcm",
    encryptionKey(),
    iv
  );

  const encrypted = Buffer.concat([
    cipher.update(
      JSON.stringify({
        ...session,
        expiresAt: Date.now() + COOKIE_MAX_AGE * 1000
      }),
      "utf8"
    ),
    cipher.final()
  ]);

  const packed = Buffer.concat([
    iv,
    cipher.getAuthTag(),
    encrypted
  ]).toString("base64url");

  res.setHeader(
    "Set-Cookie",
    `${COOKIE_NAME}=${packed}; Path=/api/ed; HttpOnly; Secure; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}`
  );
}

function clearSession(res) {
  res.setHeader(
    "Set-Cookie",
    `${COOKIE_NAME}=; Path=/api/ed; HttpOnly; Secure; SameSite=Lax; Max-Age=0`
  );
}

function readSession(req) {
  const cookie = (req.headers.cookie || "")
    .split(";")
    .map(x => x.trim())
    .find(x => x.startsWith(`${COOKIE_NAME}=`));

  if (!cookie) return null;

  try {
    const packed = Buffer.from(
      cookie.slice(COOKIE_NAME.length + 1),
      "base64url"
    );

    const decipher = createDecipheriv(
      "aes-256-gcm",
      encryptionKey(),
      packed.subarray(0, 12)
    );

    decipher.setAuthTag(packed.subarray(12, 28));

    const plain = Buffer.concat([
      decipher.update(packed.subarray(28)),
      decipher.final()
    ]).toString("utf8");

    const session = JSON.parse(plain);

    if (!session.expiresAt || session.expiresAt < Date.now()) {
      return null;
    }

    return session;
  } catch {
    return null;
  }
}

/* =========================================
   ÉCOLEDIRECTE : GTK
========================================= */

function getSetCookies(headers) {
  if (typeof headers.getSetCookie === "function") {
    return headers.getSetCookie();
  }

  const value = headers.get("set-cookie");
  return value ? [value] : [];
}

function extractCookie(headers) {
  return getSetCookies(headers)
    .map(value => value.split(";")[0])
    .filter(Boolean)
    .join("; ");
}

function extractGtk(cookieHeader) {
  const match = cookieHeader.match(/(?:^|;\s*)GTK=([^;]+)/i);
  return match ? match[1] : "";
}

async function generateGtk() {
  const response = await fetch(
    `${API_BASE}/login.awp?gtk=1&v=${API_VERSION}`,
    {
      method: "GET",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json, text/plain, */*"
      },
      cache: "no-store",
      signal: AbortSignal.timeout(20000)
    }
  );

  if (!response.ok) {
    throw new Error("Impossible d'initialiser la connexion ÉcoleDirecte.");
  }

  const cookieHeader = extractCookie(response.headers);
  const gtk = extractGtk(cookieHeader);

  if (!gtk) {
    throw new Error("Le cookie GTK n'a pas été reçu.");
  }

  return {
    gtk,
    cookieHeader
  };
}

/* =========================================
   REQUÊTES API
========================================= */

async function postEd(path, data = {}, session = {}, extraHeaders = {}) {
  const headers = {
    Accept: "application/json, text/plain, */*",
    "Content-Type": "application/x-www-form-urlencoded",
    "User-Agent": USER_AGENT,
    Origin: "https://www.ecoledirecte.com",
    Referer: "https://www.ecoledirecte.com/",
    ...extraHeaders
  };

  if (session.gtk) {
    headers["X-GTK"] = session.gtk;
  }

  if (session.cookieHeader) {
    headers.Cookie = session.cookieHeader;
  }

  if (session.token && !headers["X-Token"]) {
    headers["X-Token"] = session.token;
  }

  const body =
    "data=" + encodeURIComponent(JSON.stringify(data));

  const response = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers,
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(25000)
  });

  const text = await response.text();

  let result;

  try {
    result = JSON.parse(text);
  } catch {
    throw new Error("Réponse ÉcoleDirecte illisible.");
  }

  if (!response.ok) {
    throw new Error(`Erreur HTTP ÉcoleDirecte : ${response.status}`);
  }

  return result;
}

function checkResult(result) {
  if (!result || typeof result.code !== "number") {
    throw new Error("Réponse ÉcoleDirecte incomplète.");
  }

  if (result.code !== 200) {
    const messages = {
      250: "Une vérification de sécurité est nécessaire.",
      505: "Identifiant et/ou mot de passe invalide.",
      517: "Version de l'API refusée.",
      520: "Jeton invalide. Une nouvelle connexion est nécessaire.",
      521: "Session expirée.",
      525: "Jeton expiré.",
      535: "Service indisponible pour cet établissement."
    };

    throw new Error(
      messages[result.code] ||
      result.message ||
      `Erreur ÉcoleDirecte (${result.code}).`
    );
  }

  return result;
}

/* =========================================
   CONNEXION
========================================= */

async function login(username, password) {
  if (!username || !password) {
    throw new Error("Identifiant ou mot de passe manquant.");
  }

  const gtkData = await generateGtk();

  const session = {
    gtk: gtkData.gtk,
    cookieHeader: gtkData.cookieHeader,
    token: ""
  };

  const result = await postEd(
    `/login.awp?verbe=post&v=${API_VERSION}`,
    {
      identifiant: username.trim(),
      motdepasse: password,
      isReLogin: false,
      uuid: "",
      fa: []
    },
    session
  );

  if (result.code === 250) {
    if (!result.token) {
      throw new Error("Jeton de vérification absent.");
    }

    session.token = result.token;

    const qcm = await postEd(
      `/connexion/doubleauth.awp?verbe=get&v=${API_VERSION}`,
      {},
      session,
      {
        "2FA-Token": result.token
      }
    );

    checkResult(qcm);

    return {
      needsChallenge: true,
      question: qcm.data?.question || "",
      propositions: qcm.data?.propositions || [],
      session
    };
  }

  checkResult(result);

  if (!result.token || !result.data?.accounts) {
    throw new Error("Aucun profil n'a été renvoyé par ÉcoleDirecte.");
  }

  session.token = result.token;

  return {
    needsChallenge: false,
    accounts: result.data.accounts,
    session
  };
}

/* =========================================
   DOUBLE AUTHENTIFICATION
========================================= */

async function validateChallenge(
  username,
  password,
  answer,
  session
) {
  if (!username || !password || !answer || !session?.token) {
    throw new Error("Vérification incomplète. Recommence la connexion.");
  }

  const verification = await postEd(
    `/connexion/doubleauth.awp?verbe=post&v=${API_VERSION}`,
    {
      choix: answer
    },
    session,
    {
      "2FA-Token": session.token
    }
  );

  checkResult(verification);

  const cn = verification.data?.cn;
  const cv = verification.data?.cv;

  if (!cn || !cv) {
    throw new Error("La réponse de sécurité n'a pas été validée.");
  }

  // Kolybri régénère le GTK avant la connexion finale.
  const gtkData = await generateGtk();

  const finalSession = {
    gtk: gtkData.gtk,
    cookieHeader: gtkData.cookieHeader,
    token: session.token
  };

  const finalLogin = await postEd(
    `/login.awp?verbe=post&v=${API_VERSION}`,
    {
      identifiant: username.trim(),
      motdepasse: password,
      isReLogin: false,
      uuid: "",
      fa: [{ cn, cv }]
    },
    finalSession,
    {
      "2FA-Token": session.token
    }
  );

  checkResult(finalLogin);

  if (!finalLogin.token || !finalLogin.data?.accounts) {
    throw new Error("La connexion après vérification a échoué.");
  }

  return {
    accounts: finalLogin.data.accounts,
    session: {
      ...finalSession,
      token: finalLogin.token
    }
  };
}

/* =========================================
   DONNÉES SCOLAIRES
========================================= */

async function getAccountData(action, accountId, session, date) {
  if (!session?.token || !accountId) {
    throw new Error("Session ou profil ÉcoleDirecte absent.");
  }

  let path;
  let data = {};

  if (action === "grades") {
    path =
      `/eleves/${encodeURIComponent(accountId)}/notes.awp?verbe=get&v=${API_VERSION}`;

    data = { anneeScolaire: "" };
  } else if (action === "homeworks") {
    path =
      `/Eleves/${encodeURIComponent(accountId)}/cahierdetexte.awp?verbe=get&v=${API_VERSION}`;
  } else if (action === "timetable") {
    const selectedDate =
      /^\d{4}-\d{2}-\d{2}$/.test(date || "")
        ? date
        : new Date().toISOString().slice(0, 10);

    path =
      `/E/${encodeURIComponent(accountId)}/emploidutemps.awp?verbe=get&v=${API_VERSION}`;

    data = {
      dateDebut: selectedDate,
      dateFin: selectedDate,
      avecTrous: false
    };
  } else {
    throw new Error("Fonction non disponible.");
  }

  const result = checkResult(
    await postEd(path, data, session)
  );

  return {
    data: result.data,
    session: {
      ...session,
      token: result.token || session.token
    }
  };
}

/* =========================================
   POINT D'ENTRÉE VERCEL
========================================= */

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, {
      ok: false,
      message: "Méthode non autorisée."
    });
  }

  try {
    const body =
      req.body && typeof req.body === "object"
        ? req.body
        : {};

    if (body.action === "logout") {
      clearSession(res);
      return send(res, 200, { ok: true });
    }

    if (body.action === "login") {
      const result = await login(
        body.username,
        body.password
      );

      saveSession(res, {
        ...result.session,
        accountId: null
      });

      return send(res, 200, {
        ok: true,
        needsChallenge: result.needsChallenge,
        question: result.question || "",
        propositions: result.propositions || [],
        accounts: result.accounts || []
      });
    }

    const session = readSession(req);

    if (!session) {
      clearSession(res);
      throw new Error("Session absente ou expirée. Reconnecte-toi.");
    }

    if (body.action === "challenge") {
      const result = await validateChallenge(
        body.username,
        body.password,
        body.answer,
        session
      );

      saveSession(res, {
        ...result.session,
        accountId: null
      });

      return send(res, 200, {
        ok: true,
        accounts: result.accounts
      });
    }

    if (body.action === "select") {
      if (!body.accountId) {
        throw new Error("Aucun profil sélectionné.");
      }

      saveSession(res, {
        ...session,
        accountId: String(body.accountId)
      });

      return send(res, 200, { ok: true });
    }

    if (
      ["grades", "homeworks", "timetable"].includes(body.action)
    ) {
      if (!session.accountId) {
        throw new Error("Sélectionne d'abord ton profil.");
      }

      const result = await getAccountData(
        body.action,
        session.accountId,
        session,
        body.date
      );

      saveSession(res, {
        ...result.session,
        accountId: session.accountId
      });

      return send(res, 200, {
        ok: true,
        data: result.data
      });
    }

    return send(res, 400, {
      ok: false,
      message: "Action inconnue."
    });
  } catch (error) {
    const message =
      error?.message || "Erreur interne du serveur.";

    const status =
      /Configuration de session/.test(message) ? 500 : 400;

    return send(res, status, {
      ok: false,
      message
    });
  }
}
