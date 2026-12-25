const API = window.location.protocol === "file:"
  ? "https://listenup-lumi.onrender.com/api"
  : "/api";

const STORAGE_SID_KEY = "listenup_session_id";
const STORAGE_TOK_KEY = "listenup_session_token";

function generateRandomId(prefix, len) {
  const bytes = new Uint8Array(Math.ceil(len / 2));
  crypto.getRandomValues(bytes);
  return prefix + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, len);
}

function loadOrCreateSession() {
  let sid = localStorage.getItem(STORAGE_SID_KEY);
  let tok = localStorage.getItem(STORAGE_TOK_KEY);
  if (!sid || !/^[a-zA-Z0-9_-]{6,32}$/.test(sid)) {
    sid = generateRandomId("anon_", 24);
    localStorage.setItem(STORAGE_SID_KEY, sid);
  }
  if (!tok || tok.length < 16) {
    tok = generateRandomId("tok_", 32);
    localStorage.setItem(STORAGE_TOK_KEY, tok);
  }
  return { sid, tok };
}

let { sid: sessionId, tok: sessionToken } = loadOrCreateSession();
const $ = (id) => document.getElementById(id);

function sessionHeaders(extra = {}) {
  return {
    "Content-Type": "application/json",
    "X-Session-Token": sessionToken,
    ...extra
  };
}

function renderSessionBadges() {
  if ($("aside-session-id")) $("aside-session-id").textContent = sessionId;
  if ($("live-session-code")) $("live-session-code").textContent = sessionId;
}

let currentTopic = "";
let conversationHistory = [];
let surveyData = { strongSubjects: "", targetField: "", priority: "both", skipped: false };
let latestAssessment = null;
let mascotTimer = null;
let listenDebounce = null;
let livePollTimer = null;
let currentLiveThread = null;

const topicNames = {
  bullying: "Bạo lực học đường",
  stress: "Khúc mắc & suy nghĩ tiêu cực",
  career: "Định hướng tổ hợp & ngành nghề"
};

