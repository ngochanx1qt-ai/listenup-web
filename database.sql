CREATE DATABASE IF NOT EXISTS listenup_stem CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE listenup_stem;

CREATE TABLE IF NOT EXISTS anonymous_sessions (
  session_id VARCHAR(32) PRIMARY KEY,
  grade_level VARCHAR(20) DEFAULT 'THPT',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS counseling_logs (
  log_id INT AUTO_INCREMENT PRIMARY KEY,
  session_id VARCHAR(32) NOT NULL,
  topic ENUM('bullying','stress','career') NOT NULL,
  sender ENUM('user','lumi') NOT NULL,
  message_content TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (session_id) REFERENCES anonymous_sessions(session_id) ON DELETE CASCADE
);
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
);
