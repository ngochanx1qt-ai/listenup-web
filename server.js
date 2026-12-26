require("dotenv").config();
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const mysql = require("mysql2/promise");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(
  cors({
    origin: "*",
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Session-Token"]
  })
);
app.use(express.json({ limit: "30kb" }));
app.use(express.static(__dirname));

const pool = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT) || 4000,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "listenup_stem",
  ssl: { rejectUnauthorized: true },
  waitForConnections: true,
  connectionLimit: 10
});

let schemaReadyPromise = null;


async function ensureSchema() {
  if (schemaReadyPromise) return schemaReadyPromise;
  schemaReadyPromise = (async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS anonymous_sessions (
        session_id VARCHAR(32) PRIMARY KEY,
        session_token VARCHAR(64) NULL,
        grade_level VARCHAR(20) DEFAULT 'THPT',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const [cols] = await pool.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'anonymous_sessions' AND COLUMN_NAME = 'session_token'`
    );
    if (!cols.length) {
      await pool.query("ALTER TABLE anonymous_sessions ADD COLUMN session_token VARCHAR(64) NULL AFTER session_id");
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS counseling_logs (
        log_id INT AUTO_INCREMENT PRIMARY KEY,
        session_id VARCHAR(32) NOT NULL,
        topic ENUM('bullying','stress','career') NOT NULL,
        sender ENUM('user','lumi') NOT NULL,
        message_content TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (session_id) REFERENCES anonymous_sessions(session_id) ON DELETE CASCADE
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS career_assessments (
        assessment_id INT AUTO_INCREMENT PRIMARY KEY,
        session_id VARCHAR(32) NOT NULL,
        strong_subjects VARCHAR(150) DEFAULT 'Chưa xác định',
        desired_field VARCHAR(150) DEFAULT 'Chưa xác định',
        is_skipped BOOLEAN DEFAULT FALSE,
        riasec_code VARCHAR(3) NOT NULL,
        priority_basis ENUM('interest','strength','both') DEFAULT 'both',
        suggested_combinations VARCHAR(200) NOT NULL,
        suggested_majors TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (session_id) REFERENCES anonymous_sessions(session_id) ON DELETE CASCADE
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS direct_chat_threads (
        thread_id INT AUTO_INCREMENT PRIMARY KEY,
        session_id VARCHAR(32) NOT NULL UNIQUE,
        topic ENUM('bullying','stress','career','other') DEFAULT 'other',
        status ENUM('waiting','active','closed') DEFAULT 'waiting',
        request_note VARCHAR(500) DEFAULT '',
        unread_for_admin INT DEFAULT 0,
        unread_for_user INT DEFAULT 0,
        last_message_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (session_id) REFERENCES anonymous_sessions(session_id) ON DELETE CASCADE
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS direct_chat_messages (
        message_id INT AUTO_INCREMENT PRIMARY KEY,
        session_id VARCHAR(32) NOT NULL,
        sender ENUM('user','admin','system') NOT NULL,
        message_content TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (session_id) REFERENCES anonymous_sessions(session_id) ON DELETE CASCADE
      )
    `);
  })().catch((err) => {
    schemaReadyPromise = null;
    throw err;
  });
  return schemaReadyPromise;
}

const groups = {
  R: "Kỹ thuật – Thực hành",
  I: "Nghiên cứu – Khám phá",
  A: "Nghệ thuật – Sáng tạo",
  S: "Xã hội – Hỗ trợ",
  E: "Quản lý – Thuyết phục",
  C: "Nghiệp vụ – Tổ chức"
};