const questionBank = [
  {
    prompt: "Trong một dự án ở trường, bạn muốn đảm nhận công việc nào nhất?",
    options: [
      ["R", "A. Lắp ráp, thiết kế mô hình hoặc thiết bị."],
      ["I", "B. Tìm hiểu nguyên lý và phân tích dữ liệu."],
      ["A", "C. Thiết kế hình ảnh, nội dung sáng tạo."],
      ["S", "D. Hỗ trợ và phối hợp các thành viên."],
      ["E", "E. Lên kế hoạch và điều hành nhóm."],
      ["C", "F. Quản lý tài liệu, số liệu và tiến độ."]
    ]
  },
  {
    prompt: "Bạn thích hoạt động nào trong thời gian rảnh?",
    options: [
      ["R", "A. Sửa chữa đồ vật, làm sản phẩm thủ công."],
      ["I", "B. Đọc sách khoa học, tìm hiểu kiến thức mới."],
      ["A", "C. Vẽ, viết, chụp ảnh hoặc sáng tạo nội dung."],
      ["S", "D. Tham gia hoạt động tình nguyện."],
      ["E", "E. Tổ chức sự kiện, dẫn dắt hoạt động."],
      ["C", "F. Sắp xếp đồ đạc, lập kế hoạch cá nhân."]
    ]
  },
  {
    prompt: "Môn học hoặc lĩnh vực nào khiến bạn hứng thú nhất?",
    options: [
      ["R", "A. Công nghệ, kỹ thuật, cơ khí."],
      ["I", "B. Toán học, khoa học, nghiên cứu."],
      ["A", "C. Mỹ thuật, văn học, âm nhạc."],
      ["S", "D. Tâm lý học, giáo dục, xã hội."],
      ["E", "E. Kinh tế, quản trị, kinh doanh."],
      ["C", "F. Tin học văn phòng, kế toán, thống kê."]
    ]
  },
  {
    prompt: "Khi gặp một vấn đề khó, bạn thường muốn làm gì?",
    options: [
      ["R", "A. Thử nghiệm cách giải quyết trực tiếp."],
      ["I", "B. Phân tích nguyên nhân và tìm quy luật."],
      ["A", "C. Nghĩ ra một cách giải quyết độc đáo."],
      ["S", "D. Trao đổi với người khác để tìm hướng giải quyết."],
      ["E", "E. Đưa ra quyết định và phân công công việc."],
      ["C", "F. Thu thập thông tin rồi xử lý theo trình tự."]
    ]
  },
  {
    prompt: "Môi trường làm việc lý tưởng của bạn là gì?",
    options: [
      ["R", "A. Phòng thí nghiệm kỹ thuật, xưởng hoặc công trường."],
      ["I", "B. Phòng nghiên cứu, phân tích dữ liệu."],
      ["A", "C. Không gian sáng tạo, linh hoạt."],
      ["S", "D. Trường học, bệnh viện hoặc tổ chức cộng đồng."],
      ["E", "E. Doanh nghiệp, môi trường cạnh tranh."],
      ["C", "F. Văn phòng có quy trình rõ ràng."]
    ]
  },
  {
    prompt: "Bạn cảm thấy tự tin nhất khi nào?",
    options: [
      ["R", "A. Tự tay tạo ra một sản phẩm hữu ích."],
      ["I", "B. Giải được một bài toán khó."],
      ["A", "C. Tạo ra ý tưởng hoặc tác phẩm độc đáo."],
      ["S", "D. Giúp người khác tiến bộ."],
      ["E", "E. Thuyết phục mọi người đồng ý với ý tưởng."],
      ["C", "F. Hoàn thành công việc chính xác, đúng hạn."]
    ]
  },
  {
    prompt: "Nếu được tham gia một cuộc thi, bạn chọn lĩnh vực nào?",
    options: [
      ["R", "A. Robot, chế tạo hoặc kỹ thuật."],
      ["I", "B. Khoa học, nghiên cứu hoặc công nghệ."],
      ["A", "C. Thiết kế, nghệ thuật hoặc truyền thông."],
      ["S", "D. Dự án cộng đồng, giáo dục."],
      ["E", "E. Khởi nghiệp, kinh doanh hoặc tranh biện."],
      ["C", "F. Phân tích dữ liệu, quản lý hoặc thống kê."]
    ]
  },
  {
    prompt: "Bạn thích kiểu công việc nào hơn?",
    options: [
      ["R", "A. Có sản phẩm cụ thể sau khi hoàn thành."],
      ["I", "B. Cần tư duy logic và khám phá."],
      ["A", "C. Có nhiều không gian thể hiện cá tính."],
      ["S", "D. Được giao tiếp và giúp đỡ mọi người."],
      ["E", "E. Có cơ hội lãnh đạo và phát triển."],
      ["C", "F. Có quy trình và tiêu chí đánh giá rõ ràng."]
    ]
  },
  {
    prompt: "Khi làm việc nhóm, bạn thường đảm nhận vai trò nào?",
    options: [
      ["R", "A. Thực hiện phần kỹ thuật, thực hành."],
      ["I", "B. Tìm kiếm thông tin và phân tích."],
      ["A", "C. Đưa ra ý tưởng mới, thiết kế."],
      ["S", "D. Kết nối và hỗ trợ thành viên."],
      ["E", "E. Điều phối, phân công và quyết định."],
      ["C", "F. Ghi chép, kiểm tra và tổng hợp."]
    ]
  },
  {
    prompt: "Điều gì khiến bạn cảm thấy công việc có ý nghĩa?",
    options: [
      ["R", "A. Tạo ra sản phẩm có giá trị thực tế."],
      ["I", "B. Khám phá kiến thức và tìm ra lời giải."],
      ["A", "C. Được tự do sáng tạo."],
      ["S", "D. Mang lại lợi ích cho cộng đồng."],
      ["E", "E. Đạt được thành tựu và tạo ảnh hưởng."],
      ["C", "F. Hoàn thành nhiệm vụ chính xác, hiệu quả."]
    ]
  },
  {
    prompt: "Bạn muốn phát triển kỹ năng nào nhất?",
    options: [
      ["R", "A. Vận hành máy móc, thiết bị và công nghệ."],
      ["I", "B. Nghiên cứu, phân tích và giải quyết vấn đề."],
      ["A", "C. Sáng tạo và thiết kế."],
      ["S", "D. Giao tiếp, tư vấn và giảng dạy."],
      ["E", "E. Lãnh đạo, đàm phán và quản lý."],
      ["C", "F. Tổ chức, thống kê và xử lý dữ liệu."]
    ]
  },
  {
    prompt: "Nếu được lựa chọn một dự án dài hạn, bạn sẽ chọn gì?",
    options: [
      ["R", "A. Chế tạo mô hình nhà thông minh."],
      ["I", "B. Nghiên cứu ứng dụng trí tuệ nhân tạo."],
      ["A", "C. Xây dựng thương hiệu sáng tạo."],
      ["S", "D. Phát triển chương trình hỗ trợ học sinh."],
      ["E", "E. Xây dựng kế hoạch kinh doanh."],
      ["C", "F. Thiết kế hệ thống quản lý dữ liệu."]
    ]
  },
  {
    prompt: "Bạn thường thích giải quyết loại công việc nào?",
    options: [
      ["R", "A. Công việc cần thao tác và kỹ năng thực hành."],
      ["I", "B. Công việc cần suy luận và nghiên cứu."],
      ["A", "C. Công việc cần ý tưởng mới."],
      ["S", "D. Công việc liên quan đến con người."],
      ["E", "E. Công việc cần quyết đoán và thuyết phục."],
      ["C", "F. Công việc cần tính chính xác và trật tự."]
    ]
  },
  {
    prompt: "Nếu có cơ hội thực tập, bạn muốn đến đâu?",
    options: [
      ["R", "A. Doanh nghiệp sản xuất, kỹ thuật."],
      ["I", "B. Viện nghiên cứu hoặc trung tâm công nghệ."],
      ["A", "C. Công ty thiết kế, truyền thông."],
      ["S", "D. Trường học hoặc tổ chức xã hội."],
      ["E", "E. Công ty kinh doanh, quản trị."],
      ["C", "F. Ngân hàng, kế toán hoặc hành chính."]
    ]
  },
  {
    prompt: "Trong tương lai, điều gì khiến bạn hào hứng nhất?",
    options: [
      ["R", "A. Được chế tạo, xây dựng và vận hành công nghệ."],
      ["I", "B. Được khám phá, nghiên cứu và phát minh."],
      ["A", "C. Được sáng tạo và thể hiện bản thân."],
      ["S", "D. Được giúp đỡ, đào tạo và kết nối con người."],
      ["E", "E. Được lãnh đạo, kinh doanh và tạo thành tựu."],
      ["C", "F. Được quản lý hệ thống và tối ưu quy trình."]
    ]
  }
];

