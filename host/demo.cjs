'use strict';
const { actions } = require('./contract.cjs');
// A scripted offline tour. No socket, model, credential or tool call.
class Demo {
  constructor(agent, config, clock = Date.now, record = {}) {
    this.agent = agent;
    this.config = config;
    this.clock = clock;
    this.log = [];
    this.seq = 0;
    this.id = record.id || '';
    this.at = 0;
    this.pending = null;
    if (this.id) this.push('done', '示範工作階段已恢復。');
  }
  push(kind, text, control) {
    this.log.push({
      id: this.id,
      key: this.id + ':' + ++this.seq,
      kind,
      text,
      ...(control && { control }),
    });
    if (this.log.length > 120) this.log.shift();
  }
  async snapshot() {
    if (this.offline) throw Error('offline');
    if (this.at && this.clock() >= this.at) {
      this.at = 0;
      if (this.next === 'tool') {
        this.push('tool', this.agent === 'ahc' ? '檢查本機範例的測試結果' : '整理三筆範例筆記');
        this.at = this.clock() + 1250;
        this.next = this.agent === 'ahc' ? 'approval' : 'question';
      } else if (this.next === 'complete') {
        this.push(
          'done',
          this.agent === 'ahc' ? '範例檢查完成，三項測試均通過。' : '範例整理完成，已保留你的回答。'
        );
        this.next = '';
      } else {
        this.pending = { prompt: this.seq + 1 };
        this.push(
          this.next,
          this.next === 'approval'
            ? '允許本次產生範例摘要嗎？只會更新示範畫面。'
            : '你希望摘要著重哪個部分？',
          this.pending
        );
      }
    }
    const capabilities = this.pending
      ? this.next === 'approval'
        ? ['approve', 'deny', 'stop']
        : ['clarify', 'stop']
      : this.at
        ? ['steer', 'stop']
        : [this.id ? 'continue' : 'start'];
    return { task: 'demo', generation: 1, events: this.log.slice(), capabilities };
  }
  async act(action, p) {
    if (!actions.includes(action) || !(await this.snapshot()).capabilities.includes(action))
      throw Error('CONFLICT');
    if (action === 'start' || action === 'continue') {
      this.id = p.operationId;
      this.push('working', '已收到示範指示，正在處理。');
      this.at = this.clock() + 1050;
      this.next = 'tool';
    } else if (action === 'stop' || action === 'deny') {
      this.at = 0;
      this.pending = null;
      this.push('stopped', action === 'deny' ? '已拒絕，本次示範結束。' : '已停止。');
    } else if (action === 'steer') this.push('working', '已收到補充指示。');
    else {
      if (p.control?.prompt !== this.pending?.prompt) throw Error('CONFLICT');
      this.push('resolved', '已收到回覆。', this.pending);
      this.pending = null;
      this.at = this.clock() + 1250;
      this.next = 'complete';
    }
    return { id: this.id, status: 'accepted', events: [] };
  }
}
module.exports = { Demo };