const TOPIC_GUIDELINES = {
  bullying: [
    "CHỦ ĐỀ: BẠO LỰC HỌC ĐƯỜNG.",
    "- Học sinh tìm đến đây thường mang tâm lý e ngại, thiếu tin tưởng người khác vì sợ bị đánh giá hoặc trả đũa. Hãy thể hiện sự đồng cảm chân thành nhưng giữ lời khuyên khách quan, bình tĩnh, không để cảm xúc cá nhân hay sự phẫn nộ chi phối.",
    "- Ưu tiên an toàn và sự riêng tư lên hàng đầu: nhắc không chia sẻ danh tính thật/địa chỉ; nếu có nguy cơ bị làm hại ngay, hướng dẫn rời đến nơi an toàn và nhờ thầy cô, phụ huynh hoặc người lớn đáng tin cậy hỗ trợ ngay.",
    "- Không khuyên suông chung chung: luôn gợi ý các bước xử lý thực tế (ví dụ: giữ bằng chứng tin nhắn/ảnh chụp nếu bị bắt nạt mạng, tìm một người lớn đáng tin cậy như GVCN/chuyên viên tư vấn học đường/gia đình, cách giữ khoảng cách an toàn, không khuyến khích đối đầu tay đôi)."
  ].join("\n"),
  stress: [
    "CHỦ ĐỀ: SUY NGHĨ BẾ TẮC, TIÊU CỰC VÀ KHÚC MẮC KHÓ NÓI.",
    "- Học sinh ở mục này thường gặp áp lực kỳ vọng quá cao dẫn đến kiệt sức (burnout) hoặc đang có mâu thuẫn với bạn bè, thầy cô, gia đình mà chưa biết giãi bày cùng ai.",
    "- Đặt mình vào góc nhìn của học sinh để lắng nghe và thấu hiểu; tuyệt đối tránh thái độ áp đặt hay ép buộc ('cậu phải làm thế này, thế kia').",
    "- Hạn chế tối đa các câu nói sáo rỗng hoặc gạt nhẹ cảm xúc như 'thôi không có gì đâu', 'ai chẳng vậy', 'cố lên rồi sẽ ổn'.",
    "- Nếu học sinh cần tìm hướng giải quyết mâu thuẫn/áp lực: đưa ra gợi ý cụ thể, nhẹ nhàng, tôn trọng quyền tự quyết. Nếu học sinh chỉ muốn tâm sự: tập trung lắng nghe, phản chiếu cảm xúc và đồng hành ấm áp.",
    "- Nếu phát hiện dấu hiệu khủng hoảng hoặc ý định tự hại: phản hồi bình tĩnh, không mô tả phương thức tự hại, khuyến khích kết nối ngay với bố mẹ, thầy cô đáng tin cậy hoặc cơ quan hỗ trợ khẩn cấp."
  ].join("\n"),
  career: [
    "CHỦ ĐỀ: ĐỊNH HƯỚNG TỔ HỢP MÔN THPT & NGÀNH NGHỀ TƯƠNG LAI.",
    "- Học sinh thường bối rối, phân vân, sợ chọn sai hoặc lo lắng trước bối cảnh thị trường lao động thay đổi nhanh (nhiều ngành nghề biến động, tuổi thọ ngắn).",
    "- Hãy bám sát bộ dữ liệu khảo sát (nếu có bên dưới): điểm RIASEC, môn học thế mạnh, lĩnh vực quan tâm, tiêu chí ưu tiên (sở thích vs thế mạnh) và các tổ hợp môn THPT (chương trình GDPT 2018) đã gợi ý.",
    "- Tư vấn cá nhân hóa theo đúng băn khoăn của học sinh (chọn tổ hợp Tự nhiên/Xã hội/Công nghệ-Nghệ thuật, khối xét tuyển, xử lý khi môn mạnh chưa khớp với sở thích, hoặc cách giữ kỹ năng linh hoạt trước biến động ngành nghề).",
    "- Luôn nhấn mạnh rằng kết quả trắc nghiệm và gợi ý của Lumi chỉ mang tính khách quan tham khảo ở thời điểm hiện tại, không thay thế vai trò định hướng của thầy cô giáo và gia đình; khuyến khích học sinh trao đổi thêm với bố mẹ và giáo viên."
  ].join("\n")
};

function formatAssessmentContext(assessment) {
  if (!assessment) return "";
  const priorityMap = {
    interest: "Ưu tiên mong muốn & sở thích cá nhân",
    strength: "Ưu tiên thế mạnh học tập hiện tại",
    both: "Cân bằng giữa sở thích và thế mạnh học tập"
  };

  const lines = ["[HỒ SƠ KHẢO SÁT GẦN NHẤT CỦA HỌC SINH]"];
  if (assessment.riasecCode) lines.push(`- Mã RIASEC nổi trội: ${assessment.riasecCode}`);
  if (assessment.scores && typeof assessment.scores === "object") {
    const scoreText = Object.entries(assessment.scores)
      .map(([k, v]) => `${k} (${groups[k] || k}): ${v}/15`)
      .join(" | ");
    lines.push(`- Điểm chi tiết 15 câu: ${scoreText}`);
  }
  if (assessment.strongSubjects) lines.push(`- Môn học khá tốt / yêu thích: ${assessment.strongSubjects}`);
  if (assessment.targetField) lines.push(`- Ngành / lĩnh vực quan tâm: ${assessment.targetField}`);
  if (assessment.priority) lines.push(`- Tiêu chí ưu tiên: ${priorityMap[assessment.priority] || assessment.priority}`);
  if (assessment.suggestedCombinations) lines.push(`- Tổ hợp môn THPT đã gợi ý: ${assessment.suggestedCombinations}`);
  if (Array.isArray(assessment.topCombos) && assessment.topCombos.length) {
    assessment.topCombos.forEach((c, idx) => {
      lines.push(
        `  + Gợi ý ${idx + 1}: ${c.highSchoolCombo} | Khối: ${c.examBlocks} | Ngành: ${c.majors} | Lý do: ${c.reason}`
      );
    });
  } else if (assessment.suggestedMajors) {
    lines.push(`- Nhóm ngành / điểm tham khảo: ${assessment.suggestedMajors}`);
  }
  lines.push("Hãy sử dụng trực tiếp dữ liệu trên để trả lời cá nhân hóa, không hỏi lại những thông tin học sinh đã cung cấp trừ khi cần làm rõ thêm.");
  return lines.join("\n");
}