const groupInfo = {
  R: {
    name: "Kỹ thuật – Thực hành (Realistic)",
    desc: "Cậu có thiên hướng thích thao tác trực tiếp với thiết bị, công nghệ, vật liệu và tạo ra sản phẩm cụ thể.",
    majors: "Kỹ thuật cơ khí, Điện – Điện tử, Tự động hóa, Công nghệ ô tô, Kỹ thuật xây dựng, IoT & Robotics."
  },
  I: {
    name: "Nghiên cứu – Khám phá (Investigative)",
    desc: "Cậu nổi bật ở tư duy logic, phân tích nguyên nhân, quan sát quy luật và giải quyết vấn đề chuyên sâu.",
    majors: "Khoa học máy tính, Trí tuệ nhân tạo, Khoa học dữ liệu, Công nghệ sinh học, Y – Dược, Nghiên cứu khoa học."
  },
  A: {
    name: "Nghệ thuật – Sáng tạo (Artistic)",
    desc: "Cậu thích thể hiện cá tính, giàu trí tưởng tượng, yêu cái đẹp và phát huy tốt trong môi trường linh hoạt.",
    majors: "Thiết kế đồ họa, Truyền thông đa phương tiện, Kiến trúc, Báo chí – Sáng tạo nội dung, Ngôn ngữ, Mỹ thuật."
  },
  S: {
    name: "Xã hội – Hỗ trợ (Social)",
    desc: "Cậu nhạy bén với con người, thích lắng nghe, giảng dạy, kết nối và tạo giá trị tích cực cho cộng đồng.",
    majors: "Tâm lý học, Sư phạm, Công tác xã hội, Điều dưỡng, Y tế cộng đồng, Quan hệ công chúng."
  },
  E: {
    name: "Quản lý – Thuyết phục (Enterprising)",
    desc: "Cậu có tố chất chủ động, thích điều phối nhóm, đề xuất ý tưởng, đàm phán và chinh phục mục tiêu.",
    majors: "Quản trị kinh doanh, Marketing, Kinh doanh quốc tế, Luật kinh tế, Thương mại điện tử, Quản trị nhân lực."
  },
  C: {
    name: "Nghiệp vụ – Tổ chức (Conventional)",
    desc: "Cậu cẩn thận, làm việc có hệ thống, yêu sự chính xác và phù hợp với dữ liệu, quy trình, số liệu.",
    majors: "Kế toán, Kiểm toán, Tài chính – Ngân hàng, Logistics, Phân tích nghiệp vụ (BA), Quản trị hệ thống."
  }
};

const COMBINATION_CATALOG = [
  {
    id: "KHTN-KT",
    shortLabel: "KHTN Kỹ thuật (Lí – Hóa – Tin/Công nghệ)",
    highSchoolCombo: "Vật lí – Hóa học – Tin học (hoặc Công nghệ)",
    examBlocks: "A00 (Toán – Lí – Hóa), A01 (Toán – Lí – Anh)",
    groups: { R: 1.0, I: 0.95, C: 0.45 },
    subjects: ["toán", "vật lí", "vật lý", "lý", "hóa", "tin học", "công nghệ"],
    fields: ["công nghệ", "kỹ thuật", "cơ khí", "điện", "robot", "ai", "phần mềm", "cntt", "xây dựng", "ô tô"],
    majors: "Công nghệ thông tin, Kỹ thuật cơ khí, Điện – Tự động hóa, Khoa học máy tính, Kiến trúc kỹ thuật"
  },
  {
    id: "KHTN-YS",
    shortLabel: "KHTN Sinh – Y (Vật lí – Hóa học – Sinh học)",
    highSchoolCombo: "Vật lí – Hóa học – Sinh học",
    examBlocks: "B00 (Toán – Hóa – Sinh), A00, D07 (Toán – Hóa – Anh)",
    groups: { I: 1.0, S: 0.75, R: 0.5 },
    subjects: ["toán", "sinh", "hóa", "vật lí", "vật lý"],
    fields: ["y", "dược", "bác sĩ", "điều dưỡng", "sinh học", "sức khỏe", "nông nghiệp", "môi trường"],
    majors: "Y khoa, Dược học, Điều dưỡng, Công nghệ sinh học, Kỹ thuật y sinh, Dinh dưỡng"
  },
  {
    id: "KT-CN-SO",
    shortLabel: "Công nghệ & Kinh tế số (Tin học – Vật lí/Địa lí – GDKT&PL)",
    highSchoolCombo: "Tin học – GDKT&PL – Vật lí (hoặc Địa lí)",
    examBlocks: "A01 (Toán – Lí – Anh), D01 (Toán – Văn – Anh), D07",
    groups: { I: 0.85, C: 0.9, E: 0.8 },
    subjects: ["toán", "tiếng anh", "anh", "tin học", "gdkt", "địa lí", "địa lý"],
    fields: ["dữ liệu", "fintech", "tài chính", "ngân hàng", "kế toán", "thương mại điện tử", "logistics", "it", "quản trị"],
    majors: "Khoa học dữ liệu, Hệ thống thông tin quản lý, Fintech, Tài chính – Ngân hàng, Thương mại điện tử, Logistics"
  },
  {
    id: "KHXH-NV",
    shortLabel: "KHXH Nhân văn (Sử – Địa – GDKT&PL)",
    highSchoolCombo: "Lịch sử – Địa lí – GDKT&PL",
    examBlocks: "C00 (Văn – Sử – Địa), D14 (Văn – Sử – Anh), D15 (Văn – Địa – Anh)",
    groups: { S: 1.0, A: 0.75, E: 0.55 },
    subjects: ["ngữ văn", "văn", "lịch sử", "sử", "địa lí", "địa lý", "gdkt", "tiếng anh"],
    fields: ["sư phạm", "tâm lý", "luật", "báo chí", "truyền thông", "du lịch", "xã hội", "giáo dục"],
    majors: "Tâm lý học, Sư phạm, Luật, Báo chí – Truyền thông, Du lịch, Công tác xã hội"
  },
  {
    id: "KD-QT",
    shortLabel: "Kinh tế – Quản trị (Địa lí – GDKT&PL – Tin học)",
    highSchoolCombo: "Địa lí – GDKT&PL – Tin học (kết hợp Toán, Văn, Anh)",
    examBlocks: "D01 (Toán – Văn – Anh), A01, D07, C01",
    groups: { E: 1.0, C: 0.85, S: 0.65 },
    subjects: ["toán", "ngữ văn", "tiếng anh", "gdkt", "địa lí", "tin học"],
    fields: ["kinh doanh", "marketing", "quản trị", "nhân sự", "luật kinh tế", "kinh tế", "kiểm toán", "ngoại thương"],
    majors: "Quản trị kinh doanh, Marketing, Kinh doanh quốc tế, Kế toán – Kiểm toán, Luật kinh tế, Quản trị nhân lực"
  },
  {
    id: "NT-ST",
    shortLabel: "Sáng tạo & Nghệ thuật (Mỹ thuật/Âm nhạc – Tin học – Địa lí/Sử)",
    highSchoolCombo: "Mỹ thuật hoặc Âm nhạc – Tin học – Lịch sử (hoặc Địa lí)",
    examBlocks: "H00, V00, D01 (Toán – Văn – Anh), R00",
    groups: { A: 1.0, R: 0.6, E: 0.6 },
    subjects: ["ngữ văn", "mỹ thuật", "âm nhạc", "tiếng anh", "tin học", "lịch sử"],
    fields: ["thiết kế", "đồ họa", "kiến trúc", "nghệ thuật", "âm nhạc", "nội dung", "thương hiệu", "media", "thời trang"],
    majors: "Thiết kế đồ họa, Truyền thông đa phương tiện, Kiến trúc, Thiết kế nội thất, Quan hệ công chúng, Ngôn ngữ"
  }
];

