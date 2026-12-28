import {
  APP_ROLES,
  BotOperatorBinding,
  OpnameItem,
  WplMasterPoint,
  WplWorkItem
} from '@app/shared';
import { BotPendingTelegramUser, BotPhoneBindingItem, BotTelegramBindingItem } from '../apiClient.js';
import { InlineButton } from '../transport/interface.js';

function truncateLabel(text: string, maxLen = 48): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

export function joinMiniAppUrl(
  baseUrl: string | null | undefined,
  routePath = '/'
): string | null {
  const trimmed = baseUrl?.trim().replace(/\/+$/, '') ?? '';
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const suffix =
      routePath === '/' ? '' : routePath.startsWith('/') ? routePath : `/${routePath}`;
    return `${trimmed}${suffix}`;
  } catch {
    return null;
  }
}

function chunkButtons(buttons: InlineButton[], columns = 2): InlineButton[][] {
  const rows: InlineButton[][] = [];
  for (let i = 0; i < buttons.length; i += columns) {
    rows.push(buttons.slice(i, i + columns));
  }
  return rows;
}

export function buildCancelKeyboard(): InlineButton[][] {
  return [
    [
      { text: '❌ Batal', data: '/batal' },
      { text: '🏠 Menu Utama', data: '/menu' }
    ]
  ];
}

export function buildDoneKeyboard(context: 'opname' | 'wpl' | 'general'): InlineButton[][] {
  if (context === 'opname') {
    return [
      [
        { text: '📦 Opname Lagi', data: '/opname' },
        { text: '🔎 Cari Barang', data: '/cari' }
      ],
      [
        { text: '📋 Menu Opname', data: 'menu:stock' },
        { text: '🏠 Menu Utama', data: '/menu' }
      ]
    ];
  }
  if (context === 'wpl') {
    return [
      [
        { text: '🏗️ Lapor Lagi', data: '/lapor' },
        { text: '🔄 Lanjut WI', data: '/lanjut' }
      ],
      [
        { text: '📊 Rekap Gedung', data: '/rekap' },
        { text: '📋 Menu WPL', data: 'menu:wpl' }
      ],
      [{ text: '🏠 Menu Utama', data: '/menu' }]
    ];
  }
  return [[{ text: '🏠 Menu Utama', data: '/menu' }]];
}

export function buildConfirmKeyboard(confirmLabel = '✅ Ya, Simpan'): InlineButton[][] {
  return [
    [
      { text: confirmLabel, data: 'YA' },
      { text: '❌ Batal', data: '/batal' }
    ]
  ];
}

export function buildSkipOrCancelKeyboard(skipLabel: string, skipData = '-'): InlineButton[][] {
  return [[{ text: skipLabel, data: skipData }], [{ text: '❌ Batal', data: '/batal' }]];
}

export function buildMainMenuKeyboard(
  binding: BotOperatorBinding,
  miniAppUrl?: string | null
): InlineButton[][] {
  const rows: InlineButton[][] = [];

  const hubRow: InlineButton[] = [];
  if (binding.allowOpname) {
    hubRow.push({ text: '📦 Menu Stock Opname', data: 'menu:stock' });
  }
  if (binding.allowWpl) {
    hubRow.push({ text: '🏗️ Menu Progres WPL', data: 'menu:wpl' });
  }
  if (hubRow.length > 0) {
    rows.push(hubRow);
  }

  const quickRow: InlineButton[] = [];
  if (binding.allowOpname) {
    quickRow.push({ text: '⚡ Opname Cepat', data: '/opname' });
  }
  if (binding.allowWpl) {
    quickRow.push({ text: '🏗️ Lapor Cepat', data: '/lapor' });
  }
  if (quickRow.length > 0) {
    rows.push(quickRow);
  }

  rows.push([
    { text: '💡 FAQ & Pengadaan', data: 'menu:faq' },
    { text: '🩺 Status', data: '/status' }
  ]);

  if (binding.role === 'admin') {
    rows.push([
      { text: '⚙️ Panel Admin', data: 'menu:admin' },
      { text: '⏳ Pending Approval', data: 'admin:pending' }
    ]);
  }

  const appHome = joinMiniAppUrl(miniAppUrl, '/');
  if (appHome) {
    const appRow: InlineButton[] = [{ text: '📱 Buka Mini App', webAppUrl: appHome }];
    if (binding.role === 'admin') {
      const adminWeb = joinMiniAppUrl(miniAppUrl, '/admin');
      if (adminWeb) {
        appRow.push({ text: '🛠️ Admin Web', webAppUrl: adminWeb });
      }
    }
    rows.push(appRow);
  }

  rows.push([{ text: '❓ Panduan', data: '/help' }]);

  return rows;
}

