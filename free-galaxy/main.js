const { Plugin, ItemView, Notice, Modal, Setting, TFile, FuzzySuggestModal } = require('obsidian');
const { Collaboration } = (() => {
const module = { exports: {} };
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

return module.exports;
})();

const VIEW_TYPE = 'free-galaxy-view';
const clone = value => JSON.parse(JSON.stringify(value));
const uid = prefix => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const isRoot = node => !!node && !node.internal && node.placement !== 'hanging' && (node.parentId === null || (node.canvasRoot === true && node.parentId === node.canvasRootAnchorId));
const safe = value => String(value || '未命名').replace(/[\\/:*?"<>|#[\]^]/g, '-').trim();
const colors = ['#51cc9b', '#7f86ed', '#d87fbd', '#e7ad54', '#53b9e8', '#f08e68'];
const statusPalette = [
  [/阻塞|失败/, '#df6b63'],
  [/待决策|待核验|待冻结|未冻结/, '#e7ad54'],
  [/进行中|执行|本周|正式任务/, '#53b9e8'],
  [/已完成|已通过|已确认|已冻结|核心|主线/, '#51cc9b'],
  [/预留|后续|历史/, '#9aa8a3'],
  [/平行/, '#7f86ed'],
];
const statusColor = (status, fallback = colors[0]) => (statusPalette.find(([re]) => re.test(status || '')) || [null, fallback])[1];

function freshData() {
  return { version: 2, activeGalaxy: 'main', galaxies: [{ id: 'main', name: '我的星系', rootId: 'root', currentRoot: 'root', nodes: [{ id: 'root', parentId: null, title: '我的星系', x: null, y: null, color: colors[0], file: '', kind: 'idea', status: '待整理' }] }] };
}

function newGalaxy(name) {
  const id = uid('g');
  const rootId = uid('root');
  const title = name.trim() || '新画布';
  return {
    id, name: title, rootId, currentRoot: rootId, nodes: [{
      id: rootId, parentId: null, title, x: null, y: null, color: colors[0], file: '',
      kind: 'idea', status: '核心骨架', description: '', placement: 'body', order: 0
    }],
    relations: [], views: {}
  };
}

function migrate(raw) {
  if (!(raw?.version === 2 && Array.isArray(raw.galaxies) && raw.galaxies.length)) return freshData();
  for (const galaxy of raw.galaxies) {
    galaxy.nodes = Array.isArray(galaxy.nodes) ? galaxy.nodes : [];
    if (!galaxy.nodes.length) {
      const id = uid('root');
      galaxy.nodes.push({ id, parentId: null, title: galaxy.name || '我的星系', x: null, y: null, color: colors[0], file: '', kind: 'idea', status: '待整理' });
      galaxy.rootId = id;
    }
    if (!galaxy.nodes.some(node => node.id === galaxy.rootId)) galaxy.rootId = (galaxy.nodes.find(node => !node.parentId) || galaxy.nodes[0]).id;
    galaxy.chains = Array.isArray(galaxy.chains) ? galaxy.chains.filter(chain => chain && typeof chain.id === 'string') : [];
    for (const node of galaxy.nodes) {
      node.status ||= '待整理';
      node.color = statusColor(node.status, node.color || colors[0]);
      node.placement = node.placement === 'hanging' ? 'hanging' : 'body';
      if (node.placement === 'hanging') {
        node.anchorId ||= node.parentId || galaxy.rootId;
        node.parentId = node.anchorId;
      } else {
        delete node.anchorId;
      }
    }
    const nodeIds = new Set(galaxy.nodes.map(node => node.id));
    for (const node of galaxy.nodes) {
      if (node.id === galaxy.rootId) {
        node.parentId = null;
        node.placement = 'body';
        delete node.anchorId;
      } else if (node.placement === 'hanging') {
        if (!nodeIds.has(node.anchorId)) node.anchorId = galaxy.rootId;
        node.parentId = node.anchorId;
      } else if (node.parentId !== null && !nodeIds.has(node.parentId)) {
        node.parentId = galaxy.rootId;
      }
    }
    if (galaxy.id === 'zhiwei-stage-plan' && galaxy.layoutEngineVersion !== 2) {
      galaxy.treePositions ||= {};
      for (const node of galaxy.nodes.filter(node => node.parentId === 'phase1')) delete galaxy.treePositions[node.id];
      galaxy.treeAutoPositions = {};
      galaxy.treeCollapsed = [...new Set([...(Array.isArray(galaxy.treeCollapsed) ? galaxy.treeCollapsed : []), 'phase1'])];
      galaxy.layoutEngineVersion = 2;
    }
    const siblings = new Map();
    for (const node of galaxy.nodes) {
      const relation = node.placement === 'hanging' ? `h:${node.anchorId}` : `b:${node.parentId || ''}`;
      if (!siblings.has(relation)) siblings.set(relation, []);
      siblings.get(relation).push(node);
    }
    for (const list of siblings.values()) {
      const hasStoredOrder = list.some(node => Number.isFinite(node.order));
      const ordered = [...list].sort((a, b) => {
        if (hasStoredOrder) {
          const aOrder = Number.isFinite(a.order) ? a.order : Number.MAX_SAFE_INTEGER;
          const bOrder = Number.isFinite(b.order) ? b.order : Number.MAX_SAFE_INTEGER;
          if (aOrder !== bOrder) return aOrder - bOrder;
        }
        return a.title.localeCompare(b.title, 'zh-CN');
      });
      ordered.forEach((node, index) => { node.order = index; });
    }
    galaxy.currentRoot = galaxy.rootId;
  }
  if (!raw.galaxies.some(galaxy => galaxy.id === raw.activeGalaxy)) raw.activeGalaxy = raw.galaxies[0].id;
  return raw;
}

class QuickIdeasModal extends Modal {
  constructor(plugin, view) { super(plugin.app); this.plugin = plugin; this.view = view; }
  onOpen() {
    const el = this.contentEl; el.addClass('fg-quick-ideas');
    el.createEl('h3', { text: '随手记' });
    el.createEl('p', { text: '先记一句，稍后再整理。这里的想法只留在你的库里。' });
    this.input = el.createEl('textarea', { attr: { placeholder: '刚刚想到什么？', rows: '3', 'aria-label': '临时想法' } });
    this.input.value = this.plugin.data.quickIdeasDraft || '';
    this.stateLabel = el.createEl('small', { text: '草稿自动保存 · Ctrl / ⌘ + Enter 收进列表' });
    this.input.oninput = () => {
      this.plugin.data.quickIdeasDraft = this.input.value;
      this.stateLabel.setText('保存草稿…');
      clearTimeout(this.draftTimer);
      this.draftTimer = setTimeout(() => this.saveDraft(), 350);
    };
    this.input.onkeydown = event => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); void this.capture(); }
    };
    this.captureButton = el.createEl('button', { text: '记下来', cls: 'mod-cta', attr: { type: 'button' } });
    this.captureButton.onclick = () => this.capture();
    this.list = el.createDiv('fg-quick-list');
    this.drawList(); this.input.focus();
  }
  async saveDraft() {
    clearTimeout(this.draftTimer);
    try { await this.plugin.persist(false, true); this.stateLabel?.setText('草稿已保存 · Ctrl / ⌘ + Enter 收进列表'); }
    catch (_) { this.stateLabel?.setText('保存失败，请重试'); new Notice('随手记保存失败'); }
  }
  async capture() {
    const text = this.input.value.trim(); if (!text || this.busy) return;
    this.busy = true; this.captureButton.disabled = true; this.input.disabled = true;
    clearTimeout(this.draftTimer);
    const item = { id: uid('idea'), text, createdAt: Date.now() };
    (this.plugin.data.quickIdeas ||= []).unshift(item);
    this.plugin.data.quickIdeasDraft = '';
    try {
      await this.plugin.persist(false, true); this.input.value = ''; this.drawList(); this.updateBadge();
      this.stateLabel.setText('已记下');
    } catch (_) {
      this.plugin.data.quickIdeas = this.plugin.data.quickIdeas.filter(i => i.id !== item.id);
      this.plugin.data.quickIdeasDraft = text; new Notice('保存失败，想法仍留在输入框');
    } finally { this.busy = false; this.captureButton.disabled = false; this.input.disabled = false; this.input.focus(); }
  }
  updateBadge() {
    const count = (this.plugin.data.quickIdeas || []).filter(i => !i.archived).length;
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) leaf.view.quickIdeasButton?.setText(`随手记${count ? ` · ${count}` : ''}`);
  }
  drawList() {
    this.list.empty();
    const items = (this.plugin.data.quickIdeas || []).filter(i => !i.archived);
    if (!items.length) this.list.createEl('p', { text: '暂时没有待整理的想法。' });
    for (const item of items) {
      const row = this.list.createDiv('fg-quick-item');
      row.createEl('small', { text: new Date(item.createdAt).toLocaleString() });
      row.createEl('div', { cls: 'fg-quick-text', text: item.text });
      const actions = row.createDiv('fg-quick-actions');
      if (this.view) {
        const move = actions.createEl('button', { text: '挂到当前块旁', attr: { type: 'button' } });
        move.onclick = async () => {
          move.disabled = true;
          try {
            const anchor = this.view.selected() || this.view.rootNode;
            let node = this.view.galaxy.nodes.find(n => n.id === item.convertedNodeId);
            if (!node && item.branch?.length) {
              const mapping = new Map(item.branch.map(n => [n.id, uid('n')]));
              const restored = item.branch.map(n => ({ ...clone(n), id: mapping.get(n.id), parentId: mapping.get(n.parentId) || anchor.id, ...(n.anchorId ? { anchorId: mapping.get(n.anchorId) || anchor.id } : {}) }));
              node = restored[0]; node.placement = 'hanging'; node.anchorId = anchor.id; node.parentId = anchor.id;
              node.order = (this.view.hangings.get(anchor.id) || []).length;
              this.view.galaxy.nodes.push(...restored);
              this.view.galaxy.relations ||= [];
              this.view.galaxy.relations.push(...(item.relations || []).map(r => ({ ...r, from: mapping.get(r.from), to: mapping.get(r.to) })));
              item.convertedNodeId = node.id;
              this.view.rebuildMaps();
            } else if (!node) {
              node = await this.view.createNode(item.text.split('\n')[0].slice(0, 80), 'idea', 'hanging', anchor);
              item.convertedNodeId = node.id;
            }
            node.description = item.text;
            this.view.galaxy.hangingCollapsed = (this.view.galaxy.hangingCollapsed || []).filter(id => id !== anchor.id);
            this.view.collapsed.delete(anchor.id);
            this.view.galaxy.treeCollapsed = [...this.view.collapsed];
            await this.plugin.persist(true);
            item.archived = true;
            await this.plugin.persist(false, true);
            this.view.render(); this.drawList(); this.updateBadge();
          } catch (_) { item.archived = false; new Notice('整理失败，原想法仍保留'); move.disabled = false; }
        };
      }
      const done = actions.createEl('button', { text: '已整理', attr: { type: 'button' } });
      done.onclick = async () => {
        done.disabled = true; item.archived = true;
        try { await this.plugin.persist(false, true); this.drawList(); this.updateBadge(); }
        catch (_) { item.archived = false; done.disabled = false; new Notice('保存失败'); }
      };
    }
    const archived = (this.plugin.data.quickIdeas || []).filter(i => i.archived);
    if (archived.length) {
      const history = this.list.createEl('details'); history.createEl('summary', { text: `已整理 · ${archived.length}` });
      for (const item of archived) {
        const row = history.createDiv('fg-quick-item'); row.createEl('div', { cls: 'fg-quick-text', text: item.text });
        const restore = row.createEl('button', { text: '放回待整理', attr: { type: 'button' } });
        restore.onclick = async () => {
          item.archived = false;
          try { await this.plugin.persist(false, true); this.drawList(); this.updateBadge(); }
          catch (_) { item.archived = true; new Notice('保存失败'); }
        };
      }
    }
  }
  onClose() { clearTimeout(this.draftTimer); void this.saveDraft(); }
}

class StickyIdeaModal extends Modal {
  constructor(view, node) { super(view.app); this.view = view; this.node = node; }
  onOpen() {
    this.contentEl.addClass('fg-quick-ideas');
    this.contentEl.createEl('h3', { text: '想法便笺' });
    const input = this.contentEl.createEl('textarea', { attr: { rows: '9', 'aria-label': '想法全文' } });
    input.value = this.node.description || this.node.title;
    const save = this.contentEl.createEl('button', { text: '保存想法', cls: 'mod-cta' });
    save.onclick = async () => {
      const text = input.value.trim(); if (!text) return;
      save.disabled = true;
      const old = { title: this.node.title, description: this.node.description };
      this.node.title = text.split('\n')[0].slice(0, 80); this.node.description = text;
      try { await this.view.plugin.persist(true); this.view.render(); this.close(); }
      catch (_) { Object.assign(this.node, old); save.disabled = false; new Notice('保存失败，内容仍在输入框中'); }
    };
    input.focus();
  }
}

class RootNodesModal extends Modal {
  constructor(view) { super(view.app); this.view = view; }
  onOpen() {
    this.contentEl.addClass('fg-quick-ideas');
    this.contentEl.createEl('h3', { text: '新增独立根节点' });
    this.contentEl.createEl('p', { text: '每行一个主题，可一次创建多个；它们会并列保存在当前画布。' });
    const input = this.contentEl.createEl('textarea', { attr: { rows: '4', placeholder: '例如：\n产品需求\n技术探索\n本周计划', 'aria-label': '根节点名称，每行一个' } });
    const button = this.contentEl.createEl('button', { text: '创建根节点', cls: 'mod-cta' });
    const submit = async () => {
      if (button.disabled) return;
      const names = input.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      if (!names.length) return new Notice('请至少填写一个主题');
      button.disabled = true;
      try { await this.view.createRoots(names); this.close(); }
      catch (_) { button.disabled = false; new Notice('创建失败，请重试'); }
    };
    button.onclick = submit;
    input.onkeydown = event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); void submit(); } };
    input.focus();
  }
}