const SUBJECT_AFFINITY = [
  { keywords: ["toán"], groups: ["I", "C", "E"] },
  { keywords: ["vật lí", "vật lý", "lý"], groups: ["R", "I"] },
  { keywords: ["hóa"], groups: ["I", "R"] },
  { keywords: ["sinh"], groups: ["I", "S"] },
  { keywords: ["tin học", "tin"], groups: ["I", "R", "C"] },
  { keywords: ["công nghệ"], groups: ["R", "I"] },
  { keywords: ["ngữ văn", "văn"], groups: ["A", "S", "E"] },
  { keywords: ["tiếng anh", "anh"], groups: ["A", "E", "S"] },
  { keywords: ["lịch sử", "sử"], groups: ["S", "A"] },
  { keywords: ["địa lí", "địa lý", "địa"], groups: ["S", "E", "C"] },
  { keywords: ["gdkt", "kinh tế"], groups: ["E", "C", "S"] },
  { keywords: ["mỹ thuật", "âm nhạc", "vẽ"], groups: ["A"] }
];

const MASCOT_STATES = {
  idle: {
    status: "Đang đồng hành",
    mood: "Một cuộc trò chuyện nhỏ có thể là bước đầu để mọi thứ rõ ràng hơn."
  },
  listening: {
    status: "Đang chăm chú lắng nghe",
    mood: "Cậu cứ chia sẻ theo nhịp của mình nhé, tớ đang theo dõi cùng cậu đây."
  },
  thinking: {
    status: "Đang suy nghĩ...",
    mood: "Lumi đang tổng hợp góc nhìn phù hợp nhất với câu chuyện của cậu."
  },
  responding: {
    status: "Đã có phản hồi",
    mood: "Cậu xem gợi ý mới từ Lumi nhé, có điểm nào chưa rõ cứ hỏi tiếp nha!"
  },
  celebrating: {
    status: "Hoàn thành khảo sát!",
    mood: "Tuyệt vời! Tớ đã phân tích xong thiên hướng tổ hợp và ngành nghề cho cậu rồi."
  }
};

function setMascotState(state = "idle", durationMs = 0) {
  clearTimeout(mascotTimer);
  const validState = MASCOT_STATES[state] ? state : "idle";
  const allStateClasses = ["is-idle", "is-listening", "is-thinking", "is-responding", "is-celebrating"];

  const heroStage = $("hero-mascot-stage");
  const asideWrap = $("aside-mascot-wrap");
  const asideStatus = $("aside-status");

  if (heroStage) {
    heroStage.classList.remove(...allStateClasses);
    heroStage.classList.add(validState === "celebrating" || validState === "listening" ? `is-${validState}` : "is-idle");
  }

  if (asideWrap) {
    asideWrap.classList.remove(...allStateClasses);
    asideWrap.classList.add(`is-${validState}`);
  }

  if (asideStatus) {
    asideStatus.classList.remove(...allStateClasses);
    asideStatus.classList.add(`is-${validState}`);
  }

  if ($("aside-status-text")) $("aside-status-text").textContent = MASCOT_STATES[validState].status;
  if ($("aside-mood")) $("aside-mood").textContent = MASCOT_STATES[validState].mood;

  if (durationMs > 0 && validState !== "idle") {
    mascotTimer = setTimeout(() => setMascotState("idle"), durationMs);
  }
}

function addMessage(sender, content, extraClass = "") {
  const div = document.createElement("div");
  div.className = `msg ${sender}${extraClass ? " " + extraClass : ""}`;
  const label = document.createElement("span");
  label.className = "msg-label";
  label.textContent = sender === "lumi" ? "LUMI" : "BẠN";
  const body = document.createElement("div");
  body.textContent = content;
  div.append(label, body);
  $("chat-box").appendChild(div);
  $("chat-box").scrollTop = $("chat-box").scrollHeight;
}

async function saveMessage(sender, content) {
  try {
    await fetch(`${API}/messages`, {
      method: "POST",
      headers: sessionHeaders(),
      body: JSON.stringify({ sessionId, topic: currentTopic, sender, content })
    });
  } catch (e) {
    console.warn("Không lưu được tin nhắn:", e.message);
  }
}

