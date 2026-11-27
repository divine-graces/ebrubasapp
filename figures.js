// figures.js: pictures inside chapter notes, stored on Cloudinary.
// In a note, write [[fig 1.1]] or [[fig 1.1: Caption]]. renderMd (ui.js) makes an empty slot; mountFigures fills it.
import { h, toast, confirmDialog, icon } from './ui.js';
import * as db from './db.js';

// >>> FILL IN: Cloudinary cloud name and UNSIGNED upload preset. Never put the API secret here. <<<
const CLOUD_NAME = 'nbj0x4ij', UPLOAD_PRESET = 'YOUR_UNSIGNED_PRESET';
const MAX_SIDE = 1600; // pictures are shrunk on the phone first, which saves mobile data

const loadImg = file => new Promise((res, rej) => {
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => { URL.revokeObjectURL(url); img.naturalWidth ? res(img) : rej(new Error('That file is not a usable image.')); };
  img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That file could not be read as an image.')); };
  img.src = url;
});

async function shrink(file) {
  const img = await loadImg(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * scale)), height = Math.max(1, Math.round(img.naturalHeight * scale));
  const c = document.createElement('canvas'); c.width = width; c.height = height;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, width, height); g.drawImage(img, 0, 0, width, height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
  if (!blob) throw new Error('Could not prepare the image.');
  return blob;
}

async function upload(blob) {
  const fd = new FormData();
  fd.append('file', blob);
  fd.append('upload_preset', UPLOAD_PRESET);
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 60000);
  try {
    const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`, { method: 'POST', body: fd, signal: ctl.signal });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error?.message || `Upload failed (${res.status}).`);
    return { url: j.secure_url, publicId: j.public_id, width: j.width, height: j.height };
  } catch (e) {
    throw e.name === 'AbortError' ? new Error('The upload timed out. Check your connection and try again.') : e;
  } finally { clearTimeout(timer); }
}

const pick = () => new Promise(res => {
  const inp = h('input', { type: 'file', accept: 'image/*' });
  inp.addEventListener('change', () => res(inp.files[0] || null));
  inp.addEventListener('cancel', () => res(null));
  inp.click();
});

export async function mountFigures(root, chapter) {
  const slots = [...root.querySelectorAll('.fig-slot')];
  if (!slots.length) return;
  let have = new Map(), busy = false;
  try { have = new Map((await db.listImages(chapter.id)).map(i => [i.key, i])); }
  catch (e) { console.error(e); toast('Could not load the pictures.'); }

  const refresh = key => slots.filter(s => s.dataset.key === key).forEach(draw);

  async function choose(key) {
    if (busy) return;
    if (CLOUD_NAME.startsWith('YOUR_')) return toast('Set CLOUD_NAME and UPLOAD_PRESET in figures.js first.', 4500);
    if (!navigator.onLine) return toast('Connect to the internet to add an image.');
    const file = await pick();
    if (!file) return;
    busy = true; toast('Uploading…', 30000);
    try {
      const img = await upload(await shrink(file));
      await db.saveImage(chapter.id, chapter.courseId, key, img);
      have.set(key, { key, ...img });
      refresh(key); toast('Image saved');
    } catch (e) { console.error(e); toast(e.message || 'Could not add the image.', 4500); }
    finally { busy = false; }
  }
  async function remove(key) {
    if (!(await confirmDialog('Remove this image from the note? The [[fig]] marker stays, so you can add another.', 'Remove'))) return;
    try { await db.deleteImage(chapter.id, key); have.delete(key); refresh(key); }
    catch (e) { console.error(e); toast(e.message || 'Could not remove the image.', 4500); }
  }
  function draw(slot) {
    const key = slot.dataset.key, cap = slot.dataset.cap, pic = have.get(key);
    const name = 'Fig ' + key.slice(4) + (cap ? ': ' + cap : '');
    if (!pic) {
      slot.replaceChildren(h('button', { class: 'fig-add', onclick: () => choose(key) },
        icon('plus', 22), h('span', {}, 'Add image'), h('span', { class: 'muted small' }, name)));
      return;
    }
    slot.replaceChildren(h('figure', { class: 'fig' },
      h('img', { src: pic.url, alt: name, width: pic.width, height: pic.height, loading: 'lazy' }),
      h('figcaption', {}, name),
      h('div', { class: 'fig-actions' },
        h('button', { class: 'link', onclick: () => choose(key) }, 'Replace'),
        h('button', { class: 'link danger-text', onclick: () => remove(key) }, 'Remove'))));
  }
  slots.forEach(draw);
}
