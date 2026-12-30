import { protect } from './protect.js';

async function asset(file) {
  const response = await fetch(file, { credentials: 'omit', cache: 'no-store', redirect: 'error' });
  if (!response.ok) throw Error('Model unavailable');
  return response.arrayBuffer();
}

self.onmessage = async ({ data: image }) => {
  try {
    const [kernel, model] = await Promise.all([asset('kernel.wasm'), asset('taesd_encoder.safetensors')]);
    const result = await protect(image, kernel, model, (step, total) => self.postMessage({ step, total }));
    self.postMessage({ data: result.data }, [result.data.buffer]);
  } catch (err) {
    self.postMessage({ error: err.message === 'No improvement'
      ? 'The encoder could not improve this photo. Try another strength or a different photo.'
      : 'Could not run the local model. Check the site connection and try a current browser with WebAssembly SIMD.' });
  }
};