function introFor(topic) {
  return {
    bullying:
      "Cảm ơn cậu đã tin tưởng chia sẻ với Lumi. Mọi thông tin cậu kể tại đây đều được giữ riêng tư và không phán xét. Trước hết, cậu có đang ở nơi an toàn không? Nếu đang có nguy cơ bị tổn thương, hãy tìm đến thầy cô, người thân hoặc người lớn đáng tin cậy gần nhất ngay nhé. Cậu có thể kể cho tớ nghe điều gì đã xảy ra không?",
    stress:
      "Tớ đang lắng nghe cậu đây. Ở tuổi THPT, áp lực từ bài vở, kỳ vọng hay những mâu thuẫn khó nói đôi khi khiến mình thấy rất ngột ngạt. Cậu không cần phải gồng lên hay sắp xếp câu chữ thật hay đâu — điều gì đang làm cậu trăn trở nhất lúc này?",
    career:
      "Rất nhiều bạn học sinh cũng từng bối rối trước lựa chọn tổ hợp môn và ngành nghề giống cậu. Mình sẽ cùng nhau đối chiếu giữa sở thích, môn học thế mạnh và mong muốn hiện tại của cậu nhé. Cậu có thể trả lời 2 câu hỏi ngắn bên dưới hoặc bấm bỏ qua để vào thẳng 15 câu trắc nghiệm RIASEC!"
  }[topic];
}

function renderQuickPrompts(prompts) {
  const container = $("quick-prompts");
  if (!container) return;
  container.innerHTML = "";
  if (!prompts || !prompts.length) {
    container.classList.add("hidden");
    return;
  }
  prompts.forEach((text) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "quick-prompt-btn";
    btn.textContent = text;
    btn.addEventListener("click", () => {
      $("user-message").value = text;
      $("chat-form").requestSubmit();
    });
    container.appendChild(btn);
  });
  container.classList.remove("hidden");
}

function defaultPromptsForTopic(topic) {
  if (topic === "bullying") {
    return [
      "Tớ bị bạn bè cô lập và nói xấu trên mạng",
      "Tớ ngại nói với thầy cô vì sợ mọi chuyện tệ hơn",
      "Tớ chứng kiến bạn khác bị bắt nạt thì nên làm gì?"
    ];
  }
  if (topic === "stress") {
    return [
      "Tớ học mãi mà vẫn sợ không đạt kỳ vọng",
      "Tớ đang mâu thuẫn với gia đình về chuyện học",
      "Tớ thấy kiệt sức và mất động lực gần đây"
    ];
  }
  return [];
}

document.querySelectorAll(".topic-card").forEach((btn) => {
  btn.addEventListener("mouseenter", () => setMascotState("listening"));
  btn.addEventListener("mouseleave", () => setMascotState("idle"));
  btn.addEventListener("click", () => {
    currentTopic = btn.dataset.topic;
    conversationHistory = [];
    latestAssessment = null;
    $("topic-selector").classList.add("hidden");
    $("workspace").classList.remove("hidden");
    $("current-topic-label").textContent = topicNames[currentTopic];
    $("chat-box").innerHTML = "";
    $("career-survey").classList.toggle("hidden", currentTopic !== "career");
    $("riasec-test").classList.add("hidden");
    $("chat-form").classList.toggle("hidden", currentTopic === "career");

    const intro = introFor(currentTopic);
    addMessage("lumi", intro);
    renderQuickPrompts(defaultPromptsForTopic(currentTopic));
    setMascotState(currentTopic === "career" ? "listening" : "idle");
    window.scrollTo({ top: $("workspace").offsetTop - 20, behavior: "smooth" });
  });
});

$("btn-back").addEventListener("click", () => {
  $("workspace").classList.add("hidden");
  $("topic-selector").classList.remove("hidden");
  $("chat-box").innerHTML = "";
  renderQuickPrompts([]);
  setMascotState("idle");
  window.scrollTo({ top: $("home").offsetTop, behavior: "smooth" });
});

$("theme-toggle").addEventListener("click", () => document.body.classList.toggle("dark"));

$("user-message").addEventListener("input", () => {
  if ($("user-message").value.trim()) {
    setMascotState("listening");
    clearTimeout(listenDebounce);
    listenDebounce = setTimeout(() => {
      if ($("typing").classList.contains("hidden")) setMascotState("idle");
    }, 1800);
  }
});

