'use strict';
// PlantUML を Mermaid に書き換える（シーケンス図・クラス図・アクティビティ図）。
// PlantUML 本体は Java が要るので同梱しない。よく使う書き方だけを Mermaid に移し、
// 移せない行が1つでもあれば null を返す（呼び出し側は元のコードのまま表示する）。
// 見た目だけの指定（skinparam、hide など）は読み飛ばす。

(function (root) {
  // 見た目の指定や、図の意味を変えない行
  const IGNORE = /^(skinparam\b|hide\b|show\b|!|title\b|caption\b|header\b|footer\b|scale\b|left to right direction|top to bottom direction|allowmixing|set\s|'|\/')/i;

  function plantumlToMermaid(src) {
    const text = String(src || '').replace(/\r\n?/g, '\n');
    const lines = stripBlocks(text).split('\n').map((l) => l.trim());
    const body = lines.filter((l) => l && !/^@(start|end)uml/i.test(l));
    if (!body.length) return null;
    const kind = detect(body);
    try {
      if (kind === 'activity') return activity(body);
      if (kind === 'class') return classDiagram(body, text);
      if (kind === 'sequence') return sequence(body);
    } catch (e) {
      if (e instanceof Unsupported) return null;
      throw e;
    }
    return null;
  }

  class Unsupported extends Error {}
  const fail = (line) => { throw new Unsupported(line); };

  // 複数行の skinparam { ... } とブロックコメント /' ... '/ を外す
  function stripBlocks(text) {
    return text
      .replace(/\/'[\s\S]*?'\//g, '')
      .replace(/^\s*skinparam\b[^\n{]*\{[\s\S]*?^\s*\}\s*$/gim, '');
  }

  function detect(body) {
    if (body.some((l) => /^(start|stop)$/.test(l) || l.startsWith(':') || /^\|[^|]+\|$/.test(l) || /^if\s*\(.*\)\s*then/.test(l))) return 'activity';
    if (body.some((l) => /^(abstract\s+class|abstract|class|interface|enum|entity|package|namespace)\b/.test(l))) return 'class';
    if (body.some((l) => /^(participant|actor|database|entity|boundary|control|collections|queue)\b/.test(l) || ARROW_SEQ.test(l))) return 'sequence';
    return null;
  }

  // 注記は付箋と同じ黄色にする（mermaid の neutral は濃い灰色で読みにくい）
  const NOTE_THEME = "%%{init: {'themeVariables': {'noteBkgColor': '#fdf7d2', 'noteTextColor': '#2b3550', 'noteBorderColor': '#d9b63a'}}}%%";

  // Mermaid の文字参照に逃がす（; と # は Mermaid の区切りとして読まれる）
  const escMsg = (s) => s.replace(/#/g, '#35;').replace(/;/g, '#59;');
  const escLabel = (s) => s.replace(/"/g, '#quot;');
  const stripCreole = (s) => s
    .replace(/<\/?(color|b|i|u|s|size|font|back|strike)(:[^>]*)?>/gi, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\/\/(.+?)\/\//g, '$1');
  const unq = (s) => s.replace(/^"(.*)"$/, '$1');

  // ---------------- シーケンス図 ----------------
  const NAME = '("[^"]+"|[^\\s"<>:-][^\\s:]*?)';
  const ARROW_SEQ = new RegExp(`^${NAME}\\s*(<<?-{1,2}|x?<-{1,2}|-{1,2}(?:\\[[^\\]]*\\])?(?:>>?|x|\\\\\\\\?|//?)?)\\s*${NAME}\\s*(?::\\s*(.*))?$`);

  function sequence(body) {
    const out = [NOTE_THEME, 'sequenceDiagram'];
    const ids = new Map(); // 表示名 → id
    const order = [];
    let seq = 0;
    const idOf = (raw) => {
      const name = unq(raw);
      if (ids.has(name)) return ids.get(name);
      const id = /^[A-Za-z_][\w]*$/.test(name) ? name : 'P' + (++seq);
      ids.set(name, id);
      if (id !== name) out.push(`participant ${id} as ${name}`);
      order.push(id);
      return id;
    };
    for (let i = 0; i < body.length; i++) {
      const l = body[i];
      let m;
      if (IGNORE.test(l) || l === '...' || l === '|||' || /^autoactivate\b/.test(l)) continue;
      // participant "表示名" as X ／ participant X as "表示名" ／ participant X
      if ((m = l.match(/^(participant|actor|database|entity|boundary|control|collections|queue)\s+("[^"]+"|[^\s"]+)(?:\s+as\s+("[^"]+"|[^\s"]+))?(?:\s+<<[^>]*>>)?(?:\s+#\S+)?(?:\s+order\s+\d+)?$/))) {
        const [, kw, first, second] = m;
        const quotedFirst = first.startsWith('"');
        const label = unq(second && !quotedFirst ? second : first);
        let id = second ? unq(quotedFirst ? second : first) : label;
        if (!/^[A-Za-z_]\w*$/.test(id)) id = 'P' + (++seq);
        ids.set(label, id); ids.set(unq(first), id); if (second) ids.set(unq(second), id);
        order.push(id);
        const type = ['database', 'entity', 'boundary', 'control', 'collections', 'queue'].includes(kw) ? `@{ "type" : "${kw}" }` : '';
        out.push(`${kw === 'actor' ? 'actor' : 'participant'} ${id}${type}${label !== id ? ' as ' + label : ''}`);
        continue;
      }
      if ((m = l.match(/^(alt|opt|loop|par|break|critical|group)\b\s*(.*)$/))) {
        out.push(`${m[1] === 'group' ? 'opt' : m[1]} ${escMsg(stripCreole(m[2]))}`.trimEnd());
        continue;
      }
      if ((m = l.match(/^else\b\s*(.*)$/))) { out.push(`else ${escMsg(stripCreole(m[1]))}`.trimEnd()); continue; }
      if (/^end$/.test(l)) { out.push('end'); continue; }
      if ((m = l.match(/^autonumber\b/))) { out.push('autonumber'); continue; }
      if ((m = l.match(/^(activate|deactivate)\s+("[^"]+"|\S+)/))) { out.push(`${m[1]} ${idOf(m[2])}`); continue; }
      if ((m = l.match(/^==\s*(.*?)\s*==$/))) {
        if (order.length) out.push(`Note over ${order[0]},${order[order.length - 1]}: ${escMsg(stripCreole(m[1]))}`);
        continue;
      }
      if ((m = l.match(/^(?:h|r)?note\s+(left of|right of|over)\s+([^:]+?)\s*(?::\s*(.*))?$/i))) {
        let text = m[3];
        if (text == null) {
          const buf = [];
          while (++i < body.length && !/^end\s?note$/i.test(body[i])) buf.push(body[i]);
          text = buf.join('<br>');
        }
        const who = m[2].split(',').map((s) => idOf(s.trim())).join(',');
        out.push(`Note ${m[1].toLowerCase()} ${who}: ${escMsg(stripCreole(text))}`);
        continue;
      }
      if ((m = l.match(ARROW_SEQ))) {
        let [, a, arrow, b, text] = m;
        arrow = arrow.replace(/\[[^\]]*\]/g, '');
        const reverse = arrow.startsWith('<') || /^x</.test(arrow);
        const dotted = arrow.includes('--');
        const lost = /x/.test(arrow);
        if (reverse) [a, b] = [b, a];
        const ma = idOf(a), mb = idOf(b);
        const op = (dotted ? '--' : '-') + (lost ? 'x' : '>>');
        out.push(`${ma}${op}${mb}: ${escMsg(stripCreole(text || ''))}`.trimEnd());
        continue;
      }
      fail(l);
    }
    return out.join('\n');
  }

  // ---------------- クラス図 ----------------
  const REL = /^("[^"]+"|[\w.:$]+)\s*(?:"([^"]*)"\s*)?([<*o#x+^}|]*[-.]+(?:\[[^\]]*\]|up|down|left|right|u|d|l|r)?[-.]*[|>*o#x+^{]*)\s*(?:"([^"]*)"\s*)?("[^"]+"|[\w.:$]+)\s*(?::\s*(.*))?$/;

  function classDiagram(body, text) {
    const out = [NOTE_THEME, 'classDiagram'];
    const ids = new Map(); // 表示名・別名 → id
    const styles = new Map(); // ステレオタイプ → 枠の色
    const hideStereo = body.some((l) => /^hide\s+(<<.*>>\s+)?stereotypes?$/i.test(l));
    const notes = [];
    let seq = 0;

    // skinparam class<<new>> { BorderColor #xxx  BorderThickness 2 } を拾う（見た目の指定だが、新規・変更の区別を残す）
    text.replace(/skinparam\s+class\s*<<\s*([^>]+?)\s*>>\s*\{([\s\S]*?)\}/gi, (_, st, inner) => {
      const color = (inner.match(/BorderColor\s+(#[0-9a-f]{3,8}|\w+)/i) || [])[1];
      const width = (inner.match(/BorderThickness\s+(\d+)/i) || [])[1];
      if (color) styles.set(st, `stroke:${color}${width ? `,stroke-width:${width}px` : ''}`);
      return '';
    });

    const idOf = (rawName) => {
      const name = unq(rawName);
      if (ids.has(name)) return ids.get(name);
      const id = /^[A-Za-z_]\w*$/.test(name) ? name : 'C' + (++seq);
      ids.set(name, id);
      out.push(`class ${id}["${escLabel(name)}"]`);
      return id;
    };

    let ns = null; // いまの package（Mermaid は入れ子にできないので、いちばん内側だけ使う）
    let nsSeq = 0;
    const nsStack = [];
    const used = new Set();
    for (let i = 0; i < body.length; i++) {
      const l = body[i];
      let m;
      if (IGNORE.test(l)) continue;
      if ((m = l.match(/^(?:package|namespace)\s+("[^"]+"|[^\s{]+)(?:\s+as\s+\S+)?(?:\s+<<[^>]*>>)?\s*\{$/))) {
        nsStack.push(ns);
        ns = { id: 'NS' + (++nsSeq), label: unq(m[1]) };
        out.push(`namespace ${ns.id}["${escLabel(ns.label)}"] {`);
        continue;
      }
      if (l === '}' && nsStack.length) { out.push('}'); ns = nsStack.pop(); continue; }
      if ((m = l.match(/^(abstract\s+class|abstract|class|interface|enum|entity)\s+("[^"]+"|[\w.:$]+)(?:\s+as\s+([\w.:$]+))?(?:\s*<<\s*([^>]+?)\s*>>)?(?:\s*#\S+)?(?:\s*\[\[[^\]]*\]\])?\s*(\{)?$/))) {
        const [, kw, nameRaw, alias, stereo, open] = m;
        const name = unq(nameRaw);
        const id = alias || (/^[A-Za-z_]\w*$/.test(name) ? name : 'C' + (++seq));
        if (used.has(id)) fail(l);
        used.add(id);
        ids.set(name, id); ids.set(id, id);
        const members = [];
        const descs = []; // メソッドに付いた説明（注記にまとめる）
        if (open) {
          let lastMethod = null;
          while (++i < body.length && body[i] !== '}') {
            let t = stripCreole(body[i]);
            let d;
            if (/^(\.\.|--|__|==)$/.test(t)) continue;
            if ((d = t.match(/^(?:\.\.|--|__|==)\s*(.+?)\s*(?:\.\.|--|__|==)$/))) {
              if (lastMethod) descs.push(`${lastMethod}：${d[1]}`);
              else members.push(d[1]);
              continue;
            }
            t = t.replace(/^([+\-#~])\s+/, '$1');
            const isStatic = /\{static\}|\{classifier\}/i.test(t);
            const isAbstract = /\{abstract\}/i.test(t);
            t = t.replace(/\{(static|classifier|abstract|field|method)\}\s*/gi, '');
            if (/[{}~]/.test(t)) fail(body[i]);
            if (isAttribute(t)) t = t.replace(/\(/g, '（').replace(/\)/g, '）');
            else if (t.indexOf(')') > 0) lastMethod = t.replace(/^[+\-#~]/, '');
            members.push(t + (isStatic ? '$' : isAbstract ? '*' : ''));
          }
        }
        const label = name !== id ? `["${escLabel(name)}"]` : '';
        const cls = stereo && styles.has(stereo) ? `:::${cssName(stereo)}` : '';
        const annot = [];
        if (/interface/.test(kw)) annot.push('<<interface>>');
        else if (/abstract/.test(kw)) annot.push('<<abstract>>');
        else if (kw === 'enum') annot.push('<<enumeration>>');
        if (stereo && !hideStereo) annot.push(`<<${stereo}>>`);
        const inner = annot.concat(members);
        if (inner.length) {
          out.push(`class ${id}${label}${cls} {`);
          inner.forEach((x) => out.push('  ' + x));
          out.push('}');
        } else out.push(`class ${id}${label}${cls}`);
        if (descs.length) notes.push(`note for ${id} "${escLabel(descs.join('<br>'))}"`);
        continue;
      }
      if ((m = l.match(/^note\s+(?:left|right|top|bottom)\s+of\s+("[^"]+"|[\w.:$]+)\s*(?::\s*(.*))?$/i))) {
        let text = m[2];
        if (text == null) {
          const buf = [];
          while (++i < body.length && !/^end\s?note$/i.test(body[i])) buf.push(stripCreole(body[i]));
          text = buf.join('<br>');
        }
        notes.push(`note for ${idOf(m[1])} "${escLabel(stripCreole(text))}"`);
        continue;
      }
      if ((m = l.match(REL))) {
        const [, a, ca, arrowRaw, cb, b, text] = m;
        const arrow = arrowRaw.replace(/\[[^\]]*\]/g, '').replace(/(up|down|left|right|[udlr])(?=[-.])/g, '');
        const op = relOp(arrow);
        if (!op) fail(l);
        const left = idOf(a), right = idOf(b);
        out.push(`${left}${ca != null ? ` "${ca}"` : ''} ${op}${cb != null ? ` "${cb}"` : ''} ${right}${text ? ' : ' + escMsg(stripCreole(text)) : ''}`);
        continue;
      }
      fail(l);
    }
    if (nsStack.length) fail('package が閉じていません');
    styles.forEach((style, st) => out.push(`classDef ${cssName(st)} ${style}`));
    return out.concat(notes).join('\n');
  }

  // メソッドは「名前(引数)」で始まる行。それ以外（属性や説明の文）に ) があると、Mermaid が
  // メソッドの区画へ移してしまうので、string(20) のような括弧は全角にして元の位置に残す
  const isAttribute = (t) => !/^[+\-#~]?\s*[\w$!?]+\s*\(.*\)/.test(t);

  const cssName = (st) => 'st_' + st.replace(/[^\w]/g, '_');

  // PlantUML の矢印を Mermaid の関係に置き換える。線の長さ（-- と ---）はそろえる
  function relOp(arrow) {
    const dotted = arrow.includes('.');
    const line = dotted ? '..' : '--';
    const head = arrow.replace(/[-.]+/, '|SPLIT|').split('|SPLIT|');
    if (head.length !== 2) return null;
    const L = head[0], R = head[1];
    const map = { '': '', '<': '<', '<|': '<|', '*': '*', 'o': 'o', '>': '>', '|>': '|>' };
    if (!(L in map) || !(R in map)) return null;
    return `${L}${line}${R}`;
  }

  // ---------------- アクティビティ図 ----------------
  function activity(body) {
    const out = ['flowchart TD'];
    const lanes = new Map(); // レーン名 → [ノードid]
    let lane = null;
    let seq = 0;
    let pending = []; // まだ次につないでいない出口 {id, label}
    const stack = [];
    const node = (shape) => {
      const id = 'n' + (++seq);
      out.push(`${id}${shape}`);
      if (lane) lanes.get(lane).push(id);
      pending.forEach((p) => out.push(`${p.id} -->${p.label ? `|"${escLabel(p.label)}"|` : ''} ${id}`));
      pending = [{ id }];
      return id;
    };
    const label = (s) => `"${escLabel(stripCreole(s))}"`;
    for (let i = 0; i < body.length; i++) {
      const l = body[i];
      let m;
      if (IGNORE.test(l)) continue;
      if ((m = l.match(/^\|(?:#\w+\|)?([^|]+)\|$/))) {
        lane = m[1].trim();
        if (!lanes.has(lane)) lanes.set(lane, []);
        continue;
      }
      if (l === 'start') { const id = node('(( ))'); out.push(`style ${id} fill:#2b3550,stroke:#2b3550`); continue; }
      if (l === 'stop' || l === 'end') { const id = node('((( )))'); out.push(`style ${id} fill:#2b3550,stroke:#2b3550`); pending = []; continue; }
      if (l === 'kill' || l === 'detach') { pending = []; continue; }
      if (l.startsWith(':')) {
        let text = l.slice(1);
        while (!/[;|<>\]}/]$/.test(text) && i + 1 < body.length) text += '\n' + body[++i];
        text = text.replace(/[;|<>\]}/]$/, '');
        node(`[${label(text.split('\n').join('<br>'))}]`);
        continue;
      }
      if ((m = l.match(/^if\s*\((.*?)\)\s*then\s*(?:\((.*)\))?$/) || l.match(/^if\s*\((.*)\)()$/))) {
        const id = node(`{${label(m[1])}}`);
        stack.push({ last: id, ends: [], hasElse: false });
        pending = [{ id, label: m[2] || '' }];
        continue;
      }
      if ((m = l.match(/^(?:elseif|else\s+if)\s*\((.*?)\)\s*then\s*(?:\((.*)\))?$/) || l.match(/^(?:elseif|else\s+if)\s*\((.*)\)()$/))) {
        const f = stack[stack.length - 1] || fail(l);
        f.ends.push(...pending);
        pending = [{ id: f.last }];
        const id = node(`{${label(m[1])}}`);
        f.last = id;
        pending = [{ id, label: m[2] || '' }];
        continue;
      }
      if ((m = l.match(/^else\b\s*(?:\((.*)\))?$/))) {
        const f = stack[stack.length - 1] || fail(l);
        f.ends.push(...pending);
        f.hasElse = true;
        pending = [{ id: f.last, label: m[1] || '' }];
        continue;
      }
      if (/^end\s?if$/.test(l)) {
        const f = stack.pop() || fail(l);
        if (!f.hasElse) f.ends.push({ id: f.last });
        pending = f.ends.concat(pending);
        continue;
      }
      fail(l);
    }
    if (stack.length) fail('if が閉じていません');
    let k = 0;
    lanes.forEach((ids, name) => {
      if (!ids.length) return;
      out.push(`subgraph L${++k}["${escLabel(name)}"]`);
      ids.forEach((id) => out.push('  ' + id));
      out.push('end');
    });
    return out.join('\n');
  }

  root.plantumlToMermaid = plantumlToMermaid;
  if (typeof module !== 'undefined') module.exports = { plantumlToMermaid };
})(typeof window !== 'undefined' ? window : globalThis);
