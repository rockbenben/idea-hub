DROP TABLE IF EXISTS votes;
DROP TABLE IF EXISTS comments;
DROP TABLE IF EXISTS ideas;
DROP TABLE IF EXISTS projects;
DROP TABLE IF EXISTS items;

CREATE TABLE items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT UNIQUE,                    -- '001'…,接单/交付时授予,拒绝件永远 NULL
  -- 登记组(访客提交)
  request TEXT NOT NULL,                 -- 需求一句话
  request_detail TEXT,                   -- 详细描述
  request_extra TEXT,                    -- 补充说明
  reference_url TEXT,
  category TEXT NOT NULL DEFAULT 'other'
    CHECK (category IN ('web','extension','desktop','mobile','script_cli','game','other')),
  submitter TEXT,
  contact TEXT,                          -- 仅后台可见
  ip_hash TEXT,
  -- 流程组
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','queued','in_progress','delivered','rejected')),
  reject_reason TEXT,
  priority INTEGER NOT NULL DEFAULT 0,
  rush_amount INTEGER NOT NULL DEFAULT 0,   -- 加急金额,>0 即加急
  sponsor_name TEXT,                        -- 赞助者署名
  votes_count INTEGER NOT NULL DEFAULT 0,
  -- 交付组(管理员填)
  product_name TEXT,                     -- 成品名(千世书)
  product_name_en TEXT,
  tagline TEXT,                          -- 画廊一句话简介
  tagline_en TEXT,
  cover_url TEXT,
  github_url TEXT,
  demo_url TEXT,
  featured INTEGER NOT NULL DEFAULT 0,
  delivered_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_items_status ON items(status);
CREATE INDEX idx_items_category ON items(category);
CREATE INDEX idx_items_ip ON items(ip_hash, created_at);

CREATE TABLE votes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  voter_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (item_id, voter_hash)
);

CREATE TABLE comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  author_name TEXT,
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible','hidden')),
  voter_hash TEXT,
  ip_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_comments_item ON comments(item_id);