$("chat-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("user-message");
  const message = input.value.trim();
  if (!message) return;

  addMessage("user", message);
  input.value = "";
  renderQuickPrompts([]);
  $("typing").classList.remove("hidden");
  $("chat-form").querySelector("button").disabled = true;
  setMascotState("thinking");

  await saveMessage("user", message);
  conversationHistory.push({ role: "user", text: message });

  try {
    const response = await fetch(`${API}/chat`, {
      method: "POST",
      headers: sessionHeaders(),
      body: JSON.stringify({
        sessionId,
        topic: currentTopic,
        message,
        history: conversationHistory.slice(-16),
        careerContext: latestAssessment
      })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Lumi chưa kết nối được với AI.");

    addMessage("lumi", data.reply);
    conversationHistory.push({ role: "model", text: data.reply });
    await saveMessage("lumi", data.reply);
    setMascotState("responding", 1700);
  } catch (err) {
    addMessage(
      "lumi",
      `Tớ chưa kết nối được với máy chủ AI. ${err.message} Cậu kiểm tra server và API key trong file .env nhé.`
    );
    setMascotState("idle");
  } finally {
    $("typing").classList.add("hidden");
    $("chat-form").querySelector("button").disabled = false;
    input.focus();
  }
});

function syncSubjectChipsFromInput() {
  const raw = ($("strong-subjects").value || "").toLowerCase();
  document.querySelectorAll("#subject-chips .chip-btn").forEach((chip) => {
    const subj = chip.dataset.subject.toLowerCase();
    const matched = subj === "mỹ thuật / âm nhạc"
      ? raw.includes("mỹ thuật") || raw.includes("âm nhạc")
      : raw.includes(subj);
    chip.classList.toggle("active", matched);
  });
}

document.querySelectorAll("#subject-chips .chip-btn").forEach((chip) => {
  chip.addEventListener("click", () => {
    const subject = chip.dataset.subject;
    const current = $("strong-subjects")
      .value.split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const existsIndex = current.findIndex((s) => s.toLowerCase() === subject.toLowerCase());
    if (existsIndex >= 0) {
      current.splice(existsIndex, 1);
    } else {
      current.push(subject);
    }
    $("strong-subjects").value = current.join(", ");
    syncSubjectChipsFromInput();
    setMascotState("listening", 1500);
  });
});

if ($("strong-subjects")) {
  $("strong-subjects").addEventListener("input", syncSubjectChipsFromInput);
}

function showQuestions() {
  const root = $("questions-container");
  root.innerHTML = "";
  questionBank.forEach((item, i) => {
    const card = document.createElement("section");
    card.className = "question-card";
    const p = document.createElement("p");
    p.textContent = `Câu ${i + 1}. ${item.prompt}`;
    const options = document.createElement("div");
    options.className = "answer-options";

    item.options.forEach(([group, labelText]) => {
      const l = document.createElement("label");
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = `q${i + 1}`;
      radio.value = group;
      radio.required = true;
      radio.addEventListener("change", () => {
        options.querySelectorAll("label").forEach((lbl) => lbl.classList.remove("selected"));
        l.classList.add("selected");
        updateProgress();
        setMascotState("listening", 1200);
      });
      const textSpan = document.createElement("span");
      textSpan.textContent = labelText;
      l.append(radio, textSpan);
      options.append(l);
    });

    card.append(p, options);
    root.append(card);
  });
  updateProgress();
}

function updateProgress() {
  const total = questionBank.length;
  const count = questionBank.filter((_, i) => document.querySelector(`input[name="q${i + 1}"]:checked`)).length;
  $("question-progress").textContent = `${count}/${total} câu đã trả lời`;
  $("progress-fill").style.width = `${(count / total) * 100}%`;
  $("riasec-submit").disabled = count !== total;
}

function startTest() {
  $("career-survey").classList.add("hidden");
  $("riasec-test").classList.remove("hidden");
  $("chat-form").classList.add("hidden");
  renderQuickPrompts([]);
  showQuestions();
  addMessage(
    "lumi",
    "Cậu hãy chọn 1 phương án gần với bản thân nhất ở từng câu trong 15 câu dưới đây nhé. Không có đáp án nào tốt hơn đáp án nào — hãy chọn theo cảm nhận thật của cậu."
  );
  setMascotState("listening");
}

$("career-survey").addEventListener("submit", (e) => {
  e.preventDefault();
  surveyData = {
    strongSubjects: $("strong-subjects").value.trim(),
    targetField: $("target-field").value.trim(),
    priority: document.querySelector('input[name="priority"]:checked')?.value || "both",
    skipped: false
  };
  startTest();
});

$("btn-skip-survey").addEventListener("click", () => {
  surveyData = { strongSubjects: "", targetField: "", priority: "both", skipped: true };
  startTest();
});

function computeSubjectAffinity(strongSubjectsText) {
  const text = (strongSubjectsText || "").toLowerCase();
  const bonus = { R: 0, I: 0, A: 0, S: 0, E: 0, C: 0 };
  if (!text) return bonus;
  SUBJECT_AFFINITY.forEach(({ keywords, groups }) => {
    if (keywords.some((kw) => text.includes(kw))) {
      groups.forEach((g, idx) => {
        bonus[g] += idx === 0 ? 0.35 : 0.18;
      });
    }
  });
  return bonus;
}

function recommendCombinations(scores, survey) {
  const totalQuestions = questionBank.length || 15;
  const subjLower = (survey.strongSubjects || "").toLowerCase();
  const fieldLower = (survey.targetField || "").toLowerCase();
  const priority = survey.priority || "both";

  const weightRiasec = priority === "interest" ? 1.35 : priority === "strength" ? 0.85 : 1.05;
  const weightSubject = priority === "strength" ? 1.45 : priority === "interest" ? 0.75 : 1.1;

  const rankedCombos = COMBINATION_CATALOG.map((combo) => {
    let riasecFit = 0;
    Object.entries(combo.groups).forEach(([g, w]) => {
      riasecFit += ((scores[g] || 0) / totalQuestions) * w * 10;
    });

    const matchedSubjects = combo.subjects.filter((kw) => subjLower.includes(kw));
    const subjectFit = Math.min(matchedSubjects.length, 3) * 1.3;

    const matchedFields = combo.fields.filter((kw) => fieldLower.includes(kw));
    const fieldFit = Math.min(matchedFields.length, 2) * 1.45;

    const totalFit = riasecFit * weightRiasec + subjectFit * weightSubject + fieldFit;

    const reasons = [];
    const matchedGroupNames = Object.keys(combo.groups)
      .filter((g) => scores[g] > 0)
      .sort((a, b) => scores[b] - scores[a])
      .slice(0, 2);
    if (matchedGroupNames.length) {
      reasons.push(`hợp nhóm thiên hướng ${matchedGroupNames.join("–")} (${matchedGroupNames.map((g) => `${scores[g]}/15`).join(", ")})`);
    }
    if (matchedSubjects.length) {
      reasons.push(`phát huy môn thế mạnh (${survey.strongSubjects})`);
    }
    if (matchedFields.length) {
      reasons.push(`bám sát lĩnh vực cậu đang quan tâm (${survey.targetField})`);
    }

    return {
      ...combo,
      totalFit,
      reasonText: reasons.length ? reasons.join(", ") : "phù hợp với hồ sơ điểm RIASEC cân bằng hiện tại"
    };
  }).sort((a, b) => b.totalFit - a.totalFit);

  return rankedCombos.slice(0, 3);
}

$("riasec-test").addEventListener("submit", async (e) => {
  e.preventDefault();
  if ($("riasec-submit").disabled) return;

  setMascotState("thinking");
  const scores = { R: 0, I: 0, A: 0, S: 0, E: 0, C: 0 };
  questionBank.forEach((_, i) => {
    const picked = document.querySelector(`input[name="q${i + 1}"]:checked`);
    if (picked && scores[picked.value] !== undefined) {
      scores[picked.value] += 1;
    }
  });

  const subjectBonus = computeSubjectAffinity(surveyData.strongSubjects);
  const sorted = Object.entries(scores).sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return subjectBonus[b[0]] - subjectBonus[a[0]];
  });

  const top3 = sorted.slice(0, 3);
  const code = top3.map((x) => x[0]).join("");
  const topCombos = recommendCombinations(scores, surveyData);

  const priorityLabel = {
    interest: "Mong muốn & sở thích cá nhân",
    strength: "Thế mạnh học tập hiện tại",
    both: "Cân bằng cả sở thích và thế mạnh"
  }[surveyData.priority || "both"];

  const scoreSummary = sorted.map(([k, v]) => `${k}: ${v}`).join(" · ");
  const comboLines = topCombos
    .map(
      (c, idx) =>
        `${idx + 1}. Tổ hợp THPT gợi ý: ${c.highSchoolCombo}\n` +
        `   • Khối xét tuyển tham khảo: ${c.examBlocks}\n` +
        `   • Ngành nghề liên quan: ${c.majors}\n` +
        `   • Lý do phù hợp: ${c.reasonText}.`
    )
    .join("\n\n");

  const resultText =
    `🎉 Kết quả định hướng RIASEC của cậu: ${code}\n` +
    `Phân bố 15 câu: ${scoreSummary}\n\n` +
    `📌 3 nhóm nổi trội nhất:\n` +
    top3
      .map(([key, score], i) => `${i + 1}. ${groupInfo[key].name} (${score}/15 câu)\n   ${groupInfo[key].desc}`)
      .join("\n") +
    `\n\n📚 Gợi ý tổ hợp môn THPT & ngành nghề phù hợp:\n` +
    `• Môn học thế mạnh: ${surveyData.strongSubjects || "Chưa xác định (bỏ qua)"}\n` +
    `• Lĩnh vực quan tâm: ${surveyData.targetField || "Chưa xác định (bỏ qua)"}\n` +
    `• Tiêu chí ưu tiên: ${priorityLabel}\n\n` +
    `${comboLines}\n\n` +
    `💡 Lưu ý quan trọng: Kết quả trắc nghiệm và gợi ý trên chỉ mang tính khách quan để tham khảo, không thể thay thế hoàn toàn sự tư vấn của thầy cô giáo và gia đình. Cậu hãy chia sẻ thêm với bố mẹ, giáo viên chủ nhiệm hoặc hỏi tiếp Lumi ở khung chat bên dưới nếu còn băn khoăn về tổ hợp hay tương lai ngành nghề nhé!`;

  latestAssessment = {
    riasecCode: code,
    scores,
    strongSubjects: surveyData.strongSubjects || "Chưa xác định",
    targetField: surveyData.targetField || "Chưa xác định",
    priority: surveyData.priority || "both",
    skipped: Boolean(surveyData.skipped),
    suggestedCombinations: topCombos.map((c) => c.shortLabel).join(" | "),
    topCombos: topCombos.map((c) => ({
      highSchoolCombo: c.highSchoolCombo,
      examBlocks: c.examBlocks,
      majors: c.majors,
      reason: c.reasonText
    }))
  };

  $("riasec-test").classList.add("hidden");
  $("chat-form").classList.remove("hidden");
  addMessage("lumi", resultText, "result-msg");
  conversationHistory.push({ role: "model", text: resultText });
  await saveMessage("lumi", resultText);

  renderQuickPrompts([
    `Giải thích thêm vì sao tổ hợp ${topCombos[0].shortLabel} hợp với tớ`,
    "Tớ sợ chọn ngành có tuổi thọ ngắn hoặc dễ bị AI thay thế",
    "Nếu tớ yếu một môn trong tổ hợp gợi ý thì nên làm sao?"
  ]);

  setMascotState("celebrating", 2600);

  try {
    await fetch(`${API}/career-results`, {
      method: "POST",
      headers: sessionHeaders(),
      body: JSON.stringify({
        sessionId,
        surveyData,
        riasecCode: code,
        scores,
        priority: surveyData.priority || "both",
        suggestedCombinations: latestAssessment.suggestedCombinations,
        suggestedMajors: topCombos.map((c) => `${c.shortLabel}: ${c.majors}`).join(" | ")
      })
    });
  } catch (err) {
    console.warn("Không lưu được kết quả khảo sát", err);
  }

  $("chat-form").scrollIntoView({ behavior: "smooth", block: "center" });
});

