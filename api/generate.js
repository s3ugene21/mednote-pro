// api/generate.js — Penghubung Serverless (Vercel / Netlify) untuk MedNote Pro AI
export default async function handler(req, res) {
  // 1. Konfigurasi izin akses (CORS) agar frontend dapat memanggil endpoint ini
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      error: { message: "Metode tidak diizinkan. Gunakan metode POST." }
    });
  }

  // 2. Ambil API Key rahasia dari Environment Variable server (GEMINI_API_KEY)
  const serverApiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!serverApiKey) {
    return res.status(500).json({
      error: {
        message: "GEMINI_API_KEY belum dipasang di pengaturan Environment Variables server (Vercel)."
      }
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const { model, payload, diseaseQuery, depth, population } = body;

    // 3. Susun daftar model berurutan (dengan fallback otomatis)
    const fallbackModels = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-2.5-flash"];
    const modelsToTry = [];
    if (model && typeof model === "string") {
      modelsToTry.push(model);
    }
    fallbackModels.forEach((m) => {
      if (!modelsToTry.includes(m)) modelsToTry.push(m);
    });

    // 4. Gunakan payload terstruktur dari frontend, atau buat otomatis jika hanya mengirim diseaseQuery
    const requestPayload = payload || {
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `Susun modul klinis kedokteran lengkap dalam format JSON untuk penyakit: "${diseaseQuery || "Demam Berdarah Dengue"}" (Kedalaman: ${depth || "klinik"}, Populasi: ${population || "all"}).`
            }
          ]
        }
      ],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.3
      }
    };

    let lastStatus = 500;
    let lastErrorData = { error: { message: "Gagal menghubungi server Google Gemini." } };

    // 5. Kirim permintaan ke Google Gemini API dengan fallback model otomatis
    for (let i = 0; i < modelsToTry.length; i++) {
      const targetModel = modelsToTry[i];
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent?key=${encodeURIComponent(serverApiKey)}`;

      const geminiResponse = await fetch(geminiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestPayload)
      });

      const data = await geminiResponse.json().catch(() => ({}));

      if (geminiResponse.ok) {
        // Jika frontend hanya mengirim diseaseQuery (tanpa payload), ekstrak JSON disease agar langsung terbaca
        if (!payload && diseaseQuery) {
          const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
          try {
            const parsedObj = JSON.parse(rawText);
            return res.status(200).json({ disease: parsedObj.disease || parsedObj, raw: data });
          } catch (e) {
            return res.status(200).json(data);
          }
        }
        return res.status(200).json(data);
      }

      lastStatus = geminiResponse.status;
      lastErrorData = data;

      // Jika model tidak ditemukan (404), lanjutkan mencoba model berikutnya
      if (geminiResponse.status === 404 && i < modelsToTry.length - 1) {
        continue;
      }

      // Untuk error lain (400 API key salah, 403 akses ditolak, 429 kuota penuh), hentikan loop
      break;
    }

    return res.status(lastStatus).json(lastErrorData);
  } catch (error) {
    return res.status(500).json({
      error: {
        message: "Terjadi kesalahan pada server penghubung Gemini AI: " + error.message
      }
    });
  }
}