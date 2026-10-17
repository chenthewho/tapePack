// 设计稿（design/*.html）自带的极简组件运行时，改为 ES 模块：模板写在页面的 <x-dc> 里，
// 组件类（setState / renderVals）由 app.js 传入。{{ }} 插值、<sc-for> / <sc-if>、on* 事件、按 key 的 DOM 差量更新。
// 与设计稿原版的区别：不再用 new Function 执行页面里的脚本文本（站点无需 unsafe-eval）；多一个 dc-src 属性（渲染时变成 src，模板里的图片不会被请求）。

  var hide = document.createElement('style');
  hide.textContent = 'x-dc{display:none!important}';
  document.head.appendChild(hide);
  var SVG = 'http://www.w3.org/2000/svg';

  const DCLogic = class DCLogic {
    constructor(props) { this.props = props || {}; this.state = {}; }
    setState(p) {
      var patch = typeof p === 'function' ? p(this.state, this.props) : p;
      this.state = Object.assign({}, this.state, patch);
      if (this.__schedule) this.__schedule();
    }
    forceUpdate() { if (this.__schedule) this.__schedule(); }
    renderVals() { return {}; }
  };

  // 地址类属性的协议白名单：http(s) / tape / mailto / 相对地址 / 锚点 / blob，以及图片 data URI（钱包图标）；
  // javascript:、vbscript:、其他 data: 一律丢弃
  var URL_ATTR = /^(href|src|action|formaction|poster|xlink:href)$/i;
  function safeUrl(v) {
    var t = String(v).replace(/[\u0000-\u0020]+/g, '').toLowerCase();
    if (!/^[a-z][a-z0-9+.-]*:/.test(t)) return true; // 相对地址、#锚点、/路径
    return /^(https?:|tape:|web\+tape:|mailto:|blob:)/.test(t) || /^data:image\/(png|gif|jpe?g|webp|svg\+xml)[;,]/.test(t);
  }
  var WHOLE = /^\s*\{\{([^}]+)\}\}\s*$/;
  var ANY = /\{\{([^}]+)\}\}/g;
  function lit(p) {
    if (p === 'true') return { v: true };
    if (p === 'false') return { v: false };
    if (p === 'null') return { v: null };
    if (/^-?\d+(\.\d+)?$/.test(p)) return { v: parseFloat(p) };
    if (/^(['"]).*\1$/.test(p)) return { v: p.slice(1, -1) };
    return null;
  }
  function resolve(p, sc) {
    p = String(p).trim().replace(/^\{\{|\}\}$/g, '').trim();
    var l = lit(p);
    if (l) return l.v;
    var parts = p.split('.'), cur = sc;
    for (var i = 0; i < parts.length; i++) { if (cur == null) return undefined; cur = cur[parts[i]]; }
    return cur;
  }
  function interp(s, sc) {
    return s.replace(ANY, function (_, p) { var v = resolve(p, sc); return v == null ? '' : String(v); });
  }

  function kids(node, sc, out) { for (var c = node.firstChild; c; c = c.nextSibling) build(c, sc, out); }
  function build(node, sc, out) {
    if (node.nodeType === 3) {
      var t = node.data;
      out.push(document.createTextNode(t.indexOf('{{') >= 0 ? interp(t, sc) : t));
      return;
    }
    if (node.nodeType !== 1) return;
    var tag = node.localName;
    if (tag === 'helmet') return;
    if (tag === 'sc-for') {
      var list = resolve(node.getAttribute('list') || '', sc) || [];
      var as = node.getAttribute('as') || 'item';
      list.forEach(function (item, i) { var s2 = Object.assign({}, sc); s2[as] = item; s2.$index = i; kids(node, s2, out); });
      return;
    }
    if (tag === 'sc-if') { if (resolve(node.getAttribute('value') || '', sc)) kids(node, sc, out); return; }
    var el = node.namespaceURI === SVG ? document.createElementNS(SVG, tag) : document.createElement(tag);
    el.__h = {};
    el.__a = {};
    var setA = function (k, v) { el.__a[k] = v; el.setAttribute(k, v); };
    for (var i = 0; i < node.attributes.length; i++) {
      var a = node.attributes[i], n = a.name, val = a.value;
      if (/^hint-/.test(n)) continue;
      // 模板留在页面里（隐藏），模板上的 <img src="{{…}}"> 会被浏览器按字面地址请求：写成 dc-src，渲染时再变成 src
      if (n === 'dc-src') n = 'src';
      var m = WHOLE.exec(val);
      if (n === 'key') { el.__key = m ? String(resolve(m[1], sc)) : val; continue; }
      if (m) {
        var raw = resolve(m[1], sc);
        if (n === 'ref') { if (typeof raw === 'function') el.__ref = raw; continue; }
        if (/^on/.test(n)) {
          if (typeof raw === 'function') {
            var ev = n.slice(2).toLowerCase();
            if (ev === 'change' && (tag === 'input' || tag === 'textarea')) ev = 'input';
            el.__h[ev] = raw;
          }
          continue;
        }
        var aria = /^aria-/.test(n);
        if (raw == null || (raw === false && !aria)) continue;
        if (URL_ATTR.test(n) && !safeUrl(raw)) continue; // 审计 #11：地址类属性只放行安全协议
        if (n === 'value' && (tag === 'input' || tag === 'textarea' || tag === 'select')) el.__value = String(raw);
        setA(n, raw === true && !aria ? '' : String(raw));
      } else {
        var iv = val.indexOf('{{') >= 0 ? interp(val, sc) : val;
        if (val !== iv && URL_ATTR.test(n) && !safeUrl(iv)) continue;
        setA(n, iv);
      }
    }
    var cs = [];
    kids(node, sc, cs);
    cs.forEach(function (c) { el.appendChild(c); });
    out.push(el);
  }

  function bind(el) {
    if (!el.__h) return;
    el.__b = el.__b || {};
    Object.keys(el.__h).forEach(function (ev) {
      if (el.__b[ev]) return;
      el.__b[ev] = true;
      el.addEventListener(ev, function (e) { var f = el.__h && el.__h[ev]; if (f) f(e); });
    });
  }
  var pendingRefs = [];
  function bindTree(n) {
    if (n.nodeType !== 1) return;
    bind(n);
    if (n.__value !== undefined) n.value = n.__value;
    if (n.__ref) pendingRefs.push([n.__ref, n]);
    for (var c = n.firstChild; c; c = c.nextSibling) bindTree(c);
  }
  function same(a, b) {
    return a.nodeType === b.nodeType && (a.nodeType !== 1 || (a.namespaceURI === b.namespaceURI && a.localName === b.localName && a.__key === b.__key));
  }
  function morphKids(parent, nodes) {
    for (var i = 0; i < nodes.length; i++) {
      var nw = nodes[i], old = parent.childNodes[i];
      if (!old) { parent.appendChild(nw); bindTree(nw); }
      else if (same(old, nw)) morphNode(old, nw);
      else { parent.replaceChild(nw, old); bindTree(nw); }
    }
    while (parent.childNodes.length > nodes.length) parent.removeChild(parent.lastChild);
  }
  function morphNode(old, nw) {
    if (old.nodeType === 3) { if (old.data !== nw.data) old.data = nw.data; return; }
    // 与上一次模板产出的属性比较（同 React 比较 props），脚本直接改过的样式不会被冲掉
    var oa = old.__a || {}, na = nw.__a || {}, k;
    for (k in oa) if (!(k in na)) old.removeAttribute(k);
    for (k in na) if (oa[k] !== na[k]) old.setAttribute(k, na[k]);
    old.__a = na;
    old.__h = nw.__h;
    bind(old);
    if (nw.__ref && old.__ref !== nw.__ref) { old.__ref = nw.__ref; pendingRefs.push([nw.__ref, old]); }
    if (nw.__value !== undefined && old.value !== nw.__value) old.value = nw.__value;
    morphKids(old, Array.prototype.slice.call(nw.childNodes));
  }

  function boot(Comp) {
    var xdc = document.querySelector('x-dc');
    if (!xdc) return;
    var helmet = xdc.querySelector('helmet');
    if (helmet) { Array.prototype.slice.call(helmet.children).forEach(function (c) { document.head.appendChild(c); }); helmet.remove(); }
    var inst = new Comp({});
    var mount = document.createElement('div');
    mount.id = 'dc-mount';
    xdc.parentNode.insertBefore(mount, xdc);
    var pending = false;
    function render() {
      var out = []; kids(xdc, inst.renderVals() || {}, out); morphKids(mount, out);
      var refs = pendingRefs; pendingRefs = [];
      refs.forEach(function (r) { r[0](r[1]); });
    }
    inst.__schedule = function () { if (pending) return; pending = true; Promise.resolve().then(function () { pending = false; render(); }); };
    render();
    if (inst.componentDidMount) inst.componentDidMount();
  }

export { DCLogic };
/** 挂载组件：模板取页面里的 <x-dc>，渲染到其前面的 #dc-mount */
export function mount(Comp) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => boot(Comp)); else boot(Comp);
}