// ---------- E-Commerce Style Direct Live Chat with Admin ----------

function formatShortTime(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

function isLiveWidgetOpen() {
  return !$("admin-chat-widget").classList.contains("hidden");
}

function updateUnreadBadge(count) {
  const badge = $("admin-chat-unread");
  const num = Number(count || 0);
  if (num > 0 && !isLiveWidgetOpen()) {
    badge.textContent = num > 9 ? "9+" : String(num);
    badge.classList.remove("hidden");
  } else {
    badge.classList.add("hidden");
  }
}

function renderLiveThread(thread, messages) {
  currentLiveThread = thread;
  const hasThread = Boolean(thread);

  $("live-request-form").classList.toggle("hidden", hasThread);
  $("live-thread-panel").classList.toggle("hidden", !hasThread);

  const headerStatus = $("live-header-status");
  if (!hasThread) {
    headerStatus.innerHTML = "<i></i> Sẵn sàng kết nối trực tiếp";
    updateUnreadBadge(0);
    return;
  }

  const banner = $("live-status-banner");
  banner.classList.remove("is-active", "is-closed");

  if (thread.status === "active") {
    headerStatus.innerHTML = "<i></i> Admin đang hỗ trợ trực tiếp";
    banner.textContent = "🟢 Admin đã tiếp nhận — Cậu có thể nhắn tin trực tiếp tại đây";
    banner.classList.add("is-active");
  } else if (thread.status === "closed") {
    headerStatus.innerHTML = "<i></i> Phiên hỗ trợ đã hoàn tất";
    banner.textContent = "✓ Phiên hỗ trợ đã đóng — Gửi tin nhắn mới để mở lại nếu cần";
    banner.classList.add("is-closed");
  } else {
    headerStatus.innerHTML = "<i></i> Đang chờ Admin tiếp nhận";
    banner.textContent = "⏳ Đã gửi yêu cầu — Admin sẽ phản hồi sớm nhất theo mã phiên";
  }

  updateUnreadBadge(thread.unread_for_user);

  const box = $("live-messages");
  const shouldStickBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  box.innerHTML = "";

  (messages || []).forEach((m) => {
    const item = document.createElement("div");
    item.className = `live-msg ${m.sender}`;

    if (m.sender !== "system") {
      const meta = document.createElement("div");
      meta.className = "live-msg-meta";
      const who = document.createElement("span");
      who.textContent = m.sender === "admin" ? "ADMIN" : "BẠN";
      const time = document.createElement("span");
      time.textContent = formatShortTime(m.created_at);
      meta.append(who, time);
      item.appendChild(meta);
    }

    const text = document.createElement("div");
    text.textContent = m.message_content;
    item.appendChild(text);
    box.appendChild(item);
  });

  if (shouldStickBottom || box.children.length <= 3) {
    box.scrollTop = box.scrollHeight;
  }
}

async function fetchLiveChat(markRead = isLiveWidgetOpen()) {
  try {
    const res = await fetch(
      `${API}/live-chat/messages?sessionId=${encodeURIComponent(sessionId)}&markRead=${markRead ? "1" : "0"}`,
      { headers: { "X-Session-Token": sessionToken } }
    );
    if (!res.ok) return;
    const data = await res.json();
    renderLiveThread(data.thread, data.messages);
  } catch (e) {
    console.warn("Không đồng bộ được live chat:", e.message);
  }
}

function startLivePolling() {
  clearInterval(livePollTimer);
  livePollTimer = setInterval(() => {
    if (isLiveWidgetOpen() || currentLiveThread) {
      fetchLiveChat(isLiveWidgetOpen());
    }
  }, 3000);
}

function openLiveWidget(preferredTopic = "") {
  if (preferredTopic && $("live-topic-select")) {
    $("live-topic-select").value = preferredTopic;
  }
  $("admin-chat-widget").classList.remove("hidden");
  updateUnreadBadge(0);
  fetchLiveChat(true);
  startLivePolling();
}

$("admin-chat-fab").addEventListener("click", () => {
  if (isLiveWidgetOpen()) {
    $("admin-chat-widget").classList.add("hidden");
  } else {
    openLiveWidget(currentTopic);
  }
});

if ($("btn-open-admin-chat-inline")) {
  $("btn-open-admin-chat-inline").addEventListener("click", () => openLiveWidget(currentTopic));
}

$("live-close-btn").addEventListener("click", () => {
  $("admin-chat-widget").classList.add("hidden");
});

$("live-copy-session").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(sessionId);
    $("live-copy-session").textContent = "Đã chép";
    setTimeout(() => {
      $("live-copy-session").textContent = "Sao chép";
    }, 1500);
  } catch {
    prompt("Mã phiên bảo mật của bạn:", sessionId);
  }
});

