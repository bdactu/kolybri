
export default function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET") {
    return res.status(405).json({
      ok: false,
      message: "Méthode non autorisée."
    });
  }

  return res.status(200).json({
    ok: true,
    application: "Kolybri Web",
    status: "online",
    api: "ready",
    timestamp: new Date().toISOString()
  });
}
