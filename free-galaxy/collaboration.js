/* Module-scoped collaboration. Transport files are immutable; local notes are never
 * selected by paths supplied by another participant. */
const { Modal, Notice, Setting } = require('obsidian');
const copy = x => JSON.parse(JSON.stringify(x));
const equal = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const id = () => require('crypto').randomUUID();
const COLORS = { '淡蓝': '#9ac7e8', '鼠尾草绿': '#afc6a4', '淡紫': '#c5b4db', '杏色': '#e4bd91', '玫瑰': '#dcaeb9' };
const FIELDS = ['title', 'description', 'kind', 'status', 'parentId', 'placement', 'anchorId', 'order', 'owner', 'internal', 'canvasRoot', 'canvasRootAnchorId', 'color', 'x', 'y', 'chainId', 'chainRoot', 'canvasState'];
const LABELS = { title: '标题', description: '说明', kind: '类型', status: '状态', parentId: '归属', placement: '悬挂/正文', anchorId: '悬挂位置', order: '顺序', owner: '负责人', note: '笔记正文' };
function describe(value) {
  if (!value) return '（无节点）';
  return [`标题：${value.title}`, `类型：${value.kind || '内容'} · 状态：${value.status || '待整理'}`,
    `负责人：${value.owner?.name || '未指定'}${value.owner?.role ? ' · ' + value.owner.role : ''}`,
    value.description || '', '笔记正文：', value.note ?? '（未绑定笔记）'].filter(Boolean).join('\n');
}
function changes(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(k => !equal(before[k], after[k]))
    .map(nodeId => ({ nodeId, before: before[nodeId] || null, after: after[nodeId] || null }));
}
function mergeText(base, local, remote) {
  if (![base, local, remote].every(v => typeof v === 'string')) return null;
  const b = base.split('\n');
  const span = text => {
    const lines = text.split('\n'); let start = 0, end = b.length, tail = lines.length;
    while (start < end && start < tail && b[start] === lines[start]) start++;
    while (end > start && tail > start && b[end - 1] === lines[tail - 1]) { end--; tail--; }
    return { start, end, lines: lines.slice(start, tail) };
  };
  const a = span(local), c = span(remote);
  if (a.start === c.start || !(a.end <= c.start || c.end <= a.start)) return null;
  for (const part of [a, c].sort((x, y) => y.start - x.start)) b.splice(part.start, part.end - part.start, ...part.lines);
  return b.join('\n');
}
function merge(base, local, remote) {
  if (equal(local, remote) || equal(remote, base)) return { value: local, conflicts: [] };
  if (equal(local, base)) return { value: remote, conflicts: [] };
  if (!base || !local || !remote) return { value: local, conflicts: ['整个节点'] };
  const value = copy(local), conflicts = [];
  for (const field of [...FIELDS, 'note']) {
    if (equal(remote[field], base[field]) || equal(local[field], remote[field])) continue;
    if (equal(local[field], base[field])) value[field] = remote[field];
    else if (field === 'note') {
      const combined = mergeText(base.note, local.note, remote.note);
      if (combined !== null) value.note = combined; else conflicts.push(field);
    } else conflicts.push(field);
  }
  return { value, conflicts };
}
function validate(packet) {
  if (!packet || packet.format !== 'free-galaxy-collab-1' || !/^[\w-]{1,80}$/.test(packet.moduleId || '') ||
      !/^[\w-]{1,80}$/.test(packet.id || '') || !packet.actor || typeof packet.actor.name !== 'string' || !/^[\w-]{1,80}$/.test(packet.actor.id || '') || ['__proto__', 'constructor', 'prototype'].includes(packet.actor.id) || typeof packet.time !== 'string' || !Number.isFinite(Date.parse(packet.time)) ||
      !Object.values(COLORS).includes(packet.actor.color) || ['__proto__', 'constructor', 'prototype'].includes(packet.moduleId) || !packet.snapshot || Array.isArray(packet.snapshot) || !Array.isArray(packet.changes)) throw Error('不是有效的协作包');
  const entries = Object.entries(packet.snapshot);
  if (packet.seen !== undefined && (!Array.isArray(packet.seen) || packet.seen.length > 100000 || packet.seen.some(k => !/^[\w-]{1,80}$/.test(k) || ['__proto__', 'constructor', 'prototype'].includes(k)))) throw Error('更新历史标识无效');
  if (!entries.length || entries.length > 10000 || !Object.prototype.hasOwnProperty.call(packet.snapshot, packet.rootId)) throw Error('模块根节点或节点数量无效');
  const inspectCanvas = (canvas, references) => {
  if (canvas === undefined) return;
  if (canvas !== undefined) {
    const known = new Set(entries.map(([key]) => key));
    const objectMap = (map, isValid) => map && typeof map === 'object' && !Array.isArray(map) && Object.entries(map).length <= 10000 && Object.entries(map).every(([key, item]) => !['__proto__', 'constructor', 'prototype'].includes(key) && isValid(item));
    if (!canvas || typeof canvas !== 'object' || Array.isArray(canvas) || Buffer.byteLength(JSON.stringify(canvas), 'utf8') > 10e6) throw Error('画布布局数据无效');
    if (!Array.isArray(canvas.relations) || canvas.relations.length > 20000 || canvas.relations.some(edge => !edge || typeof edge.id !== 'string' || typeof edge.from !== 'string' || typeof edge.to !== 'string' || (references && (!known.has(edge.from) || !known.has(edge.to))) || typeof edge.kind !== 'string')) throw Error('画布连线数据无效');
    if (!objectMap(canvas.treePositions, point => point && Number.isFinite(point.x) && Number.isFinite(point.y)) || !objectMap(canvas.treeAutoPositions, flag => typeof flag === 'boolean')) throw Error('画布位置数据无效');
    for (const key of ['treeCollapsed', 'hangingCollapsed', 'graphRoots']) if (!Array.isArray(canvas[key]) || canvas[key].length > 10000 || canvas[key].some(nodeId => typeof nodeId !== 'string')) throw Error('画布视图数据无效');
    if (!Array.isArray(canvas.chains) || canvas.chains.length > 10000) throw Error('画布链数据无效');
    if (canvas.treeView !== null && (!canvas.treeView || !Number.isFinite(canvas.treeView.x) || !Number.isFinite(canvas.treeView.y) || !Number.isFinite(canvas.treeView.scale))) throw Error('画布缩放数据无效');
  }
};
  const inspect = (value, references = false) => {
    if (!value || typeof value.title !== 'string' || value.title.length > 2000 ||
        (value.note !== null && typeof value.note !== 'string')) throw Error('节点内容无效');
    inspectCanvas(value.canvasState, references);
    for (const key of Object.keys(value)) if (![...FIELDS, 'note'].includes(key)) throw Error('不支持的节点字段');
    if (value.owner && (typeof value.owner.name !== 'string' || !Object.values(COLORS).includes(value.owner.color))) throw Error('成员信息无效');
  };
  for (const [key, value] of entries) {
    if (!/^[\w-]{1,100}$/.test(key) || ['__proto__', 'constructor', 'prototype'].includes(key)) throw Error('节点标识无效');
    inspect(value, true);
    if (value.parentId !== null && value.parentId !== undefined && typeof value.parentId !== 'string') throw Error('父节点标识无效');
    if (value.placement === 'hanging' && value.anchorId !== value.parentId) throw Error('悬挂节点的上下文不一致');
    if (value.order !== undefined && !Number.isFinite(value.order)) throw Error('节点顺序无效');
    let cursor = key; const seen = new Set();
    while (cursor) {
      if (seen.has(cursor) || !packet.snapshot[cursor]) throw Error('模块结构存在循环或缺失的父节点');
      seen.add(cursor); cursor = packet.snapshot[cursor].parentId;
    }
    if (key !== packet.rootId && !seen.has(packet.rootId)) throw Error('节点不属于此模块');
  }
  if (packet.snapshot[packet.rootId].parentId) throw Error('模块根节点无效');
  for (const change of packet.changes) {
    if (!/^[\w-]{1,100}$/.test(change.nodeId) || ['__proto__', 'constructor', 'prototype'].includes(change.nodeId)) throw Error('变更标识无效');
    if (change.before) inspect(change.before);
    if (change.after) inspect(change.after);
    if (!equal(change.after, packet.snapshot[change.nodeId])) throw Error('变更与快照不一致');
  }
  return packet;
}
// Minimal standard ZIP writer (stored entries, UTF-8 filenames).
function zip(files) {
  const local = [], central = []; let offset = 0;
  const crc = bytes => { let n = -1; for (const byte of bytes) { n ^= byte; for (let j = 0; j < 8; j++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0); } return (n ^ -1) >>> 0; };
  for (const [name, content] of Object.entries(files)) {
    const b = Buffer.from(content), n = Buffer.from(name), c = crc(b);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6);
    h.writeUInt16LE(33, 12); h.writeUInt32LE(c, 14); h.writeUInt32LE(b.length, 18); h.writeUInt32LE(b.length, 22); h.writeUInt16LE(n.length, 26);
    const d = Buffer.alloc(46); d.writeUInt32LE(0x02014b50); d.writeUInt16LE(20, 4); d.writeUInt16LE(20, 6); d.writeUInt16LE(0x800, 8);
    d.writeUInt16LE(33, 14); d.writeUInt32LE(c, 16); d.writeUInt32LE(b.length, 20); d.writeUInt32LE(b.length, 24); d.writeUInt16LE(n.length, 28); d.writeUInt32LE(offset, 42);
    local.push(h, n, b); central.push(d, n); offset += h.length + n.length + b.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
async function readShareFile(file) {
  if (file.size > 65e6) throw Error('分享包过大，请使用单独的更新 JSON');
  if (!file.name.toLowerCase().endsWith('.zip')) {
    if (file.size > 30e6) throw Error('协作 JSON 超过 30MB');
    return JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50 && i + 22 + bytes.readUInt16LE(i + 20) === bytes.length) { end = i; break; }
  }
  if (end < 0) throw Error('分享 ZIP 不完整，请重新发送');
  const count = bytes.readUInt16LE(end + 10), directoryEnd = bytes.readUInt32LE(end + 16) + bytes.readUInt32LE(end + 12);
  if (count > 100 || directoryEnd !== end || bytes.readUInt16LE(end + 4) || bytes.readUInt16LE(end + 6)) throw Error('不支持此 ZIP 格式');
  let cursor = bytes.readUInt32LE(end + 16);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || bytes.readUInt32LE(cursor) !== 0x02014b50) throw Error('ZIP 目录损坏');
    const nameLength = bytes.readUInt16LE(cursor + 28), next = cursor + 46 + nameLength + bytes.readUInt16LE(cursor + 30) + bytes.readUInt16LE(cursor + 32);
    if (next > end) throw Error('ZIP 目录不完整');
    const name = bytes.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8');
    if (entries.has(name)) throw Error('ZIP 包含重复文件');
    entries.set(name, { flags: bytes.readUInt16LE(cursor + 8), method: bytes.readUInt16LE(cursor + 10), crc: bytes.readUInt32LE(cursor + 16), packed: bytes.readUInt32LE(cursor + 20), size: bytes.readUInt32LE(cursor + 24), offset: bytes.readUInt32LE(cursor + 42) });
    cursor = next;
  }
  const name = ['画布邀请.json', '模块邀请.json', '待发送更新.json'].find(key => entries.has(key));
  if (!name) throw Error('请选择画布分享包；插件安装包需要先解压并运行一键安装.bat');
  const entry = entries.get(name), at = entry.offset;
  if (entry.size > 30e6 || entry.flags & 1 || ![0, 8].includes(entry.method) || at + 30 > end || bytes.readUInt32LE(at) !== 0x04034b50) throw Error('ZIP 中的协作文件无效或过大');
  const nameLength = bytes.readUInt16LE(at + 26), start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
  if (start + entry.packed > bytes.readUInt32LE(end + 16) || bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8') !== name) throw Error('ZIP 文件内容不完整');
  const packed = bytes.subarray(start, start + entry.packed);
  const data = entry.method === 0 ? packed : require('zlib').inflateRawSync(packed, { maxOutputLength: 30e6 });
  let crc = -1;
  for (const byte of data) { crc ^= byte; for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
  if (data.length !== entry.size || ((crc ^ -1) >>> 0) !== entry.crc) throw Error('ZIP 校验失败，请重新发送');
  return JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''));
}

