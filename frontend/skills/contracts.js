// 技能注册中心 · 接口契约与事件分发（阶段二唯一事实来源，由构建脚本内联进单文件 index.html）
// 契约版本：1.0.0。此文件不依赖 DOM / 游戏状态，可在测试或未来独立运行环境中复用。

const SKILL_CONTRACT_VERSION = '1.0.0';

/**
 * 创建一个技能注册中心。
 * 统一负责：注册校验、按 id 调用动作、生命周期事件分发、目标技能解析、状态重置与视图快照。
 * 约束：
 *  - 技能 id 唯一；
 *  - 每个技能必须提供 id / meta / getState / actions / hooks / getViewState / isTargeting / reset；
 *  - 动作与钩子必须为函数，缺失会在注册时直接抛出明确错误，避免运行时静默失效。
 */
function createSkillRegistry(options = {}) {
  const registryName = String(options.name || 'neon-skills');
  const registryVersion = String(options.version || SKILL_CONTRACT_VERSION);
  const skills = new Map();
  const registrationOrder = [];
  const subscribers = new Map();

  const contractError = (message) => new Error('[skill-registry:' + registryName + '] ' + message);
  const assertId = (id) => {
    if (typeof id !== 'string' || !id.trim()) throw contractError('技能 id 必须是非空字符串');
    if (!/^[a-z][a-z0-9_-]*$/i.test(id)) throw contractError('技能 id 格式非法: ' + id);
    return id;
  };

  const registry = {
    name: registryName,
    version: registryVersion,
    contractVersion: SKILL_CONTRACT_VERSION,

    /** 注册技能。重复 id、字段缺失、动作/钩子不是函数都会抛错。 */
    register(skill) {
      if (!skill || typeof skill !== 'object') throw contractError('register 需要一个技能定义对象');
      const id = assertId(skill.id);
      if (skills.has(id)) throw contractError('技能 id 重复注册: ' + id);
      if (!skill.meta || typeof skill.meta !== 'object') throw contractError(id + ': 缺少 meta');
      if (typeof skill.meta.labelZh !== 'string' || typeof skill.meta.labelEn !== 'string') {
        throw contractError(id + ': meta 必须包含 labelZh / labelEn');
      }
      if (!Number.isFinite(skill.meta.order)) throw contractError(id + ': meta.order 必须是数字');
      if (typeof skill.getState !== 'function') throw contractError(id + ': 缺少 getState(ctx)');
      if (typeof skill.getViewState !== 'function') throw contractError(id + ': 缺少 getViewState(ctx)');
      if (typeof skill.isTargeting !== 'function') throw contractError(id + ': 缺少 isTargeting(ctx)');
      if (typeof skill.reset !== 'function') throw contractError(id + ': 缺少 reset(ctx)');
      if (!skill.actions || typeof skill.actions !== 'object') throw contractError(id + ': 缺少 actions 表');
      for (const [action, fn] of Object.entries(skill.actions)) {
        if (typeof fn !== 'function') throw contractError(id + ': action "' + action + '" 不是函数');
      }
      if (skill.hooks != null && typeof skill.hooks !== 'object') throw contractError(id + ': hooks 必须是对象');
      for (const [hook, fn] of Object.entries(skill.hooks || {})) {
        if (typeof fn !== 'function') throw contractError(id + ': hook "' + hook + '" 不是函数');
      }
      skills.set(id, skill);
      registrationOrder.push(skill);
      return registry;
    },

    get(id) { return skills.get(id) || null; },
    has(id) { return skills.has(id); },
    listIds() { return registrationOrder.map((s) => s.id); },
    /** 给 UI 使用的顺序：按 meta.order 升序，与注册顺序解耦。 */
    list() {
      return registrationOrder.slice().sort((a, b) => (a.meta.order - b.meta.order) || a.id.localeCompare(b.id));
    },

    /** 统一动作入口：dispatch(skillId, action, payload, ctx) */
    dispatch(id, action, payload, ctx) {
      const skill = skills.get(id);
      if (!skill) throw contractError('未注册的技能: ' + id);
      if (typeof action !== 'string' || !action) throw contractError('action 必须是非空字符串');
      const fn = skill.actions[action];
      if (typeof fn !== 'function') throw contractError(id + ': 未提供 action "' + action + '"');
      const result = fn.call(skill, payload == null ? {} : payload, ctx);
      const listeners = subscribers.get('action');
      if (listeners) for (const fn2 of listeners.slice()) fn2({ skillId: id, action, payload, result }, ctx);
      return result;
    },

    /** 对实现某动作的技能按注册顺序批量调用，返回 [{ skillId, result }]（未实现该动作的技能自动跳过）。 */
    dispatchAll(action, payload, ctx) {
      if (typeof action !== 'string' || !action) throw contractError('action 必须是非空字符串');
      const results = [];
      for (const skill of registrationOrder) {
        const fn = skill.actions[action];
        if (typeof fn !== 'function') continue;
        results.push({ skillId: skill.id, result: fn.call(skill, payload == null ? {} : payload, ctx) });
      }
      return results;
    },

    /** 生命周期事件分发：依次调用各技能 hooks[event](payload, ctx)，随后通知外部订阅者。 */
    notify(event, payload, ctx) {
      if (typeof event !== 'string' || !event) throw contractError('event 必须是非空字符串');
      const data = payload == null ? {} : payload;
      const results = [];
      for (const skill of registrationOrder) {
        const fn = skill.hooks && skill.hooks[event];
        if (typeof fn !== 'function') continue;
        results.push({ skillId: skill.id, result: fn.call(skill, data, ctx) });
      }
      const direct = subscribers.get(event);
      if (direct) for (const fn of direct.slice()) fn(data, ctx);
      const wildcard = subscribers.get('*');
      if (wildcard) for (const fn of wildcard.slice()) fn({ event, payload: data }, ctx);
      return results;
    },

    /** 订阅事件（仅外部观察/扩展用，不改变技能钩子的执行顺序）；返回取消函数。 */
    subscribe(event, handler) {
      if (typeof event !== 'string' || !event) throw contractError('subscribe 事件名非法');
      if (typeof handler !== 'function') throw contractError('subscribe 处理器必须是函数');
      if (!subscribers.has(event)) subscribers.set(event, []);
      const list = subscribers.get(event);
      list.push(handler);
      return () => {
        const i = list.indexOf(handler);
        if (i >= 0) list.splice(i, 1);
      };
    },

    /** 当前是否有技能处于瞄准/锁定态；按注册顺序取第一个，保持既有 boom→sweep→guess→immortal 优先级。 */
    resolveTarget(ctx) {
      for (const skill of registrationOrder) {
        if (skill.isTargeting(ctx)) return skill.id;
      }
      return null;
    },
    anyTargeting(ctx) { return registry.resolveTarget(ctx) != null; },

    /** 兼容旧对象接口：读取技能自有状态。 */
    getState(id, ctx) {
      const skill = skills.get(id);
      if (!skill) throw contractError('未注册的技能: ' + id);
      return skill.getState(ctx);
    },

    /** 新局开始时按注册顺序重置所有技能自有状态。 */
    resetAll(ctx) {
      for (const skill of registrationOrder) skill.reset(ctx);
    },

    /** 统一视图快照（供后续 UI 逐步改为读取快照，避免核心散落技能字段判断）。 */
    getViewState(ctx) {
      const out = {};
      for (const skill of registrationOrder) out[skill.id] = skill.getViewState(ctx);
      return out;
    },

    /** 导出所有技能的持久状态快照（技能可选实现 exportState；未实现的技能自动跳过）。 */
    exportStates(ctx) {
      const out = {};
      for (const skill of registrationOrder) {
        const fn = skill.actions && skill.actions.exportState;
        if (typeof fn === 'function') out[skill.id] = fn.call(skill, {}, ctx);
      }
      return out;
    },

    /** 从持久状态快照恢复各技能（技能可选实现 importState；瞬态瞄准/动画/定时器一律清理）。 */
    importStates(states, ctx) {
      if (!states || typeof states !== 'object' || Array.isArray(states)) return;
      for (const skill of registrationOrder) {
        const fn = skill.actions && skill.actions.importState;
        if (typeof fn !== 'function') continue;
        if (states[skill.id] == null) continue;
        fn.call(skill, { state: states[skill.id] }, ctx);
      }
    },

    /** 契约/注册信息快照，便于诊断与测试断言。 */
    snapshotMeta() {
      return {
        name: registryName,
        version: registryVersion,
        contractVersion: SKILL_CONTRACT_VERSION,
        skills: registry.list().map((s) => ({
          id: s.id,
          meta: Object.assign({}, s.meta),
          actions: Object.keys(s.actions || {}),
          hooks: Object.keys(s.hooks || {})
        }))
      };
    }
  };

  return Object.freeze(registry);
}

/**
 * 旧技能适配层：把尚未迁移的技能包装成符合注册中心契约的临时适配器。
 * 适配器只转发到既有实现，不复制、不改写任何既有规则；每个技能迁移时整文件替换为独立技能模块。
 */
function createLegacySkillAdapter(spec) {
  if (!spec || typeof spec !== 'object') throw new Error('[skill-registry] createLegacySkillAdapter 需要定义对象');
  return {
    id: spec.id,
    meta: Object.assign({
      contractVersion: SKILL_CONTRACT_VERSION,
      legacyAdapter: true,
      modes: ['skill'],
      difficulties: ['hard', 'hell']
    }, spec.meta || {}),
    getState: spec.getState || (() => null),
    getViewState: spec.getViewState || (() => ({ legacy: true })),
    actions: Object.assign({}, spec.actions || {}),
    hooks: Object.assign({}, spec.hooks || {}),
    isTargeting: spec.isTargeting || (() => false),
    reset: spec.reset || (() => {})
  };
}