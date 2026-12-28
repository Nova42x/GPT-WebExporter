// Pure, self-contained DOM helper for accessible native <dialog> modals.
// Kept free of module-scope closures so it can be serialized alongside
// archiveBootstrap into standalone offline HTML archives.
export function createAccessibleDialog(options = {}) {
  const doc = options.doc || document;
  const seq = (doc.__offlineDialogSeq = (doc.__offlineDialogSeq || 0) + 1);
  const prefix = `offline-dialog-${seq}`;

  let dialog = options.id ? doc.getElementById(options.id) : null;
  if (!dialog) {
    dialog = doc.createElement('dialog');
    if (options.id) dialog.id = options.id;
    doc.body.append(dialog);
  } else {
    dialog.replaceChildren();
  }

  if (options.dialogStyle) dialog.style.cssText = options.dialogStyle;

  const heading = doc.createElement('h2');
  const headingId = `${prefix}-title`;
  heading.id = headingId;
  heading.textContent = String(options.title || '对话框');
  heading.style.cssText = 'margin:0 0 8px;font-size:18px;line-height:1.35';
  dialog.setAttribute('aria-labelledby', headingId);
  dialog.removeAttribute('aria-label');

  const nodes = [heading];

  let descriptionEl = null;
  let descriptionId = null;
  if (options.description) {
    descriptionEl = doc.createElement('p');
    descriptionId = `${prefix}-desc`;
    descriptionEl.id = descriptionId;
    descriptionEl.textContent = String(options.description);
    descriptionEl.style.cssText = 'margin:0 0 12px;font-size:14px;line-height:1.5';
    dialog.setAttribute('aria-describedby', descriptionId);
    nodes.push(descriptionEl);
  } else {
    dialog.removeAttribute('aria-describedby');
  }

  let labelEl = null;
  let fieldEl = null;
  if (options.field) {
    const fieldId = options.field.id || `${prefix}-field`;
    labelEl = doc.createElement('label');
    labelEl.htmlFor = fieldId;
    labelEl.textContent = String(options.field.label || options.title || '内容');
    labelEl.style.cssText = 'display:block;margin:0 0 6px;font-size:14px;font-weight:600';

    fieldEl = doc.createElement('textarea');
    fieldEl.id = fieldId;
    fieldEl.value = String(options.field.value ?? '');
    if (options.field.readOnly) fieldEl.readOnly = true;
    if (options.field.style) fieldEl.style.cssText = options.field.style;
    if (descriptionId) fieldEl.setAttribute('aria-describedby', descriptionId);

    nodes.push(labelEl, fieldEl);
  }

  if (options.content) {
    const extra = Array.isArray(options.content) ? options.content : [options.content];
    for (const node of extra) {
      if (node) nodes.push(node);
    }
  }

  const closeButton = doc.createElement('button');
  closeButton.type = 'button';
  closeButton.textContent = String(options.closeLabel || '关闭');
  closeButton.style.cssText = options.closeStyle || 'margin-top:12px';
  nodes.push(closeButton);

  dialog.append(...nodes);

  const removeOnClose = options.removeOnClose !== false;
  let trigger = null;
  let closed = false;

  const onCloseCleanup = () => {
    if (closed) return;
    closed = true;
    if (removeOnClose) dialog.remove();
    if (trigger && trigger.isConnected && typeof trigger.focus === 'function') {
      trigger.focus();
    }
  };

  if (dialog.__offlineCloseHandler) {
    dialog.removeEventListener('close', dialog.__offlineCloseHandler);
  }
  dialog.__offlineCloseHandler = onCloseCleanup;
  dialog.addEventListener('close', onCloseCleanup);

  const close = () => {
    if (typeof dialog.close === 'function') {
      if (dialog.open) dialog.close();
      else onCloseCleanup();
    } else {
      dialog.removeAttribute('open');
      onCloseCleanup();
    }
  };

  closeButton.onclick = close;

  const open = () => {
    closed = false;
    const active = doc.activeElement;
    trigger = active && active !== doc.body && active !== dialog ? active : null;
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  };

  return { dialog, heading, descriptionEl, labelEl, fieldEl, closeButton, open, close };
}