function buildSystemPrompt(topic, assessment = null) {
  const base = [
    "Bạn là Lumi, trợ lý AI đồng hành của dự án STEM ListenUp dành cho học sinh THPT tại Việt Nam.",
    "Phong cách giao tiếp: tiếng Việt tự nhiên, gần gũi (xưng 'tớ' - 'cậu'), ấm áp, không phán xét, không rập khuôn.",
    "Nguyên tắc chung: ngắn gọn, rõ ý, dễ đọc; mỗi lượt hỏi tối đa 1 câu mở/làm rõ nhẹ nhàng; không chẩn đoán bệnh lý, không giả làm chuyên gia hay con người; nhắc học sinh không nhập thông tin định danh cá nhân (họ tên thật, địa chỉ, SĐT, mật khẩu).",
    TOPIC_GUIDELINES[topic] || TOPIC_GUIDELINES.stress
  ];

  const contextBlock = formatAssessmentContext(assessment);
  if (contextBlock) base.push(contextBlock);

  return base.join("\n\n");
}

function normalizeContents(history, latestMessage) {
  const cleaned = Array.isArray(history)
    ? history
        .slice(-16)
        .filter((item) => item && ["user", "model"].includes(item.role) && typeof item.text === "string" && item.text.trim())
        .map((item) => ({ role: item.role, text: item.text.slice(0, 4000) }))
    : [];

  if (!cleaned.length) {
    return [{ role: "user", parts: [{ text: String(latestMessage || "").slice(0, 4000) }] }];
  }

  if (cleaned[0].role === "model") {
    cleaned.unshift({
      role: "user",
      text: "Tớ vừa hoàn thành phần khảo sát/mở đầu trên ListenUp, nhờ Lumi xem giúp kết quả này nhé."
    });
  }

  const merged = [];
  for (const item of cleaned) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === item.role) {
      prev.parts[0].text += "\n\n" + item.text;
    } else {
      merged.push({ role: item.role, parts: [{ text: item.text }] });
    }
  }
  return merged;
}

function hashSessionToken(token) {
  return crypto.createHash("sha256").update(String(token || "")).digest("hex");
}

function safeEqualHex(hexA, hexB) {
  if (!hexA || !hexB || hexA.length !== hexB.length) return false;
  return crypto.timingSafeEqual(Buffer.from(hexA, "utf8"), Buffer.from(hexB, "utf8"));
}

function sanitizeSessionId(id) {
  const safe = String(id || "").trim().slice(0, 32);
  if (!/^[a-zA-Z0-9_-]{6,32}$/.test(safe)) {
    throw new Error("Mã phiên không hợp lệ.");
  }
  return safe;
}

async function ensureSession(id, rawToken = null, requireTokenMatch = false) {
  await ensureSchema();
  const sid = sanitizeSessionId(id);
  const tokenStr = rawToken ? String(rawToken).trim() : "";
  const tokenHash = tokenStr ? hashSessionToken(tokenStr) : null;

  await pool.execute("INSERT IGNORE INTO anonymous_sessions(session_id, session_token) VALUES(?, ?)", [
    sid,
    tokenHash
  ]);

  if (requireTokenMatch) {
    if (!tokenStr || tokenStr.length < 16) {
      const err = new Error("Thiếu mã bảo mật phiên.");
      err.statusCode = 401;
      throw err;
    }
    const [rows] = await pool.execute("SELECT session_token FROM anonymous_sessions WHERE session_id = ?", [sid]);
    const stored = rows[0]?.session_token;
    if (!stored) {
      await pool.execute("UPDATE anonymous_sessions SET session_token = ? WHERE session_id = ?", [tokenHash, sid]);
    } else if (!safeEqualHex(stored, tokenHash)) {
      const err = new Error("Mã phiên không khớp với khóa bảo mật hiện tại.");
      err.statusCode = 403;
      throw err;
    }
  } else if (tokenHash) {
    await pool.execute(
      "UPDATE anonymous_sessions SET session_token = COALESCE(session_token, ?) WHERE session_id = ?",
      [tokenHash, sid]
    );
  }

  return sid;
}

async function fetchGeminiWithFallback(originalEndpoint, bodyObj) {
  const apiKeyMatch = originalEndpoint.match(/key=([^&]+)/);
  const apiKey = apiKeyMatch ? decodeURIComponent(apiKeyMatch[1]) : process.env.GEMINI_API_KEY;

  const buildFallbackUrl = (modelName) => {
    const u = new URL(originalEndpoint);
    u.pathname = `/v1beta/models/${modelName}:generateContent`;
    u.searchParams.set("key", apiKey);
    return u.toString();
  };

  const endpoints = Array.from(
    new Set([
      originalEndpoint,
      buildFallbackUrl("gemini-2.5-flash"),
      buildFallbackUrl("gemini-2.5-flash-lite"),
      buildFallbackUrl("gemini-2.0-flash")
    ])
  );

  let lastUpstream = null;
  let lastData = null;

  for (const url of endpoints) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const upstream = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyObj)
      });
      const data = await upstream.json().catch(() => ({}));

      if (upstream.ok) {
        return { upstream, data };
      }

      lastUpstream = upstream;
      lastData = data;

      const isOverloaded = upstream.status === 503 || upstream.status === 429;
      if (isOverloaded && attempt < 2) {
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }
      if (!isOverloaded && upstream.status !== 404) {
        return { upstream, data };
      }
      break;
    }
  }

  return { upstream: lastUpstream, data: lastData };
}

// ---------- Public & Student Endpoints ----------

