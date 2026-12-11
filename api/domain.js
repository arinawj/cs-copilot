// GET /api/domain?id=ota|moad — 화면 시작 상태(상담 목록, 대기 문구, 규칙)
import { getDomain, publicDomain } from '../config/index.js';
import { isMock, modelName } from '../lib/llm.js';
import { storeEnabled } from '../lib/store.js';

export default function handler(req, res) {
  const id = (req.query && req.query.id) || new URL(req.url, 'http://x').searchParams.get('id');
  res.status(200).json({ ...publicDomain(getDomain(id)), engine: isMock() ? 'mock' : modelName(), rooms: storeEnabled() });
}