function decodeUpdatePayload(payload) {
  if (payload?.format === 'free-galaxy-batch-2') {
    if (payload.encoding !== 'gzip-base64' || typeof payload.data !== 'string' || payload.data.length > 30e6 || !/^[A-Za-z0-9+/]*={0,2}$/.test(payload.data)) throw Error('压缩更新文件无效或过大');
    try {
      const bytes = require('zlib').gunzipSync(Buffer.from(payload.data, 'base64'), { maxOutputLength: 128e6 });
      payload = JSON.parse(bytes.toString('utf8'));
    } catch (_) { throw Error('压缩更新文件损坏或解压后超过 128MB'); }
    if (payload?.format !== 'free-galaxy-batch-1') throw Error('更新文件格式不正确');
  }
  return payload?.format === 'free-galaxy-batch-1' ? payload.packets : [payload];
}

class Panel extends Modal {
  constructor(service, view) { super(service.plugin.app); this.service = service; this.view = view; }
  onOpen() { this.draw(); }
  action(parent, label, fn) {
    const button = parent.createEl('button', { text: label });
    button.onclick = async () => { button.disabled = true; try { await fn(); this.draw(); } catch (e) { new Notice(e.message); } finally { button.disabled = false; } };
  }
  draw() {
    const s = this.service, el = this.contentEl; el.empty(); el.addClass('fg-collab-panel');
    el.createEl('h2', { text: '协作' });
    el.createEl('p', { text: '分享所选节点及其分支。自己的块保持纸感原色，收到队友的块用成员颜色区分；更新记录显示实际修改人。笔记正文包含在包内，附件和外部链接不打包。' });
    let name = s.state.me.name, role = s.state.me.role, color = s.state.me.color;
    new Setting(el).setName('我的姓名').addText(t => t.setValue(name).onChange(v => name = v));
    new Setting(el).setName('我的角色').addText(t => t.setValue(role).onChange(v => role = v));
    new Setting(el).setName('我的颜色').addDropdown(d => { for (const [label, value] of Object.entries(COLORS)) d.addOption(value, label); d.setValue(color).onChange(v => color = v); });
    this.action(el, '保存成员身份', async () => { if (!name.trim()) throw Error('请填写姓名'); Object.assign(s.state.me, { name: name.trim(), role: role.trim(), color }); await s.store(); });
    const node = this.view.selected() || this.view.byId.get(this.view.galaxy.rootId);
    el.createEl('h3', { text: `当前：${node.title}` });
    this.action(el, '由我负责此节点', async () => { node.owner = copy(s.state.me); await s.plugin.persist(); s.refresh(); });
    { 
      const select = el.createEl('select');
      const members = [s.state.me, ...Object.values(s.state.members).filter(m => m.id !== s.state.me.id)];
      for (const m of members) select.createEl('option', { value: m.id, text: `${m.name} · ${m.role || '成员'}` });
      const assign = el.createEl('button', { text: '确认负责人' });
      assign.onclick = async () => { node.owner = copy(members.find(m => m.id === select.value)); await s.plugin.persist(); s.refresh(); this.draw(); };
    }
    this.action(el, '生成插件安装包 + 画布分享包', () => s.exportModule(this.view.galaxy, this.view.galaxy.rootId, true));
    this.action(el, '导出整张画布更新', () => s.exportUpdates(this.view.galaxy, this.view.galaxy.rootId));
    this.action(el, '一键打包插件和此模块', () => s.exportModule(this.view.galaxy, node.id));
    this.action(el, '仅导出更新（发 QQ / 微信）', () => s.exportUpdates(this.view.galaxy, node.id));
    const input = el.createEl('input', { attr: { type: 'file', accept: '.json,.zip' } });
    input.setAttribute('aria-label', '导入画布分享 ZIP 或更新 JSON');
    // Read the browser-selected file before entering the serial mutation queue.
    input.onchange = async () => { try { const file = input.files[0]; if (!file) return; const payload = await readShareFile(file); await s.importPayload(payload); this.draw(); } catch (e) { new Notice(e.message); } };
    const sync = el.createEl('details'); sync.createEl('summary', { text: '可选：共享文件夹自动同步' });
    sync.createEl('p', { text: 'QQ / 微信分享无需配置此项。选择双方均已同步的文件夹后，插件每 5 秒检查更新，编辑后约 2 秒发送；网络速度取决于同步盘。请勿同步整个插件 data.json。' });
    for (const mod of Object.values(s.state.modules)) {
      if (mod.galaxyId !== this.view.galaxy.id) continue;
      const row = sync.createDiv(); row.createEl('b', { text: mod.name });
      let folder = mod.folder || '';
      new Setting(row).setName('共享文件夹绝对路径').addText(t => t.setValue(folder).onChange(v => folder = v));
      this.action(row, '连接并同步', async () => { await s.connect(mod, folder); });
      this.action(row, '暂停自动同步', async () => { mod.folder = ''; await s.store(); });
      row.createEl('small', { text: mod.error || (mod.folder ? '自动同步已连接' : '使用分享包交换更新') });
    }
    el.createEl('h3', { text: `更新记录 · ${s.state.history.filter(h => !h.read).length} 条未读` });
    this.action(el, '全部标为已读', async () => { for (const h of s.state.history) h.read = true; await s.store(); s.refresh(); });
    this.limit ||= 50;
    for (const h of [...s.state.history].reverse().slice(0, this.limit)) {
      const row = el.createEl('details', { cls: 'fg-collab-change' });
      row.createEl('summary', { text: `${h.read ? '' : '● '}${h.actor.name} · ${h.actor.role || '成员'} · ${h.title} · ${new Date(h.time).toLocaleString()}${h.conflicts?.length ? ' · 待处理冲突' : ''}` });
      row.style.setProperty('--member-color', h.actor.color);
      row.createEl('p', { text: h.kind });
      const changed = [...FIELDS, 'note'].filter(f => !equal(h.before?.[f], h.after?.[f]));
      row.createEl('p', { text: `涉及：${changed.map(f => LABELS[f]).join('、')}` });
      for (const [label, value] of [['更新前', h.before], ['更新后', h.after]]) {
        row.createEl('strong', { text: label }); row.createEl('pre', { text: describe(value) });
      }
      this.action(row, '定位节点', async () => { s.locate(this.view, h); this.close(); });
      this.action(row, '已读', async () => { h.read = true; await s.store(); s.refresh(); });
      if (h.conflicts?.length) {
        row.createEl('p', { text: `冲突位置：${h.conflicts.map(f => LABELS[f] || f).join('、')}。双方版本已保存在这条记录中。` });
        this.action(row, '保留本地', () => s.resolve(h, false));
        this.action(row, '采用对方冲突字段', () => s.resolve(h, true));
      }
    }
    if (s.state.history.length > this.limit) this.action(el, '显示更早的记录', async () => { this.limit += 50; });
  }
}
class Collaboration {
  constructor(plugin) {
    this.plugin = plugin;
    this.state = plugin.data.collaboration ||= { me: { id: id(), name: '我', role: '', color: COLORS['淡蓝'] }, members: {}, modules: {}, history: [], seen: {} };
    this.chain = Promise.resolve(); this.stopped = false;
  }
  enqueue(fn) { const next = this.chain.then(fn); this.chain = next.catch(e => { console.error('Free Galaxy collaboration', e); }); return next; }
  async init() {
    this.plugin.registerEvent(this.plugin.app.vault.on('modify', file => {
      if (this.applying || !file.path.endsWith('.md')) return;
      if (this.plugin.data.galaxies.some(g => g.nodes.some(n => n.file === file.path))) this.schedule();
    }));
    this.plugin.registerEvent(this.plugin.app.vault.on('rename', (file, oldPath) => {
      let changed = false;
      for (const g of this.plugin.data.galaxies) for (const node of g.nodes) if (node.file === oldPath) { node.file = file.path; changed = true; }
      if (changed) this.plugin.persist().catch(e => new Notice(`笔记关联保存失败：${e.message}`));
    }));
    this.plugin.registerEvent(this.plugin.app.vault.on('delete', file => {
      if (!this.applying && this.plugin.data.galaxies.some(g => g.nodes.some(n => n.file === file.path))) this.schedule();
    }));
    this.plugin.registerInterval(setInterval(() => { if (!this.polling) { this.polling = true; this.enqueue(() => this.poll()).finally(() => this.polling = false).catch(() => {}); } }, 5000));
    await this.store();
  }
  stop() { this.stopped = true; clearTimeout(this.timer); }
  schedule() { if (this.stopped || this.applying) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.enqueue(() => this.publishAll()).catch(e => new Notice(`协作保存失败：${e.message}`)), 2000); }
  store() { return this.plugin.persist(false, true); }
  refresh() { for (const leaf of this.plugin.app.workspace.getLeavesOfType('free-galaxy-view')) leaf.view.render(); }
  open(view) { new Panel(this, view).open(); }
  galaxy(mod) { return this.plugin.data.galaxies.find(g => g.id === mod.galaxyId); }
  canvasState(g) {
    const ids = new Set(g.nodes.map(node => node.id));
    const map = source => Object.fromEntries(Object.entries(source || {}).filter(([key]) => ids.has(key)));
    const list = source => (source || []).filter(key => ids.has(key));
    return {
      relations: copy((g.relations || []).filter(edge => ids.has(edge.from) && ids.has(edge.to))),
      chains: copy((g.chains || []).filter(chain => ids.has(chain.rootId)).map(chain => ({ ...chain, nodeIds: (chain.nodeIds || []).filter(key => ids.has(key)) }))),
      treePositions: copy(map(g.treePositions)), treeAutoPositions: copy(map(g.treeAutoPositions)),
      treeView: copy(g.treeView || null), treeCollapsed: list(g.treeCollapsed),
      hangingCollapsed: list(g.hangingCollapsed), graphRoots: list(g.graphRoots)
    };
  }
  applyCanvasState(mod) {
    const g = this.galaxy(mod), root = g?.nodes.find(node => node.id === mod.rootId), state = root?.canvasState;
    if (!g || !state) return;
    mod.wholeCanvas = true;
    for (const key of ['relations', 'chains', 'treePositions', 'treeAutoPositions', 'treeView', 'treeCollapsed', 'hangingCollapsed', 'graphRoots']) {
      if (state[key] !== undefined) g[key] = copy(state[key]);
    }
    const cleaned = this.canvasState(g);
    Object.assign(g, cleaned); root.canvasState = copy(cleaned);
    for (const leaf of this.plugin.app.workspace.getLeavesOfType('free-galaxy-view')) if (leaf.view.galaxy.id === g.id) { leaf.view.rebuildMaps(); leaf.view.restoreTreeState(); }
  }
  async snapshot(mod) {
    const g = this.galaxy(mod), result = {}; if (!g) return result;
    const ids = new Set([mod.rootId]); let grew = true;
    while (grew) { grew = false; for (const n of g.nodes) if (ids.has(n.parentId) && !ids.has(n.id)) { ids.add(n.id); grew = true; } }
    for (const n of g.nodes.filter(n => ids.has(n.id))) {
      const value = {}; for (const f of FIELDS) if (n[f] !== undefined) value[f] = copy(n[f]);
      if (n.id === mod.rootId) { value.parentId = null; value.placement = 'body'; delete value.anchorId; }
      const file = n.file && this.plugin.app.vault.getAbstractFileByPath(n.file);
      value.note = file ? await this.plugin.app.vault.read(file) : null;
      result[n.id] = value;
    }
    return result;
  }
  async module(g, rootId, wholeCanvas = false) {
    if (wholeCanvas) {
      const existing = Object.values(this.state.modules).filter(m => m.galaxyId === g.id);
      let anchor = g.nodes.find(node => node.id === g.rootId && node.internal);
      if (!anchor && !existing.length) {
        anchor = { id: id(), title: g.name, parentId: null, placement: 'body', internal: true, file: '' };
        g.nodes.push(anchor); g.rootId = anchor.id; g.currentRoot = anchor.id;
      }
      if (anchor) {
        for (const node of g.nodes) if (node.id !== anchor.id && !node.parentId) {
          node.parentId = anchor.id; node.canvasRoot = true; node.canvasRootAnchorId = anchor.id;
        }
        rootId = anchor.id;
      }
    }
    let mod = Object.values(this.state.modules).find(m => m.galaxyId === g.id && m.rootId === rootId);
    if (!mod) {
      const ancestor = (a, b) => { let n = g.nodes.find(n => n.id === b); const seen = new Set(); while (n && !seen.has(n.id)) { if (n.id === a) return true; seen.add(n.id); n = g.nodes.find(p => p.id === n.parentId); } return false; };
      if (Object.values(this.state.modules).some(m => m.galaxyId === g.id && (ancestor(m.rootId, rootId) || ancestor(rootId, m.rootId)))) throw Error('此分支与已有共享模块重叠，请从原模块根节点分享');
      mod = { id: id(), galaxyId: g.id, rootId, name: g.nodes.find(n => n.id === rootId).title, baseline: {}, folder: '', outbox: [] };
      this.state.modules[mod.id] = mod;
    }
    if (wholeCanvas) {
      mod.wholeCanvas = true;
      mod.name = g.name;
      const root = g.nodes.find(node => node.id === rootId);
      if (!root) throw Error('找不到整张画布的协作锚点');
      root.canvasState = this.canvasState(g);
    }
    return mod;
  }
  packet(mod, snapshot, edits) { return { format: 'free-galaxy-collab-1', id: id(), moduleId: mod.id, name: mod.name, rootId: mod.rootId, time: new Date().toISOString(), actor: copy(this.state.me), snapshot, changes: edits, seen: [...(mod.received || []), ...mod.outbox.map(p => p.id)] }; }
  record(mod, packet, edit, conflicts = [], local = false) {
    this.state.history.push({ id: id(), moduleId: mod.id, nodeId: edit.nodeId, actor: copy(packet.actor), time: packet.time, title: (edit.after || edit.before).title, kind: !edit.before ? '新增内容' : !edit.after ? '删除内容（笔记保留）' : '修改内容', before: copy(edit.before), after: copy(edit.after), conflicts, read: local });
  }
  async publish(mod) {
    if (mod.wholeCanvas) {
      const g = this.galaxy(mod), root = g?.nodes.find(node => node.id === mod.rootId);
      if (root) root.canvasState = this.canvasState(g);
    }
    const snapshot = await this.snapshot(mod); if (!snapshot[mod.rootId]) { mod.error = '共享模块根节点已删除，自动同步暂停'; return; }
    const edits = changes(mod.baseline, snapshot);
    validate(this.packet(mod, snapshot, []));
    if (edits.length) {
      const packet = this.packet(mod, snapshot, edits);
      if (Buffer.byteLength(JSON.stringify(packet), 'utf8') > 30e6) throw Error('模块更新超过 30MB，请缩小共享模块');
      mod.outbox.push(packet); mod.baseline = copy(snapshot); this.state.seen[packet.id] = true;
      for (const edit of edits) this.record(mod, packet, edit, [], true);
      await this.store();
    }
    if (mod.folder) {
      const fs = require('fs/promises'), path = require('path');
      for (const packet of mod.outbox) {
        const target = path.join(mod.folder, `${packet.id}.fg-update.json`);
        if (!(await fs.stat(target).catch(() => null))) { const temp = target + '.tmp'; await fs.writeFile(temp, JSON.stringify(packet), 'utf8'); await fs.rename(temp, target); }
      }
      mod.error = '';
    }
  }
  async publishAll() { for (const mod of Object.values(this.state.modules)) await this.publish(mod); }
  async connect(mod, folder) {
    const path = require('path'), fs = require('fs/promises');
    if (!path.isAbsolute(folder)) throw Error('请输入共享文件夹的绝对路径');
    if (!(await fs.stat(folder)).isDirectory()) throw Error('该文件夹不存在');
    mod.folder = path.resolve(folder); await this.store();
    await this.enqueue(async () => { await this.publish(mod); await this.poll(); });
  }
  async poll() {
    for (const mod of Object.values(this.state.modules)) {
      if (!mod.folder) continue;
      try {
        await this.publish(mod);
        const fs = require('fs/promises'), path = require('path');
        const packets = [];
        for (const name of await fs.readdir(mod.folder)) {
          if (!/^[\w-]+\.fg-update\.json$/.test(name) || this.state.seen[name.split('.')[0]]) continue;
          const full = path.join(mod.folder, name), stat = await fs.stat(full);
          if (stat.size > 30e6) throw Error('收到超过 30MB 的更新');
          const p = validate(JSON.parse(await fs.readFile(full, 'utf8')));
          if (p.moduleId === mod.id) packets.push(p);
        }
        packets.sort((a, b) => a.time.localeCompare(b.time));
        while (packets.length) {
          const available = packets.findIndex(p => !(p.seen || []).some(previous => !this.state.seen[previous] && packets.some(other => other.id === previous)));
          if (available < 0) throw Error('更新依赖存在循环');
          await this.receive(packets.splice(available, 1)[0]);
        }
        mod.error = '';
      } catch (e) { mod.error = `同步失败：${e.message}`; }
    }
  }
  async exportModule(g, rootId, wholeCanvas = false) {
    return this.enqueue(async () => {
      const mod = await this.module(g, rootId, wholeCanvas); await this.publish(mod);
      const packet = this.packet(mod, await this.snapshot(mod), []);
      validate(packet);
      if (wholeCanvas && Object.keys(packet.snapshot).length !== g.nodes.length) throw Error('当前画布包含尚未加入此协作模块的独立根，请先将这些根加入整图协作，避免遗漏内容');
      const invitationText = JSON.stringify(packet, null, 2);
      if (Buffer.byteLength(invitationText, 'utf8') > 30e6) throw Error('分享模块超过 30MB，请选择更小的分支');
      const pluginDir = this.plugin.manifest.dir || '.obsidian/plugins/free-galaxy';
      const pluginFiles = {};
      for (const name of ['main.js', 'collaboration.js', 'styles.css', 'manifest.json']) pluginFiles[`free-galaxy/${name}`] = await this.plugin.app.vault.adapter.read(`${pluginDir}/${name}`);
      const packageVersion = JSON.parse(pluginFiles['free-galaxy/manifest.json']).version;
      const folder = '自由星系/协作分享'; await this.plugin.ensureFolder(folder);
      const stamp = Date.now();
      const writeZip = async (filename, files) => {
        const bytes = zip(files);
        await this.plugin.app.vault.adapter.writeBinary(filename, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
        return filename;
      };
      if (wholeCanvas) {
        const installerFiles = {
          ...pluginFiles,
          '一键安装.bat': "@echo off\r\nsetlocal\r\npowershell.exe -NoLogo -NoProfile -STA -ExecutionPolicy Bypass -File \"%~dp0install.ps1\" %*\r\nset \"installResult=%errorlevel%\"\r\nif \"%~1\"==\"\" pause\r\nexit /b %installResult%\r\n",
          'install.ps1': "﻿param([string]$VaultPath)\n$ErrorActionPreference = 'Stop'\ntry {\n    if ([string]::IsNullOrWhiteSpace($VaultPath)) {\n        Add-Type -AssemblyName System.Windows.Forms\n        $picker = New-Object System.Windows.Forms.FolderBrowserDialog\n        $picker.Description = '选择你的 Obsidian 笔记库文件夹'\n        $picker.ShowNewFolderButton = $false\n        if ($picker.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) { exit 2 }\n        $VaultPath = $picker.SelectedPath\n        $picker.Dispose()\n    }\n    $vaultDirectory = (Resolve-Path -LiteralPath $VaultPath.Trim('\"')).ProviderPath\n    $settingsDirectory = Join-Path $vaultDirectory '.obsidian'\n    if (-not (Test-Path -LiteralPath $settingsDirectory -PathType Container)) { throw '此文件夹不是已初始化的 Obsidian 笔记库。请选择包含 .obsidian 的文件夹。' }\n    $sourceDirectory = Join-Path $PSScriptRoot 'free-galaxy'\n    $codeFiles = @('main.js', 'collaboration.js', 'styles.css', 'manifest.json')\n    foreach ($file in $codeFiles) {\n        if (-not (Test-Path -LiteralPath (Join-Path $sourceDirectory $file) -PathType Leaf)) { throw \"安装包缺少 $file，请先完整解压 ZIP。\" }\n    }\n    $manifest = Get-Content -LiteralPath (Join-Path $sourceDirectory 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json\n    if ($manifest.id -ne 'free-galaxy') { throw '安装包标识不正确。' }\n    $enabledPath = Join-Path $settingsDirectory 'community-plugins.json'\n    $enabled = @()\n    if (Test-Path -LiteralPath $enabledPath) {\n        $enabledRaw = Get-Content -LiteralPath $enabledPath -Raw -Encoding UTF8\n        if (-not $enabledRaw.TrimStart().StartsWith('[')) { throw '第三方插件列表格式异常，未改动原配置。' }\n        $parsedEnabled = ConvertFrom-Json -InputObject $enabledRaw\n        $enabled = @($parsedEnabled)\n        if (@($enabled | Where-Object { $_ -isnot [string] }).Count) { throw '第三方插件列表格式异常，未改动原配置。' }\n    }\n    $destinationDirectory = Join-Path $settingsDirectory 'plugins\\free-galaxy'\n    $backupDirectory = Join-Path $settingsDirectory ('free-galaxy-install-backups\\' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N'))\n    New-Item -ItemType Directory -Path $backupDirectory -Force | Out-Null\n    foreach ($file in $codeFiles) {\n        $existing = Join-Path $destinationDirectory $file\n        if (Test-Path -LiteralPath $existing) { Copy-Item -LiteralPath $existing -Destination (Join-Path $backupDirectory $file) }\n    }\n    if (Test-Path -LiteralPath $enabledPath) { Copy-Item -LiteralPath $enabledPath -Destination (Join-Path $backupDirectory 'community-plugins.json') }\n    New-Item -ItemType Directory -Path $destinationDirectory -Force | Out-Null\n    foreach ($file in $codeFiles) { Copy-Item -LiteralPath (Join-Path $sourceDirectory $file) -Destination (Join-Path $destinationDirectory $file) -Force }\n    if ($enabled -notcontains 'free-galaxy') { $enabled += 'free-galaxy' }\n    $enabledJson = ConvertTo-Json -InputObject @($enabled)\n    $temporaryPath = $enabledPath + '.' + [guid]::NewGuid().ToString('N') + '.tmp'\n    [IO.File]::WriteAllText($temporaryPath, $enabledJson, [Text.UTF8Encoding]::new($false))\n    Move-Item -LiteralPath $temporaryPath -Destination $enabledPath -Force\n    Write-Host ('安装完成：知识整理星系 ' + $manifest.version) -ForegroundColor Green\n    Write-Host '重新打开 Obsidian 即可加载。若库处于受限模式，请在第三方插件设置中允许第三方插件。'\n    Write-Host ('备份：' + $backupDirectory)\n    exit 0\n} catch {\n    Write-Host ('安装失败：' + $_.Exception.Message) -ForegroundColor Red\n    exit 1\n}\n",
          '安装说明.txt': '1. 解压本安装包。\n2. 完全退出 Obsidian，双击“一键安装.bat”，在窗口中选择队友自己的 Obsidian 笔记库文件夹。\n3. 重新打开 Obsidian，在“设置 → 第三方插件”中启用“知识整理星系”。\n4. 在画布“协作”中直接导入另一个独立的画布分享 ZIP。\n本安装包只含插件程序文件，不包含任何个人画布或身份数据。'
        };
        const canvasFiles = {
          '画布邀请.json': invitationText,
          '待发送更新.json': this.batchText(mod),
          '使用说明.txt': ['1. 先安装并启用单独的“知识整理星系插件安装包”。', '2. 在插件画布中打开“协作”，直接选择并导入这个画布分享 ZIP，无须解压。', '3. 导入后会在队友库中新建一张完整画布，包含节点、笔记正文、连线和手动布局。', '4. 后续更新可由分享者导出更新 JSON，再由队友从协作面板导入。', '附件和指向画布外部的链接不包含在分享包中。'].join('\n')
        };
        const installer = await writeZip(`${folder}/知识整理星系-一键安装包-${packageVersion}-${stamp}.zip`, installerFiles);
        const canvas = await writeZip(`${folder}/画布分享-${mod.id}-${stamp}.zip`, canvasFiles);
        new Notice(`已分别生成插件安装包和画布分享包：\n${installer}\n${canvas}`, 15000);
        const base = this.plugin.app.vault.adapter.getBasePath?.();
        if (base) { try { require('electron').shell.showItemInFolder(require('path').join(base, installer)); } catch (_) {} }
        return;
      }
      const files = { '模块邀请.json': invitationText, ...pluginFiles, '待发送更新.json': this.batchText(mod) };
      files['使用说明.txt'] = '1. 将 free-galaxy 文件夹复制到你的库/.obsidian/plugins/ 下，启用插件。已有插件只替换代码文件。\n2. 打开画布 → 协作，先设置自己的姓名、角色和颜色，再导入 模块邀请.json。\n3. 后续交换时导入 待发送更新.json。双方都可以在协作中为同一个模块连接已由网盘同步的文件夹。\n4. 笔记正文已包含，附件和模块外链接未打包。角色是协作标记，不是权限控制；收到冲突后在更新记录中选择版本。\n5. 不要将整个插件 data.json 放入同步盘；每个人保留自己的身份和阅读状态。';
      const filename = `${folder}/模块分享-${mod.id}-${stamp}.zip`;
      const output = await writeZip(filename, files);
      new Notice(`分享包已生成：${output}`, 12000);
      const base = this.plugin.app.vault.adapter.getBasePath?.();
      if (base) { try { require('electron').shell.showItemInFolder(require('path').join(base, output)); } catch (_) {} }
    });
  }
  async importPayload(payload) {
    const packets = decodeUpdatePayload(payload);
    if (!Array.isArray(packets) || packets.length > 2000) throw Error('更新文件无效或过大');
    packets.forEach(validate);
    return this.enqueue(async () => { for (const packet of packets) await this.receive(packet); });
  }
  batchText(mod) {
    let text = JSON.stringify({ format: 'free-galaxy-batch-1', packets: mod.outbox });
    const size = Buffer.byteLength(text, 'utf8');
    if (size > 128e6) throw Error('累计历史过大，请重新发送当前画布邀请包');
    if (size > 1e6) text = JSON.stringify({ format: 'free-galaxy-batch-2', encoding: 'gzip-base64', data: require('zlib').gzipSync(Buffer.from(text, 'utf8')).toString('base64') });
    if (Buffer.byteLength(text, 'utf8') > 30e6) throw Error('累计更新超过 30MB，请改用共享文件夹同步');
    return text;
  }
  async exportUpdates(g, rootId) {
    return this.enqueue(async () => {
      const mod = Object.values(this.state.modules).find(m => m.galaxyId === g.id && m.rootId === rootId);
      if (!mod) throw Error('请选中已分享模块的根节点；首次请使用打包分享');
      await this.publish(mod);
      const folder = '自由星系/协作分享'; await this.plugin.ensureFolder(folder);
      const filename = `${folder}/更新-${mod.id}-${Date.now()}.json`;
      await this.plugin.app.vault.adapter.write(filename, this.batchText(mod));
      new Notice(`更新文件已生成：${filename}`, 12000);
      const base = this.plugin.app.vault.adapter.getBasePath?.();
      if (base) { try { require('electron').shell.showItemInFolder(require('path').join(base, filename)); } catch (_) {} }
    });
  }
  async write(mod, nodeId, value) {
    const g = this.galaxy(mod); let node = g.nodes.find(n => n.id === nodeId);
    if (!value) { if (nodeId === mod.rootId) throw Error('不能通过远程更新删除模块根节点'); g.nodes = g.nodes.filter(n => n.id !== nodeId); return; }
    if (!node) { node = { id: nodeId, color: '#9ac7e8', file: '' }; g.nodes.push(node); }
    const oldParent = node.parentId, oldPlacement = node.placement, oldAnchor = node.anchorId;
    for (const f of FIELDS) { if (value[f] === undefined) delete node[f]; else node[f] = copy(value[f]); }
    if (nodeId === mod.rootId && nodeId !== g.rootId) { node.parentId = oldParent; node.placement = oldPlacement; if (oldAnchor) node.anchorId = oldAnchor; }
    if (value.note !== null) {
      let file = node.file && this.plugin.app.vault.getAbstractFileByPath(node.file);
      if (file) {
        const previous = await this.plugin.app.vault.read(file);
        if (previous !== value.note) { this.journal?.push({ file, previous }); await this.plugin.app.vault.modify(file, value.note); }
      }
      else {
        const folder = `自由星系/协作笔记/${mod.id}`; await this.plugin.ensureFolder(folder);
        let filename = `${folder}/${nodeId}.md`, i = 1;
        while (this.plugin.app.vault.getAbstractFileByPath(filename)) filename = `${folder}/${nodeId}-${i++}.md`;
        const created = await this.plugin.app.vault.create(filename, value.note); this.journal?.push({ file: created, created: true }); node.file = filename;
      }
    } else node.file = '';
  }
  async receive(packet) {
    validate(packet); if (this.state.seen[packet.id]) return;
    let mod = this.state.modules[packet.moduleId];
    if (mod) await this.publish(mod);
    const checkpoint = copy(this.plugin.data);
    this.journal = [];
    this.applying = true;
    try {
      if (!mod) {
        const galaxyId = id();
        mod = { id: packet.moduleId, galaxyId, rootId: packet.rootId, name: String(packet.name || '共享模块'), baseline: {}, folder: '', outbox: [] };
        this.state.modules[mod.id] = mod;
        this.plugin.data.galaxies.push({ id: galaxyId, name: mod.name, rootId: mod.rootId, currentRoot: mod.rootId, nodes: [], relations: [] });
        for (const [nodeId, value] of Object.entries(packet.snapshot)) { await this.write(mod, nodeId, value); this.record(mod, packet, { nodeId, before: null, after: value }); }
        this.plugin.data.activeGalaxy = galaxyId;
      } else {
        const local = await this.snapshot(mod);
        // An invitation is a bootstrap, never a silent overwrite of a joined module.
        if (!packet.changes.length) { new Notice('此模块已加入；后续请导入待发送更新文件'); return; }
        const plan = [];
        for (const edit of packet.changes) {
          if (equal(local[edit.nodeId], edit.after)) continue;
          const result = merge(edit.before, local[edit.nodeId] || null, edit.after);
          plan.push({ edit, result });
          if (result.value) local[edit.nodeId] = result.value; else delete local[edit.nodeId];
        }
        // Validate the merged topology as a whole before writing any incoming nodes.
        try { validate({ ...packet, snapshot: local, changes: [] }); }
        catch (_) { for (const item of plan) item.result.conflicts = [...new Set([...item.result.conflicts, '结构'])]; }
        const backup = `自由星系/协作备份/${mod.id}-${packet.id}.json`;
        await this.plugin.ensureFolder('自由星系/协作备份');
        await this.plugin.app.vault.adapter.write(backup, JSON.stringify({ galaxy: this.galaxy(mod), snapshot: await this.snapshot(mod) }));
        for (const { edit, result } of plan) {
          if (!result.conflicts.includes('结构')) await this.write(mod, edit.nodeId, result.value);
          if (!equal(edit.before, edit.after)) this.record(mod, packet, edit, result.conflicts);
        }
      }
      this.applyCanvasState(mod);
      this.state.members[packet.actor.id] = copy(packet.actor);
      this.state.seen[packet.id] = true;
      mod.received ||= []; mod.received.push(packet.id);
      if (!checkpoint.collaboration.modules[packet.moduleId]) {
        for (const seen of packet.seen || []) { this.state.seen[seen] = true; mod.received.push(seen); }
      }
      mod.baseline = await this.snapshot(mod);
      await this.store(); this.refresh(); new Notice(`收到 ${packet.actor.name} 的模块更新`);
    } catch (error) {
      const failures = [];
      for (const entry of [...this.journal].reverse()) {
        try { if (entry.created) await this.plugin.app.vault.delete(entry.file); else await this.plugin.app.vault.modify(entry.file, entry.previous); }
        catch (e) { failures.push(e.message); }
      }
      this.plugin.data = checkpoint; this.state = checkpoint.collaboration;
      await this.store(); this.refresh();
      if (failures.length) throw Error(`导入失败，部分笔记未能恢复，请使用 自由星系/协作备份：${failures.join('；')}`);
      throw error;
    } finally { this.applying = false; this.journal = null; }
  }
  async resolve(h, remote) {
    return this.enqueue(async () => {
      const mod = this.state.modules[h.moduleId];
      if (remote) {
        const snapshot = await this.snapshot(mod), current = snapshot[h.nodeId]; let value = current ? copy(current) : null;
        if (!h.after || !current || h.conflicts.includes('整个节点') || h.conflicts.includes('结构')) value = h.after;
        else for (const f of h.conflicts.filter(f => FIELDS.includes(f) || f === 'note')) value[f] = h.after[f];
        const proposed = copy(snapshot); if (value) proposed[h.nodeId] = value; else delete proposed[h.nodeId];
        validate(this.packet(mod, proposed, []));
        await this.write(mod, h.nodeId, value);
        this.applyCanvasState(mod);
      }
      h.conflicts = []; h.read = true; await this.store(); await this.publish(mod); this.refresh();
    });
  }
  locate(view, h) {
    const mod = this.state.modules[h.moduleId], g = this.galaxy(mod); if (!g) return;
    this.plugin.data.activeGalaxy = g.id; view.rebuildMaps(); view.restoreTreeState();
    let node = view.byId.get(h.nodeId); const seen = new Set();
    while (node && !seen.has(node.id)) { seen.add(node.id); view.collapsed.delete(node.parentId); g.hangingCollapsed = (g.hangingCollapsed || []).filter(id => id !== node.parentId); node = view.byId.get(node.parentId); }
    g.treeCollapsed = [...view.collapsed]; view.selectedId = view.byId.has(h.nodeId) ? h.nodeId : mod.rootId;
    view.render(); view.centerOn(view.selectedId, 1);
  }
  decorate(view) {
    const unread = this.state.history.filter(h => !h.read && this.state.modules[h.moduleId]?.galaxyId === view.galaxy.id);
    const counts = new Map();
    for (const h of unread) {
      let node = view.byId.get(h.nodeId) || view.byId.get(h.before?.parentId) || view.byId.get(this.state.modules[h.moduleId].rootId);
      const seen = new Set();
      while (node && view.hidden(node.id) && !seen.has(node.id)) { seen.add(node.id); node = view.byId.get(node.parentId); }
      if (node) counts.set(node.id, (counts.get(node.id) || 0) + 1);
    }
    for (const el of view.nodeLayer.children) {
      const node = view.byId.get(el.dataset.id), owner = node.owner;
      if (owner?.id && owner.id !== this.state.me.id && Object.values(COLORS).includes(owner.color)) { el.classList.add('fg-member-node'); el.style.setProperty('--member-color', owner.color); }
      if (owner) el.title += ` · ${owner.name}（${owner.role || '成员'}）`;
      if (counts.has(node.id)) {
        el.classList.add('fg-has-updates');
        const badge = el.createEl('button', { cls: 'fg-update-badge', text: `● ${counts.get(node.id)}`, attr: { 'aria-label': `${counts.get(node.id)} 条未读更新，打开更新记录` } });
        badge.onpointerdown = e => e.stopPropagation(); badge.onclick = e => { e.stopPropagation(); this.open(view); };
      }
    }
  }
}
module.exports = { Collaboration, changes, merge, mergeText, validate, zip, readShareFile, COLORS };