export function buildMiniAppLauncherKeyboard(
  binding: BotOperatorBinding,
  miniAppUrl: string
): InlineButton[][] {
  const rows: InlineButton[][] = [];
  const home = joinMiniAppUrl(miniAppUrl, '/');
  const faq = joinMiniAppUrl(miniAppUrl, '/faq');
  if (home && faq) {
    rows.push([
      { text: '🏠 Dashboard Web', webAppUrl: home },
      { text: '💡 FAQ & Pengadaan', webAppUrl: faq }
    ]);
  }

  if (binding.allowOpname) {
    const opn = joinMiniAppUrl(miniAppUrl, '/opname');
    const prt = joinMiniAppUrl(miniAppUrl, '/opname/print');
    if (opn && prt) {
      rows.push([
        { text: '📦 Stock & Scanner', webAppUrl: opn },
        { text: '🖨️ Kartu A4', webAppUrl: prt }
      ]);
    }
  }

  if (binding.allowWpl) {
    const lapor = joinMiniAppUrl(miniAppUrl, '/wpl/lapor');
    const rekap = joinMiniAppUrl(miniAppUrl, '/wpl/rekap');
    if (lapor && rekap) {
      rows.push([
        { text: '🏗️ Lapor WPL', webAppUrl: lapor },
        { text: '📊 Rekap Gedung', webAppUrl: rekap }
      ]);
    }
  }

  if (binding.role === 'admin') {
    const adm = joinMiniAppUrl(miniAppUrl, '/admin');
    if (adm) {
      rows.push([{ text: '🛠️ Panel Admin Web', webAppUrl: adm }]);
    }
  }

  rows.push([{ text: '🏠 Menu Utama Bot', data: '/menu' }]);
  return rows;
}

export function buildStockSubMenuKeyboard(
  binding: BotOperatorBinding,
  miniAppUrl?: string | null
): InlineButton[][] {
  const canAdd = binding.role === 'admin' || binding.role === 'gudang';
  const rows: InlineButton[][] = [
    [
      { text: '📦 Mulai Opname', data: '/opname' },
      { text: '🔎 Cari Barang', data: '/cari' }
    ]
  ];

  const secondRow: InlineButton[] = [{ text: '📷 Scan Barcode/Foto', data: 'stock:scan' }];
  if (canAdd) {
    secondRow.unshift({ text: '➕ Tambah Item', data: '/tambah' });
  }
  rows.push(secondRow);

  rows.push([
    { text: '📉 Stok Menipis', data: 'stock:low' },
    { text: '⚠️ Barang Rusak', data: 'stock:bad' }
  ]);

  const opnameWeb = joinMiniAppUrl(miniAppUrl, '/opname');
  const printWeb = joinMiniAppUrl(miniAppUrl, '/opname/print');
  if (opnameWeb && printWeb) {
    rows.push([
      { text: '📱 Scanner & Opname Web', webAppUrl: opnameWeb },
      { text: '🖨️ Kartu A4', webAppUrl: printWeb }
    ]);
  }

  rows.push([
    { text: '📜 Mutasi Terakhir', data: 'stock:logs' },
    { text: '🏠 Menu Utama', data: '/menu' }
  ]);

  return rows;
}

export function buildStockAlertItemsKeyboard(
  items: OpnameItem[],
  refreshData: 'stock:low' | 'stock:bad'
): InlineButton[][] {
  const rows: InlineButton[][] = [];
  for (const item of items.slice(0, 8)) {
    const cmd = `/opname ${item.id}`;
    if (Buffer.byteLength(cmd, 'utf8') <= 60) {
      rows.push([
        {
          text: truncateLabel(`⚡ [${item.id}] ${item.spesification} (${item.qty} ${item.uom})`),
          data: cmd
        }
      ]);
    }
  }
  rows.push([
    { text: '🔄 Refresh', data: refreshData },
    { text: '⬅️ Menu Opname', data: 'menu:stock' }
  ]);
  rows.push([{ text: '🏠 Menu Utama', data: '/menu' }]);
  return rows;
}

