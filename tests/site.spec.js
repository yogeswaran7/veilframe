import { test, expect } from '@playwright/test';

test('select, generate, compare, download and clear with no upload or app storage', async ({ page, context }) => {
  const requests = [], errors = [];
  context.on('request', req => {
    if (!req.url().startsWith('blob:')) requests.push([req.method(), req.url(), req.postData()]);
  });
  page.on('pageerror', err => errors.push(err.message));
  await page.goto('/');
  const image = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 79; c.height = 62;
    c.getContext('2d').drawImage(document.querySelector('#sample'), 0, 0, 79, 62);
    return c.toDataURL().split(',')[1];
  });
  await page.locator('#file').setInputFiles({
    name: 'sensitive-test-name.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64')
  });
  await expect(page.locator('#dimensions')).toContainText('79 × 62');
  await page.click('#generate');
  await page.click('#original');
  await expect(page.locator('#before')).toBeVisible();
  await page.click('#result');
  await expect(page.locator('#after')).toBeVisible();
  const pending = page.waitForEvent('download');
  await page.click('#download');
  const download = await pending;
  expect(download.suggestedFilename()).toBe('veilframe-protected.png');
  const stream = await download.createReadStream();
  const png = [];
  for await (const chunk of stream) png.push(chunk);
  const stats = await page.evaluate(async encoded => {
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const { width, height } = bitmap;
    const tmp = document.createElement('canvas');
    tmp.width = width; tmp.height = height;
    tmp.getContext('2d').drawImage(bitmap, 0, 0);
    const pixels = canvas => canvas.getContext('2d').getImageData(0, 0, width, height).data;
    const before = pixels(document.querySelector('#before'));
    const maxChange = pixels(tmp).reduce((max, v, i) => Math.max(max, Math.abs(v - before[i])), 0);
    return { width, height, maxChange };
  }, Buffer.concat(png).toString('base64'));
  expect(stats.width).toBe(79);
  expect(stats.height).toBe(62);
  expect(stats.maxChange).toBeGreaterThan(0);
  expect(stats.maxChange).toBeLessThanOrEqual(7);
  await page.click('#again');
  await expect(page.locator('#after')).toHaveJSProperty('width', 0);
  await page.click('#clear');
  await expect(page.locator('#before')).toHaveJSProperty('width', 0);
  await expect(page.locator('#file')).toHaveValue('');
  const saved = await page.evaluate(async () => [localStorage.length, sessionStorage.length,
    (await indexedDB.databases()).length, (await caches.keys()).length, document.cookie]);
  expect(saved).toEqual([0, 0, 0, 0, '']);
  for (const [method, url, body] of requests) {
    expect(method).toBe('GET');
    expect(body).toBeNull();
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:4173\/(app\.js|worker\.js|protect\.js|encoder\.js|style\.css|sample\.png|mark\.svg|kernel\.wasm|taesd_encoder\.safetensors)?$/);
  }
  expect(errors).toEqual([]);
});

test('mobile layout, invalid input, sample and cancellation', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await page.getByText('How it works').first().click();
  await expect(page.locator('#how')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('#file').setInputFiles({
    name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('not a photo')
  });
  await expect(page.locator('#error')).toBeVisible();
  await page.click('#try');
  await page.click('#generate');
  await page.click('#cancel');
  await expect(page.locator('#generate')).toBeVisible();
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(360);
  await page.click('#clear');
  await expect(page.locator('#choose')).toBeVisible();
});

test('static server refuses upload requests', async ({ request }) => {
  expect((await request.post('/')).status()).toBe(405);
});

for (const type of ['image/jpeg', 'image/webp']) {
  test('drop and process a ' + type + ' image', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(async type => {
      const canvas = document.createElement('canvas');
      canvas.width = 40; canvas.height = 46;
      canvas.getContext('2d').drawImage(document.querySelector('#sample'), 0, 0, 40, 46);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, type));
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([blob], 'image.' + type.split('/')[1], { type }));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer }));
    }, type);
    await expect(page.locator('#dimensions')).toContainText('40 × 46');
    await page.click('#generate');
    await expect(page.locator('#download')).toBeVisible({ timeout: 30000 });
    await page.reload();
    await expect(page.locator('#choose')).toBeVisible();
    await expect(page.locator('#file')).toHaveValue('');
  });
}
