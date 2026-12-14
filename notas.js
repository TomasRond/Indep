(() => {
  'use strict';

  /*
   * Notas con formato. Se guardan como texto con marcas simples (nunca HTML):
   *   **negrita**   *cursiva*   __subrayado__   "- " viñeta   "☐ " / "☑ " tarea
   * Se muestran reconstruyendo nodos con textContent, así no hay inyección posible.
   */
  const MAX = 2000;
  const inline = /(\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*)/g;

  function inlineNodes(text) {
    const nodes = [];
    let last = 0;
    for (const match of text.matchAll(inline)) {
      if (match.index > last) nodes.push(document.createTextNode(text.slice(last, match.index)));
      const token = match[0];
      const [tag, size] = token.startsWith('**') ? ['strong', 2] : token.startsWith('__') ? ['u', 2] : ['em', 1];
      const node = document.createElement(tag);
      node.textContent = token.slice(size, -size);
      nodes.push(node);
      last = match.index + token.length;
    }
    if (last < text.length) nodes.push(document.createTextNode(text.slice(last)));
    return nodes;
  }

  // Convierte el texto con marcas en nodos para mostrar (tarjetas, historial, editor).
  function render(markdown) {
    const fragment = document.createDocumentFragment();
    let list = null;
    for (const line of String(markdown ?? '').split('\n')) {
      if (line.startsWith('- ')) {
        if (!list) {
          list = document.createElement('ul');
          fragment.append(list);
        }
        const item = document.createElement('li');
        item.append(...inlineNodes(line.slice(2)));
        list.append(item);
        continue;
      }
      list = null;
      const block = document.createElement('div');
      if (/^[☐☑] /.test(line)) {
        block.className = 'note-task' + (line.startsWith('☑') ? ' is-done' : '');
        const box = document.createElement('span');
        box.className = 'note-box';
        box.textContent = line[0];
        block.append(box, ...inlineNodes(line.slice(2)));
      } else if (line) {
        block.append(...inlineNodes(line));
      } else {
        block.append(document.createElement('br'));
      }
      fragment.append(block);
    }
    return fragment;
  }

  function plain(markdown) {
    return String(markdown ?? '').replace(/\*\*|__|\*/g, '').replace(/^- /gm, '• ').replace(/\n+/g, ' · ').trim();
  }

  // Del DOM editable (b/i/u/ul/div/br) al texto con marcas.
  function serialize(root) {
    function walk(node) {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent.replace(/ /g, ' ');
      if (node.nodeType !== Node.ELEMENT_NODE) return '';
      const inner = [...node.childNodes].map(walk).join('');
      const tag = node.tagName;
      if (tag === 'BR') return '\n';
      if ((tag === 'B' || tag === 'STRONG') && inner.trim()) return '**' + inner + '**';
      if ((tag === 'I' || tag === 'EM') && inner.trim()) return '*' + inner + '*';
      if (tag === 'U' && inner.trim()) return '__' + inner + '__';
      if (tag === 'UL' || tag === 'OL') return '\n' + [...node.children].map(item => '- ' + walk(item).replace(/\n+$/, '')).join('\n') + '\n';
      if (tag === 'LI') return [...node.childNodes].map(walk).join('');
      if (tag === 'DIV' || tag === 'P') return '\n' + inner;
      return inner;
    }
    return walk(root).replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '').replace(/[ \t]+\n/g, '\n');
  }

  const tools = [
    ['bold', 'Negrita', '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zm0 7h7a3.5 3.5 0 0 1 0 7H7z"/>'],
    ['italic', 'Cursiva', '<path d="M10 5h8M6 19h8M14 5l-4 14"/>'],
    ['underline', 'Subrayado', '<path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14"/>'],
    ['insertUnorderedList', 'Lista con viñetas', '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>'],
    ['task', 'Tarea para tildar', '<path d="M4 5h6v6H4zM4 15l2 2 4-4M14 8h6M14 16h6"/>']
  ];

  // Editor visual con barra de formato y un campo oculto que viaja en el formulario.
  function editor(name, value = '', label = 'Nota (opcional)') {
    const wrap = document.createElement('div');
    wrap.className = 'note-editor';
    const id = 'note-' + Math.random().toString(36).slice(2, 9);
    const title = document.createElement('span');
    title.className = 'note-label';
    title.id = id + '-label';
    title.textContent = label;
    const bar = document.createElement('div');
    bar.className = 'note-toolbar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Formato de la nota');
    const area = document.createElement('div');
    area.className = 'note-area';
    area.contentEditable = 'true';
    area.setAttribute('role', 'textbox');
    area.setAttribute('aria-multiline', 'true');
    area.setAttribute('aria-labelledby', id + '-label');
    area.setAttribute('data-placeholder', 'Escribí una nota… (podés usar negrita, listas o tareas)');
    area.append(render(value));
    const hidden = document.createElement('input');
    hidden.type = 'hidden';
    hidden.name = name;
    hidden.value = value ?? '';
    const counter = document.createElement('small');
    counter.className = 'note-counter';
    counter.setAttribute('aria-live', 'polite');

    function sync() {
      const text = area.textContent.trim() ? serialize(area) : '';
      hidden.value = text;
      area.classList.toggle('is-empty', !text);
      counter.textContent = text.length > MAX * 0.85 ? text.length + ' / ' + MAX : '';
      counter.classList.toggle('is-over', text.length > MAX);
    }

    function toggleTask() {
      const selection = window.getSelection();
      if (!selection.rangeCount || !area.contains(selection.anchorNode)) {
        area.focus();
        return;
      }
      let block = selection.anchorNode.nodeType === Node.TEXT_NODE ? selection.anchorNode.parentElement : selection.anchorNode;
      while (block && block !== area && block.parentElement !== area) block = block.parentElement;
      if (!block || block === area) {
        document.execCommand('insertText', false, '☐ ');
        return;
      }
      const first = block.firstChild;
      const text = first?.nodeType === Node.TEXT_NODE ? first : null;
      const box = block.querySelector?.('.note-box');
      if (box) {
        if (box.textContent === '☐') box.textContent = '☑';
        else box.remove();
      } else if (text && /^[☐☑] /.test(text.textContent)) {
        text.textContent = text.textContent.startsWith('☐') ? '☑' + text.textContent.slice(1) : text.textContent.slice(2);
      } else {
        block.prepend(document.createTextNode('☐ '));
      }
    }

    for (const [command, labelText, path] of tools) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'note-tool';
      button.setAttribute('aria-label', labelText);
      button.title = labelText;
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + path + '</svg>';
      button.addEventListener('mousedown', event => event.preventDefault());
      button.addEventListener('click', () => {
        area.focus();
        if (command === 'task') toggleTask();
        else {
          document.execCommand('styleWithCSS', false, false);
          document.execCommand(command);
        }
        sync();
      });
      bar.append(button);
    }
    area.addEventListener('input', sync);
    area.addEventListener('paste', event => {
      event.preventDefault();
      document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
    });
    area.addEventListener('keydown', event => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const command = { b: 'bold', i: 'italic', u: 'underline' }[event.key.toLowerCase()];
      if (!command) return;
      event.preventDefault();
      document.execCommand(command);
      sync();
    });
    wrap.append(title, bar, area, counter, hidden);
    wrap.setValue = next => {
      area.replaceChildren(render(next ?? ''));
      sync();
    };
    sync();
    return wrap;
  }

  window.indepNotes = { render, plain, editor, serialize, MAX };
})();