$("live-new-session").addEventListener("click", () => {
  if (!confirm("Tạo mã phiên ẩn danh mới? Lịch sử chat trực tiếp với Admin ở mã phiên cũ sẽ được tách riêng để bảo mật.")) {
    return;
  }
  sessionId = generateRandomId("anon_", 24);
  sessionToken = generateRandomId("tok_", 32);
  localStorage.setItem(STORAGE_SID_KEY, sessionId);
  localStorage.setItem(STORAGE_TOK_KEY, sessionToken);
  renderSessionBadges();
  renderLiveThread(null, []);
});

$("live-request-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("live-request-btn");
  const note = $("live-request-note").value.trim();
  const topic = $("live-topic-select").value;
  if (!note) return;

  btn.disabled = true;
  btn.textContent = "Đang gửi yêu cầu...";
  try {
    const res = await fetch(`${API}/live-chat/request`, {
      method: "POST",
      headers: sessionHeaders(),
      body: JSON.stringify({ sessionId, topic, message: note })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Không gửi được yêu cầu.");
    $("live-request-note").value = "";
    renderLiveThread(data.thread, data.messages);
    startLivePolling();
  } catch (err) {
    alert(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Yêu cầu nhắn tin với Admin →";
  }
});

$("live-reply-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("live-reply-input");
  const content = input.value.trim();
  if (!content) return;

  const btn = $("live-reply-btn");
  btn.disabled = true;
  input.value = "";

  try {
    const res = await fetch(`${API}/live-chat/messages`, {
      method: "POST",
      headers: sessionHeaders(),
      body: JSON.stringify({ sessionId, topic: currentLiveThread?.topic || currentTopic || "other", content })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Không gửi được tin nhắn.");
    await fetchLiveChat(true);
  } catch (err) {
    input.value = content;
    alert(err.message);
  } finally {
    btn.disabled = false;
    input.focus();
  }
});

renderSessionBadges();
fetchLiveChat(false);
startLivePolling();