export function buildStockLogsKeyboard(): InlineButton[][] {
  return [
    [
      { text: '🔄 Refresh', data: 'stock:logs' },
      { text: '⬅️ Menu Opname', data: 'menu:stock' }
    ],
    [{ text: '🏠 Menu Utama', data: '/menu' }]
  ];
}

export function buildWplSubMenuKeyboard(miniAppUrl?: string | null): InlineButton[][] {
  const rows: InlineButton[][] = [
    [
      { text: '🏗️ Lapor Progres Baru', data: '/lapor' },
      { text: '🔄 Lanjut WI Terbuka', data: '/lanjut' }
    ],
    [
      { text: '📊 Rekap Semua Gedung', data: '/rekap' },
      { text: '🏢 Rekap Per Gedung', data: 'wpl:rekap_pick' }
    ],
    [
      { text: '📋 Daftar Semua WI', data: 'wpl:jobs_all' },
      { text: '🕒 Laporan Terbaru', data: 'wpl:recent' }
    ]
  ];
  const laporWeb = joinMiniAppUrl(miniAppUrl, '/wpl/lapor');
  const rekapWeb = joinMiniAppUrl(miniAppUrl, '/wpl/rekap');
  if (laporWeb && rekapWeb) {
    rows.push([
      { text: '📱 Form Lapor Web', webAppUrl: laporWeb },
      { text: '📊 Rekap Web', webAppUrl: rekapWeb }
    ]);
  }
  rows.push([{ text: '🏠 Menu Utama', data: '/menu' }]);
  return rows;
}

export function buildWplRekapBuildingsKeyboard(buildings: string[]): InlineButton[][] {
  const btns: InlineButton[] = [];
  for (const building of buildings) {
    if (btns.length >= 14) break;
    const cmd = `/rekap ${building}`;
    if (Buffer.byteLength(cmd, 'utf8') <= 60) {
      btns.push({ text: truncateLabel(`🏢 ${building}`, 28), data: cmd });
    }
  }
  return [
    ...chunkButtons(btns, 2),
    [
      { text: '📊 Semua Gedung', data: '/rekap' },
      { text: '⬅️ Menu WPL', data: 'menu:wpl' }
    ],
    [{ text: '🏠 Menu Utama', data: '/menu' }]
  ];
}

export function buildWplListNavKeyboard(primaryAction: { text: string; data: string }): InlineButton[][] {
  return [
    [primaryAction, { text: '⬅️ Menu WPL', data: 'menu:wpl' }],
    [{ text: '🏠 Menu Utama', data: '/menu' }]
  ];
}

export function buildFaqPromptKeyboard(miniAppUrl?: string | null): InlineButton[][] {
  return buildFaqSubMenuKeyboard(miniAppUrl);
}

export function buildFaqSubMenuKeyboard(miniAppUrl?: string | null): InlineButton[][] {
  const rows: InlineButton[][] = [
    [
      { text: '📘 Cara Lapor WPL', data: '/faq lapor' },
      { text: '📦 Cara Opname', data: '/faq opname' }
    ],
    [
      { text: '🔐 Izin & Akses Bot', data: '/faq akses' },
      { text: '🚚 Status Pengadaan', data: 'faq:proc' }
    ]
  ];
  const faqWeb = joinMiniAppUrl(miniAppUrl, '/faq');
  if (faqWeb) {
    rows.push([{ text: '📱 FAQ & Pengadaan Web', webAppUrl: faqWeb }]);
  }
  rows.push([
    { text: '💡 Panduan FAQ', data: '/faq' },
    { text: '🏠 Menu Utama', data: '/menu' }
  ]);
  return rows;
}

export function buildAdminMenuKeyboard(miniAppUrl?: string | null): InlineButton[][] {
  const rows: InlineButton[][] = [
    [
      { text: '📊 Ringkasan Eksekutif', data: 'admin:summary' },
      { text: '🩺 Health & Bot Status', data: 'admin:health' }
    ],
    [
      { text: '⏳ Pending Telegram', data: 'admin:pending' },
      { text: '📜 Audit Log Terbaru', data: 'admin:audit' }
    ],
    [
      { text: '👥 Operator Telegram', data: 'admin:tg_users' },
      { text: '📱 Operator WhatsApp', data: 'admin:wa_users' }
    ],
    [
      { text: '📦 Menu Opname', data: 'menu:stock' },
      { text: '🏗️ Menu WPL', data: 'menu:wpl' }
    ]
  ];
  const adminWeb = joinMiniAppUrl(miniAppUrl, '/admin');
  if (adminWeb) {
    rows.push([{ text: '🛠️ Buka Panel Admin Web', webAppUrl: adminWeb }]);
  }
  rows.push([{ text: '🏠 Menu Utama', data: '/menu' }]);
  return rows;
}

