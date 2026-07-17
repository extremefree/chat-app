/**
 * SQLite 数据库客户端（替代 Supabase）
 * 使用 better-sqlite3（同步 API，性能极佳）
 * 数据存储在 data/chat.db 单文件
 */
import Database from 'better-sqlite3';
import { mkdirSync, accessSync } from 'fs';
import { dirname, join } from 'path';

let dbInstance: Database.Database | null = null;

/**
 * 解析数据库文件路径
 * 策略：环境变量 → 从调用栈回溯找到 package.json 所在目录
 */
function resolveDbPath(): string {
  // 1. 环境变量优先
  const fromEnv = process.env.SQLITE_DB_PATH;
  if (fromEnv) return fromEnv;

  // 2. 从当前文件位置回溯找项目根目录（含 package.json）
  // 编译后 __dirname 是 dist/，源码运行时是 src/storage/database/
  // 都能向上回溯到项目根
  let dir = __dirname;
  for (let i = 0; i < 10; i++) {
    try {
      accessSync(join(dir, 'package.json'));
      return join(dir, 'data', 'chat.db');
    } catch {
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  // 3. 兜底
  return join(process.cwd(), 'data', 'chat.db');
}

/** 获取 SQLite 实例（单例） */
export function getDb(): Database.Database {
  if (dbInstance) return dbInstance;

  const dbPath = resolveDbPath();
  mkdirSync(dirname(dbPath), { recursive: true });

  const db = new Database(dbPath);
  // 性能优化
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('synchronous = NORMAL');

  // 初始化所有表
  initSchema(db);

  dbInstance = db;
  console.log(`[sqlite] 数据库已就绪: ${dbPath}`);
  return db;
}

/** 初始化表结构（幂等） */
function initSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      password2_hash TEXT,
      password3_hash TEXT,
      email TEXT,
      role TEXT NOT NULL DEFAULT 'user',
      muted INTEGER NOT NULL DEFAULT 0,
      hardware_id TEXT,
      last_login_at TEXT,
      last_login_ip TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_chat_users_username ON chat_users(username);
    CREATE INDEX IF NOT EXISTS idx_chat_users_hardware_id ON chat_users(hardware_id);

    CREATE TABLE IF NOT EXISTS chat_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES chat_users(id) ON DELETE SET NULL,
      token TEXT NOT NULL UNIQUE,
      device_id TEXT,
      page_token TEXT,
      ip_address TEXT,
      user_agent TEXT,
      hardware_id TEXT,
      last_active_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_chat_sessions_user_id ON chat_sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_chat_sessions_token ON chat_sessions(token);
    CREATE INDEX IF NOT EXISTS idx_chat_sessions_expires_at ON chat_sessions(expires_at);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      content TEXT NOT NULL,
      user_id TEXT,
      recalled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_chat_messages_created_at ON chat_messages(created_at);
    CREATE INDEX IF NOT EXISTS idx_chat_messages_user_id ON chat_messages(user_id);

    CREATE TABLE IF NOT EXISTS muted_devices (
      id TEXT PRIMARY KEY,
      device_id TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS banned_devices (
      id TEXT PRIMARY KEY,
      device_id TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS banned_usernames (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ip_bans (
      id TEXT PRIMARY KEY,
      ip_address TEXT NOT NULL UNIQUE,
      reason TEXT,
      banned_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS login_attempts (
      id TEXT PRIMARY KEY,
      identifier TEXT NOT NULL,
      ip_address TEXT,
      success INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_login_attempts_identifier ON login_attempts(identifier);
    CREATE INDEX IF NOT EXISTS idx_login_attempts_ip ON login_attempts(ip_address);
    CREATE INDEX IF NOT EXISTS idx_login_attempts_created_at ON login_attempts(created_at);

    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id TEXT PRIMARY KEY,
      admin_username TEXT NOT NULL,
      admin_id TEXT,
      action TEXT NOT NULL,
      target_type TEXT,
      target_value TEXT,
      detail TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_audit_admin_id ON admin_audit_logs(admin_id);
    CREATE INDEX IF NOT EXISTS idx_audit_action ON admin_audit_logs(action);
    CREATE INDEX IF NOT EXISTS idx_audit_created_at ON admin_audit_logs(created_at);
  `);

  // ───────── 兼容性迁移：给 chat_messages 表添加文件字段（如果不存在）─────────
  const columns = db.prepare("PRAGMA table_info(chat_messages)").all() as Array<{ name: string }>;
  const colNames = new Set(columns.map(c => c.name));

  if (!colNames.has('file_url')) {
    db.exec(`ALTER TABLE chat_messages ADD COLUMN file_url TEXT;`);
  }
  if (!colNames.has('file_name')) {
    db.exec(`ALTER TABLE chat_messages ADD COLUMN file_name TEXT;`);
  }
  if (!colNames.has('file_size')) {
    db.exec(`ALTER TABLE chat_messages ADD COLUMN file_size INTEGER;`);
  }
  if (!colNames.has('file_type')) {
    db.exec(`ALTER TABLE chat_messages ADD COLUMN file_type TEXT;`);
  }
}

/** 生成 UUID（crypto.randomUUID 在 Node 18+ 可用） */
export function uuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  // 兜底
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

/** 当前 ISO 时间戳 */
export function now(): string {
  return new Date().toISOString();
}