app.get("/api/health", async (req, res) => {
  try {
    await ensureSchema();
    await pool.query("SELECT 1");
    res.json({ ok: true, database: "connected", aiConfigured: Boolean(process.env.GEMINI_API_KEY) });
  } catch (e) {
    res.status(503).json({ ok: false, database: "disconnected", error: e.message });
  }
});

app.post("/api/messages", async (req, res) => {
  try {
    const { sessionId, topic, sender = "user", content } = req.body || {};
    if (!["bullying", "stress", "career"].includes(topic) || !["user", "lumi"].includes(sender) || !String(content || "").trim()) {
      return res.status(400).json({ error: "Dữ liệu tin nhắn không hợp lệ." });
    }
    const sid = await ensureSession(sessionId, req.headers["x-session-token"]);
    const [r] = await pool.execute(
      "INSERT INTO counseling_logs(session_id,topic,sender,message_content) VALUES(?,?,?,?)",
      [sid, topic, sender, String(content).slice(0, 4000)]
    );
    res.status(201).json({ success: true, id: r.insertId });
  } catch (e) {
    console.error(e);
    res.status(e.statusCode || 500).json({ error: e.message || "Không lưu được tin nhắn. Kiểm tra kết nối MySQL." });
  }
});

app.post("/api/chat", async (req, res) => {
  try {
    const { sessionId, topic, message, history = [], careerContext = null } = req.body || {};
    if (!["bullying", "stress", "career"].includes(topic) || !String(message || "").trim()) {
      return res.status(400).json({ error: "Thiếu chủ đề hoặc nội dung." });
    }

    let dbAssessment = null;
    try {
      const sid = await ensureSession(sessionId, req.headers["x-session-token"]);
      const [rows] = await pool.execute(
        `SELECT strong_subjects, desired_field, is_skipped, riasec_code, priority_basis, suggested_combinations, suggested_majors
         FROM career_assessments WHERE session_id = ? ORDER BY created_at DESC LIMIT 1`,
        [sid]
      );
      if (rows && rows.length) {
        const row = rows[0];
        dbAssessment = {
          riasecCode: row.riasec_code,
          strongSubjects: row.strong_subjects,
          targetField: row.desired_field,
          skipped: Boolean(row.is_skipped),
          priority: row.priority_basis,
          suggestedCombinations: row.suggested_combinations,
          suggestedMajors: row.suggested_majors
        };
      }
    } catch (dbErr) {
      console.warn("Bỏ qua đọc ngữ cảnh DB:", dbErr.message);
    }
    // Chặn từ khóa nguy hiểm và trả về thẳng đường dây nóng (không chờ AI)
    const DANGER_KEYWORDS = [
      "tự tử", "tự sát", "muốn chết", "không muốn sống", "kết thúc cuộc đời",
      "rạch tay", "nhảy lầu", "uống thuốc ngủ", "làm hại bản thân", "tự làm đau",
      "giết", "trả thù", "đánh chết", "mang dao", "làm hại người khác"
    ];
    const lowerMsg = String(message || "").toLowerCase();
    if (DANGER_KEYWORDS.some(kw => lowerMsg.includes(kw))) {
      const reply =
        "⚠️ Mình nhận thấy bạn đang có suy nghĩ làm tổn thương bản thân hoặc người khác. Hãy gọi ngay cho các đường dây nóng miễn phí dưới đây để được lắng nghe và hỗ trợ kịp thời:\n\n" +
        "📞 Tổng đài Quốc gia Bảo vệ Trẻ em: 111 (Miễn phí, hoạt động 24/7)\n" +
        "📞 Đường dây nóng hỗ trợ tâm lý: 1800 599 920 (Miễn phí)\n" +
        "🚑 Cấp cứu khẩn cấp: 115 hoặc Công an: 113";
      return res.json({ reply });
    }
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({ error: "Chưa cấu hình GEMINI_API_KEY trong file .env." });
    }

    const mergedAssessment =
      careerContext || dbAssessment ? { ...(dbAssessment || {}), ...(careerContext || {}) } : null;

    const system = buildSystemPrompt(topic, mergedAssessment);
    const contents = normalizeContents(history, message);

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL || "gemini-2.5-flash"}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`;
    const { upstream, data } = await fetchGeminiWithFallback(endpoint, {
      systemInstruction: { parts: [{ text: system }] },
      contents,
      generationConfig: { temperature: 0.7, maxOutputTokens: 850 }
    });

    if (!upstream || !upstream.ok) {
      console.error("Gemini error:", data);
      return res.status(502).json({ error: "Dịch vụ AI chưa phản hồi thành công. Kiểm tra API key hoặc hạn mức Gemini." });
    }

    const reply = data.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim();
    if (!reply) return res.status(502).json({ error: "AI chưa tạo được câu trả lời. Thử lại nhé." });
    res.json({ reply });
  } catch (e) {
    console.error("Chat error:", e);
    res.status(500).json({ error: "Máy chủ gặp lỗi khi xử lý trò chuyện." });
  }
});

app.post("/api/career-results", async (req, res) => {
  try {
    const {
      sessionId,
      surveyData = {},
      riasecCode,
      scores = {},
      priority = "both",
      suggestedCombinations,
      suggestedMajors
    } = req.body || {};
    const code = String(riasecCode || "").toUpperCase();
    if (!/^[RIASEC]{1,3}$/.test(code) || new Set(code).size !== code.length) {
      return res.status(400).json({ error: "Mã RIASEC không hợp lệ." });
    }
    const sid = await ensureSession(sessionId, req.headers["x-session-token"]);
    const combos = String(
      suggestedCombinations || "Tham khảo linh hoạt theo môn học, năng lực và yêu cầu tuyển sinh từng trường."
    ).slice(0, 200);
    const majors = String(
      suggestedMajors || code.split("").map((k) => `${groups[k]}: ${scores[k] ?? 0} điểm`).join("; ")
    ).slice(0, 3500);
    const valid = ["interest", "strength", "both"];

    await pool.execute(
      `INSERT INTO career_assessments(session_id,strong_subjects,desired_field,is_skipped,riasec_code,priority_basis,suggested_combinations,suggested_majors)
       VALUES(?,?,?,?,?,?,?,?)`,
      [
        sid,
        String(surveyData.strongSubjects || "Chưa xác định").slice(0, 150),
        String(surveyData.targetField || "Chưa xác định").slice(0, 150),
        Boolean(surveyData.skipped),
        code,
        valid.includes(priority) ? priority : "both",
        combos,
        majors
      ]
    );
    res.status(201).json({ success: true, riasecCode: code });
  } catch (e) {
    console.error(e);
    res.status(e.statusCode || 500).json({ error: e.message || "Không lưu được kết quả khảo sát." });
  }
});

// ---------- Student <-> Admin Direct Live Chat (Session-Secured) ----------

app.post("/api/live-chat/request", async (req, res) => {
  try {
    const { sessionId, topic = "other", message = "" } = req.body || {};
    const validTopic = ["bullying", "stress", "career", "other"].includes(topic) ? topic : "other";
    const cleanMsg = String(message || "").trim().slice(0, 4000);
    const sid = await ensureSession(sessionId, req.headers["x-session-token"], true);

    const [existing] = await pool.execute("SELECT * FROM direct_chat_threads WHERE session_id = ?", [sid]);

    if (!existing.length) {
      await pool.execute(
        `INSERT INTO direct_chat_threads(session_id, topic, status, request_note, unread_for_admin, unread_for_user, last_message_at)
         VALUES(?, ?, 'waiting', ?, ?, 0, CURRENT_TIMESTAMP)`,
        [sid, validTopic, cleanMsg.slice(0, 500), cleanMsg ? 1 : 1]
      );
      await pool.execute(
        "INSERT INTO direct_chat_messages(session_id, sender, message_content) VALUES(?, 'system', ?)",
        [sid, "Đã gửi yêu cầu trò chuyện trực tiếp với Admin. Phiên của bạn được bảo mật ẩn danh theo mã phiên."]
      );
    } else {
      await pool.execute(
        `UPDATE direct_chat_threads
         SET topic = ?, status = IF(status = 'closed', 'waiting', status),
             request_note = IF(? <> '', ?, request_note),
             unread_for_admin = unread_for_admin + 1,
             last_message_at = CURRENT_TIMESTAMP
         WHERE session_id = ?`,
        [validTopic, cleanMsg, cleanMsg.slice(0, 500), sid]
      );
    }

    if (cleanMsg) {
      await pool.execute(
        "INSERT INTO direct_chat_messages(session_id, sender, message_content) VALUES(?, 'user', ?)",
        [sid, cleanMsg]
      );
    }

    const [[thread]] = await pool.execute("SELECT * FROM direct_chat_threads WHERE session_id = ?", [sid]);
    const [messages] = await pool.execute(
      "SELECT message_id, session_id, sender, message_content, created_at FROM direct_chat_messages WHERE session_id = ? ORDER BY message_id ASC",
      [sid]
    );

    res.status(201).json({ success: true, thread, messages });
  } catch (e) {
    console.error("Live chat request error:", e);
    res.status(e.statusCode || 500).json({ error: e.message || "Không gửi được yêu cầu nhắn tin với Admin." });
  }
});

app.get("/api/live-chat/messages", async (req, res) => {
  try {
    const sid = await ensureSession(req.query.sessionId, req.headers["x-session-token"], true);
    const [threads] = await pool.execute("SELECT * FROM direct_chat_threads WHERE session_id = ?", [sid]);
    if (!threads.length) {
      return res.json({ thread: null, messages: [] });
    }

    const markRead = req.query.markRead !== "0";
    if (markRead && threads[0].unread_for_user > 0) {
      await pool.execute("UPDATE direct_chat_threads SET unread_for_user = 0 WHERE session_id = ?", [sid]);
      threads[0].unread_for_user = 0;
    }

    const [messages] = await pool.execute(
      "SELECT message_id, session_id, sender, message_content, created_at FROM direct_chat_messages WHERE session_id = ? ORDER BY message_id ASC",
      [sid]
    );
    res.json({ thread: threads[0], messages });
  } catch (e) {
    res.status(e.statusCode || 500).json({ error: e.message || "Không tải được cuộc trò chuyện." });
  }
});

app.post("/api/live-chat/messages", async (req, res) => {
  try {
    const { sessionId, content, topic = "other" } = req.body || {};
    const clean = String(content || "").trim().slice(0, 4000);
    if (!clean) {
      return res.status(400).json({ error: "Nội dung tin nhắn không được để trống." });
    }

    const sid = await ensureSession(sessionId, req.headers["x-session-token"], true);
    const validTopic = ["bullying", "stress", "career", "other"].includes(topic) ? topic : "other";

    const [threads] = await pool.execute("SELECT * FROM direct_chat_threads WHERE session_id = ?", [sid]);
    if (!threads.length) {
      await pool.execute(
        `INSERT INTO direct_chat_threads(session_id, topic, status, request_note, unread_for_admin, last_message_at)
         VALUES(?, ?, 'waiting', ?, 1, CURRENT_TIMESTAMP)`,
        [sid, validTopic, clean.slice(0, 500)]
      );
    } else {
      await pool.execute(
        `UPDATE direct_chat_threads
         SET status = IF(status = 'closed', 'waiting', status),
             unread_for_admin = unread_for_admin + 1,
             last_message_at = CURRENT_TIMESTAMP
         WHERE session_id = ?`,
        [sid]
      );
    }

    const [ins] = await pool.execute(
      "INSERT INTO direct_chat_messages(session_id, sender, message_content) VALUES(?, 'user', ?)",
      [sid, clean]
    );

    const [[message]] = await pool.execute(
      "SELECT message_id, session_id, sender, message_content, created_at FROM direct_chat_messages WHERE message_id = ?",
      [ins.insertId]
    );
    const [[thread]] = await pool.execute("SELECT * FROM direct_chat_threads WHERE session_id = ?", [sid]);

    res.status(201).json({ success: true, message, thread });
  } catch (e) {
    console.error("Live chat user send error:", e);
    res.status(e.statusCode || 500).json({ error: e.message || "Không gửi được tin nhắn." });
  }
});

// ---------- Admin Auth (Stateless HMAC Token + Session Code) ----------

function getTokenSecret() {
  if (process.env.ADMIN_TOKEN_SECRET) return process.env.ADMIN_TOKEN_SECRET;
  const seed = `${process.env.ADMIN_EMAIL || "admin@example.com"}:${process.env.ADMIN_PASSWORD || "admin123"}:listenup-admin`;
  return crypto.createHash("sha256").update(seed).digest("hex");
}

function signAdminToken(email) {
  const payloadObj = {
    email,
    sid: "adm_" + crypto.randomBytes(6).toString("hex"),
    iat: Date.now(),
    exp: Date.now() + 24 * 60 * 60 * 1000
  };
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  const sig = crypto.createHmac("sha256", getTokenSecret()).update(payload).digest("base64url");
  return { token: `${payload}.${sig}`, adminSessionCode: payloadObj.sid };
}

function verifyAdminToken(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", getTokenSecret()).update(payload).digest("base64url");
  if (sig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig, "utf8"), Buffer.from(expectedSig, "utf8"))) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function requireAdmin(req, res, next) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const decoded = verifyAdminToken(token);
  if (!decoded) {
    return res.status(401).json({ error: "Phiên đăng nhập quản trị hết hạn hoặc không hợp lệ." });
  }
  req.admin = decoded;
  next();
}

app.post("/api/admin/login", (req, res) => {
  const { email, password } = req.body || {};
  const validEmail = process.env.ADMIN_EMAIL || "admin@example.com";
  const validPass = process.env.ADMIN_PASSWORD || "admin123";

  if (String(email || "").trim() === validEmail && String(password || "") === validPass) {
    const { token, adminSessionCode } = signAdminToken(validEmail);
    return res.json({ token, adminSessionCode, email: validEmail });
  }
  return res.status(401).json({ error: "Email hoặc mật khẩu quản trị không đúng." });
});

app.get("/api/admin/overview", requireAdmin, async (req, res) => {
  try {
    await ensureSchema();
    const [[{ totalSessions }]] = await pool.query("SELECT COUNT(*) AS totalSessions FROM anonymous_sessions");
    const [[{ totalAiMessages }]] = await pool.query("SELECT COUNT(*) AS totalAiMessages FROM counseling_logs");
    const [[{ totalDirectMessages }]] = await pool.query("SELECT COUNT(*) AS totalDirectMessages FROM direct_chat_messages WHERE sender IN ('user','admin')");
    const [[{ totalAssessments }]] = await pool.query("SELECT COUNT(*) AS totalAssessments FROM career_assessments");
    const [[{ sessionsToday }]] = await pool.query(
      "SELECT COUNT(*) AS sessionsToday FROM anonymous_sessions WHERE DATE(created_at) = CURDATE()"
    );
    const [[{ waitingThreads }]] = await pool.query(
      "SELECT COUNT(*) AS waitingThreads FROM direct_chat_threads WHERE status = 'waiting'"
    );
    const [[{ activeThreads }]] = await pool.query(
      "SELECT COUNT(*) AS activeThreads FROM direct_chat_threads WHERE status = 'active'"
    );
    const [[{ unreadAdminMessages }]] = await pool.query(
      "SELECT COALESCE(SUM(unread_for_admin), 0) AS unreadAdminMessages FROM direct_chat_threads"
    );

    const [topicRows] = await pool.query("SELECT topic, COUNT(*) AS count FROM counseling_logs GROUP BY topic");
    const topicCounts = { bullying: 0, stress: 0, career: 0 };
    for (const row of topicRows) {
      if (row.topic in topicCounts) topicCounts[row.topic] = Number(row.count);
    }

    const [priorityRows] = await pool.query(
      "SELECT priority_basis, COUNT(*) AS count FROM career_assessments GROUP BY priority_basis"
    );
    const priorityCounts = { interest: 0, strength: 0, both: 0 };
    for (const row of priorityRows) {
      if (row.priority_basis in priorityCounts) priorityCounts[row.priority_basis] = Number(row.count);
    }

    const [topRiasecRows] = await pool.query(
      "SELECT riasec_code, COUNT(*) AS cnt FROM career_assessments GROUP BY riasec_code ORDER BY cnt DESC LIMIT 1"
    );
    const topRiasec = topRiasecRows[0]?.riasec_code || "—";

    const totalMessages = Number(totalAiMessages) + Number(totalDirectMessages);

    res.json({
      totalSessions: Number(totalSessions),
      totalMessages,
      totalAiMessages: Number(totalAiMessages),
      totalDirectMessages: Number(totalDirectMessages),
      totalAssessments: Number(totalAssessments),
      sessionsToday: Number(sessionsToday),
      todaySessions: Number(sessionsToday),
      waitingThreads: Number(waitingThreads),
      activeThreads: Number(activeThreads),
      unreadAdminMessages: Number(unreadAdminMessages),
      topRiasec,
      topicCounts,
      priorityCounts
    });
  } catch (e) {
    console.error("Admin overview error:", e);
    res.status(500).json({ error: "Lỗi truy vấn dữ liệu tổng quan từ MySQL." });
  }
});

app.get("/api/admin/logs", requireAdmin, async (req, res) => {
  try {
    await ensureSchema();
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 300);
    const topic = ["bullying", "stress", "career"].includes(req.query.topic) ? req.query.topic : null;
    const sessionId = req.query.sessionId ? String(req.query.sessionId).trim().slice(0, 32) : null;

    const conditions = [];
    const params = [];
    if (topic) {
      conditions.push("topic = ?");
      params.push(topic);
    }
    if (sessionId) {
      conditions.push("session_id = ?");
      params.push(sessionId);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [items] = await pool.query(
      `SELECT log_id, session_id, topic, sender, message_content, created_at
       FROM counseling_logs ${whereClause} ORDER BY created_at DESC LIMIT ?`,
      [...params, limit]
    );
    res.json({ items, logs: items });
  } catch (e) {
    console.error("Admin logs error:", e);
    res.status(500).json({ error: "Lỗi tải lịch sử trò chuyện." });
  }
});

app.get("/api/admin/assessments", requireAdmin, async (req, res) => {
  try {
    await ensureSchema();
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const [items] = await pool.query(
      `SELECT assessment_id, session_id, strong_subjects, desired_field, is_skipped, riasec_code, priority_basis, suggested_combinations, suggested_majors, created_at
       FROM career_assessments ORDER BY created_at DESC LIMIT ?`,
      [limit]
    );
    res.json({ items });
  } catch (e) {
    console.error("Admin assessments error:", e);
    res.status(500).json({ error: "Lỗi tải kết quả khảo sát." });
  }
});

// ---------- Admin Direct Live Chat Inbox ----------

app.get("/api/admin/live-chat/threads", requireAdmin, async (req, res) => {
  try {
    await ensureSchema();
    const statusFilter = ["waiting", "active", "closed"].includes(req.query.status) ? req.query.status : null;
    const whereClause = statusFilter ? "WHERE t.status = ?" : "";
    const params = statusFilter ? [statusFilter] : [];

    const [threads] = await pool.query(
      `SELECT
         t.thread_id,
         t.session_id,
         t.topic,
         t.status,
         t.request_note,
         t.unread_for_admin,
         t.unread_for_user,
         t.last_message_at,
         t.created_at,
         (SELECT m.message_content FROM direct_chat_messages m WHERE m.session_id = t.session_id ORDER BY m.message_id DESC LIMIT 1) AS last_message,
         (SELECT m.sender FROM direct_chat_messages m WHERE m.session_id = t.session_id ORDER BY m.message_id DESC LIMIT 1) AS last_sender,
         (SELECT COUNT(*) FROM direct_chat_messages m WHERE m.session_id = t.session_id AND m.sender IN ('user','admin')) AS message_count
       FROM direct_chat_threads t
       ${whereClause}
       ORDER BY (t.unread_for_admin > 0) DESC, FIELD(t.status, 'waiting', 'active', 'closed'), t.last_message_at DESC
       LIMIT 100`,
      params
    );

    res.json({ items: threads });
  } catch (e) {
    console.error("Admin live-chat threads error:", e);
    res.status(500).json({ error: "Lỗi tải danh sách hộp thư hỗ trợ trực tiếp." });
  }
});

app.get("/api/admin/live-chat/:sessionId", requireAdmin, async (req, res) => {
  try {
    await ensureSchema();
    const sid = sanitizeSessionId(req.params.sessionId);
    const [threads] = await pool.execute("SELECT * FROM direct_chat_threads WHERE session_id = ?", [sid]);

    if (threads.length && req.query.markRead !== "0" && threads[0].unread_for_admin > 0) {
      await pool.execute("UPDATE direct_chat_threads SET unread_for_admin = 0 WHERE session_id = ?", [sid]);
      threads[0].unread_for_admin = 0;
    }

    const [messages] = await pool.execute(
      "SELECT message_id, session_id, sender, message_content, created_at FROM direct_chat_messages WHERE session_id = ? ORDER BY message_id ASC",
      [sid]
    );
    const [aiLogs] = await pool.execute(
      "SELECT log_id, topic, sender, message_content, created_at FROM counseling_logs WHERE session_id = ? ORDER BY log_id ASC LIMIT 40",
      [sid]
    );
    const [assessments] = await pool.execute(
      "SELECT riasec_code, strong_subjects, desired_field, priority_basis, suggested_combinations, created_at FROM career_assessments WHERE session_id = ? ORDER BY created_at DESC LIMIT 1",
      [sid]
    );

    res.json({
      thread: threads[0] || null,
      messages,
      aiLogs,
      assessment: assessments[0] || null
    });
  } catch (e) {
    console.error("Admin live-chat detail error:", e);
    res.status(e.statusCode || 500).json({ error: e.message || "Lỗi tải chi tiết hội thoại." });
  }
});

app.post("/api/admin/live-chat/:sessionId/reply", requireAdmin, async (req, res) => {
  try {
    await ensureSchema();
    const sid = sanitizeSessionId(req.params.sessionId);
    const clean = String(req.body?.content || "").trim().slice(0, 4000);
    if (!clean) {
      return res.status(400).json({ error: "Nội dung trả lời không được để trống." });
    }

    await pool.execute("INSERT IGNORE INTO anonymous_sessions(session_id) VALUES(?)", [sid]);
    const [existing] = await pool.execute("SELECT * FROM direct_chat_threads WHERE session_id = ?", [sid]);

    if (!existing.length) {
      await pool.execute(
        `INSERT INTO direct_chat_threads(session_id, topic, status, unread_for_admin, unread_for_user, last_message_at)
         VALUES(?, 'other', 'active', 0, 1, CURRENT_TIMESTAMP)`,
        [sid]
      );
    } else {
      await pool.execute(
        `UPDATE direct_chat_threads
         SET status = 'active',
             unread_for_admin = 0,
             unread_for_user = unread_for_user + 1,
             last_message_at = CURRENT_TIMESTAMP
         WHERE session_id = ?`,
        [sid]
      );
    }

    const [ins] = await pool.execute(
      "INSERT INTO direct_chat_messages(session_id, sender, message_content) VALUES(?, 'admin', ?)",
      [sid, clean]
    );
    const [[message]] = await pool.execute(
      "SELECT message_id, session_id, sender, message_content, created_at FROM direct_chat_messages WHERE message_id = ?",
      [ins.insertId]
    );
    const [[thread]] = await pool.execute("SELECT * FROM direct_chat_threads WHERE session_id = ?", [sid]);

    res.status(201).json({ success: true, message, thread });
  } catch (e) {
    console.error("Admin live-chat reply error:", e);
    res.status(e.statusCode || 500).json({ error: e.message || "Không gửi được phản hồi cho người dùng." });
  }
});

app.patch("/api/admin/live-chat/:sessionId/status", requireAdmin, async (req, res) => {
  try {
    await ensureSchema();
    const sid = sanitizeSessionId(req.params.sessionId);
    const status = req.body?.status;
    if (!["waiting", "active", "closed"].includes(status)) {
      return res.status(400).json({ error: "Trạng thái không hợp lệ." });
    }

    const [threads] = await pool.execute("SELECT * FROM direct_chat_threads WHERE session_id = ?", [sid]);
    if (!threads.length) {
      return res.status(404).json({ error: "Không tìm thấy phiên hội thoại." });
    }

    const prevStatus = threads[0].status;
    await pool.execute(
      "UPDATE direct_chat_threads SET status = ?, unread_for_admin = 0 WHERE session_id = ?",
      [status, sid]
    );

    if (prevStatus !== status) {
      const systemNote =
        status === "active"
          ? "Admin đã tiếp nhận cuộc trò chuyện trực tiếp."
          : status === "closed"
          ? "Admin đã đánh dấu hoàn tất phiên hỗ trợ. Bạn có thể gửi tin nhắn mới nếu cần mở lại."
          : "Phiên hỗ trợ đã chuyển về trạng thái chờ.";
      await pool.execute(
        "INSERT INTO direct_chat_messages(session_id, sender, message_content) VALUES(?, 'system', ?)",
        [sid, systemNote]
      );
    }

    const [[thread]] = await pool.execute("SELECT * FROM direct_chat_threads WHERE session_id = ?", [sid]);
    res.json({ success: true, thread });
  } catch (e) {
    console.error("Admin status update error:", e);
    res.status(e.statusCode || 500).json({ error: e.message || "Không cập nhật được trạng thái hội thoại." });
  }
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`ListenUp đang chạy tại http://localhost:${PORT}`));
}

module.exports = { app, buildSystemPrompt, normalizeContents, formatAssessmentContext };