export function buildAdminSectionNavKeyboard(refreshData: string): InlineButton[][] {
  return [
    [
      { text: '🔄 Refresh', data: refreshData },
      { text: '⬅️ Panel Admin', data: 'menu:admin' }
    ],
    [{ text: '🏠 Menu Utama', data: '/menu' }]
  ];
}

export function buildPendingTelegramKeyboard(
  pending: BotPendingTelegramUser[]
): InlineButton[][] {
  const rows: InlineButton[][] = [];
  pending.slice(0, 5).forEach((p, idx) => {
    const n = idx + 1;
    rows.push([
      { text: `✅ #${n} Teknisi`, data: `adm:apr:${p.telegramUserId}:teknisi` },
      { text: `📦 #${n} Gudang`, data: `adm:apr:${p.telegramUserId}:gudang` }
    ]);
    rows.push([
      { text: `👑 #${n} Admin`, data: `adm:apr:${p.telegramUserId}:admin` },
      { text: `🗑️ #${n} Tolak`, data: `adm:dis:${p.telegramUserId}` }
    ]);
  });
  rows.push([
    { text: '🔄 Refresh', data: 'admin:pending' },
    { text: '⬅️ Panel Admin', data: 'menu:admin' }
  ]);
  return rows;
}

export function buildAdminTelegramUsersKeyboard(
  bindings: BotTelegramBindingItem[]
): InlineButton[][] {
  const rows: InlineButton[][] = bindings.slice(0, 10).map((b) => [
    {
      text: truncateLabel(`${b.active ? '🟢' : '🔴'} ${b.operatorName} (${b.role})`),
      data: `adm:tg:${b.telegramUserId}`
    }
  ]);
  rows.push([
    { text: '🔄 Refresh', data: 'admin:tg_users' },
    { text: '⬅️ Panel Admin', data: 'menu:admin' }
  ]);
  return rows;
}

export function buildAdminTelegramUserDetailKeyboard(
  target: BotTelegramBindingItem,
  selfTelegramId?: string
): InlineButton[][] {
  const isSelf = Boolean(selfTelegramId && selfTelegramId === target.telegramUserId);
  const rows: InlineButton[][] = [];

  if (!isSelf) {
    rows.push([
      {
        text: target.active ? '🔴 Nonaktifkan Akun' : '🟢 Aktifkan Akun',
        data: `adm:tg_tog:${target.telegramUserId}`
      }
    ]);
  }

  rows.push([
    {
      text: target.allowOpname ? '📦 Opname: ON' : '📦 Opname: OFF',
      data: `adm:tg_opn:${target.telegramUserId}`
    },
    {
      text: target.allowWpl ? '🏗️ WPL: ON' : '🏗️ WPL: OFF',
      data: `adm:tg_wpl:${target.telegramUserId}`
    }
  ]);

  if (!isSelf) {
    const roleBtns: InlineButton[] = APP_ROLES.map((role) => ({
      text: target.role === role ? `• ${role}` : role,
      data: `adm:tg_role:${target.telegramUserId}:${role}`
    }));
    rows.push(roleBtns);
  }

  rows.push([
    { text: '⬅️ Daftar Operator TG', data: 'admin:tg_users' },
    { text: '⚙️ Panel Admin', data: 'menu:admin' }
  ]);
  return rows;
}

export function buildAdminPhoneUsersKeyboard(
  bindings: BotPhoneBindingItem[],
  selfPhoneId?: string
): InlineButton[][] {
  const rows: InlineButton[][] = [];
  for (const b of bindings.slice(0, 10)) {
    if (selfPhoneId && b.phoneE164 === selfPhoneId) {
      continue;
    }
    const cb = `adm:wa_tog:${b.phoneE164}`;
    if (Buffer.byteLength(cb, 'utf8') <= 60) {
      rows.push([
        {
          text: truncateLabel(
            `${b.active ? '🟢' : '🔴'} ${b.operatorName} (${b.role}) · ${b.phoneE164}`
          ),
          data: cb
        }
      ]);
    }
  }
  rows.push([
    { text: '🔄 Refresh', data: 'admin:wa_users' },
    { text: '⬅️ Panel Admin', data: 'menu:admin' }
  ]);
  return rows;
}