function parseChainText(text) {
  const records = [];
  let codeFence = false;
  let phaseIndex = null, previousPhaseIndex = null, sectionAnchor = null, stack = [];
  for (const sourceLine of String(text || '').split(/\r?\n/)) {
    let raw = sourceLine.trim();
    if (/^```/.test(raw)) { codeFence = !codeFence; sectionAnchor = null; stack = []; continue; }
    if (codeFence) continue;
    if (!raw) { sectionAnchor = null; stack = []; continue; }
    if (/^(?:↓|↑|↕|→|←|↔|⇢|⇣|\.\.\.|…+|[-*_]{3,})$/.test(raw)) continue;
    const heading = raw.replace(/^>\s?/, '').replace(/^#{1,6}\s+/, '').trim();
    if (/^第(?:[一二三四五六七八九十\d]+)阶段$/.test(heading)) {
      phaseIndex = records.length;
      records.push({ title: heading, parentIndex: previousPhaseIndex, indent: -1, phase: true });
      previousPhaseIndex = phaseIndex; sectionAnchor = null; stack = [];
      continue;
    }
    const indent = (sourceLine.match(/^\s*/)?.[0] || '').replace(/\t/g, '  ').length;
    const listed = /^(?:[-*+]\s+|\d+[.)、]\s+)/.test(raw);
    raw = raw.replace(/^>\s?/, '').replace(/^#{1,6}\s+/, '').replace(/^(?:[-*+]\s+|\d+[.)、]\s+)/, '').trim();
    raw = raw.replace(/\*\*(.*?)\*\*/g, '$1').replace(/`([^`]*)`/g, '$1').trim();
    if (!raw || /^(?:↓|↑|→|←|……|\.\.\.)$/.test(raw)) continue;
    for (const title of raw.split(/\s+\/\s+/).map(item => item.trim()).filter(Boolean)) {
      const depth = indent + (listed ? 2 : 0);
      let parentIndex = phaseIndex;
      if (depth > 0) {
        while (stack.length && stack.at(-1).indent >= depth) stack.pop();
        if (stack.length) parentIndex = stack.at(-1).index;
        else if (sectionAnchor !== null) parentIndex = sectionAnchor;
      } else if (sectionAnchor !== null) parentIndex = sectionAnchor;
      const index = records.length;
      records.push({ title, parentIndex, indent: depth, phase: false });
      if (sectionAnchor === null) sectionAnchor = index;
      while (stack.length && stack.at(-1).indent >= depth) stack.pop();
      stack.push({ index, indent: depth });
    }
  }
  return records;
}

class ImportChainModal extends Modal {
  constructor(view) { super(view.app); this.view = view; }
  onOpen() {
    const el = this.contentEl; el.addClass('fg-chain-import');
    el.createEl('h3', { text: '從文本建一條鏈' });
    el.createEl('p', { text: '每個有內容的行會成為一個節點，按出現順序串接。箭頭、空行和 Markdown 代码围栏会自动略过。' });
    el.createEl('p', { text: '阶段和段落会整理成上下级分支；同一组里的项目会并排展开。斜线分隔项会拆成独立节点，箭头与代码围栏会略过。' });
    this.input = el.createEl('textarea', { attr: { rows: '14', placeholder: '第一阶段\n传统检索\nBM25 / Vector\n↓\n建立评测集\n……', 'aria-label': '粘贴链内容' } });
    this.count = el.createEl('small', { text: '粘贴后生成独立虚线分支，可随时编辑和挂载。' });
    this.input.oninput = () => { const count = parseChainText(this.input.value).length; this.count.setText(`${count} 个节点 · 将生成独立虚线分支`); };
    new Setting(el).addButton(button => button.setButtonText('取消').onClick(() => this.close()))
      .addButton(button => button.setButtonText('生成链').setCta().onClick(() => {
        const lines = parseChainText(this.input.value);
        if (!lines.length) return new Notice('先粘贴一些文字内容');
        void this.view.createChain(lines).then(() => this.close()).catch(error => { console.error(error); new Notice('建链失败，请重试'); });
      }));
    this.input.focus();
  }
  onClose() { this.contentEl.empty(); }
}

class PromptModal extends Modal {
  constructor(app, title, value, done) { super(app); this.heading = title; this.value = value; this.done = done; }
  onOpen() {
    this.contentEl.createEl('h3', { text: this.heading });
    let input;
    let submitted = false;
    const submit = async () => {
      if (submitted) return;
      const value = this.value.trim();
      if (!value) return new Notice('名称不能为空');
      submitted = true;
      try { await this.done(value); this.close(); }
      catch (error) { submitted = false; console.error('Free Galaxy action failed', error); new Notice('操作失败，请重试'); }
    };
    new Setting(this.contentEl)
      .addText(text => { input = text; text.setValue(this.value).onChange(value => this.value = value); text.inputEl.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); void submit(); } }); })
      .addButton(button => button.setButtonText('确定').setCta().onClick(() => void submit()));
    setTimeout(() => input?.inputEl.select(), 0);
  }
  onClose() { this.contentEl.empty(); }
}

class NotePicker extends FuzzySuggestModal {
  constructor(app, done) { super(app); this.done = done; this.setPlaceholder('搜索并绑定已有笔记…'); }
  getItems() { return this.app.vault.getMarkdownFiles().filter(file => !file.path.startsWith('自由星系/')); }
  getItemText(file) { return file.path; }
  onChooseItem(file) { this.done(file); }
}

class CanvasNodeModal extends Modal {
  constructor(app, anchor, initialPlacement, done) {
    super(app);
    this.anchor = anchor;
    this.placement = initialPlacement;
    this.kind = initialPlacement === 'hanging' ? 'idea' : 'requirement';
    this.done = done;
    this.title = '';
  }
  onOpen() {
    this.contentEl.createEl('h3', { text: this.placement === 'hanging' ? '先挂起一个想法' : '插入画布内容' });
    let input;
    let submitted = false;
    const submit = async () => {
      if (submitted) return;
      if (!this.title.trim()) return new Notice('标题不能为空');
      submitted = true;
      try { await this.done(this.title.trim(), this.kind, this.placement, this.anchor); this.close(); }
      catch (error) { submitted = false; console.error('Free Galaxy insert failed', error); new Notice('加入画布失败，请重试'); }
    };
    new Setting(this.contentEl).setName('标题').addText(text => {
      input = text;
      text.setPlaceholder('写下需求、步骤、分支或想法…').onChange(value => { this.title = value; });
      text.inputEl.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); void submit(); } });
    });
    new Setting(this.contentEl).setName('内容类型').addDropdown(dropdown => dropdown
      .addOption('requirement', '需求')
      .addOption('step', '步骤')
      .addOption('branch', '分支')
      .addOption('structure', '结构')
      .addOption('idea', '想法')
      .addOption('question', '问题')
      .setValue(this.kind)
      .onChange(value => { this.kind = value; }));
    new Setting(this.contentEl).setName('放置方式').addDropdown(dropdown => dropdown
      .addOption('child', '作为所选内容的下级')
      .addOption('before', '插到所选内容之前')
      .addOption('after', '插到所选内容之后')
      .addOption('hanging', '先悬挂在所选上下文附近')
      .setValue(this.placement)
      .onChange(value => { this.placement = value; }));
    const buttons = this.contentEl.createDiv('fg-tree-modal-actions');
    const cancel = buttons.createEl('button', { text: '取消' });
    cancel.onclick = () => this.close();
    const create = buttons.createEl('button', { text: '加入画布', cls: 'mod-cta' });
    create.onclick = () => void submit();
    setTimeout(() => input?.inputEl.focus(), 0);
  }
  onClose() { this.contentEl.empty(); }
}

class TreeTargetModal extends FuzzySuggestModal {
  constructor(app, nodes, done, placeholder = '搜索画布中的上下文…') {
    super(app);
    this.nodes = nodes;
    this.done = done;
    this.setPlaceholder(placeholder);
  }
  getItems() { return this.nodes; }
  getItemText(node) { return `${node.title} · ${node.id}`; }
  onChooseItem(node) { void this.done(node); }
}

class PlacementModal extends Modal {
  constructor(app, target, done) { super(app); this.target = target; this.done = done; this.placement = 'child'; }
  onOpen() {
    this.contentEl.createEl('h3', { text: `移动到「${this.target.title}」附近` });
    new Setting(this.contentEl).setName('放置方式').addDropdown(dropdown => dropdown
      .addOption('child', '作为它的下级')
      .addOption('before', '插到它之前')
      .addOption('after', '插到它之后')
      .addOption('hanging', '悬挂在它附近')
      .setValue(this.placement)
      .onChange(value => { this.placement = value; }));
    new Setting(this.contentEl).addButton(button => button.setButtonText('取消').onClick(() => this.close()))
      .addButton(button => button.setButtonText('移动').setCta().onClick(() => { this.done(this.placement); this.close(); }));
  }
  onClose() { this.contentEl.empty(); }
}

