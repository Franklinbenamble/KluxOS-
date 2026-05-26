// klux-rich-insert.js — shared "save caret, restore caret, insert" helper.
//
// Why this exists: every rich composer in KluxOS (Klux Messenger DM,
// Tuning broadcast, FoxEmail compose, bio editor) embeds a contenteditable.
// When the user clicks an emoji button or a Giphy result, focus moves to
// the picker / modal — and the contenteditable's caret position is lost.
// execCommand('insertText'|'insertHTML') then runs against a stale caret
// and the emoji / GIF lands at the end of the editor (or worse, inside the
// wrong styled span), producing the "structure are chaos" the user saw.
//
// Fix: track the editor's last Range as it loses focus (`selectionchange`
// captured while the editor was active) and restore that Range before
// inserting. Insertion uses the modern Range API — execCommand is kept only
// as a last-resort fallback.
//
//   KluxRichInsert.attach(editor)        // call once per editor on init
//   KluxRichInsert.insertText(editor, s) // insert plain text at saved caret
//   KluxRichInsert.insertHTML(editor, h) // insert HTML at saved caret
//
// All three are safe to call before attach() — they'll fall back to caret-
// at-end behavior, which is what the old code did anyway.

(function () {
  if (window.KluxRichInsert) return;

  // Map: editor element → last-known Range inside that editor
  const lastRanges = new WeakMap();
  const attached  = new WeakSet();

  function saveRange(editor) {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const r = sel.getRangeAt(0);
    // Only save the range if it's actually inside this editor — clicking
    // on the emoji panel itself triggers selectionchange too.
    if (editor.contains(r.commonAncestorContainer) || r.commonAncestorContainer === editor) {
      lastRanges.set(editor, r.cloneRange());
    }
  }

  function attach(editor) {
    if (!editor || attached.has(editor)) return;
    attached.add(editor);
    const onSelChange = () => {
      // Only save while the editor still owns focus, otherwise the picker's
      // own input would overwrite the editor's saved range.
      if (document.activeElement === editor || editor.contains(document.activeElement)) {
        saveRange(editor);
      }
    };
    document.addEventListener('selectionchange', onSelChange);
    // Also save right before the editor loses focus — selectionchange fires
    // AFTER blur in some browsers, so this guarantees we catch the final
    // caret position regardless of event ordering.
    editor.addEventListener('blur', () => saveRange(editor), true);
  }

  function restoreRange(editor) {
    editor.focus();
    const sel = window.getSelection();
    if (!sel) return null;
    let r = lastRanges.get(editor);
    if (!r) {
      // No saved range — fall back to caret at the END of the editor so we
      // at least don't blow away existing content.
      r = document.createRange();
      r.selectNodeContents(editor);
      r.collapse(false);
    }
    sel.removeAllRanges();
    sel.addRange(r);
    return r;
  }

  function insertNodeAtRange(editor, node) {
    const r = restoreRange(editor);
    if (!r) return false;
    r.deleteContents();
    r.insertNode(node);
    // Move caret to just after the inserted node so the next insert
    // appends rather than overwrites.
    const after = document.createRange();
    after.setStartAfter(node);
    after.collapse(true);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(after);
    // Cache the new caret as the saved range for the next call.
    lastRanges.set(editor, after.cloneRange());
    // Notify input listeners (composers may key autosave / send-button
    // enablement off this).
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }

  function insertText(editor, text) {
    if (!editor || !text) return;
    if (!attached.has(editor)) attach(editor);
    try {
      const node = document.createTextNode(text);
      if (insertNodeAtRange(editor, node)) return;
    } catch (e) {}
    // Last-resort fallback so the user never loses their input.
    try {
      editor.focus();
      document.execCommand('insertText', false, text);
    } catch (e) {
      editor.innerHTML += String(text).replace(/[&<>]/g,
        c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    }
  }

  function insertHTML(editor, html) {
    if (!editor || !html) return;
    if (!attached.has(editor)) attach(editor);
    try {
      // Parse the HTML into a fragment so we keep structure (img tags,
      // styled spans, etc.) intact.
      const tpl = document.createElement('template');
      tpl.innerHTML = html;
      const frag = tpl.content;
      if (!frag.firstChild) return;
      // Insert as a single fragment and move caret past the last child.
      const lastChild = frag.lastChild;
      const r = restoreRange(editor);
      if (!r) return;
      r.deleteContents();
      r.insertNode(frag);
      const after = document.createRange();
      after.setStartAfter(lastChild);
      after.collapse(true);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(after);
      lastRanges.set(editor, after.cloneRange());
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (e) {
      try {
        editor.focus();
        document.execCommand('insertHTML', false, html);
      } catch (e2) {
        editor.innerHTML += html;
      }
    }
  }

  // Auto-attach to every contenteditable already in the DOM, and to any
  // added later. Saves callers from having to remember to call attach().
  function autoAttachAll(root) {
    (root || document).querySelectorAll('[contenteditable="true"], [contenteditable=""]').forEach(attach);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => autoAttachAll());
  } else {
    autoAttachAll();
  }
  // Watch for new contenteditables added after page load (modal composers
  // that lazy-render their editor only when opened).
  try {
    const obs = new MutationObserver(muts => {
      for (const m of muts) {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.matches && n.matches('[contenteditable="true"], [contenteditable=""]')) attach(n);
          if (n.querySelectorAll) autoAttachAll(n);
        }
      }
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}

  window.KluxRichInsert = { attach, insertText, insertHTML };
})();