export function buildOpnameItemsKeyboard(
  items: OpnameItem[],
  canAdd = true
): InlineButton[][] {
  if (items.length === 0) {
    const actions: InlineButton[] = [{ text: '🔎 Cari Lagi', data: '/cari' }];
    if (canAdd) {
      actions.unshift({ text: '➕ Tambah Item', data: '/tambah' });
    }
    return [actions, [{ text: '🏠 Menu Utama', data: '/menu' }]];
  }

  const rows: InlineButton[][] = items.slice(0, 10).map((item, idx) => [
    {
      text: truncateLabel(`${idx + 1}. [${item.id}] ${item.spesification} (${item.qty} ${item.uom})`),
      data: String(idx + 1)
    }
  ]);
  rows.push([{ text: '❌ Batal', data: '/batal' }]);
  return rows;
}

export function buildOpnameActionKeyboard(): InlineButton[][] {
  return [
    [
      { text: '+1', data: '+1' },
      { text: '+5', data: '+5' },
      { text: '+10', data: '+10' }
    ],
    [
      { text: '-1', data: '-1' },
      { text: '-5', data: '-5' },
      { text: '-10', data: '-10' }
    ],
    [
      { text: '⚠️ Tandai Rusak', data: 'rusak' },
      { text: '✅ Normal', data: 'normal' }
    ],
    [{ text: '❌ Batal', data: '/batal' }]
  ];
}

export function buildUomKeyboard(): InlineButton[][] {
  return [
    [
      { text: 'Pcs', data: 'Pcs' },
      { text: 'Unit', data: 'Unit' },
      { text: 'Meter', data: 'Meter' },
      { text: 'Set', data: 'Set' }
    ],
    [{ text: '❌ Batal', data: '/batal' }]
  ];
}

export function buildWplBuildingsKeyboard(buildings: string[]): InlineButton[][] {
  const btns = buildings.slice(0, 20).map((b, idx) => ({
    text: truncateLabel(`${idx + 1}. ${b}`, 28),
    data: String(idx + 1)
  }));
  return [...chunkButtons(btns, 2), [{ text: '❌ Batal', data: '/batal' }]];
}

export function buildWplSubJobsKeyboard(subJobs: string[]): InlineButton[][] {
  const btns = subJobs.slice(0, 12).map((sub, idx) => ({
    text: truncateLabel(`${idx + 1}. ${sub}`, 28),
    data: String(idx + 1)
  }));
  return [...chunkButtons(btns, 2), [{ text: '❌ Batal', data: '/batal' }]];
}

export function buildWplTitikKeyboard(points: WplMasterPoint[]): InlineButton[][] {
  const rows: InlineButton[][] = points.slice(0, 15).map((pt, idx) => [
    {
      text: truncateLabel(`${idx + 1}. [${pt.id}] ${pt.titik}`),
      data: String(idx + 1)
    }
  ]);
  rows.push([{ text: '❌ Batal', data: '/batal' }]);
  return rows;
}

export function buildWplProgresKeyboard(): InlineButton[][] {
  return [
    [
      { text: '25%', data: '25' },
      { text: '50%', data: '50' },
      { text: '75%', data: '75' },
      { text: '100%', data: '100' }
    ],
    [{ text: '❌ Batal', data: '/batal' }]
  ];
}

export function buildWplStatusKeyboard(): InlineButton[][] {
  return [
    [
      { text: '1. Open / InProgress', data: '1' },
      { text: '2. Closed / InProgress', data: '2' }
    ],
    [
      { text: '3. Closed / Selesai (100%)', data: '3' },
      { text: '4. Closed / Ditunda', data: '4' }
    ],
    [{ text: '❌ Batal', data: '/batal' }]
  ];
}

export function buildWplOpenJobsKeyboard(jobs: WplWorkItem[]): InlineButton[][] {
  if (jobs.length === 0) {
    return [
      [{ text: '🏗️ Buat Laporan Baru', data: '/lapor' }],
      [{ text: '🏠 Menu Utama', data: '/menu' }]
    ];
  }

  const rows: InlineButton[][] = jobs.slice(0, 15).map((job, idx) => [
    {
      text: truncateLabel(`${idx + 1}. [${job.idPekerjaan}] ${job.pekerjaan} (${job.progres ?? 0}%)`),
      data: String(idx + 1)
    }
  ]);
  rows.push([{ text: '❌ Batal', data: '/batal' }]);
  return rows;
}