class GalaxyView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf, plugin);
    this.plugin = plugin;
    this.selectedId = null;
    this.positions = {};
    this.drag = null;
    this.pan = null;
    this.undoItem = null;
    this.saveTimer = null;
    this.pendingSync = false;
    this.query = '';
    this.showRelations = false;
    this.x = 0;
    this.y = 0;
    this.scale = .7;
  }
  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return '知识整理星系'; }
  getIcon() { return 'git-fork'; }
  get galaxy() { return this.plugin.data.galaxies.find(galaxy => galaxy.id === this.plugin.data.activeGalaxy) || this.plugin.data.galaxies[0]; }
  get rootNode() { return this.rootNodes[0] || this.byId.get(this.galaxy.rootId) || this.galaxy.nodes[0]; }
  get rootNodes() { return this.galaxy.nodes.filter(isRoot).sort((a, b) => (a.order || 0) - (b.order || 0)); }

  async onOpen() {
    this.rebuildMaps();
    this.restoreTreeState();
    this.registerDomEvent(window, 'pointermove', event => this.onPointerMove(event));
    this.registerDomEvent(window, 'pointerup', () => this.onPointerUp());
    this.registerDomEvent(this.contentEl.ownerDocument, 'pointerdown', event => {
      if (this.nodeMenu && !this.nodeMenu.contains(event.target)) this.closeNodeMenu();
    });
    this.registerDomEvent(window, 'resize', () => this.closeNodeMenu());
    this.registerDomEvent(this.contentEl.ownerDocument, 'keydown', event => {
      if (event.key !== 'Escape' || !this.immersive || event.defaultPrevented || event.target?.closest?.('.modal-container, .prompt')) return;
      event.preventDefault();
      this.setImmersive(false);
    });
    this.render();
  }
  async onClose() { this.immersive = false; this.contentEl.classList.remove('fg-immersive'); this.closeNodeMenu(); await this.flush(); }

  rebuildMaps() {
    this.byId = new Map(this.galaxy.nodes.map(node => [node.id, node]));
    this.kids = new Map();
    this.hangings = new Map();
    for (const node of this.galaxy.nodes) {
      const relationId = node.placement === 'hanging' ? node.anchorId : node.parentId;
      const collection = node.placement === 'hanging' ? this.hangings : this.kids;
      if (!collection.has(relationId)) collection.set(relationId, []);
      collection.get(relationId).push(node);
    }
    for (const collection of [this.kids, this.hangings]) {
      for (const list of collection.values()) list.sort((a, b) => (a.order || 0) - (b.order || 0));
    }
  }

  childList(id) {
    return [...(this.kids.get(id) || []), ...(this.hangings.get(id) || [])].sort((a, b) => {
      if (a.placement !== b.placement) return a.placement === 'body' ? -1 : 1;
      return (a.order || 0) - (b.order || 0);
    });
  }
  siblingsFor(node) { return node?.placement === 'hanging' ? (this.hangings.get(node.anchorId) || []) : (this.kids.get(node?.parentId) || []); }
  reindex(list) { list.forEach((node, index) => { node.order = index; }); }

  defaultCollapsed() {
    const collapsed = new Set(this.galaxy.nodes.filter(node => !isRoot(node) && this.childList(node.id).length).map(node => node.id));
    if (this.byId.has('map_knowledge')) collapsed.delete('map_knowledge');
    return collapsed;
  }

  restoreTreeState() {
    this.collapsed = Array.isArray(this.galaxy.treeCollapsed) ? new Set(this.galaxy.treeCollapsed) : this.defaultCollapsed();
    const view = this.galaxy.treeView;
    if (view && [view.x, view.y, view.scale].every(Number.isFinite)) {
      this.x = view.x; this.y = view.y; this.scale = view.scale;
    } else {
      this.x = 0; this.y = 0; this.scale = .7;
    }
  }

  button(parent, text, action, className = '', title = text) {
    const button = parent.createEl('button', { text, cls: `fg-tree-btn ${className}`.trim(), attr: { title, 'aria-label': title } });
    button.type = 'button';
    button.onclick = action;
    return button;
  }

  menu(parent, label, actions) {
    const menu = parent.createEl('details', { cls: 'fg-tree-menu' });
    menu.createEl('summary', { text: label });
    const items = menu.createDiv('fg-tree-menu-items');
    for (const [text, action, title = text] of actions) {
      this.button(items, text, () => { menu.open = false; menu.querySelector('summary')?.focus(); action(); }, '', title);
    }
    return menu;
  }

  setImmersive(value) {
    this.immersive = !!value;
    this.contentEl.classList.toggle('fg-immersive', this.immersive);
    if (!this.immersive) this.immersiveButton?.focus();
    window.dispatchEvent(new Event('resize'));
  }

  setToolbarCollapsed(collapsed, focus = true) {
    this.plugin.data.toolbarCollapsed = !!collapsed;
    this.contentEl.classList.toggle('fg-toolbar-collapsed', !!collapsed);
    this.toolbarCollapseButton?.setAttribute('aria-expanded', String(!collapsed));
    this.toolbarExpandButton?.setAttribute('aria-expanded', String(!collapsed));
    if (collapsed) for (const menu of this.contentEl.querySelectorAll('.fg-tree-menu[open]')) menu.open = false;
    if (focus) (collapsed ? this.toolbarExpandButton : this.toolbarCollapseButton)?.focus();
    this.save();
  }

  render() {
    const restoreFocus = this.contentEl.contains(this.contentEl.ownerDocument.activeElement);
    this.closeNodeMenu();
    this.rebuildMaps();
    if (this.connectGalaxyId !== this.galaxy.id || !this.byId.has(this.connectFrom)) this.cancelConnection();
    const root = this.contentEl;
    root.empty();
    root.classList.add('free-galaxy-view', 'fg-tree-app');
    root.classList.toggle('fg-toolbar-collapsed', !!this.plugin.data.toolbarCollapsed);
    root.classList.toggle('fg-immersive', !!this.immersive);
    root.tabIndex = 0;
    root.onkeydown = event => this.onKey(event);
    root.onclick = event => {
      for (const menu of root.querySelectorAll('.fg-tree-menu[open]')) {
        if (!menu.contains(event.target)) menu.open = false;
      }
    };

    const top = root.createDiv('fg-tree-topbar');
    const brand = top.createDiv('fg-tree-brand');
    brand.createEl('b', { text: this.galaxy.name });
    brand.createEl('small', { text: '任意插入 · 先挂后归 · 随时重构' });
    const search = top.createEl('input', { cls: 'fg-tree-search', attr: { type: 'search', placeholder: '搜索并定位任意节点…' } });
    search.value = this.query;
    search.oninput = () => { this.query = search.value.trim(); this.updateNodeClasses(); };
    search.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); this.focusSearch(); } };
    this.searchInput = search;
    this.menu(top, '视图', [
      ['适应全图', () => this.fit(), '缩放并居中全部可见节点'],
      ['恢复布局', () => this.resetLayout(), '清除手动排布并恢复默认布局'],
      [this.showRelations ? '隐藏跨线关系' : '显示跨线关系', () => { this.showRelations = !this.showRelations; this.render(); }]
    ]);
    this.countEl = top.createSpan('fg-tree-count');
    this.toolbarCollapseButton = this.button(top, '收起工具栏 ↑', () => this.setToolbarCollapsed(true));
    this.toolbarCollapseButton.setAttribute('aria-expanded', String(!this.plugin.data.toolbarCollapsed));

    const actions = root.createDiv('fg-tree-actions');
    const select = actions.createEl('select', { cls: 'fg-tree-select' });
    for (const galaxy of this.plugin.data.galaxies) select.createEl('option', { text: galaxy.name, value: galaxy.id }).selected = galaxy.id === this.plugin.data.activeGalaxy;
    select.onchange = () => { this.plugin.data.activeGalaxy = select.value; this.selectedId = null; this.rebuildMaps(); this.restoreTreeState(); this.save(); this.render(); };
    this.button(actions, '新建画布', () => this.createCanvas(), '', '创建一张空白画布及其根节点');
    this.menu(actions, '画布管理', [
      ['分别生成插件安装包和当前画布分享包…', () => this.plugin.collaboration.exportModule(this.galaxy, this.galaxy.rootId, true).catch(error => new Notice(error.message)), '分别生成插件安装包与当前画布分享包'],
      ['导出整张画布更新…', () => this.plugin.collaboration.exportUpdates(this.galaxy, this.galaxy.rootId).catch(error => new Notice(error.message)), '首次分享后导出后续全画布更改'],
      ['删除当前画布…', () => this.deleteCanvas(), '删除当前画布的全部根节点与分支；笔记文件会保留']
    ]);
    this.button(actions, '新增根节点', () => this.promptRoot(), '', '在当前画布添加一个独立主题');
    this.button(actions, '粘贴建链', () => new ImportChainModal(this).open(), '', '把 AI 回复或大纲文本按行生成一条独立链');
    this.button(actions, '协作', () => this.plugin.collaboration.open(this), '', '成员、模块分享和更新记录');
    this.button(actions, '新增', () => this.addContent('child'), 'mod-cta', '选择类型和位置，插入正文内容或先悬挂想法');
    this.button(actions, '转换归属', () => this.togglePlacement(), '', '在正文结构与悬挂内容之间转换');
    this.button(actions, '移动', () => this.moveSelected(), '', '把所选内容移动到另一上下文');
    this.menu(actions, '更多', [
      ['设置／取消连线组根节点', () => this.toggleGraphRoot()],
      ['改名', () => this.renameNode()],
      ['改状态', () => this.changeStatus()],
      ['打开笔记', () => this.openSelected(), '打开所选节点绑定的笔记'],
      ['绑定笔记', () => this.bindNote()],
      ['删除', () => this.deleteSelected()],
      ['撤销', () => this.undoDelete()]
    ]);
    this.saveState = actions.createSpan({ cls: 'fg-tree-save', text: '已保存' });

    const workspace = root.createDiv('fg-tree-workspace');
    this.toolbarExpandButton = this.button(workspace, '展开工具栏 ↓', () => this.setToolbarCollapsed(false), 'fg-toolbar-expand');
    this.toolbarExpandButton.setAttribute('aria-expanded', String(!this.plugin.data.toolbarCollapsed));
    this.immersiveButton = this.button(workspace, '沉浸模式', () => this.setImmersive(true), 'fg-immersive-toggle', '进入沉浸模式，按 Esc 退出');
    const viewport = workspace.createDiv('fg-tree-viewport');
    const world = viewport.createDiv('fg-tree-world');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'fg-tree-edges');
    svg.setAttribute('viewBox', '0 0 16000 14000');
    world.appendChild(svg);
    const nodeLayer = world.createDiv('fg-tree-nodes');
    this.viewport = viewport;
    this.world = world;
    this.edgeSvg = svg;
    this.nodeLayer = nodeLayer;

    workspace.createDiv({ cls: 'fg-tree-help', text: '点击选择 · 插入内容或先悬挂 · 拖动排布 · 双击展开或打开' });
    const dock = workspace.createDiv('fg-tree-dock');
    this.button(dock, '−', () => this.zoom(1 / 1.2));
    this.zoomEl = dock.createSpan('fg-tree-zoom');
    this.button(dock, '＋', () => this.zoom(1.2));
    this.button(dock, '回到中心', () => this.rootNodes.length > 1 ? this.fit() : this.centerOn(this.galaxy.rootId, .75));
    const ideaCount = (this.plugin.data.quickIdeas || []).filter(item => !item.archived).length;
    this.quickIdeasButton = this.button(dock, `随手记${ideaCount ? ` · ${ideaCount}` : ''}`, () => new QuickIdeasModal(this.plugin, this).open());

    viewport.onpointerdown = event => this.startPan(event);
    viewport.onwheel = event => this.onWheel(event);
    this.positions = this.layout();
    this.buildNodes();
    this.paint();
    this.animateReveal();
    if (!this.galaxy.treeView) requestAnimationFrame(() => this.fit());
    if (restoreFocus) root.focus({ preventScroll: true });
  }

  animateReveal() {
    const pending = this.pendingReveal;
    this.pendingReveal = null;
    if (!pending || !this.nodeLayer || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const origin = this.positions[pending.parentId];
    if (!origin) return;
    requestAnimationFrame(() => {
      for (const id of pending.childIds) {
        const element = this.nodeLayer.querySelector(`[data-id="${id}"]`);
        const target = this.positions[id];
        if (!element || !target) continue;
        element.animate([
          { transform: `translate(${origin.x}px, ${origin.y}px) scale(.96)`, opacity: 0 },
          { transform: `translate(${target.x}px, ${target.y}px) scale(1)`, opacity: 1 }
        ], { duration: 220, easing: 'cubic-bezier(.22,.8,.32,1)', fill: 'backwards' });
      }
      this.edgeSvg?.animate([{ opacity: .35 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
    });
  }

  nodeSize(node) {
    if (node.placement === 'hanging') return { w: 226, h: 104 };
    if (isRoot(node)) return { w: 250, h: 58 };
    if (node.routeKind === 'domain') return { w: 230, h: 54 };
    return { w: 210, h: 48 };
  }

  hidden(id) {
    let node = this.byId.get(id);
    if (node?.internal) return true;
    let guard = 0;
    let parentId = node?.placement === 'hanging' ? node.anchorId : node?.parentId;
    while (parentId && guard++ < 60) {
      if (node.placement === 'hanging' && (this.galaxy.hangingCollapsed || []).includes(parentId)) return true;
      if (this.collapsed.has(parentId)) return true;
      node = this.byId.get(parentId);
      parentId = node?.placement === 'hanging' ? node.anchorId : node?.parentId;
    }
    return false;
  }

  visibleNodes() { return this.galaxy.nodes.filter(node => !node.internal && !this.hidden(node.id)); }

  layout() {
    const positions = {};
    const centerX = 8000;
    const dx = 380;
    const gap = 76;
    const cursor = { left: 300, right: 300 };
    const place = (node, side, depth) => {
      const list = this.collapsed.has(node.id) ? [] : (this.kids.get(node.id) || []);
      const key = side < 0 ? 'left' : 'right';
      let y;
      if (!list.length) { y = cursor[key]; cursor[key] += gap; }
      else {
        const ys = list.map(child => place(child, side, depth + 1));
        y = (ys[0] + ys[ys.length - 1]) / 2;
      }
      positions[node.id] = { x: centerX + side * depth * dx, y };
      return y;
    };
    let bandTop = 300;
    for (const root of this.rootNodes) {
      cursor.left = cursor.right = bandTop;
      const domains = this.collapsed.has(root.id) ? [] : (this.kids.get(root.id) || []);
      domains.forEach((domain, index) => {
        const side = index % 2 ? -1 : 1;
        const key = side < 0 ? 'left' : 'right';
        cursor[key] += 55;
        place(domain, side, 1);
        cursor[key] += 55;
      });
      const ys = domains.map(domain => positions[domain.id]?.y).filter(Number.isFinite);
      positions[root.id] = { x: centerX - 125, y: ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : bandTop + 200 };
      const subtree = new Set([root.id, ...this.descendants(root.id)]);
      const notes = this.galaxy.nodes.filter(n => subtree.has(n.id) && n.placement === 'hanging' && !this.hidden(n.id)).length;
      bandTop = Math.max(cursor.left, cursor.right, positions[root.id].y + 58) + 240 + notes * 120;
    }
    const overrides = this.galaxy.treePositions || {};
    for (const [id, position] of Object.entries(overrides)) if (positions[id] && Number.isFinite(position.x) && Number.isFinite(position.y)) positions[id] = { x: position.x, y: position.y };
    for (const [anchorId, hanging] of this.hangings) {
      const anchor = positions[anchorId];
      if (!anchor) continue;
      const direction = isRoot(this.byId.get(anchorId)) || anchor.x >= centerX ? 1 : -1;
      hanging.forEach((node, index) => {
        let candidate = { x: anchor.x + 24, y: anchor.y + this.nodeSize(this.byId.get(anchorId)).h + 38 + index * 120 };
        const size = this.nodeSize(node);
        const occupied = Object.entries(positions).filter(([id]) => !this.hidden(id)).map(([id, p]) => ({ ...p, ...this.nodeSize(this.byId.get(id)) }));
        const overlaps = p => occupied.some(b => p.x < b.x + b.w + 12 && p.x + size.w + 12 > b.x && p.y < b.y + b.h + 12 && p.y + size.h + 12 > b.y);
        if (!overrides[node.id]) {
          outer: for (let row = 0; row < 80; row++) for (const offset of [24, -size.w - 24, 250]) {
            const trial = { x: anchor.x + offset, y: candidate.y + row * 24 };
            if (!overlaps(trial)) { candidate = trial; break outer; }
          }
        }
        positions[node.id] = overrides[node.id] || candidate;
        const placeDetachedChildren = parent => {
          if (this.collapsed.has(parent.id)) return;
          const children = this.kids.get(parent.id) || [];
          if (!children.length) return;
          const parentPosition = positions[parent.id];
          children.forEach((child, childIndex) => {
            positions[child.id] = {
              x: parentPosition.x + direction * dx,
              y: parentPosition.y + (childIndex - (children.length - 1) / 2) * gap * 1.5
            };
            placeDetachedChildren(child);
          });
        };
        placeDetachedChildren(node);
      });
    }
    for (const [id, position] of Object.entries(overrides)) if (positions[id] && Number.isFinite(position.x) && Number.isFinite(position.y)) positions[id] = { x: position.x, y: position.y };
    return positions;
  }

  buildNodes() {
    this.nodeLayer.empty();
    for (const node of this.visibleNodes()) {
      const article = this.nodeLayer.createEl('article', { cls: 'fg-tree-node' });
      article.dataset.id = node.id;
      if (node.chainId) article.classList.add('fg-chain-member');
      const size = this.nodeSize(node);
      article.style.width = `${size.w}px`; article.style.height = `${size.h}px`;
      article.tabIndex = 0;
      article.oncontextmenu = event => { event.preventDefault(); event.stopPropagation(); this.openNodeMenu(event, node, article); };
      article.onkeydown = event => {
        if (this.connectFrom && event.target === article && ['Enter', ' '].includes(event.key)) {
          event.preventDefault(); event.stopPropagation(); this.connectNodes(this.connectFrom, node.id); return;
        }
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault(); event.stopPropagation();
          const bounds = article.getBoundingClientRect();
          this.openNodeMenu({ clientX: bounds.left + 20, clientY: bounds.bottom }, node, article);
        }
      };
      const freelyConnected = (this.galaxy.relations || []).some(r => r.kind === 'free' && (r.from === node.id || r.to === node.id));
      if ((isRoot(node) && !freelyConnected) || (this.galaxy.graphRoots || []).includes(node.id)) article.classList.add('root');
      const port = article.createEl('button', { cls: 'fg-connect-port', text: '+', attr: { 'aria-label': '从此块连线，再点击目标块', title: '连线：点击后选择另一个块' } });
      port.onpointerdown = event => event.stopPropagation();
      port.onclick = event => { event.stopPropagation(); this.beginConnection(node.id); };
      if (node.routeKind === 'domain') article.classList.add('domain');
      if (node.kind === 'question' || node.routeKind === 'decision') article.classList.add('decision');
      if (node.placement === 'hanging') article.classList.add('hanging');
      if (node.kind) article.classList.add(`kind-${node.kind}`);
      article.title = node.description || node.status || node.title;
      const head = article.createDiv('fg-tree-node-head');
      const children = this.childList(node.id);
      let fold;
      if (children.length || node.placement !== 'hanging') {
        fold = head.createEl('button', { cls: 'fg-tree-fold', text: children.length ? (this.collapsed.has(node.id) ? '+' : '−') : '•', attr: { 'aria-label': children.length ? '展开或收起' : '末端节点' } });
        fold.onclick = event => { event.stopPropagation(); if (children.length) this.toggle(node.id); };
      }
      head.createDiv({ cls: 'fg-tree-title', text: node.placement === 'hanging' ? (node.description || node.title) : node.title });
      if (node.chainRoot && this.collapsed.has(node.id)) {
        const count = this.descendants(node.id).length;
        if (count) {
          const badge = article.createEl('button', { cls: 'fg-chain-count-badge', text: `+${count}`, attr: { title: `已收起 ${count} 个块，点击展开`, 'aria-label': `展开生成链，包含 ${count} 个块` } });
          badge.type = 'button';
          badge.onpointerdown = event => event.stopPropagation();
          badge.onclick = event => { event.stopPropagation(); this.toggle(node.id); };
        }
      }
      article.onclick = event => {
        if (this.connectFrom) { event.stopPropagation(); this.connectNodes(this.connectFrom, node.id); return; }
        if (!this.justDragged && event.target !== fold) { this.select(node.id); if (node.placement === 'hanging') new StickyIdeaModal(this, node).open(); }
      };
      article.ondblclick = event => { event.stopPropagation(); if (node.placement === 'hanging') return; if (children.length) this.toggle(node.id); else void this.plugin.openNode(this.galaxy, node); };
      const hangingCount = (this.hangings.get(node.id) || []).length;
      if (hangingCount) {
        const isClosed = this.collapsed.has(node.id) || (this.galaxy.hangingCollapsed || []).includes(node.id);
        const group = article.createEl('button', { cls: 'fg-idea-group', text: `待整理想法 · ${hangingCount} ${isClosed ? '展开' : '收起'}`, attr: { 'aria-expanded': String(!isClosed) } });
        group.onpointerdown = event => event.stopPropagation();
        group.onclick = event => { event.stopPropagation(); const set = new Set(this.galaxy.hangingCollapsed || []); if (set.has(node.id) || this.collapsed.has(node.id)) { set.delete(node.id); this.collapsed.delete(node.id); this.galaxy.treeCollapsed = [...this.collapsed]; } else set.add(node.id); this.galaxy.hangingCollapsed = [...set]; this.save(); this.render(); };
      }
      article.onpointerdown = event => this.startNodeDrag(event, node, article);
    }
    this.plugin.collaboration?.decorate(this);
  }

  paint() {
    if (!this.world) return;
    this.world.style.transform = `translate(${this.x}px, ${this.y}px) scale(${this.scale})`;
    for (const element of this.nodeLayer.children) {
      const port = element.querySelector('.fg-connect-port');
      if (port) port.style.transform = `scale(${1 / this.scale})`;
      const position = this.positions[element.dataset.id];
      if (position) element.style.transform = `translate(${position.x}px, ${position.y}px)`;
    }
    this.drawEdges();
    this.updateNodeClasses();
    this.zoomEl?.setText(`${Math.round(this.scale * 100)}%`);
    const total = this.galaxy.nodes.filter(node => !node.internal).length;
    this.countEl?.setText(`${this.visibleNodes().length} / ${total} 节点`);
  }

  edgePath(from, to, relation = false) {
    const a = this.positions[from.id];
    const b = this.positions[to.id];
    if (!a || !b || this.hidden(from.id) || this.hidden(to.id)) return null;
    const as = this.nodeSize(from);
    const bs = this.nodeSize(to);
    const hanging = !relation && to.placement === 'hanging';
    const x1 = a.x + as.w / 2;
    const y1 = a.y + (hanging ? as.h : as.h / 2);
    const x2 = b.x + bs.w / 2;
    const y2 = b.y + (hanging ? 0 : bs.h / 2);
    const mid = (x1 + x2) / 2;
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`);
    path.setAttribute('class', relation ? 'fg-tree-edge relation' : 'fg-tree-edge');
    if (this.selectedId && (this.selectedId === from.id || this.selectedId === to.id)) path.classList.add('focus');
    return path;
  }

  drawEdges() {
    if (!this.edgeSvg) return;
    this.edgeSvg.replaceChildren();
    this.drawChainFrames();
    for (const node of this.visibleNodes()) {
      const parent = this.byId.get(node.placement === 'hanging' ? node.anchorId : node.parentId);
      if (!parent) continue;
      const path = this.edgePath(parent, node, false);
      if (path && node.placement === 'hanging') path.classList.add('hanging');
      if (path) this.mountEditableEdge(path, { from: parent.id, to: node.id, type: 'tree' });
    }
    {
      for (const relation of this.galaxy.relations || []) {
        if (relation.kind !== 'free' && !this.showRelations) continue;
        const from = this.byId.get(relation.from);
        const to = this.byId.get(relation.to);
        if (!from || !to) continue;
        const path = this.edgePath(from, to, true);
        if (path) {
          if (relation.kind === 'free') path.classList.add('free-link');
          this.mountEditableEdge(path, { from: from.id, to: to.id, type: 'relation', id: relation.id });
        }
      }
    }
  }

  drawChainFrames() {
    for (const chain of this.galaxy.chains || []) {
      const members = this.galaxy.nodes.filter(node => node.chainId === chain.id && !this.hidden(node.id));
      if (!members.length) continue;
      const boxes = members.map(node => ({ ...this.positions[node.id], ...this.nodeSize(node) })).filter(box => Number.isFinite(box.x) && Number.isFinite(box.y));
      if (!boxes.length) continue;
      const pad = 22;
      const rect = this.edgeSvg.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'rect');
      rect.setAttribute('class', 'fg-chain-frame');
      rect.setAttribute('x', Math.min(...boxes.map(box => box.x)) - pad);
      rect.setAttribute('y', Math.min(...boxes.map(box => box.y)) - pad);
      rect.setAttribute('width', Math.max(...boxes.map(box => box.x + box.w)) - Math.min(...boxes.map(box => box.x)) + pad * 2);
      rect.setAttribute('height', Math.max(...boxes.map(box => box.y + box.h)) - Math.min(...boxes.map(box => box.y)) + pad * 2);
      rect.setAttribute('rx', '8'); rect.setAttribute('aria-label', chain.title || '粘贴生成的链');
      this.edgeSvg.appendChild(rect);
    }
  }

  mountEditableEdge(path, edge) {
    const svg = this.edgeSvg.ownerDocument;
    const group = svg.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.setAttribute('class', 'fg-editable-edge');
    const hit = path.cloneNode(false);
    hit.setAttribute('class', 'fg-edge-hit');
    hit.style.strokeWidth = String(14 / this.scale);
    hit.setAttribute('tabindex', '0'); hit.setAttribute('role', 'button');
    hit.setAttribute('aria-label', '在连线中插入节点；右键菜单可断开连线');
    const insert = event => {
      event.preventDefault(); event.stopPropagation();
      new PromptModal(this.app, '在线中插入节点', '', title => this.insertOnEdge(edge, title)).open();
    };
    group.appendChild(path); group.appendChild(hit);
    const a = this.positions[edge.from], b = this.positions[edge.to];
    const as = this.nodeSize(this.byId.get(edge.from)), bs = this.nodeSize(this.byId.get(edge.to));
    const x = (a.x + as.w / 2 + b.x + bs.w / 2) / 2;
    const hanging = edge.type === 'tree' && this.byId.get(edge.to).placement === 'hanging';
    const y = (a.y + (hanging ? as.h : as.h / 2) + b.y + (hanging ? 0 : bs.h / 2)) / 2;
    const circle = svg.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('cx', x); circle.setAttribute('cy', y); circle.setAttribute('r', 11 / this.scale);
    circle.setAttribute('class', 'fg-edge-insert-circle');
    const label = svg.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('x', x); label.setAttribute('y', y); label.setAttribute('class', 'fg-edge-insert-label');
    label.style.fontSize = `${16 / this.scale}px`; label.textContent = '+';
    group.appendChild(circle); group.appendChild(label);
    group.onpointerdown = event => event.stopPropagation();
    group.onclick = insert;
    group.oncontextmenu = event => { event.preventDefault(); event.stopPropagation(); this.openEdgeMenu(event, edge); };
    hit.onkeydown = event => {
      if (event.key === 'Enter' || event.key === ' ') insert(event);
    };
    this.edgeSvg.appendChild(group);
  }

  beginConnection(id) {
    if (this.connectFrom && this.connectFrom !== id) { this.connectNodes(this.connectFrom, id); return; }
    this.connectFrom = this.connectFrom === id ? null : id;
    this.connectGalaxyId = this.galaxy.id;
    this.select(id);
    this.contentEl?.classList.toggle('fg-connecting', !!this.connectFrom);
    if (this.connectFrom) new Notice('点击另一个块完成连线；Esc或空白处取消');
  }

  cancelConnection() {
    this.connectFrom = null; this.connectGalaxyId = null;
    this.contentEl?.classList.remove('fg-connecting');
    this.updateNodeClasses();
  }

  graphSnapshot() {
    return { type: 'graph', galaxyId: this.galaxy.id, nodes: clone(this.galaxy.nodes), relations: clone(this.galaxy.relations || []), positions: clone(this.galaxy.treePositions || {}), graphRoots: clone(this.galaxy.graphRoots || []), rootId: this.galaxy.rootId };
  }

  connectNodes(fromId, toId) {
    const from = this.byId.get(fromId), to = this.byId.get(toId);
    this.cancelConnection();
    if (!from || !to || fromId === toId) { this.updateNodeClasses(); return false; }
    if (from.parentId === toId || to.parentId === fromId || (this.galaxy.relations || []).some(r => (r.from === fromId && r.to === toId) || (r.from === toId && r.to === fromId))) {
      this.updateNodeClasses(); new Notice('这两个块已经相连'); return false;
    }
    this.undoItem = this.graphSnapshot();
    (this.galaxy.relations ||= []).push({ id: uid('edge'), from: fromId, to: toId, kind: 'free' });
    this.save(true); this.render(); return true;
  }

  toggleGraphRoot() {
    const node = this.selected(); if (!node) return new Notice('先选择一个块');
    const ids = new Set([node.id]); let changed = true;
    while (changed) {
      changed = false;
      for (const r of this.galaxy.relations || []) {
        if (r.kind !== 'free') continue;
        if (ids.has(r.from) && !ids.has(r.to)) { ids.add(r.to); changed = true; }
        if (ids.has(r.to) && !ids.has(r.from)) { ids.add(r.from); changed = true; }
      }
    }
    if (ids.size === 1) return new Notice('先连接至少两个块，再选择连线组根节点');
    this.undoItem = this.graphSnapshot();
    const wasRoot = (this.galaxy.graphRoots || []).includes(node.id);
    this.galaxy.graphRoots = (this.galaxy.graphRoots || []).filter(id => !ids.has(id));
    if (!wasRoot) this.galaxy.graphRoots.push(node.id);
    this.save(); this.render();
    new Notice(wasRoot ? '已取消该组根节点标记' : '已标记该组根节点，原有父子结构保持不变');
  }

  async insertOnEdge(edge, title) {
    const galaxy = this.galaxy;
    const from = this.byId.get(edge.from), to = this.byId.get(edge.to);
    const relation = (galaxy.relations || []).find(r => edge.id ? r.id === edge.id : r.from === edge.from && r.to === edge.to);
    if (!from || !to || (edge.type === 'tree' ? to.parentId !== from.id : !relation)) throw Error('这条连线已经变化，请重新选择');
    const before = this.graphSnapshot();
    const fromPos = this.positions[from.id], toPos = this.positions[to.id];
    const node = { id: uid('n'), title, description: '', kind: 'step', status: '待整理', placement: 'body', parentId: edge.type === 'tree' ? from.id : null, order: edge.type === 'tree' ? to.order : this.rootNodes.length, color: colors[0], file: '' };
    if (edge.type === 'tree' && to.placement === 'hanging') { node.placement = 'hanging'; node.anchorId = from.id; }
    node.chainId = from.chainId || to.chainId;
    if (this.plugin.collaboration) node.owner = clone(this.plugin.collaboration.state.me);
    // Prepare the note before changing graph structure, so a note creation error leaves the edge intact.
    await this.plugin.ensureNote(galaxy, node);
    if (this.galaxy !== galaxy || !galaxy.nodes.includes(from) || !galaxy.nodes.includes(to) || (edge.type === 'tree' ? to.parentId !== from.id : !galaxy.relations.includes(relation))) throw Error('画布已变化，请重试');
    galaxy.nodes.push(node);
    if (edge.type === 'tree') {
      to.parentId = node.id; to.order = 0;
      if (to.placement === 'hanging') to.anchorId = node.id;
    } else {
      galaxy.relations = galaxy.relations.filter(r => r !== relation);
      galaxy.relations.push({ ...relation, id: uid('edge'), to: node.id }, { ...relation, id: uid('edge'), from: node.id });
    }
    // Preserve all existing visible positions when adding a new root between two free-linked nodes.
    galaxy.treePositions = { ...(galaxy.treePositions || {}), ...clone(this.positions) };
    const fromSize = this.nodeSize(from), toSize = this.nodeSize(to), size = this.nodeSize(node);
    galaxy.treePositions[node.id] = { x: (fromPos.x + fromSize.w / 2 + toPos.x + toSize.w / 2) / 2 - size.w / 2, y: (fromPos.y + fromSize.h / 2 + toPos.y + toSize.h / 2) / 2 - size.h / 2 };
    this.undoItem = before; this.selectedId = node.id;
    try { await this.plugin.persist(true); }
    catch (error) {
      galaxy.nodes = before.nodes; galaxy.relations = before.relations; galaxy.treePositions = before.positions;
      this.rebuildMaps(); this.render(); throw error;
    }
    this.render();
  }

  disconnectEdge(edge) {
    if (!confirm('断开这条连线？两个块及其内容都会保留。')) return;
    this.undoItem = this.graphSnapshot();
    if (edge.type === 'tree') {
      const node = this.byId.get(edge.to);
      if (!node || node.parentId !== edge.from) return;
      node.parentId = null; node.placement = 'body'; delete node.anchorId;
      node.order = this.rootNodes.length;
    } else this.galaxy.relations = (this.galaxy.relations || []).filter(r => edge.id ? r.id !== edge.id : !(r.from === edge.from && r.to === edge.to));
    this.galaxy.treePositions = { ...(this.galaxy.treePositions || {}), ...clone(this.positions) };
    this.save(true); this.render();
  }

  updateNodeClasses() {
    if (!this.nodeLayer) return;
    const query = this.query.toLowerCase();
    for (const element of this.nodeLayer.children) {
      const node = this.byId.get(element.dataset.id);
      if (!node) continue;
      const hit = !query || [node.title, node.description, node.status, node.id].join(' ').toLowerCase().includes(query);
      element.classList.toggle('selected', node.id === this.selectedId);
      element.classList.toggle('connecting-source', node.id === this.connectFrom);
      element.classList.toggle('search-hit', !!query && hit);
      element.classList.toggle('search-dim', !!query && !hit);
    }
  }

  select(id) {
    this.selectedId = id; this.updateNodeClasses(); this.drawEdges();
    const element = this.nodeLayer && Array.from(this.nodeLayer.children).find(el => el.dataset.id === id);
    element?.focus({ preventScroll: true });
  }

  expansionLayout(id, children) {
    const node = this.byId.get(id);
    const origin = this.positions[id];
    if (!node || !origin || !children.length) return {};
    const size = this.nodeSize(node);
    const center = { x: origin.x + size.w / 2, y: origin.y + size.h / 2 };
    const parent = this.byId.get(node.parentId);
    const parentPosition = parent ? this.positions[parent.id] : null;
    const parentSize = parent ? this.nodeSize(parent) : null;
    const preferred = parentPosition && parentSize
      ? Math.atan2(center.y - (parentPosition.y + parentSize.h / 2), center.x - (parentPosition.x + parentSize.w / 2))
      : 0;
    const count = children.length;
    const span = Math.min(2.5, Math.max(.9, (count - 1) * .24));
    const radius = Math.max(300, ((count - 1) * 88) / span);
    const childIds = new Set(children.map(child => child.id));
    const occupied = this.visibleNodes()
      .filter(other => other.id !== id && !childIds.has(other.id))
      .map(other => ({ ...(this.galaxy.treePositions?.[other.id] || this.positions[other.id]), ...this.nodeSize(other) }))
      .filter(box => [box.x, box.y, box.w, box.h].every(Number.isFinite));
    const candidates = Array.from({ length: 16 }, (_, index) => preferred + index * Math.PI / 8);
    const overlap = (a, b) => {
      const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
      const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
      return x * y;
    };
    let best = null;
    for (const base of candidates) {
      const placed = children.map((child, index) => {
        const angle = base + (count === 1 ? 0 : (index / (count - 1) - .5) * span);
        const childSize = this.nodeSize(child);
        return {
          id: child.id,
          x: center.x + Math.cos(angle) * radius - childSize.w / 2,
          y: center.y + Math.sin(angle) * radius - childSize.h / 2,
          w: childSize.w,
          h: childSize.h
        };
      });
      let score = 0;
      for (const box of placed) {
        for (const other of occupied) score += overlap(box, other) * 1000;
      }
      for (let a = 0; a < placed.length; a++) {
        for (let b = a + 1; b < placed.length; b++) score += overlap(placed[a], placed[b]) * 1000;
      }
      const turn = Math.abs(Math.atan2(Math.sin(base - preferred), Math.cos(base - preferred)));
      score += turn * 500;
      if (!best || score < best.score) best = { score, placed };
    }
    return Object.fromEntries((best?.placed || []).map(box => [box.id, { x: box.x, y: box.y }]));
  }

  toggle(id) {
    const children = this.childList(id);
    if (!children.length) return;
    const opening = this.collapsed.has(id);
    this.galaxy.treePositions ||= {};
    for (const node of this.visibleNodes()) {
      const position = this.positions[node.id];
      if (position) this.galaxy.treePositions[node.id] = { ...position };
    }
    if (opening) {
      this.collapsed.delete(id);
      this.galaxy.treeAutoPositions ||= {};
      const movable = children.filter(child => child.placement !== 'hanging' && (!this.galaxy.treePositions[child.id] || this.galaxy.treeAutoPositions[child.id]));
      const layout = this.expansionLayout(id, movable);
      for (const child of movable) {
        if (layout[child.id]) this.galaxy.treePositions[child.id] = layout[child.id];
        this.galaxy.treeAutoPositions[child.id] = true;
      }
      this.pendingReveal = { parentId: id, childIds: children.map(child => child.id) };
    } else {
      this.collapsed.add(id);
    }
    this.galaxy.treeCollapsed = [...this.collapsed];
    this.save();
    this.render();
  }

  centerOn(id, scale = this.scale) {
    const position = this.positions[id];
    const node = this.byId.get(id);
    if (!position || !node || !this.viewport) return;
    const size = this.nodeSize(node);
    const rect = this.viewport.getBoundingClientRect();
    this.scale = Math.max(.32, Math.min(1.5, scale));
    this.x = rect.width / 2 - (position.x + size.w / 2) * this.scale;
    this.y = rect.height / 2 - (position.y + size.h / 2) * this.scale;
    this.persistView();
    this.paint();
  }

  fit() {
    const visible = this.visibleNodes();
    if (!visible.length || !this.viewport) return;
    const minX = Math.min(...visible.map(node => this.positions[node.id].x)) - 120;
    const maxX = Math.max(...visible.map(node => this.positions[node.id].x + this.nodeSize(node).w)) + 120;
    const minY = Math.min(...visible.map(node => this.positions[node.id].y)) - 100;
    const maxY = Math.max(...visible.map(node => this.positions[node.id].y + this.nodeSize(node).h)) + 100;
    const rect = this.viewport.getBoundingClientRect();
    this.scale = Math.max(.32, Math.min(.9, Math.min(rect.width / (maxX - minX), rect.height / (maxY - minY))));
    this.x = (rect.width - (maxX - minX) * this.scale) / 2 - minX * this.scale;
    this.y = (rect.height - (maxY - minY) * this.scale) / 2 - minY * this.scale;
    this.persistView();
    this.paint();
  }

  focus(id) {
    let node = this.byId.get(id);
    while (node?.parentId) { this.collapsed.delete(node.parentId); this.galaxy.hangingCollapsed = (this.galaxy.hangingCollapsed || []).filter(id => id !== node.parentId); node = this.byId.get(node.parentId); }
    this.galaxy.treeCollapsed = [...this.collapsed];
    this.selectedId = id;
    this.render();
    requestAnimationFrame(() => this.centerOn(id, .85));
  }

  focusSearch() {
    const query = this.query.toLowerCase();
    if (!query) return;
    const node = this.galaxy.nodes.find(item => !item.internal && [item.title, item.description, item.status, item.id].join(' ').toLowerCase().includes(query));
    if (!node) return new Notice('没有找到匹配节点');
    this.focus(node.id);
  }

  closeNodeMenu(restoreFocus = false) {
    this.nodeMenu?.remove(); this.nodeMenu = null;
    if (restoreFocus && this.nodeMenuAnchor?.isConnected) this.nodeMenuAnchor.focus();
    this.nodeMenuAnchor = null;
  }

  async parkIdea(node) {
    const ids = new Set([node.id, ...this.descendants(node.id)]);
    const item = {
      id: uid('idea'), text: node.description || node.title, createdAt: Date.now(),
      branch: clone([node, ...this.galaxy.nodes.filter(n => n.id !== node.id && ids.has(n.id))]),
      relations: clone((this.galaxy.relations || []).filter(r => ids.has(r.from) && ids.has(r.to)))
    };
    const previousNodes = this.galaxy.nodes, previousRelations = this.galaxy.relations;
    (this.plugin.data.quickIdeas ||= []).unshift(item);
    this.galaxy.nodes = this.galaxy.nodes.filter(n => !ids.has(n.id));
    this.galaxy.relations = (this.galaxy.relations || []).filter(r => !ids.has(r.from) && !ids.has(r.to));
    try {
      await this.plugin.persist(true);
      this.selectedId = node.anchorId || this.galaxy.rootId;
      this.render(); new Notice('已移回随手记，子块与绑定笔记一并保留');
    } catch (_) {
      this.galaxy.nodes = previousNodes; this.galaxy.relations = previousRelations;
      this.plugin.data.quickIdeas = this.plugin.data.quickIdeas.filter(i => i.id !== item.id);
      this.rebuildMaps(); new Notice('保存失败，便笺仍留在画布上');
    }
  }

  openNodeMenu(event, node, article) {
    this.closeNodeMenu();
    this.select(node.id);
    const menu = this.contentEl.createDiv({ cls: 'fg-node-context-menu', attr: { role: 'menu', 'aria-label': '节点操作' } });
    this.nodeMenu = menu; this.nodeMenuAnchor = article;
    const rootNode = isRoot(node);
    const actions = node.placement === 'hanging' ? [
      ['编辑想法', () => new StickyIdeaModal(this, node).open()],
      ['转为正文', () => this.togglePlacement()],
      ['移回随手记', () => void this.parkIdea(node)],
      ['删除便笺…', () => this.deleteSelected(), 'fg-context-danger']
    ] : [
      ...(node.chainRoot ? [[node.parentId ? '移回独立根节点' : '挂到已有节点下…', () => this.chooseChainParent(node)]] : []),
      ['新增子块', () => this.addChildSimple()],
      ...(rootNode && !node.chainRoot ? [['新增独立根节点', () => this.promptRoot()]] : []),
      ...(!rootNode ? [['在后面插入同级块', () => this.addContent('after')]] : []),
      ['重命名', () => this.renameNode()],
      [rootNode ? (this.rootNodes.length > 1 ? '删除此根及分支…' : '删除整张画布…') : '删除块…', () => this.deleteSelected(), 'fg-context-danger']
    ];
    if ((this.galaxy.relations || []).some(r => r.kind === 'free' && (r.from === node.id || r.to === node.id))) {
      actions.splice(actions.length - 1, 0, [(this.galaxy.graphRoots || []).includes(node.id) ? '取消根节点标记' : '设为连线组根节点', () => this.toggleGraphRoot()]);
    }
    const buttons = actions.map(([label, action, cls]) => {
      const button = menu.createEl('button', { text: label, cls: cls || '', attr: { type: 'button', role: 'menuitem', tabindex: '-1' } });
      button.onclick = event => { event.stopPropagation(); this.closeNodeMenu(true); action(); };
      return button;
    });
    menu.oncontextmenu = event => event.preventDefault();
    menu.onpointerdown = event => event.stopPropagation();
    menu.onkeydown = event => {
      event.stopPropagation();
      const index = buttons.indexOf(menu.ownerDocument.activeElement);
      if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); this.closeNodeMenu(true); }
      else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next].focus();
      }
    };
    const bounds = this.contentEl.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(event.clientX - bounds.left, bounds.width - menu.offsetWidth - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(event.clientY - bounds.top, bounds.height - menu.offsetHeight - 4))}px`;
    buttons[0].focus();
  }

  openEdgeMenu(event, edge) {
    this.closeNodeMenu();
    const menu = this.contentEl.createDiv({ cls: 'fg-node-context-menu', attr: { role: 'menu', 'aria-label': '连线操作' } });
    this.nodeMenu = menu;
    const button = menu.createEl('button', { text: '断开连线（保留块）', attr: { type: 'button', role: 'menuitem' } });
    button.onclick = e => { e.stopPropagation(); this.closeNodeMenu(); this.disconnectEdge(edge); };
    menu.onpointerdown = e => e.stopPropagation();
    menu.oncontextmenu = e => e.preventDefault();
    menu.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); this.closeNodeMenu(); this.contentEl.focus(); } };
    const bounds = this.contentEl.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(event.clientX - bounds.left, bounds.width - menu.offsetWidth - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(event.clientY - bounds.top, bounds.height - menu.offsetHeight - 4))}px`;
    button.focus();
  }

  startPan(event) {
    if (event.button !== 0) return;
    if (event.target.closest?.('.fg-tree-node') || event.target.closest?.('.fg-tree-dock')) return;
    if (this.connectFrom) { this.cancelConnection(); return; }
    this.pan = { px: event.clientX, py: event.clientY, x: this.x, y: this.y };
    this.viewport.classList.add('panning');
  }

  startNodeDrag(event, node, element) {
    if (event.button !== 0) return;
    if (this.connectFrom) { event.stopPropagation(); return; }
    if (event.target.closest?.('.fg-tree-fold')) return;
    event.stopPropagation();
    const position = this.positions[node.id];
    this.justDragged = false;
    const groupPositions = new Map();
    if (node.chainRoot) {
      for (const id of [node.id, ...this.descendants(node.id)]) {
        const point = this.positions[id] || this.galaxy.treePositions?.[id];
        if (point) groupPositions.set(id, { x: point.x - position.x, y: point.y - position.y });
      }
      groupPositions.set(node.id, { x: 0, y: 0 });
    }
    this.drag = { node, element, px: event.clientX, py: event.clientY, x: position.x, y: position.y, groupPositions };
    element.setPointerCapture?.(event.pointerId);
  }

  onPointerMove(event) {
    if (this.drag) {
      const dx = (event.clientX - this.drag.px) / this.scale;
      const dy = (event.clientY - this.drag.py) / this.scale;
      if (Math.hypot(dx, dy) > 3) this.justDragged = true;
      if (!this.justDragged) return;
      const next = { x: this.drag.x + dx, y: this.drag.y + dy };
      if (this.drag.groupPositions.size) {
        for (const [id, offset] of this.drag.groupPositions) this.positions[id] = { x: next.x + offset.x, y: next.y + offset.y };
      } else this.positions[this.drag.node.id] = next;
      this.drag.element.style.transform = `translate(${this.positions[this.drag.node.id].x}px, ${this.positions[this.drag.node.id].y}px)`;
      this.drag.groupPositions.size > 1 ? this.paint() : this.drawEdges();
    } else if (this.pan) {
      this.x = this.pan.x + event.clientX - this.pan.px;
      this.y = this.pan.y + event.clientY - this.pan.py;
      this.paint();
    }
  }

  onPointerUp() {
    if (this.drag && this.justDragged) {
      this.galaxy.treePositions ||= {};
      for (const id of this.drag.groupPositions.keys()) {
        if (!this.positions[id]) continue;
        this.galaxy.treePositions[id] = { ...this.positions[id] };
        if (this.galaxy.treeAutoPositions) delete this.galaxy.treeAutoPositions[id];
      }
      if (!this.drag.groupPositions.size) {
        this.galaxy.treePositions[this.drag.node.id] = { ...this.positions[this.drag.node.id] };
        if (this.galaxy.treeAutoPositions) delete this.galaxy.treeAutoPositions[this.drag.node.id];
      }
      this.save();
    }
    if (this.pan) { this.persistView(); this.save(); }
    this.drag = null;
    this.pan = null;
    this.viewport?.classList.remove('panning');
    setTimeout(() => { this.justDragged = false; }, 0);
  }

  onWheel(event) {
    event.preventDefault();
    const old = this.scale;
    const next = Math.max(.22, Math.min(2.2, old * Math.exp(-event.deltaY * .001)));
    const rect = this.viewport.getBoundingClientRect();
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;
    this.x = mx - (mx - this.x) * next / old;
    this.y = my - (my - this.y) * next / old;
    this.scale = next;
    this.persistView();
    this.paint();
  }

  zoom(factor) {
    const rect = this.viewport.getBoundingClientRect();
    const old = this.scale;
    const next = Math.max(.22, Math.min(2.2, old * factor));
    this.x = rect.width / 2 - (rect.width / 2 - this.x) * next / old;
    this.y = rect.height / 2 - (rect.height / 2 - this.y) * next / old;
    this.scale = next;
    this.persistView();
    this.paint();
  }

  persistView() { this.galaxy.treeView = { x: this.x, y: this.y, scale: this.scale }; this.save(); }

  resetLayout() {
    delete this.galaxy.treePositions;
    delete this.galaxy.treeAutoPositions;
    delete this.galaxy.treeView;
    this.collapsed = this.defaultCollapsed();
    this.galaxy.treeCollapsed = [...this.collapsed];
    this.x = 0; this.y = 0; this.scale = .7;
    this.save();
    this.render();
    requestAnimationFrame(() => this.fit());
  }

  selected() { return this.byId.get(this.selectedId); }

  addChildSimple() {
    const anchor = this.selected() || this.rootNode;
    new PromptModal(this.app, '新增子块', '', title => this.createNode(title, 'requirement', 'child', anchor)).open();
  }

  addContent(initialPlacement = 'child') {
    const anchor = this.selected() || this.rootNode;
    new CanvasNodeModal(this.app, anchor, initialPlacement, (title, kind, placement, context) => this.createNode(title, kind, placement, context)).open();
  }

  createCanvas() {
    const previousGalaxyId = this.plugin.data.activeGalaxy;
    new PromptModal(this.app, '新建画布', '新画布', async name => {
      const galaxy = newGalaxy(name);
      this.plugin.data.galaxies.push(galaxy);
      this.plugin.data.activeGalaxy = galaxy.id;
      this.selectedId = galaxy.rootId;
      this.rebuildMaps();
      this.restoreTreeState();
      try { await this.plugin.ensureNote(galaxy, galaxy.nodes[0]); }
      catch (error) {
        this.plugin.data.galaxies = this.plugin.data.galaxies.filter(item => item.id !== galaxy.id);
        this.plugin.data.activeGalaxy = previousGalaxyId;
        this.rebuildMaps();
        this.restoreTreeState();
        this.render();
        throw error;
      }
      this.undoItem = { type: 'canvas-create', galaxyId: galaxy.id, previousGalaxyId };
      this.save(true);
      this.render();
      requestAnimationFrame(() => this.centerOn(galaxy.rootId, .9));
    }).open();
  }

  promptRoot() { new RootNodesModal(this).open(); }

  async createRoots(names) {
    const galaxy = this.galaxy;
    const anchor = galaxy.nodes.find(node => node.id === galaxy.rootId && node.internal);
    const roots = names.map((name, index) => ({
      id: uid('root'), title: name.trim(), parentId: anchor ? anchor.id : null, placement: 'body', order: this.rootNodes.length + index,
      ...(anchor ? { canvasRoot: true, canvasRootAnchorId: anchor.id } : {}),
      kind: 'structure', status: '核心骨架', description: '', color: colors[0], file: '',
      ...(this.plugin.collaboration ? { owner: clone(this.plugin.collaboration.state.me) } : {})
    })).filter(n => n.title);
    if (!roots.length) return [];
    galaxy.nodes.push(...roots);
    try {
      for (const node of roots) await this.plugin.ensureNote(galaxy, node);
    } catch (error) {
      const ids = new Set(roots.map(n => n.id));
      galaxy.nodes = galaxy.nodes.filter(n => !ids.has(n.id));
      await this.plugin.persist(true); this.render(); throw error;
    }
    this.undoItem = { type: 'add', nodeIds: roots.map(n => n.id), galaxyId: galaxy.id };
    this.selectedId = roots[0].id;
    this.save(true); this.render();
    requestAnimationFrame(() => this.centerOn(roots[0].id, .8));
    return roots;
  }

  async createChain(lines) {
    const galaxy = this.galaxy;
    if (!Array.isArray(lines) || !lines.length) return new Notice('没有可生成的节点');
    const chainId = uid('chain');
    const records = lines.map((item, index) => typeof item === 'string' ? { title: item, parentIndex: index ? index - 1 : null } : item);
    const nodes = records.map((record, index) => ({
      id: uid('n'), title: record.title, description: '', parentId: null,
      placement: 'body', order: index, kind: record.phase || index === 0 ? 'structure' : 'step', status: '待整理',
      color: colors[index % colors.length], file: '', chainId, chainRoot: index === 0
    }));
    for (let index = 0; index < nodes.length; index++) {
      const parentIndex = records[index].parentIndex;
      if (parentIndex !== null && Number.isInteger(parentIndex) && nodes[parentIndex]) nodes[index].parentId = nodes[parentIndex].id;
    }
    const siblingOrders = new Map();
    for (const node of nodes) { node.order = siblingOrders.get(node.parentId) || 0; siblingOrders.set(node.parentId, node.order + 1); }
    const anchor = galaxy.nodes.find(node => node.id === galaxy.rootId && node.internal);
    if (anchor) { nodes[0].parentId = anchor.id; nodes[0].canvasRoot = true; nodes[0].canvasRootAnchorId = anchor.id; nodes[0].order = this.rootNodes.length; }
    const group = { id: chainId, title: records[0].title, rootId: nodes[0].id, nodeIds: nodes.map(node => node.id) };
    galaxy.nodes.push(...nodes); (galaxy.chains ||= []).push(group);
    try {
      for (const node of nodes) await this.plugin.ensureNote(galaxy, node);
      await this.plugin.persist(true);
    } catch (error) {
      const ids = new Set(nodes.map(node => node.id));
      galaxy.nodes = galaxy.nodes.filter(node => !ids.has(node.id));
      galaxy.chains = galaxy.chains.filter(chain => chain.id !== chainId);
      this.rebuildMaps(); this.render();
      throw error;
    }
    this.undoItem = { type: 'add', galaxyId: galaxy.id, nodeIds: nodes.map(node => node.id), chainIds: [chainId] };
    this.rebuildMaps(); this.selectedId = nodes[0].id;
    this.collapsed.delete(nodes[0].id);
    const initialPositions = this.layout();
    const entryPosition = this.findOpenChainPosition(nodes[0], chainId);
    const offsetX = entryPosition.x - initialPositions[nodes[0].id].x;
    const offsetY = entryPosition.y - initialPositions[nodes[0].id].y;
    galaxy.treePositions ||= {};
    for (const member of nodes) {
      const position = initialPositions[member.id];
      if (position) galaxy.treePositions[member.id] = { x: position.x + offsetX, y: position.y + offsetY };
    }
    this.collapsed.add(nodes[0].id);
    galaxy.treeCollapsed = [...this.collapsed];
    this.save(true); this.render();
    return group;
  }

  findOpenChainPosition(node, chainId) {
    const rect = this.viewport?.getBoundingClientRect?.() || { width: 1000, height: 600 };
    const width = this.nodeSize(node).w, height = this.nodeSize(node).h;
    const left = (0 - this.x) / this.scale, top = (0 - this.y) / this.scale;
    const centerX = (rect.width / 2 - this.x) / this.scale, centerY = (rect.height / 2 - this.y) / this.scale;
    const occupied = this.visibleNodes().filter(item => item.id !== node.id && item.chainId !== chainId && !this.hidden(item.id)).map(item => {
      const p = this.positions[item.id] || this.galaxy.treePositions?.[item.id];
      return p ? { x: p.x - 24, y: p.y - 24, w: this.nodeSize(item).w + 48, h: this.nodeSize(item).h + 48 } : null;
    }).filter(Boolean);
    const candidates = [];
    for (let ring = 0; ring <= 18; ring++) {
      for (let gy = -ring; gy <= ring; gy++) for (let gx = -ring; gx <= ring; gx++) {
        if (Math.max(Math.abs(gx), Math.abs(gy)) !== ring || (!gx && !gy)) continue;
        candidates.push({ gx, gy, ring, score: Math.abs(gx) + Math.abs(gy) + Math.abs(gy) * .08 });
      }
    }
    candidates.sort((a, b) => a.score - b.score || a.gy - b.gy || a.gx - b.gx);
    for (const { gx, gy } of candidates) {
      const point = { x: centerX + gx * Math.max(210, width + 52) - width / 2, y: centerY + gy * Math.max(94, height + 36) - height / 2 };
      const visible = point.x >= left + 8 && point.y >= top + 8 && point.x + width <= left + rect.width / this.scale - 8 && point.y + height <= top + rect.height / this.scale - 8;
      const free = occupied.every(box => point.x + width + 24 <= box.x || box.x + box.w + 24 <= point.x || point.y + height + 16 <= box.y || box.y + box.h + 16 <= point.y);
      if (visible && free) return point;
    }
    return { x: centerX + width * .7, y: centerY + height * .8 };
  }

  centerOnChain(chainId, extraIds = []) {
    const nodes = this.visibleNodes().filter(node => node.chainId === chainId || extraIds.includes(node.id));
    if (!nodes.length || !this.viewport) return;
    const boxes = nodes.map(node => ({ ...this.positions[node.id], ...this.nodeSize(node) }));
    const pad = 64;
    const minX = Math.min(...boxes.map(box => box.x)) - pad, maxX = Math.max(...boxes.map(box => box.x + box.w)) + pad;
    const minY = Math.min(...boxes.map(box => box.y)) - pad, maxY = Math.max(...boxes.map(box => box.y + box.h)) + pad;
    const rect = this.viewport.getBoundingClientRect();
    this.scale = Math.max(.22, Math.min(.85, rect.width / (maxX - minX), rect.height / (maxY - minY)));
    this.x = (rect.width - (maxX - minX) * this.scale) / 2 - minX * this.scale;
    this.y = (rect.height - (maxY - minY) * this.scale) / 2 - minY * this.scale;
    this.persistView(); this.paint();
  }

  chooseChainParent(root) {
    const chain = (this.galaxy.chains || []).find(item => item.id === root.chainId);
    if (!chain) return new Notice('没有找到这条链的分组信息');
    if (root.parentId && !root.canvasRoot) { this.attachChain(chain, null); return; }
    const excluded = new Set([root.id, ...this.descendants(root.id)]);
    const candidates = this.galaxy.nodes.filter(node => !node.internal && !excluded.has(node.id));
    if (!candidates.length) return new Notice('画布里还没有可挂载的其他节点');
    new TreeTargetModal(this.app, candidates, target => this.attachChain(chain, target), '选择要挂载到的已有节点…').open();
  }

  attachChain(chain, target) {
    const root = this.byId.get(chain.rootId);
    if (!root) return new Notice('链的首节点已不存在');
    const subtree = [root.id, ...this.descendants(root.id)];
    if (target && subtree.includes(target.id)) return new Notice('不能把链挂到自身分支');
    const oldSiblings = this.siblingsFor(root);
    const newSiblings = target ? (this.kids.get(target.id) || []) : this.rootNodes;
    const beforePosition = this.positions[root.id];
    const targetPosition = target && this.positions[target.id];
    const oldBranchPositions = Object.fromEntries(subtree.map(id => [id, this.positions[id] && clone(this.positions[id])]));
    const snapshotIds = [...new Set([...subtree, ...oldSiblings.map(node => node.id), ...newSiblings.map(node => node.id)])];
    this.undoItem = { type: 'position', galaxyId: this.galaxy.id, nodes: this.structureSnapshot(snapshotIds), expandId: target?.id };
    this.reindex(oldSiblings.filter(node => node.id !== root.id));
    const anchor = this.galaxy.nodes.find(node => node.id === this.galaxy.rootId && node.internal);
    root.order = newSiblings.filter(node => node.id !== root.id).length;
    this.galaxy.treePositions ||= {};
    if (target && beforePosition && targetPosition) {
      const side = newSiblings.filter(node => node.id !== root.id).length % 2 ? -1 : 1;
      const dx = targetPosition.x + side * 380 - beforePosition.x;
      const dy = targetPosition.y - beforePosition.y;
      for (const id of subtree) {
        const position = oldBranchPositions[id];
        if (position) this.galaxy.treePositions[id] = { x: position.x + dx, y: position.y + dy };
        if (this.galaxy.treeAutoPositions) delete this.galaxy.treeAutoPositions[id];
      }
    } else {
      // Keep a detached chain where the user last placed its blocks.
      for (const id of subtree) if (oldBranchPositions[id]) this.galaxy.treePositions[id] = oldBranchPositions[id];
    }
    if (target) this.collapsed.delete(target.id);
    this.galaxy.treeCollapsed = [...this.collapsed];
    this.rebuildMaps(); this.selectedId = root.id;
    this.save(true); this.render();
    requestAnimationFrame(() => this.centerOnChain(chain.id, target ? [target.id] : []));
    new Notice(target ? `已将「${chain.title}」挂到「${target.title}」下` : `已将「${chain.title}」恢复为独立根节点`);
  }

  async createNode(title, kind, placement, context) {
    const target = context || this.rootNode;
    let nodePlacement = placement === 'hanging' ? 'hanging' : 'body';
    let parentId = target.id;
    let anchorId;
    let siblings;
    let insertAt;
    if (placement === 'hanging') {
      anchorId = target.id;
      siblings = [...(this.hangings.get(anchorId) || [])];
      insertAt = siblings.length;
    } else if (placement === 'before' || placement === 'after') {
      if (isRoot(target)) {
        parentId = target.id;
        siblings = [...(this.kids.get(parentId) || [])];
        insertAt = placement === 'before' ? 0 : siblings.length;
      } else if (target.placement === 'hanging') {
        nodePlacement = 'hanging';
        anchorId = target.anchorId;
        parentId = anchorId;
        siblings = [...(this.hangings.get(anchorId) || [])];
        insertAt = Math.max(0, siblings.findIndex(item => item.id === target.id) + (placement === 'after' ? 1 : 0));
      } else {
        parentId = target.parentId || this.galaxy.rootId;
        siblings = [...(this.kids.get(parentId) || [])];
        insertAt = Math.max(0, siblings.findIndex(item => item.id === target.id) + (placement === 'after' ? 1 : 0));
      }
    } else {
      siblings = [...(this.kids.get(parentId) || [])];
      insertAt = siblings.length;
    }
    const status = kind === 'question' ? '待决策' : '待整理';
    const node = {
      id: uid('n'), parentId, ...(nodePlacement === 'hanging' ? { anchorId } : {}), placement: nodePlacement,
      order: insertAt, title, x: null, y: null,
      color: statusColor(status, colors[(siblings.length + 1) % colors.length]), file: '', kind, status, description: ''
    };
    if (target.chainId) node.chainId = target.chainId;
    if (this.plugin.collaboration) node.owner = clone(this.plugin.collaboration.state.me);
    siblings.splice(insertAt, 0, node);
    this.reindex(siblings);
    this.galaxy.nodes.push(node);
    this.undoItem = { type: 'add', nodeIds: [node.id], expandId: nodePlacement === 'hanging' ? anchorId : parentId };
    this.rebuildMaps();
    const expandId = nodePlacement === 'hanging' ? anchorId : parentId;
    this.collapsed.delete(expandId);
    this.galaxy.hangingCollapsed = (this.galaxy.hangingCollapsed || []).filter(id => id !== expandId);
    this.galaxy.treeCollapsed = [...this.collapsed];
    try { await this.plugin.ensureNote(this.galaxy, node); }
    catch (error) { this.galaxy.nodes = this.galaxy.nodes.filter(item => item.id !== node.id); this.rebuildMaps(); throw error; }
    this.selectedId = node.id;
    this.save(true);
    this.render();
    requestAnimationFrame(() => this.centerOn(node.id, .9));
    return node;
  }

  structureSnapshot(nodeIds) {
    return nodeIds.map(id => {
      const node = this.byId.get(id);
      return node && {
        id, parentId: node.parentId, anchorId: node.anchorId, placement: node.placement, order: node.order,
        canvasRoot: node.canvasRoot, canvasRootAnchorId: node.canvasRootAnchorId,
        treePosition: this.galaxy.treePositions?.[id] ? clone(this.galaxy.treePositions[id]) : null,
        treeAutoPosition: this.galaxy.treeAutoPositions?.[id]
      };
    }).filter(Boolean);
  }

  restoreStructure(snapshot) {
    this.galaxy.treePositions ||= {};
    this.galaxy.treeAutoPositions ||= {};
    for (const state of snapshot || []) {
      const node = this.byId.get(state.id);
      if (!node) continue;
      node.parentId = state.parentId;
      node.anchorId = state.anchorId;
      node.placement = state.placement;
      node.order = state.order;
      if (state.canvasRoot) { node.canvasRoot = true; node.canvasRootAnchorId = state.canvasRootAnchorId; }
      else { delete node.canvasRoot; delete node.canvasRootAnchorId; }
      if (state.treePosition) this.galaxy.treePositions[state.id] = state.treePosition;
      else delete this.galaxy.treePositions[state.id];
      if (state.treeAutoPosition) this.galaxy.treeAutoPositions[state.id] = true;
      else delete this.galaxy.treeAutoPositions[state.id];
    }
    this.rebuildMaps();
  }

  clearSubtreePositions(id) {
    const ids = [id, ...this.descendants(id)];
    for (const childId of ids) {
      if (this.galaxy.treePositions) delete this.galaxy.treePositions[childId];
      if (this.galaxy.treeAutoPositions) delete this.galaxy.treeAutoPositions[childId];
    }
    return ids;
  }

  togglePlacement() {
    const node = this.selected();
    if (!node) return new Notice('请先选择要转换的内容');
    if (isRoot(node)) return new Notice('独立根节点不能直接转为便笺');
    const ids = [node.id, ...this.descendants(node.id)];
    const contextId = node.placement === 'hanging' ? node.anchorId : (node.parentId || this.galaxy.rootId);
    const sourceSiblings = [...this.siblingsFor(node)];
    const destinationSiblings = node.placement === 'hanging'
      ? [...(this.kids.get(contextId) || [])]
      : [...(this.hangings.get(contextId) || [])];
    const stateIds = [...new Set([...ids, ...sourceSiblings.map(item => item.id), ...destinationSiblings.map(item => item.id)])];
    this.undoItem = { type: 'position', nodes: this.structureSnapshot(stateIds), expandId: contextId };
    if (node.placement === 'hanging') {
      node.placement = 'body';
      node.parentId = contextId;
      delete node.anchorId;
      this.reindex(sourceSiblings.filter(item => item.id !== node.id));
      this.reindex([...destinationSiblings, node]);
    } else {
      node.placement = 'hanging';
      node.anchorId = contextId;
      node.parentId = contextId;
      this.reindex(sourceSiblings.filter(item => item.id !== node.id));
      this.reindex([...destinationSiblings, node]);
    }
    this.clearSubtreePositions(node.id);
    const revealId = node.placement === 'hanging' ? node.anchorId : node.parentId;
    this.collapsed.delete(revealId);
    this.galaxy.treeCollapsed = [...this.collapsed];
    this.rebuildMaps();
    this.selectedId = node.id;
    this.save(true);
    this.render();
    requestAnimationFrame(() => this.centerOn(node.id, .9));
  }

  moveSelected() {
    const node = this.selected();
    if (!node) return new Notice('请先选择要移动的内容');
    if (isRoot(node) || node.chainRoot) return new Notice('链首节点请右键选择挂载位置；其他根节点可以直接拖动排布');
    const excluded = new Set([node.id, ...this.descendants(node.id)]);
    const candidates = this.galaxy.nodes.filter(item => !item.internal && !excluded.has(item.id));
    if (!candidates.length) return new Notice('没有可移动到的上下文');
    new TreeTargetModal(this.app, candidates, target => {
      new PlacementModal(this.app, target, placement => this.applyPlacement(node, target, placement)).open();
    }).open();
  }

  applyPlacement(node, target, placement) {
    const ids = [node.id, ...this.descendants(node.id)];
    let destinationRelation;
    if (placement === 'hanging') {
      destinationRelation = this.hangings.get(target.id) || [];
    } else if (placement === 'child') {
      destinationRelation = this.kids.get(target.id) || [];
    } else if (isRoot(target)) {
      destinationRelation = this.kids.get(target.id) || [];
    } else if (target.placement === 'hanging') {
      destinationRelation = this.hangings.get(target.anchorId) || [];
    } else {
      destinationRelation = this.kids.get(target.parentId || this.galaxy.rootId) || [];
    }
    const sourceRelation = this.siblingsFor(node);
    const stateIds = [...new Set([...ids, ...sourceRelation.map(item => item.id), ...destinationRelation.map(item => item.id)])];
    this.undoItem = { type: 'position', nodes: this.structureSnapshot(stateIds), expandId: node.placement === 'hanging' ? node.anchorId : node.parentId };
    for (const id of ids) {
      const member = this.byId.get(id);
      if (member) { if (target.chainId) member.chainId = target.chainId; else delete member.chainId; }
    }
    const oldSiblings = this.siblingsFor(node).filter(item => item.id !== node.id);
    this.reindex(oldSiblings);
    let relation = placement;
    let anchorId;
    let parentId = target.id;
    let siblings;
    let insertAt;
    if (relation === 'hanging') {
      anchorId = target.id;
      parentId = anchorId;
      siblings = [...(this.hangings.get(anchorId) || [])].filter(item => item.id !== node.id);
      insertAt = siblings.length;
    } else if (relation === 'before' || relation === 'after') {
      if (isRoot(target)) {
        parentId = target.id;
        siblings = [...(this.kids.get(parentId) || [])].filter(item => item.id !== node.id);
        insertAt = relation === 'before' ? 0 : siblings.length;
      } else if (target.placement === 'hanging') {
        relation = 'hanging';
        anchorId = target.anchorId;
        parentId = anchorId;
        siblings = [...(this.hangings.get(anchorId) || [])].filter(item => item.id !== node.id);
        insertAt = Math.max(0, siblings.findIndex(item => item.id === target.id) + (placement === 'after' ? 1 : 0));
      } else {
        parentId = target.parentId || this.galaxy.rootId;
        siblings = [...(this.kids.get(parentId) || [])].filter(item => item.id !== node.id);
        insertAt = Math.max(0, siblings.findIndex(item => item.id === target.id) + (placement === 'after' ? 1 : 0));
      }
    } else {
      parentId = target.id;
      siblings = [...(this.kids.get(parentId) || [])].filter(item => item.id !== node.id);
      insertAt = siblings.length;
    }
    node.placement = relation === 'hanging' ? 'hanging' : 'body';
    node.parentId = parentId;
    if (node.placement === 'hanging') node.anchorId = anchorId;
    else delete node.anchorId;
    siblings.splice(Math.min(insertAt, siblings.length), 0, node);
    this.reindex(siblings);
    this.clearSubtreePositions(node.id);
    this.rebuildMaps();
    const expandId = node.placement === 'hanging' ? node.anchorId : node.parentId;
    this.collapsed.delete(expandId);
    this.galaxy.hangingCollapsed = (this.galaxy.hangingCollapsed || []).filter(id => id !== expandId);
    this.galaxy.treeCollapsed = [...this.collapsed];
    this.selectedId = node.id;
    this.save(true);
    this.render();
    requestAnimationFrame(() => this.centerOn(node.id, .9));
  }

  renameNode() {
    const node = this.selected();
    if (!node) return new Notice('请先选择节点');
    new PromptModal(this.app, '节点改名', node.title, async name => {
      const galaxy = this.galaxy;
      const old = node.title;
      const oldGalaxyName = galaxy.name;
      const oldFile = node.file;
      node.title = name;
      if (isRoot(node) && this.rootNodes.length === 1) galaxy.name = name;
      try { await this.plugin.renameManagedNote(node, old, name); await this.plugin.persist(true); this.render(); }
      catch (error) { node.title = old; node.file = oldFile; galaxy.name = oldGalaxyName; throw error; }
    }).open();
  }

  changeStatus() {
    const node = this.selected();
    if (!node) return new Notice('请先选择节点');
    new PromptModal(this.app, '节点状态', node.status || '待整理', async status => {
      node.status = status;
      node.color = statusColor(status, node.color);
      await this.plugin.persist();
      this.render();
    }).open();
  }

  openSelected() {
    const node = this.selected();
    if (!node) return new Notice('请先选择节点');
    void this.plugin.openNode(this.galaxy, node);
  }

  bindNote() {
    const node = this.selected();
    if (!node) return new Notice('请先选择节点');
    new NotePicker(this.app, async file => { node.file = file.path; await this.plugin.persist(true); this.render(); new Notice(`已绑定：${file.path}`); }).open();
  }

  descendants(id) {
    const out = [];
    const visited = new Set([id]);
    const walk = parentId => { for (const child of this.childList(parentId)) { if (visited.has(child.id)) continue; visited.add(child.id); out.push(child.id); walk(child.id); } };
    walk(id);
    return out;
  }

  deleteCanvas() {
    const galaxy = this.galaxy;
    const index = this.plugin.data.galaxies.findIndex(item => item.id === galaxy.id);
    if (index < 0) return new Notice('找不到当前画布');
    const fallback = this.plugin.data.galaxies.length === 1 ? newGalaxy('新画布') : null;
    const roots = this.rootNodes.length;
    const count = galaxy.nodes.length;
    if (!confirm(`删除整张画布「${galaxy.name}」及其 ${roots} 个根节点、${count} 个块？绑定的笔记文件会保留，可用“撤销”恢复${fallback ? '。空白新画布会接替它' : ''}。`)) return;
    this.undoItem = { type: 'canvas-delete', galaxy: clone(galaxy), index, fallbackId: fallback?.id };
    this.plugin.data.galaxies = this.plugin.data.galaxies.filter(item => item.id !== galaxy.id);
    if (fallback) this.plugin.data.galaxies.push(fallback);
    this.plugin.data.activeGalaxy = fallback?.id || this.plugin.data.galaxies[Math.min(index, this.plugin.data.galaxies.length - 1)].id;
    this.rebuildMaps();
    this.restoreTreeState();
    this.selectedId = this.galaxy.rootId;
    this.save(true);
    this.render();
  }

  deleteSelected() {
    const node = this.selected();
    if (!node) return new Notice('请先选择要删除的节点');
    if (isRoot(node) && this.rootNodes.length > 1) {
      const ids = new Set([node.id, ...this.descendants(node.id)]);
      if (!confirm(`删除根节点“${node.title}”及其 ${ids.size - 1} 个子点？其他根节点及其分支不受影响，笔记文件保留。`)) return;
      this.undoItem = { type: 'root-delete', galaxyId: this.galaxy.id, nodes: clone(this.galaxy.nodes.filter(n => ids.has(n.id))), previousRootId: this.galaxy.rootId, relations: clone(this.galaxy.relations || []) };
      this.galaxy.nodes = this.galaxy.nodes.filter(n => !ids.has(n.id));
      this.galaxy.relations = (this.galaxy.relations || []).filter(r => !ids.has(r.from) && !ids.has(r.to));
      const survivingChainIds = new Set(this.galaxy.nodes.map(n => n.chainId).filter(Boolean));
      this.galaxy.chains = (this.galaxy.chains || []).filter(chain => survivingChainIds.has(chain.id));
      if (ids.has(this.galaxy.rootId)) this.galaxy.rootId = this.rootNodes[0].id;
      this.galaxy.currentRoot = this.galaxy.rootId;
      this.selectedId = this.galaxy.rootId;
      this.save(true); this.render(); return;
    }
    if (isRoot(node)) { this.deleteCanvas(); return; }
    const descendants = this.descendants(node.id);
    if (!confirm(`删除“${node.title}”及其 ${descendants.length} 个子点？笔记文件会保留。`)) return;
    const ids = new Set([node.id, ...descendants]);
    const removed = this.galaxy.nodes.filter(item => ids.has(item.id));
    this.undoItem = { type: 'delete', galaxyId: this.galaxy.id, nodes: clone(removed), relations: clone(this.galaxy.relations || []), expandId: node.placement === 'hanging' ? node.anchorId : node.parentId };
    this.galaxy.nodes = this.galaxy.nodes.filter(item => !ids.has(item.id));
    this.galaxy.relations = (this.galaxy.relations || []).filter(r => !ids.has(r.from) && !ids.has(r.to));
    const survivingChainIds = new Set(this.galaxy.nodes.map(n => n.chainId).filter(Boolean));
    this.galaxy.chains = (this.galaxy.chains || []).filter(chain => survivingChainIds.has(chain.id));
    this.selectedId = null;
    this.save(true);
    this.render();
  }

  undoDelete() {
    if (!this.undoItem) return new Notice('没有可撤销的操作');
    const undo = this.undoItem;
    if (undo.galaxyId && !undo.type.startsWith('canvas-') && undo.galaxyId !== this.galaxy.id) {
      if (!this.plugin.data.galaxies.some(g => g.id === undo.galaxyId)) return new Notice('原画布已不存在');
      this.plugin.data.activeGalaxy = undo.galaxyId; this.rebuildMaps(); this.restoreTreeState();
    }
    if (undo.type === 'graph') {
      this.galaxy.nodes = undo.nodes;
      this.galaxy.relations = undo.relations;
      this.galaxy.treePositions = undo.positions;
      this.galaxy.graphRoots = undo.graphRoots;
      this.galaxy.rootId = undo.rootId; this.galaxy.currentRoot = undo.rootId;
      this.selectedId = null;
    } else if (undo.type === 'add') {
      const ids = new Set(undo.nodeIds);
      this.galaxy.nodes = this.galaxy.nodes.filter(node => !ids.has(node.id));
      if (undo.chainIds) this.galaxy.chains = (this.galaxy.chains || []).filter(chain => !undo.chainIds.includes(chain.id));
      this.selectedId = null;
    } else if (undo.type === 'position') {
      this.restoreStructure(undo.nodes);
    } else if (undo.type === 'canvas-create') {
      this.plugin.data.galaxies = this.plugin.data.galaxies.filter(galaxy => galaxy.id !== undo.galaxyId);
      this.plugin.data.activeGalaxy = this.plugin.data.galaxies.some(galaxy => galaxy.id === undo.previousGalaxyId)
        ? undo.previousGalaxyId : this.plugin.data.galaxies[0].id;
      this.rebuildMaps();
      this.restoreTreeState();
      this.selectedId = this.galaxy.rootId;
    } else if (undo.type === 'canvas-delete') {
      this.plugin.data.galaxies = this.plugin.data.galaxies.filter(galaxy => galaxy.id !== undo.fallbackId);
      this.plugin.data.galaxies.splice(Math.max(0, Math.min(undo.index, this.plugin.data.galaxies.length)), 0, undo.galaxy);
      this.plugin.data.activeGalaxy = undo.galaxy.id;
      this.rebuildMaps();
      this.restoreTreeState();
      this.selectedId = undo.galaxy.rootId;
    } else {
      const existing = new Set(this.galaxy.nodes.map(node => node.id));
      this.galaxy.nodes.push(...undo.nodes.filter(node => !existing.has(node.id)));
      if (undo.relations) this.galaxy.relations = undo.relations;
      if (undo.type === 'root-delete') {
        this.galaxy.rootId = undo.previousRootId;
        this.galaxy.currentRoot = undo.previousRootId;
        this.galaxy.relations = undo.relations;
      }
    }
    if (undo.expandId) this.collapsed.delete(undo.expandId);
    this.undoItem = null;
    this.save(true);
    this.render();
  }

  onKey(event) {
    if (event.key === 'Escape' && this.connectFrom) { event.preventDefault(); this.cancelConnection(); return; }
    if (/INPUT|TEXTAREA|SELECT|BUTTON|SUMMARY/.test(event.target?.tagName || '')) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') { event.preventDefault(); if (this.plugin.data.toolbarCollapsed) this.setToolbarCollapsed(false, false); this.searchInput?.focus(); return; }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); this.undoDelete(); return; }
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); this.deleteSelected(); return; }
    if (event.key.toLowerCase() === 'f') { event.preventDefault(); this.fit(); return; }
    if (event.key === '+' || event.key === '=') { event.preventDefault(); this.zoom(1.2); return; }
    if (event.key === '-') { event.preventDefault(); this.zoom(1 / 1.2); return; }
    if (event.key === 'Enter') { event.preventDefault(); const node = this.selected(); if (!node) return; if (node.placement === 'hanging') new StickyIdeaModal(this, node).open(); else this.childList(node.id).length ? this.toggle(node.id) : this.openSelected(); }
  }

  save(sync = false) {
    this.pendingSync ||= sync;
    clearTimeout(this.saveTimer);
    this.saveState?.setText('等待保存…');
    this.saveTimer = setTimeout(() => void this.flush(), 180);
  }

  async flush() {
    clearTimeout(this.saveTimer);
    if (!this.saveTimer && !this.pendingSync) return;
    this.saveTimer = null;
    const sync = this.pendingSync;
    this.pendingSync = false;
    this.saveState?.setText('保存中…');
    try { await this.plugin.persist(sync); this.saveState?.setText('已保存'); }
    catch (error) { console.error('Free Galaxy save failed', error); this.saveState?.setText('保存失败'); new Notice('知识整理星系保存失败'); }
  }
}

module.exports = class FreeGalaxyPlugin extends Plugin {
  async onload() {
    this.data = migrate(await this.loadData());
    this.saveChain = Promise.resolve();
    await this.installBundledRoute();
    await this.saveData(this.data);
    this.collaboration = new Collaboration(this);
    await this.collaboration.init();
    this.registerView(VIEW_TYPE, leaf => new GalaxyView(leaf, this));
    this.addRibbonIcon('git-fork', '打开知识整理星系', () => this.activate());
    this.addCommand({ id: 'open-free-galaxy', name: '打开知识整理星系', callback: () => this.activate() });
    this.addCommand({ id: 'capture-quick-idea', name: '随手记：记下临时想法', callback: () => new QuickIdeasModal(this, this.app.workspace.getLeavesOfType(VIEW_TYPE)[0]?.view).open() });
  }
  onunload() { this.collaboration?.stop(); this.app.workspace.detachLeavesOfType(VIEW_TYPE); }

  async installBundledRoute() {
    const dir = this.manifest.dir || `.obsidian/plugins/${this.manifest.id}`;
    const seedPath = `${dir}/seed-files.json`;
    const routeDataPath = `${dir}/route-data.json`;
    try {
      if (!(await this.app.vault.adapter.exists(seedPath))) return;
      const seed = JSON.parse(await this.app.vault.adapter.read(seedPath));
      const dataMatchesSeed = this.data.installedSeedVersion === seed.version;
      const installFilesFromSnapshot = this.data.bundledFilesPending === true;
      if (dataMatchesSeed && !installFilesFromSnapshot) return;
      if (!dataMatchesSeed && await this.app.vault.adapter.exists(routeDataPath)) this.data = migrate(JSON.parse(await this.app.vault.adapter.read(routeDataPath)));
      for (const item of seed.files || []) {
        if (await this.app.vault.adapter.exists(item.path)) continue;
        const folder = item.path.split('/').slice(0, -1).join('/');
        if (folder) await this.ensureFolder(folder);
        if (item.encoding === 'base64') {
          const bytes = Uint8Array.from(atob(item.content), character => character.charCodeAt(0));
          await this.app.vault.adapter.writeBinary(item.path, bytes.buffer);
        } else await this.app.vault.adapter.write(item.path, item.content);
      }
      await this.syncLinks();
      await this.syncOrphanIndex();
      this.data.installedSeedVersion = seed.version;
      delete this.data.bundledFilesPending;
      await this.saveData(this.data);
    } catch (error) {
      console.error('Free Galaxy bundled route install failed', error);
      new Notice('知识整理星系笔记初始化失败，请查看开发者控制台');
    }
  }

  async activate() {
    let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) { leaf = this.app.workspace.getLeaf(true); await leaf.setViewState({ type: VIEW_TYPE, active: true }); }
    this.app.workspace.revealLeaf(leaf);
  }

  persist(sync = false, collaborationOnly = false) {
    if (!collaborationOnly) this.collaboration?.schedule();
    const run = async () => { await this.saveData(this.data); if (sync) { await this.syncLinks(); await this.syncOrphanIndex(); } };
    this.saveChain = this.saveChain.catch(() => {}).then(run);
    return this.saveChain;
  }

  async ensureFolder(path) {
    let current = '';
    for (const part of path.split('/')) {
      current = current ? `${current}/${part}` : part;
      if (!this.app.vault.getAbstractFileByPath(current)) await this.app.vault.createFolder(current);
    }
  }

  async ensureNote(galaxy, node) {
    if (node.file && this.app.vault.getAbstractFileByPath(node.file)) return node.file;
    await this.ensureFolder('自由星系/节点');
    let path = `自由星系/节点/${safe(node.title)}.md`;
    let index = 2;
    while (this.app.vault.getAbstractFileByPath(path)) path = `自由星系/节点/${safe(node.title)}-${index++}.md`;
    await this.app.vault.create(path, '');
    node.file = path;
    await this.persist(true);
    return path;
  }

  async renameManagedNote(node, oldTitle, newTitle) {
    const file = this.app.vault.getAbstractFileByPath(node.file || '');
    if (!(file instanceof TFile) || !file.path.startsWith('自由星系/')) return;
    await this.app.vault.process(file, text => {
      const frontmatter = text.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/);
      const prefix = frontmatter?.[0] || '';
      let body = text.slice(prefix.length);
      const heading = /^#\s+([^\r\n]+)\r?\n?/m;
      const match = heading.exec(body);
      const redundantTitles = [newTitle, oldTitle, node.title, node.id, file.basename].filter(Boolean);
      if (match && redundantTitles.includes(match[1].trim())) {
        body = body.slice(0, match.index) + body.slice(match.index + match[0].length);
        body = body.replace(/^\r?\n/, '');
      }
      return prefix + body;
    });
    const folder = file.parent?.path || '自由星系/节点';
    let target = `${folder}/${safe(newTitle)}.md`;
    let index = 2;
    while (target !== file.path && this.app.vault.getAbstractFileByPath(target)) target = `${folder}/${safe(newTitle)}-${index++}.md`;
    if (target !== file.path) { await this.app.fileManager.renameFile(file, target); node.file = target; }
  }
  link(path, title) { return `[[${path.replace(/\.md$/, '')}|${title}]]`; }

  async syncLinks() {
    await this.ensureFolder('自由星系');
    const index = ['# 知识整理星系索引', '', '> 由知识整理星系插件自动维护。', ''];
    const prepared = [];
    for (const galaxy of this.data.galaxies) {
      const byId = new Map(galaxy.nodes.map(node => [node.id, node]));
      const children = new Map();
      for (const node of galaxy.nodes) { if (!children.has(node.parentId)) children.set(node.parentId, []); children.get(node.parentId).push(node); }
      for (const list of children.values()) list.sort((a, b) => (a.order || 0) - (b.order || 0));
      index.push(`## ${galaxy.name}`, '');
      const visited = new Set();
      const walk = (id, depth = 0) => {
        if (visited.has(id)) return;
        visited.add(id);
        const node = byId.get(id);
        if (!node) return;
        if (node.file) index.push(`${'  '.repeat(depth)}- ${node.placement === 'hanging' ? '⌁ 悬挂：' : ''}${this.link(node.file, node.title)}`);
        for (const child of children.get(id) || []) walk(child.id, depth + 1);
      };
      for (const root of galaxy.nodes.filter(isRoot).sort((a, b) => (a.order || 0) - (b.order || 0))) walk(root.id);
      index.push('');
      prepared.push({ galaxy, byId, children });
    }
    const indexPath = '自由星系/自由星系索引.md';
    const indexBody = index.join('\n');
    const oldIndex = this.app.vault.getAbstractFileByPath(indexPath);
    if (oldIndex instanceof TFile) { if (await this.app.vault.cachedRead(oldIndex) !== indexBody) await this.app.vault.modify(oldIndex, indexBody); }
    else await this.app.vault.create(indexPath, indexBody);

  }

  async syncOrphanIndex() {
    const used = new Set(this.data.galaxies.flatMap(galaxy => galaxy.nodes.map(node => node.file).filter(Boolean)));
    const special = new Set(['自由星系/自由星系索引.md', '自由星系/孤立笔记索引.md']);
    const files = this.app.vault.getMarkdownFiles().filter(file => file.path.startsWith('自由星系/') && !file.path.startsWith('自由星系/来源材料/') && !file.path.startsWith('自由星系/历史资料/') && !used.has(file.path) && !special.has(file.path));
    const lines = ['# 孤立笔记索引', '', '> 删除节点不会删除笔记，可从这里重新绑定或归档。', ''];
    for (const file of files.sort((a, b) => a.path.localeCompare(b.path, 'zh-CN'))) lines.push(`- [[${file.path.replace(/\.md$/, '')}|${file.basename}]]`);
    if (!files.length) lines.push('- 当前没有孤立笔记。');
    const body = lines.join('\n');
    const path = '自由星系/孤立笔记索引.md';
    const old = this.app.vault.getAbstractFileByPath(path);
    if (old instanceof TFile) { if (await this.app.vault.cachedRead(old) !== body) await this.app.vault.modify(old, body); }
    else await this.app.vault.create(path, body);
  }

  async openNode(galaxy, node) {
    await this.ensureNote(galaxy, node);
    const oldPath = node.file;
    await this.renameManagedNote(node, node.title, node.title);
    if (node.file !== oldPath) await this.persist(true);
    await this.app.workspace.openLinkText(node.file || oldPath, '', false);
  }
};



