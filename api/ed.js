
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
const MAX_COOKIE_LENGTH = 3800;

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";

/* =========================================
   CONFIGURATION ET RÉPONSES
========================================= */

function getEncryptionKey() {
  const secret = process.env.KOLYBRI_SESSION_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error(
      "La protection des sessions n'est pas configurée sur le serveur."
    );
  }

  return createHash("sha256").update(secret).digest();
}

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader(
    "Content-Type",
    "application/json; charset=utf-8"
  );
  res.setHeader("Cache-Control", "no-store, private");
  res.setHeader("Pragma", "no-cache");
  res.end(JSON.stringify(data));
}

function setSessionCookie(res, session) {
  const iv = randomBytes(12);
  const cipher = createCipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    iv
  );

  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(session), "utf8"),
    cipher.final()
  ]);

  const tag = cipher.getAuthTag();

  const value = Buffer.concat([
    iv,
    tag,
    encrypted
  ]).toString("base64url");

  if (value.length > MAX_COOKIE_LENGTH) {
    throw new Error(
      "La session est trop volumineuse pour être conservée dans un cookie sécurisé."
    );
  }

  res.setHeader(
    "Set-Cookie",
    `${COOKIE_NAME}=${value}; Path=/api/ed; HttpOnly; Secure; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}`
  );
}

function clearSessionCookie(res) {
  res.setHeader(
    "Set-Cookie",
    `${COOKIE_NAME}=; Path=/api/ed; HttpOnly; Secure; SameSite=Lax; Max-Age=0`
  );
}

function readSessionCookie(req) {
  const header = req.headers.cookie || "";

  const item = header
    .split(";")
    .map(part => part.trim())
    .find(part => part.startsWith(`${COOKIE_NAME}=`));

  if (!item) return null;

  const value = item.slice(COOKIE_NAME.length + 1);

  try {
    const packed = Buffer.from(value, "base64url");

    if (packed.length < 29 || packed.length > 12000) {
      return null;
    }

    const iv = packed.subarray(0, 12);
    const tag = packed.subarray(12, 28);
    const encrypted = packed.subarray(28);

    const decipher = createDecipheriv(
      "aes-256-gcm",
      getEncryptionKey(),
      iv
    );

    decipher.setAuthTag(tag);

    const plain = Buffer.concat([
      decipher.update(encrypted),
      decipher.final()
    ]).toString("utf8");

    const session = JSON.parse(plain);

    if (
      !session ||
      typeof session !== "object" ||
      !session.expiresAt ||
      session.expiresAt < Date.now()
    ) {
      return null;
    }

    return session;
  } catch {
    return null;
  }
}

function saveSession(res, session) {
  setSessionCookie(res, {
    ...session,
    expiresAt: Date.now() + COOKIE_MAX_AGE * 1000
  });
}

function requireSession(session) {
  if (!session?.gtk || !session?.token) {
    throw new Error(
      "La session ÉcoleDirecte est absente ou expirée. Reconnecte-toi."
    );
  }
}

/* =========================================
   COOKIES ÉCOLEDIRECTE
========================================= */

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
  const match = cookieHeader.match(
    /(?:^|;\s*)GTK=([^;]+)/i
  );

  return match ? match[1] : "";
}

/* =========================================
   REQUÊTES ÉCOLEDIRECTE
========================================= */

async function postEd(path, data, session = {}) {
  const headers = {
    Accept: "application/json, text/plain, */*",
    "Content-Type": "application/x-www-form-urlencoded",
    "User-Agent": USER_AGENT,
    Origin: "https://www.ecoledirecte.com",
    Referer: "https://www.ecoledirecte.com/"
  };

  if (session.token) {
    headers["X-Token"] = session.token;
  }

  if (session.gtk) {
    headers["X-GTK"] = session.gtk;
  }

  if (session.cookieHeader) {
    headers.Cookie = session.cookieHeader;
  }

  const body = new URLSearchParams({
    data: JSON.stringify(data ?? {})
  });

  let response;

  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers,
      body: body.toString(),
      signal: AbortSignal.timeout(25000),
      cache: "no-store"
    });
  } catch (error) {
    if (error.name === "TimeoutError") {
      throw new Error(
        "ÉcoleDirecte met trop de temps à répondre."
      );
    }

    throw new Error(
      "Impossible de contacter les serveurs ÉcoleDirecte."
    );
  }

  const responseText = await response.text();

  let json;

  try {
    json = JSON.parse(responseText);
  } catch {
    throw new Error(
      "ÉcoleDirecte a renvoyé une réponse illisible."
    );
  }

  if (!response.ok) {
    throw new Error(
      `Erreur HTTP ÉcoleDirecte : ${response.status}`
    );
  }

  return json;
}

