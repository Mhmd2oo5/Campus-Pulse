-- Password reset codes (one active code per user).
-- Safe to run more than once. The server also creates this table by itself on
-- first use, so running this file is optional.
-- All times are UTC and are written and compared inside MySQL (UTC_TIMESTAMP()).

USE campus_pulse;

CREATE TABLE IF NOT EXISTS password_resets (
  user_id INT UNSIGNED PRIMARY KEY,
  code_hash VARCHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  last_sent_at DATETIME NOT NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  CONSTRAINT fk_password_resets_user
    FOREIGN KEY (user_id) REFERENCES users(id)
    ON DELETE CASCADE
);
