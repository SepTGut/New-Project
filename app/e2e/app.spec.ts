import { expect, test } from '@playwright/test';

async function loginAsAdmin(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/login');
  await expect(page).toHaveURL(/\/login$/);
  await page.locator('#login-user').fill('e2eadmin');
  await page.locator('#login-pass').fill('E2eAdminPass#2026');
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page).toHaveURL('http://127.0.0.1:4173/');
  await expect(page.getByText('Admin E2E · admin')).toBeVisible();
}

test.describe.serial('E2E Alur Nyata Opname & WPL Companion PWA', () => {
  test('1. Akses anonim / ke /login, buka /panduan tanpa login -> login -> Dashboard & Panduan terpadu', async ({
    page
  }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
    await page.getByRole('link', { name: 'Buka Panduan & Video (Tanpa Login)' }).click();
    await expect(page).toHaveURL(/\/panduan$/);
    await expect(page.getByText('Pusat Panduan & Video Operasional')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Video Panduan/ })).toBeVisible();

    await page.getByRole('link', { name: 'Masuk', exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.locator('#login-user').fill('e2eadmin');
    await page.locator('#login-pass').fill('E2eAdminPass#2026');
    await page.getByRole('button', { name: 'Masuk' }).click();
    await expect(page).toHaveURL('http://127.0.0.1:4173/');
    await expect(page.getByText('Admin E2E · admin')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Admin', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Panduan', exact: true }).first().click();
    await expect(page).toHaveURL(/\/panduan$/);
    await expect(page.getByRole('link', { name: 'Admin', exact: true })).toBeVisible();
  });

  test('2. Stock Opname memuat katalog, netral dari XSS, dan menyimpan mutasi +5', async ({
    page
  }) => {
    await loginAsAdmin(page);
    await page.getByRole('link', { name: 'Stock Opname', exact: true }).click();
    await expect(page).toHaveURL(/\/opname$/);

    // Pastikan nama barang bermuatan payload XSS tampil sebagai teks biasa & tidak mengeksekusi script
    await expect(page.getByText('MCB 16A <img src=x onerror=window.__xss=1>')).toBeVisible();
    const xssTriggered = await page.evaluate(() => (window as { __xss?: unknown }).__xss);
    expect(xssTriggered).toBeUndefined();

    // Mutasi +5 pada item 10002 (Kabel NYM 3x2.5mm, stok awal 25 -> 30)
    const kabelCard = page.locator('article.card', { hasText: 'Kabel NYM 3x2.5mm' });
    await expect(kabelCard).toContainText('25 meter');
    await kabelCard.getByRole('button', { name: 'Hitung / Mutasi' }).click();

    await page.locator('#qty-amount').fill('5');
    await page.locator('#move-note').fill('Restock uji E2E');
    await page.getByRole('button', { name: 'Simpan Mutasi' }).click();

    await expect(page.getByText('Stok [10002] diperbarui menjadi 30 meter.')).toBeVisible();
    await expect(kabelCard).toContainText('30 meter');
  });

  test('3. Form WPL menghitung volume otomatis 3/4 -> 75% dan mengirim laporan', async ({
    page
  }) => {
    await loginAsAdmin(page);
    await page.goto('/wpl/lapor');
    await expect(page.locator('#wpl-lokasi')).toBeVisible();
    await expect(page.locator('#wpl-lokasi option[value="GSG-ELE-001"]')).toHaveCount(1);

    await page.locator('#wpl-lokasi').selectOption('GSG-ELE-001');
    await page.locator('#wpl-vol-done').fill('3');

    await expect(page.getByText('75% (3/4)')).toBeVisible();
    await expect(page.locator('#wpl-progres')).toHaveValue('75');

    await page.getByRole('button', { name: 'Simpan Laporan WPL' }).click();
    await expect(
      page.getByText('Laporan #LPR-001 (PKR-001) tersimpan ke WaBot Sheet!')
    ).toBeVisible();
  });

  test('4. Mode Offline menyimpan mutasi ke IndexedDB Outbox dan menyinkronkannya saat Online', async ({
    page
  }) => {
    await loginAsAdmin(page);
    await page.getByRole('link', { name: 'Stock Opname', exact: true }).click();
    await expect(page.locator('article.card', { hasText: 'Kabel NYM 3x2.5mm' })).toContainText(
      '30 meter'
    );

    // Putuskan jaringan browser -> status banner berubah ke Offline
    await page.context().setOffline(true);
    await expect(page.locator('.top-banner').getByText('Offline')).toBeVisible();

    const kabelCard = page.locator('article.card', { hasText: 'Kabel NYM 3x2.5mm' });
    await kabelCard.getByRole('button', { name: 'Hitung / Mutasi' }).click();
    await page.locator('#qty-amount').fill('2');
    await page.getByRole('button', { name: 'Simpan Mutasi' }).click();

    await expect(page.getByText(/Tersimpan di Antrean Offline/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Antrean (1)' })).toBeVisible();

    // Pindah ke halaman Outbox secara lokal saat masih offline
    await page.getByRole('link', { name: 'Antrean (1)' }).click();
    await expect(page).toHaveURL(/\/outbox$/);
    await expect(page.getByText('opname.apply')).toBeVisible();
    await expect(page.getByText('1 item dalam antrean.')).toBeVisible();

    // Kembalikan jaringan Online dan pastikan antrean tuntas ke 0
    await page.context().setOffline(false);
    await expect(page.locator('.top-banner').getByText('Online')).toBeVisible();

    const syncButton = page.getByRole('button', { name: 'Kirim Sekarang' });
    if (await syncButton.isEnabled().catch(() => false)) {
      await syncButton.click();
    }

    await expect(page.getByText('Tidak ada transaksi tertunda di perangkat ini.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Outbox (0)' })).toBeVisible();

    // Cek kembali stok item 10002 sudah naik dari 30 -> 32
    await page.getByRole('link', { name: 'Stock Opname', exact: true }).click();
    await page.getByRole('button', { name: 'Muat Ulang' }).click();
    await expect(page.locator('article.card', { hasText: 'Kabel NYM 3x2.5mm' })).toContainText(
      '32 meter'
    );
  });

  test('5. Admin memeriksa status WAHA WORKING, menampilkan QR, dan menambah binding operator', async ({
    page
  }) => {
    await loginAsAdmin(page);
    await page.getByRole('link', { name: 'Admin', exact: true }).click();
    await expect(page).toHaveURL(/\/admin$/);

    await expect(page.getByText('WORKING')).toBeVisible();
    await page.getByRole('button', { name: 'Tampilkan QR Pairing' }).click();
    const qrImg = page.locator('img[alt="QR Pairing WhatsApp"]');
    await expect(qrImg).toBeVisible();
    await expect(qrImg).toHaveAttribute('src', /^data:image\/png;base64,/);

    await page.getByPlaceholder('6281234567890').fill('6285299887766');
    await page.getByPlaceholder('Nama Operator Resmi').fill('Teknisi Lapangan E2E');
    await page.getByRole('button', { name: 'Simpan Binding' }).click();

    await expect(page.getByRole('cell', { name: '6285299887766' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Teknisi Lapangan E2E' })).toBeVisible();
  });

  test('6. Modal Tentang menampilkan kredit pembuat PKL resmi', async ({ page }) => {
    await loginAsAdmin(page);
    await page.getByRole('button', { name: 'Tentang' }).click();

    const dialog = page.getByRole('dialog', { name: 'Tentang Aplikasi' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Setyo Guntur Samudro');
    await expect(dialog).toContainText('SMK Negeri 1 Madiun');
    await expect(dialog).toContainText('T.I.T.L');
    await expect(dialog).toContainText('2026');

    await dialog.getByRole('button', { name: 'Tutup' }).click();
    await expect(dialog).toBeHidden();
  });

  test('7. Cetak Kartu Material 4/A4 merender SVG Code128 lokal, padding 4 slot, dan aman XSS', async ({
    page
  }) => {
    await loginAsAdmin(page);
    await page.getByRole('link', { name: 'Stock Opname', exact: true }).click();
    await expect(page).toHaveURL(/\/opname$/);

    await page.getByRole('link', { name: 'Cetak Kartu A4' }).click();
    await expect(page).toHaveURL(/\/opname\/print$/);

    await expect(page.locator('section.tcard-a4-sheet')).toHaveCount(1);
    await expect(page.locator('article.tcard-card')).toHaveCount(4);
    await expect(page.locator('article.tcard-blank')).toHaveCount(2);

    const rectCount = await page.locator('svg.tcard-barcode-svg rect').count();
    expect(rectCount).toBeGreaterThan(20);

    await expect(page.getByText('MCB 16A <img src=x onerror=window.__xss=1>')).toBeVisible();
    const xssTriggered = await page.evaluate(() => (window as { __xss?: unknown }).__xss);
    expect(xssTriggered).toBeUndefined();

    await page.locator('#print-range-input').fill('1');
    await expect(page.locator('article.tcard-blank')).toHaveCount(3);
  });

  test('8. Admin impor CSV pengadaan & pencarian FAQ SOP + Pengadaan di /faq', async ({
    page
  }) => {
    await loginAsAdmin(page);
    await page.getByRole('link', { name: 'Admin', exact: true }).click();
    await expect(page).toHaveURL(/\/admin$/);

    const sampleCsv = [
      'Kode Material,Bangunan,Description,SPECTECH/ MATERIAL,QTY/ SET BOM,UNIT,Status PO,Status Kedatangan,Deviasi',
      'EL-4WD,Asrama PA/PI,4 way Dos,4 way Dos PVC 20mm,150,Pcs,BELUM PO,BELUM DATANG,-150'
    ].join('\n');

    await page.locator('#admin-faq-csv').setInputFiles({
      name: 'faq-pengadaan.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(sampleCsv, 'utf8')
    });

    await expect(page.getByText(/CSV siap diimpor: 1 baris material/)).toBeVisible();
    await page.getByRole('button', { name: /Impor Data Pengadaan \(1\)/ }).click();
    await expect(page.getByText(/Berhasil mengimpor 1 item pengadaan material/)).toBeVisible();

    await page.getByRole('link', { name: 'FAQ', exact: true }).click();
    await expect(page).toHaveURL(/\/faq$/);

    await page.locator('#faq-search-input').fill('lapor');
    await page.getByRole('button', { name: 'Cari' }).click();
    await expect(page.getByText(/!lapor/).first()).toBeVisible();

    await page.locator('#faq-search-input').fill('4 way dos');
    await page.getByRole('button', { name: 'Cari' }).click();
    await expect(page.getByRole('cell', { name: 'Asrama PA/PI' })).toBeVisible();
    await expect(page.getByRole('cell', { name: /4 way Dos/ })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'BELUM PO' })).toBeVisible();
  });
});