async function getGtk() {
  let response;

  try {
    response = await fetch(
      `${API_BASE}/login.awp?gtk=1&v=${API_VERSION}`,
      {
        method: "GET",
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "application/json, text/plain, */*"
        },
        signal: AbortSignal.timeout(20000),
        cache: "no-store"
      }
    );
  } catch {
    throw new Error(
      "Impossible d'initialiser la connexion à ÉcoleDirecte."
    );
  }

  if (!response.ok) {
    throw new Error(
      "Impossible de récupérer le GTK auprès d'ÉcoleDirecte."
    );
  }

  const cookieHeader = extractCookies(response.headers);
  const gtk = extractGtk(cookieHeader);

  if (!gtk) {
    throw new Error(
      "Le cookie GTK n'a pas été trouvé dans la réponse d'ÉcoleDirecte."
    );
  }

  return { gtk, cookieHeader };
}

/* =========================================
   CONTRÔLE DES RÉSULTATS
========================================= */

function checkEdResult(result) {
  if (!result || typeof result.code !== "number") {
    throw new Error(
      "Réponse ÉcoleDirecte incomplète."
    );
  }

  if (result.code !== 200) {
    const messages = {
      250: "ÉcoleDirecte demande une vérification de sécurité.",
      505: "ÉcoleDirecte a refusé la connexion.",
      517: "La version de l'API n'est pas acceptée.",
      520: "Le jeton de connexion est invalide.",
      521: "La session a expiré.",
      525: "Le jeton de connexion a expiré.",
      535: "Le service ÉcoleDirecte est indisponible pour cet établissement."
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
  if (
    typeof username !== "string" ||
    typeof password !== "string" ||
    !username.trim() ||
    !password
  ) {
    throw new Error(
      "Identifiant ou mot de passe manquant."
    );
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
      identifiant: username.trim(),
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
      throw new Error(
        qcm.message ||
        "Impossible de récupérer la vérification de sécurité."
      );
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
    throw new Error(
      "La connexion n'a pas renvoyé de session utilisable."
    );
  }

  session.token = result.token;

  return {
    needsChallenge: false,
    accounts: result.data.accounts,
    session
  };
}

/* =========================================
   VÉRIFICATION SUPPLÉMENTAIRE
========================================= */

async function validateChallenge(
  username,
  password,
  answer,
  session
) {
  if (
    !username ||
    !password ||
    !answer ||
    !session?.gtk ||
    !session?.pendingToken
  ) {
    throw new Error(
      "La vérification a expiré ou les informations sont incomplètes. Recommence la connexion."
    );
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
    throw new Error(
      "La réponse de sécurité n'a pas été validée."
    );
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
    challengeSession
  );

  checkEdResult(finalLogin);

  if (!finalLogin.token || !finalLogin.data?.accounts) {
    throw new Error(
      "La connexion après vérification n'a pas abouti."
    );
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

/* =========================================
   DONNÉES DU COMPTE
========================================= */

async function getAccountData(
  action,
  accountId,
  session,
  date
) {
  requireSession(session);

  if (!accountId) {
    throw new Error(
      "Aucun profil ÉcoleDirecte n'est sélectionné."
    );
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
    throw new Error(
      "Cette fonction n'est pas disponible."
    );
  }

  const result = await postEd(path, data, session);
  checkEdResult(result);

  return {
    data: result.data,
    session: {
      ...session,
      token: result.token || session.token
    }
  };
}

/* =========================================
   POINT D'ENTRÉE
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

    const action = body.action;

    if (action === "logout") {
      clearSessionCookie(res);

      return send(res, 200, { ok: true });
    }

    if (action === "login") {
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

    const session = readSessionCookie(req);

    if (!session) {
      clearSessionCookie(res);

      throw new Error(
        "Session Kolybri absente ou expirée. Reconnecte-toi."
      );
    }

    if (action === "challenge") {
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

    if (action === "select") {
      requireSession(session);

      if (!body.accountId) {
        throw new Error(
          "Aucun profil n'a été sélectionné."
        );
      }

      saveSession(res, {
        ...session,
        accountId: String(body.accountId)
      });

      return send(res, 200, { ok: true });
    }

    if (
      action === "grades" ||
      action === "homeworks" ||
      action === "timetable"
    ) {
      const accountId = session.accountId;

      if (!accountId) {
        throw new Error(
          "Sélectionne d'abord ton profil ÉcoleDirecte."
        );
      }

      const result = await getAccountData(
        action,
        accountId,
        session,
        body.date
      );

      saveSession(res, {
        ...result.session,
        accountId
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
    return send(res, 400, {
      ok: false,
      message:
        error.message || "Une erreur serveur est survenue."
    });
  }
}
