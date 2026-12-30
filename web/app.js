import { presets } from './protect.js';

const $ = id => document.getElementById(id);
const file = $('file'), before = $('before'), after = $('after');
let revision = 0, worker, downloadUrl;
const mode = () => document.querySelector('input[name=mode]:checked').value;
function hint() {
  $('hint').textContent = 'Up to ' + presets[mode()].limit + ' levels out of 255 per color channel. Larger changes can be more visible.';
}
document.querySelectorAll('[name=mode]').forEach(control => control.onchange = hint);
hint();

for (const dialog of document.querySelectorAll('dialog')) {
  const button = document.createElement('button');
  button.setAttribute('aria-label', 'Close');
  button.innerHTML = '<svg><use href="#close"/></svg>';
  button.onclick = () => dialog.close();
  dialog.prepend(button);
  dialog.onclick = event => {
    if (event.target === dialog && !dialog.matches(':hover')) dialog.close();
  };
}
document.querySelectorAll('[data-dialog]').forEach(button => {
  button.onclick = () => $(button.dataset.dialog).showModal();
});

function message(text = '') {
  $('error').hidden = !text;
  $('error').textContent = text;
  if (text) $('error').scrollIntoView({ block: 'nearest' });
}

function compare(processed) {
  before.hidden = processed;
  after.hidden = !processed;
  $('original').setAttribute('aria-pressed', String(!processed));
  $('result').setAttribute('aria-pressed', String(processed));
}

function show(view) {
  message();
  $('home').hidden = view !== 'home';
  $('editor').hidden = view === 'home';
  for (const name of ['options', 'working', 'ready']) $(name).hidden = view !== name;
  $('switch').hidden = view !== 'ready';
  compare(view === 'ready');
  if (view !== 'home') {
    $('status').textContent = { options: 'Protect your photo', working: 'Processing locally…', ready: 'Your copy is ready' }[view];
    $('status').focus({ preventScroll: true });
  }
}

function release(canvas) {
  canvas.width = canvas.height = 0;
}
function stop() {
  revision++;
  worker?.terminate();
  worker = null;
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = null;
  $('download').disabled = false;
  release(after);
}
function reset() {
  stop();
  release(before);
  file.value = '';
  show('home');
}
window.addEventListener('pagehide', reset);
$('clear').onclick = () => {
  reset();
  $('choose').focus({ preventScroll: true });
  window.scrollTo(0, 0);
};
$('cancel').onclick = $('again').onclick = () => {
  stop();
  show('options');
};
$('original').onclick = () => compare(false);
$('result').onclick = () => compare(true);

async function select(source) {
  message();
  const token = ++revision;
  const sample = source === $('sample');
  if (!sample) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(source.type))
      return message('Choose a JPG, PNG or WebP image.');
    if (source.size > 20000000) return message('Choose a photo under 20 MB.');
    // Reject mislabeled SVGs and other containers before decoding.
    const bytes = new Uint8Array(await source.slice(0, 12).arrayBuffer());
    if (token !== revision) return;
    const signature = String.fromCharCode(...bytes);
    if (!(signature.startsWith('\xff\xd8\xff') || signature.startsWith('\x89PNG\r\n\x1a\n') ||
      (signature.startsWith('RIFF') && signature.endsWith('WEBP'))))
      return message('This file is not a readable JPG, PNG or WebP photo.');
  }
  let bitmap;
  try {
    if (sample) await source.decode();
    bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' });
    if (token !== revision) return;
    const { width, height } = bitmap;
    if (width * height > 16000000 || width > 8192 || height > 8192)
      return message('Choose a photo up to 16 megapixels and 8,192 pixels per side.');
    before.width = width;
    before.height = height;
    before.getContext('2d', { willReadFrequently: true }).drawImage(bitmap, 0, 0);
    $('dimensions').textContent = width + ' × ' + height + ' px  ·  PNG output';
    show('options');
    window.scrollTo(0, 0);
  } catch {
    if (token === revision) {
      reset();
      message('Could not read this photo. Try a different JPG, PNG or WebP.');
    }
  } finally {
    bitmap?.close();
  }
}
$('try').onclick = () => select($('sample'));
$('drop').onclick = () => file.click();
file.onchange = () => {
  const chosen = file.files[0];
  file.value = '';
  if (chosen) select(chosen);
};
window.ondragover = event => {
  event.preventDefault();
  if (!$('home').hidden) document.body.classList.add('drag');
};
window.ondragleave = event => {
  if (!event.relatedTarget) document.body.classList.remove('drag');
};
window.ondrop = event => {
  event.preventDefault();
  document.body.classList.remove('drag');
  if ($('home').hidden || document.querySelector('dialog[open]')) return;
  const files = event.dataTransfer.files;
  if (files.length !== 1) return message('Drop one photo at a time.');
  select(files[0]);
};

$('generate').onclick = () => {
  stop();
  const token = revision;
  const { width, height } = before;
  show('working');
  const progress = document.querySelector('progress');
  progress.removeAttribute('value');
  $('percent').textContent = 'Loading the local encoder…';
  function fail(reason) {
    if (token !== revision) return;
    stop();
    show('options');
    message(reason);
  }
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onerror = () => fail('Local processing stopped. Try again with a smaller photo.');
    worker.onmessage = ({ data: result }) => {
      if (token !== revision) return;
      if (result.error) return fail(result.error);
      if (result.step) {
        progress.value = Math.floor(98 * result.step / result.total);
        $('percent').textContent = progress.value + '% · Adjusting pixels on your device';
        return;
      }
      worker.terminate();
      worker = null;
      $('percent').textContent = 'Preparing your PNG…';
      try {
        after.width = width;
        after.height = height;
        after.getContext('2d').putImageData(new ImageData(result.data, width, height), 0, 0);
        show('ready');
      } catch {
        fail('Could not prepare your copy. Please try a smaller photo.');
      }
    };
    const { data } = before.getContext('2d').getImageData(0, 0, width, height);
    worker.postMessage({ data, width, height, mode: mode() }, [data.buffer]);
  } catch {
    fail('Your browser could not start the local processor. Try a smaller image or a current browser.');
  }
};
$('download').onclick = () => {
  const token = revision;
  $('download').disabled = true;
  after.toBlob(blob => {
    if (token !== revision) return;
    $('download').disabled = false;
    if (!blob) return message('Could not encode the PNG. Try a smaller photo.');
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = 'veilframe-protected.png';
    link.href = downloadUrl;
    link.click();
  }, 'image/png');
};
