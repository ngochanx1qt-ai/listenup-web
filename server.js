require("dotenv").config();
const express = require("express");
const cors = require("cors");
const mysql = require("mysql2/promise");

const app = express();
const PORT = process.env.PORT || 3000;
app.use(cors());
app.use(express.json({ limit: "30kb" }));
app.use(express.static(__dirname));

const pool = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  port: process.env.DB_PORT || 4000,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "listenup_stem",
  ssl: { rejectUnauthorized: true },
  waitForConnections: true,
  connectionLimit: 10
});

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

async function ensureSession(id) {
  const safe = String(id || "").trim().slice(0, 32);
  if (!safe) throw new Error("Thiếu mã phiên.");
  await pool.execute("INSERT IGNORE INTO anonymous_sessions(session_id) VALUES(?)", [safe]);
  return safe;
}

app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true, database: "connected", aiConfigured: Boolean(process.env.GEMINI_API_KEY) });
  } catch (e) {
    res.status(503).json({ ok: false, database: "disconnected" });
  }
});

app.post("/api/messages", async (req, res) => {
  try {
    const { sessionId, topic, sender = "user", content } = req.body;
    if (!["bullying", "stress", "career"].includes(topic) || !["user", "lumi"].includes(sender) || !String(content || "").trim()) {
      return res.status(400).json({ error: "Dữ liệu tin nhắn không hợp lệ." });
    }
    const sid = await ensureSession(sessionId);
    const [r] = await pool.execute(
      "INSERT INTO counseling_logs(session_id,topic,sender,message_content) VALUES(?,?,?,?)",
      [sid, topic, sender, String(content).slice(0, 4000)]
    );
    res.status(201).json({ success: true, id: r.insertId });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Không lưu được tin nhắn. Kiểm tra kết nối MySQL." });
  }
});

app.post("/api/chat", async (req, res) => {
  try {
    const { sessionId, topic, message, history = [], careerContext = null } = req.body;
    if (!["bullying", "stress", "career"].includes(topic) || !String(message || "").trim()) {
      return res.status(400).json({ error: "Thiếu chủ đề hoặc nội dung." });
    }

    let dbAssessment = null;
    try {
      const sid = await ensureSession(sessionId);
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

    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({ error: "Chưa cấu hình GEMINI_API_KEY trong file .env." });
    }

    const mergedAssessment = careerContext || dbAssessment
      ? { ...(dbAssessment || {}), ...(careerContext || {}) }
      : null;

    const system = buildSystemPrompt(topic, mergedAssessment);
    const contents = normalizeContents(history, message);

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`;
    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents,
        generationConfig: { temperature: 0.7, maxOutputTokens: 850 }
      })
    });

    const data = await upstream.json();
    if (!upstream.ok) {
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
    } = req.body;
    const code = String(riasecCode || "").toUpperCase();
    if (!/^[RIASEC]{1,3}$/.test(code) || new Set(code).size !== code.length) {
      return res.status(400).json({ error: "Mã RIASEC không hợp lệ." });
    }
    const sid = await ensureSession(sessionId);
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
    res.status(500).json({ error: "Không lưu được kết quả khảo sát." });
  }
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`ListenUp đang chạy tại http://localhost:${PORT}`));
}

module.exports = { app, buildSystemPrompt, normalizeContents, formatAssessmentContext };
